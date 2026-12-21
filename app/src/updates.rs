use super::*;
use semver::Version;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Cursor, Read, Write},
    path::Path,
};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub const BASE: &str = "2.0.0";
fn system(file: &str) -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap())
        .join("System32")
        .join(file)
}
fn get(url: &str) -> Result<Vec<u8>> {
    let out = Command::new(system("curl.exe"))
        .creation_flags(0x08000000)
        .args([
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "--retry",
            "1",
            "--connect-timeout",
            "22",
            "--max-time",
            "60",
            "--max-filesize",
            "33554432",
            "-A",
            "Zapret-UI",
            url,
        ])
        .output()?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).to_string().into());
    }
    Ok(out.stdout)
}
fn release() -> Result<Value> {
    let meta: Value = serde_json::from_slice(&get(
        "https://api.github.com/repos/Flowseal/zapret-discord-youtube/releases/latest",
    )?)?;
    flow_info(&meta)
}
fn flow_info(meta: &Value) -> Result<Value> {
    let tag = meta["tag_name"].as_str().ok_or("Нет версии")?;
    let ver = Version::parse(tag.trim_start_matches('v'))?;
    let asset = meta["assets"]
        .as_array()
        .ok_or("Нет файлов")?
        .iter()
        .find(|f| {
            f["name"]
                .as_str()
                .is_some_and(|s| s.starts_with("zapret-discord-youtube") && s.ends_with(".zip"))
        })
        .ok_or("Нет ZIP в выпуске")?;
    let url = asset["browser_download_url"].as_str().ok_or("Нет ссылки")?;
    if !url.starts_with("https://github.com/Flowseal/zapret-discord-youtube/releases/download/")
        || !ver.pre.is_empty()
    {
        return Err("Неизвестный источник".into());
    }
    Ok(json!({"version":ver.to_string(),"url":url,"digest":asset["digest"]}))
}
fn parse(s: &str, svc: &str) -> Result<String> {
    let mut raw = s
        .split_once("winws2.exe\"")
        .ok_or("Неизвестный формат стратегии")?
        .1
        .replace('^', " ");
    for key in ["YoutubeWSOptions", "YoutubeWSProfile"] {
        let var = format!("%{key}%");
        if raw.contains(&var) {
            let prefix = format!("set \"{key}=--");
            let val = svc
                .lines()
                .find_map(|l| l.trim().strip_prefix(&prefix))
                .and_then(|v| v.strip_suffix('"'))
                .ok_or("Нет параметров YouTube WS")?;
            raw = raw.replace(&var, &format!("--{val}"));
        }
    }
    if raw.contains("%YoutubeWSActions%") {
        let action = svc
            .split_once(":youtube_ws_mode ws-disorder \"")
            .and_then(|(_, v)| v.split_once('"'))
            .ok_or("Нет действий WS")?
            .0;
        raw = raw.replace("%YoutubeWSActions%", action);
    }
    for (k, v) in [
        ("%LUA%", "..\\lua\\"),
        ("%LISTS%", "..\\lists\\"),
        ("%BIN%", ""),
        ("%GameFilterTCP%", "12"),
        ("%GameFilterUDP%", "12"),
    ] {
        raw = raw.replace(k, v);
    }
    if raw.contains('%') {
        return Err("Неизвестная переменная Flowseal".into());
    }
    let mut quoted = false;
    let mut result = String::new();
    for ch in raw.chars() {
        if ch == '"' {
            quoted = !quoted;
        } else if ch.is_whitespace() && !quoted {
            if !result.ends_with('\n') && !result.is_empty() {
                result.push('\n')
            }
        } else {
            result.push(ch)
        }
    }
    if quoted {
        return Err("Незакрытые кавычки".into());
    }
    args(&result)?;
    Ok(result.trim().to_owned())
}
fn unpack(bytes: &[u8], meta: &Value) -> Result<(tempfile::TempDir, Value)> {
    let hash = format!(
        "sha256:{}",
        Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    );
    if meta["digest"] != hash {
        return Err("SHA-256 архива не совпадает с GitHub".into());
    }
    let dir = tempfile::Builder::new().prefix("ZapretUI-").tempdir()?;
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut budget = 96 * 1024 * 1024u64;
    let mut names = vec![];
    if zip.len() > 2048 {
        return Err("Слишком много файлов".into());
    }
    for i in 0..zip.len() {
        let mut item = zip.by_index(i)?;
        if item.is_dir() {
            continue;
        }
        let p = item.enclosed_name().ok_or("Недопустимый путь ZIP")?;
        let mut parts = p
            .iter()
            .map(|x| x.to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        if parts
            .first()
            .is_some_and(|s| s.starts_with("zapret-discord-youtube-"))
        {
            parts.remove(0);
        }
        if parts
            .iter()
            .any(|s| s.contains([':', '\\', '/']) || s.starts_with('.') || s.ends_with(['.', ' ']))
            || item.is_symlink()
        {
            return Err("Недопустимый файл".into());
        }
        let rel = parts.join("/");
        match parts.as_slice() {
            [f] if f.starts_with("general") && f.ends_with(".bat") => names.push(f.clone()),
            [f] if f == "service.bat" => (),
            [d, _] if matches!(d.as_str(), "lua" | "bin" | "lists") => (),
            _ => continue,
        }
        budget = budget
            .checked_sub(item.size())
            .ok_or("Слишком большой архив")?;
        let out = dir.path().join(rel);
        fs::create_dir_all(out.parent().unwrap())?;
        let limit = item.size();
        let mut file = fs::File::create_new(out)?;
        if io::copy(&mut (&mut item).take(limit + 1), &mut file)? != limit {
            return Err("Ошибка размера файла".into());
        }
    }
    let read = |name: &str| fs::read_to_string(dir.path().join(name));
    let svc = read("service.bat")?;
    if !names.iter().any(|n| n == "general.bat") || names.len() > 150 {
        return Err("Несовместимый каталог".into());
    }
    names.sort_by_key(|n| (n != "general.bat", n.len(), n.clone()));
    let mut catalog = vec![];
    for n in names {
        let name = if n == "general.bat" {
            "General"
        } else {
            n.strip_prefix("general")
                .unwrap()
                .strip_suffix(".bat")
                .unwrap()
                .trim()
                .trim_matches(['(', ')'])
        };
        if name.is_empty() || catalog.iter().any(|p: &Value| p["name"] == name) {
            return Err("Повтор имени".into());
        }
        catalog.push(json!({"name":name,"args":parse(&read(&n)?,&svc)?}));
    }
    for key in ["list-general", "list-exclude", "ipset-exclude"] {
        let dest = dir.path().join(format!("lists/{key}-user.txt"));
        if !dest.exists() {
            fs::write(
                dest,
                if key == "ipset-exclude" {
                    "203.0.113.113/32\n"
                } else {
                    "domain.example.abc\n"
                },
            )?;
        }
    }
    for f in [
        "bin/winws2.exe",
        "bin/WinDivert.dll",
        "bin/WinDivert64.sys",
        "lua/zapret-lib.lua",
    ] {
        if !dir.path().join(f).is_file() {
            return Err(format!("Нет {f}").into());
        }
    }
    Ok((dir, Value::Array(catalog)))
}
pub fn cache() -> PathBuf {
    PathBuf::from(std::env::var_os("ProgramFiles").unwrap()).join("Zapret-UI/flowseal.pack")
}
pub fn cached(path: &Path) -> Result<(tempfile::TempDir, Value, String)> {
    cached_for(path, BASE)
}
fn cached_for(path: &Path, base: &str) -> Result<(tempfile::TempDir, Value, String)> {
    let data = fs::read(path)?;
    let (head, body) = data.split_at(
        data.iter()
            .position(|b| *b == 10)
            .ok_or("Ошибка заголовка")?,
    );
    let info: Value = serde_json::from_slice(head)?;
    let tag = info["version"].as_str().ok_or("Нет версии")?;
    if Version::parse(tag)? <= Version::parse(base)? {
        return Err("Устаревший комплект".into());
    }
    let (dir, list) = unpack(&body[1..], &info)?;
    Ok((dir, list, tag.to_string()))
}
pub fn check(version: &str, install: bool) -> Result<Value> {
    check_at(version, install, cache())
}
fn check_at(version: &str, install: bool, path: PathBuf) -> Result<Value> {
    let info = release()?;
    apply_flow(version, install, path, &info)
}
fn apply_flow(version: &str, install: bool, path: PathBuf, info: &Value) -> Result<Value> {
    let tag = info["version"].as_str().unwrap();
    let newer = Version::parse(tag)? > Version::parse(version)?;
    if newer && install {
        let bytes = get(info["url"].as_str().unwrap())?;
        let (dir, list) = unpack(&bytes, info)?;
        for p in list.as_array().unwrap() {
            prepare(&dir, p)?;
        }

        let parent = path.parent().unwrap();
        fs::create_dir_all(parent)?;
        let mut tmp = tempfile::NamedTempFile::new_in(parent)?;
        writeln!(tmp, "{info}")?;
        tmp.write_all(&bytes)?;
        tmp.as_file().sync_all()?;
        tmp.persist(path)?;
    }
    Ok(json!({"latest":tag,"newer":newer,"staged":newer&&install}))
}
pub fn shortcut() -> PathBuf {
    PathBuf::from(std::env::var_os("APPDATA").unwrap())
        .join("Microsoft/Windows/Start Menu/Programs/Startup/Zapret-UI.lnk")
}
pub fn startup(enabled: bool) -> Result<()> {
    startup_at(enabled, shortcut())
}
fn startup_at(enabled: bool, link: PathBuf) -> Result<()> {
    if !enabled {
        if link.exists() {
            fs::remove_file(link)?;
        }
        return Ok(());
    }
    let exe = std::env::current_exe()?;
    let script = r#"$ErrorActionPreference='Stop'
$sc=(New-Object -ComObject WScript.Shell).CreateShortcut($env:Z_LINK)
$sc.TargetPath="$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
$sc.Arguments='-NoProfile -NonInteractive -Command "Start-Process -Verb RunAs -FilePath ''' + $env:Z_EXE.Replace("'","''") + ''' -ArgumentList ''--login''"'
$sc.IconLocation=$env:Z_EXE+',0'
$sc.WindowStyle=7
$sc.Save()"#;
    let status = Command::new(system("WindowsPowerShell/v1.0/powershell.exe"))
        .creation_flags(0x08000000)
        .env("Z_LINK", &link)
        .env("Z_EXE", exe)
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .status()?;
    if !status.success() || !link.exists() {
        return Err("Windows не создала ярлык автозапуска".into());
    }
    Ok(())
}
#[test]
fn import_release() {
    let info =
        json!({"digest":"sha256:d684dd566ff286a4c4fc5615e06455058859f01e98142e2853468a9509ac3d70"});
    let zip = include_bytes!("../flow.zip");
    assert!(unpack(zip, &Value::Null).is_err());
    let (_, items) = unpack(zip, &info).unwrap();
    let expected: Value = serde_json::from_str(include_str!("catalog.json")).unwrap();
    assert_eq!(items.as_array().unwrap().len(), 24);
    for p in items.as_array().unwrap() {
        assert!(expected.as_array().unwrap().contains(p), "{}", p["name"]);
    }
}
#[test]
#[ignore]
fn online() {
    println!("{}", check(BASE, false).unwrap());
}

#[test]
fn login_shortcut() {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("Zapret-UI.lnk");
    startup_at(true, path.clone()).unwrap();
    assert!(fs::metadata(&path).unwrap().len() > 100);
    startup_at(false, path.clone()).unwrap();
    assert!(!path.exists());
}
#[test]
#[ignore]
fn live_download() {
    let d = tempfile::tempdir().unwrap();
    let path = d.path().join("check.pack");
    let result = check_at("1.0.0", true, path.clone()).unwrap();
    assert_eq!(result["staged"], true);
    let (_, profiles, ver) = cached_for(&path, "1.0.0").unwrap();
    println!(
        "Flowseal {ver} · {} profiles verified",
        profiles.as_array().unwrap().len()
    );
    assert_eq!(result["latest"], ver);
}

pub fn gui_update(selected: Option<&str>) -> Result<Value> {
    const REPO: &str = "rangerxxyy/Zapret2-GUI";
    const ASSET: &str = if cfg!(target_arch = "x86") {
        "Zapret2-GUI-x86.exe"
    } else {
        "Zapret2-GUI.exe"
    };
    let bytes = get(&format!(
        "https://api.github.com/repos/{REPO}/releases?per_page=10"
    ))?;
    let releases: Vec<Value> = serde_json::from_slice(&bytes)?;
    let installed = Version::parse(env!("CARGO_PKG_VERSION"))?;
    let mut entries = Vec::new();
    for release in releases.iter().take(10) {
        if release["draft"] == true || release["prerelease"] == true {
            continue;
        }
        let Some(tag) = release["tag_name"].as_str() else {
            continue;
        };
        let Ok(version) = Version::parse(tag.strip_prefix('v').unwrap_or(tag)) else {
            continue;
        };
        if !version.pre.is_empty() {
            continue;
        }
        let supported = release["assets"].as_array().is_some_and(|assets| {
            assets
                .iter()
                .any(|asset| asset["name"] == ASSET && asset["digest"].is_string())
        });
        let newer = version > installed;
        let can_install = supported && version >= installed;
        entries.push((version,json!({"tag":tag,"date":release["published_at"],"notes":release["body"].as_str().unwrap_or("").chars().take(8000).collect::<String>(),"canInstall":can_install,"newer":newer})));
    }
    entries.sort_by(|a, b| b.0.cmp(&a.0));
    let Some(tag) = selected else {
        return Ok(
            json!({"releases":entries.into_iter().map(|(_,entry)|entry).collect::<Vec<_>>()}),
        );
    };
    let version = entries
        .iter()
        .find(|(_, entry)| entry["tag"] == tag && entry["canInstall"] == true)
        .map(|(version, _)| version)
        .ok_or("Эту версию нельзя установить")?;
    let response = releases
        .iter()
        .find(|release| release["tag_name"] == tag)
        .ok_or("Релиз не найден")?;
    {
        let asset = response["assets"]
            .as_array()
            .and_then(|assets| assets.iter().find(|asset| asset["name"] == ASSET))
            .ok_or("В выпуске нет EXE для этой архитектуры")?;
        let url = format!("https://github.com/{REPO}/releases/download/{tag}/{ASSET}");
        if asset["browser_download_url"] != url {
            return Err("Неожиданный адрес файла".into());
        }
        let bytes = get(&url)?;
        let digest = Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        if asset["digest"] != format!("sha256:{digest}") || !bytes.starts_with(b"MZ") {
            return Err("Не удалось подтвердить целостность EXE".into());
        }
        let path = PathBuf::from(std::env::var_os("ProgramFiles").unwrap())
            .join("Zapret-UI/releases")
            .join(version.to_string());
        fs::create_dir_all(&path)?;
        let existing = path.join(ASSET);
        let executable = if fs::read(&existing).is_ok_and(|installed| installed == bytes) {
            existing
        } else {
            // Windows keeps a running EXE locked. Stage a replacement alongside it.
            let destination = if existing.exists() {
                tempfile::Builder::new()
                    .prefix("reinstall-")
                    .tempdir_in(&path)?
                    .keep()
                    .join(ASSET)
            } else {
                existing
            };
            let mut file = tempfile::NamedTempFile::new_in(destination.parent().unwrap())?;
            file.write_all(&bytes)?;
            file.as_file().sync_all()?;
            file.persist(&destination)?;
            destination
        };
        Command::new(executable).spawn()?;
    }
    Ok(json!({"restart":true}))
}
pub fn flow_releases(installed: &str, selected: Option<&str>) -> Result<Value> {
    let releases: Vec<Value> = serde_json::from_slice(&get(
        "https://api.github.com/repos/Flowseal/zapret-discord-youtube/releases?per_page=10",
    )?)?;
    let installed_version = Version::parse(installed)?;
    let mut entries = Vec::new();
    for release in releases.iter().take(10) {
        if release["draft"] == true || release["prerelease"] == true {
            continue;
        }
        let Some(tag) = release["tag_name"].as_str() else {
            continue;
        };
        let Ok(version) = Version::parse(tag.strip_prefix('v').unwrap_or(tag)) else {
            continue;
        };
        if !version.pre.is_empty() {
            continue;
        }
        let info = flow_info(release).ok().filter(|info| {
            info["digest"]
                .as_str()
                .is_some_and(|digest| digest.starts_with("sha256:"))
        });
        let newer = version > installed_version;
        let can_install = newer && info.is_some();
        entries.push((version,json!({"tag":tag,"date":release["published_at"],"notes":release["body"].as_str().unwrap_or("").chars().take(8000).collect::<String>(),"canInstall":can_install,"newer":newer}),info));
    }
    entries.sort_by(|a, b| b.0.cmp(&a.0));
    if let Some(tag) = selected {
        let info = entries
            .iter()
            .find(|(_, entry, _)| entry["tag"] == tag && entry["canInstall"] == true)
            .and_then(|(_, _, info)| info.as_ref())
            .ok_or("Эту версию Flowseal нельзя установить")?;
        return apply_flow(installed, true, cache(), info);
    }
    Ok(json!({"flowReleases":entries.into_iter().map(|(_,entry,_)|entry).collect::<Vec<_>>()}))
}
