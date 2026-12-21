#![windows_subsystem = "windows"]
mod updates;
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, BufReader},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::mpsc::{SyncSender, sync_channel},
    time::{Duration, Instant},
};
use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::ControlFlow,
    window::WindowBuilder,
};
fn args(s: &str) -> io::Result<Vec<&str>> {
    let v: Vec<_> = s.lines().map(str::trim).filter(|x| !x.is_empty()).collect();
    if v.is_empty() || v.iter().any(|a| !a.starts_with("--") || a.contains('\0')) {
        return Err(io::Error::other("Каждая строка должна начинаться с --"));
    }
    Ok(v)
}
fn extract() -> io::Result<tempfile::TempDir> {
    let dir = tempfile::Builder::new().prefix("Zapret2-").tempdir()?;
    let files: &[(&str, &[u8])] = include!("../payload.rs");
    for (name, bytes) in files {
        let path = dir.path().join(name);
        std::fs::create_dir_all(path.parent().unwrap())?;
        std::fs::write(path, bytes)?;
    }
    Ok(dir)
}
fn prepare(root: &tempfile::TempDir, data: &Value) -> io::Result<Command> {
    let bin = root.path().join("bin");
    let params = args(data["args"].as_str().unwrap_or(""))?;
    let make = || {
        let mut cmd = Command::new(bin.join("winws2.exe"));
        cmd.current_dir(&bin).creation_flags(0x08000000);
        cmd
    };
    // A dry run must work while the current strategy owns the same filter.
    let verify = || {
        make()
            .arg("--dry-run")
            .args(&params)
            .arg("--wf-dup-check=0")
            .output()
    };
    let mut check = verify()?;
    // Transient Windows DLL initialization failure before winws2 enters main.
    for delay in [150, 400, 900] {
        if check.status.code() != Some(0xc0000142u32 as i32) {
            break;
        }
        std::thread::sleep(Duration::from_millis(delay));
        check = verify()?;
    }
    if !check.status.success() {
        let mut b = check.stdout;
        b.extend(check.stderr);
        return Err(io::Error::other(format!(
            "Ошибка проверки: {:?} {}",
            check.status,
            String::from_utf8_lossy(&b)
                .lines()
                .rev()
                .take(4)
                .collect::<Vec<_>>()
                .join(" · ")
        )));
    }
    let mut cmd = make();
    cmd.args(params);
    Ok(cmd)
}
fn launch(
    mut cmd: Command,
    tx: SyncSender<String>,
    proxy: tao::event_loop::EventLoopProxy<Value>,
    pending: std::sync::Arc<std::sync::atomic::AtomicBool>,
) -> io::Result<Child> {
    let mut c = cmd.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
    for stream in [
        Box::new(c.stdout.take().unwrap()) as Box<dyn io::Read + Send>,
        Box::new(c.stderr.take().unwrap()),
    ] {
        let t = tx.clone();
        let wake = proxy.clone();
        let flag = pending.clone();
        std::thread::spawn(move || {
            for b in BufReader::new(stream).split(b'\n').map_while(Result::ok) {
                let _ = t.try_send(String::from_utf8_lossy(&b).chars().take(1200).collect());
                if !flag.swap(true, std::sync::atomic::Ordering::Relaxed) {
                    let _ = wake.send_event(json!({"op":"output"}));
                }
            }
            let _ = wake.send_event(json!({"op":"output"}));
        });
    }
    use std::os::windows::io::{AsHandle, AsRawHandle};
    if let Ok(handle) = c.as_handle().try_clone_to_owned() {
        std::thread::spawn(move || {
            #[link(name = "kernel32")]
            unsafe extern "system" {
                fn WaitForSingleObject(handle: *mut std::ffi::c_void, timeout: u32) -> u32;
            }
            unsafe {
                WaitForSingleObject(handle.as_raw_handle(), u32::MAX);
            }
            let _ = proxy.send_event(json!({"op":"exited"}));
        });
    }
    Ok(c)
}
fn save_settings(path: &std::path::Path, value: &Value) -> io::Result<()> {
    use std::io::Write;
    let mut temp = tempfile::NamedTempFile::new_in(path.parent().unwrap())?;
    temp.write_all(&serde_json::to_vec(value)?)?;
    temp.persist(path).map_err(|e| e.error)?;
    Ok(())
}
fn status_icon(running: bool) -> Vec<u8> {
    const SIZE: usize = 48;
    const BASE_SIZE: usize = 32;
    let base = include_bytes!("../icon.rgba");
    let mut pixels = vec![0; SIZE * SIZE * 4];
    // Reserve the upper corner for the status indicator.
    for y in 0..BASE_SIZE {
        for x in 0..BASE_SIZE {
            let from = (y * SIZE / BASE_SIZE * SIZE + x * SIZE / BASE_SIZE) * 4;
            let to = ((y + 14) * SIZE + x + 1) * 4;
            pixels[to..to + 4].copy_from_slice(&base[from..from + 4]);
        }
    }
    let signal = if running {
        [156, 255, 75, 255]
    } else {
        [255, 105, 117, 255]
    };
    for y in 2_i32..23 {
        for x in 21_i32..48 {
            let distance = (y - (6 + (x - 34).abs())).abs();
            let color = if (24..=45).contains(&x) && distance <= 2 {
                signal
            } else if distance <= 4 {
                [11, 20, 37, 255]
            } else {
                continue;
            };
            let index = (y as usize * SIZE + x as usize) * 4;
            pixels[index..index + 4].copy_from_slice(&color);
        }
    }
    pixels
}

fn main() {
    use tao::window::ResizeDirection::*;
    use tray_icon::{
        MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent,
        menu::{Menu, MenuEvent, MenuItem},
    };
    use wry::{MemoryUsageLevel, WebViewExtWindows};
    let el = tao::event_loop::EventLoopBuilder::<Value>::with_user_event().build();
    use tao::platform::windows::WindowBuilderExtWindows;
    let pixels = include_bytes!("../icon.rgba").to_vec();
    let win = WindowBuilder::new()
        .with_decorations(false)
        .with_window_icon(Some(
            tao::window::Icon::from_rgba(pixels.clone(), 48, 48).unwrap(),
        ))
        .with_taskbar_icon(Some(
            tao::window::Icon::from_rgba(pixels.clone(), 48, 48).unwrap(),
        ))
        .with_title("Zapret2-GUI")
        .with_inner_size(LogicalSize::new(1160., 820.))
        .with_min_inner_size(LogicalSize::new(760., 590.))
        .build(&el)
        .unwrap();
    let menu = Menu::new();
    let open = MenuItem::new("Открыть Zapret2-GUI", true, None);
    let quit = MenuItem::new("Остановить и выйти", true, None);
    menu.append_items(&[&open, &quit]).unwrap();
    let quit_id = quit.id().clone();
    let proxy = el.create_proxy();
    MenuEvent::set_event_handler(Some(std::sync::Arc::new(move |e| {
        let op = if e.id == quit_id { "close" } else { "restore" };
        let _ = proxy.send_event(json!({"op":op}));
    })));
    let proxy = el.create_proxy();
    TrayIconEvent::set_event_handler(Some(move |e| {
        if matches!(
            e,
            TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            }
        ) {
            let _ = proxy.send_event(json!({"op":"restore"}));
        }
    }));
    let tray = TrayIconBuilder::new()
        .with_tooltip("Zapret2-GUI · Остановлен")
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(false)
        .with_icon(tray_icon::Icon::from_rgba(status_icon(false), 48, 48).unwrap())
        .build();
    let proxy = el.create_proxy();

    let (tx, rx) = sync_channel(128);
    let mut context = wry::WebContext::new(Some(
        PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("ZapretPanelWebView"),
    ));
    let web = wry::WebViewBuilder::new_with_web_context(&mut context)
        .with_html(include_str!("../panel.html"))
        .with_navigation_handler({
            let first = std::cell::Cell::new(true);
            move |s| {
                s == "about:blank"
                    || (s.starts_with("data:text/html;charset=utf-8;base64,")
                        && first.replace(false))
            }
        })
        .with_ipc_handler(move |req| {
            if let Ok(v) = serde_json::from_str::<Value>(req.body()) {
                let _ = proxy.send_event(v);
            }
        })
        .build(&win)
        .unwrap();
    let file = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap()).join("ZapretPanel2.json");
    let mut catalog = Value::Null;
    let mut version = updates::BASE.to_owned();
    let mut warning = None;
    let cache = updates::cache();
    let runtime = if cache.exists() {
        match updates::cached(&cache) {
            Ok((dir, profiles, ver)) => {
                catalog = profiles;
                version = ver;
                Ok(dir)
            }
            Err(e) => {
                warning = Some(format!(
                    "Ошибка комплекта Flowseal: {e}. Загружена встроенная версия"
                ));
                extract()
            }
        }
    } else {
        extract()
    };
    let recent_path = file.with_extension("recent");
    let stamp = file.with_extension("lastcheck");
    let mut checking = false;
    let mut gui_busy = false;
    let mut close_to_tray = false;
    let mut startup_busy = false;
    let mut child: Option<Child> = None;
    let smoke = std::env::var_os("ZAPRET_PANEL_SMOKE").is_some();
    let mut active = Value::Null;
    let mut hidden = false;
    let mut minimized = false;
    let mut recent = Vec::<String>::new();
    let mut active_changed = false;
    let mut icon_running = false;
    let mut maximized = false;
    let mut next = Instant::now();
    let pending = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let mut history = Vec::new();
    let smoke_proxy = el.create_proxy();
    el.run(move |ev, _, flow| {
        *flow = if child.is_some() {
            ControlFlow::WaitUntil(next)
        } else {
            ControlFlow::Wait
        };
        let v = match ev {
            Event::UserEvent(v) => v,
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => json!({"op":if close_to_tray&&tray.is_ok(){"tray"}else{"close"}}),
            Event::WindowEvent {
                event: WindowEvent::Resized(_),
                ..
            } => {
                if !hidden && minimized != win.is_minimized() {
                    minimized = win.is_minimized();
                    let _ = web.set_visible(!minimized);
                    let _ = web.set_memory_usage_level(if minimized {
                        MemoryUsageLevel::Low
                    } else {
                        MemoryUsageLevel::Normal
                    });
                }
                if maximized != win.is_maximized() {
                    maximized = win.is_maximized();
                    let _ = web.evaluate_script(&format!("window.onMax?.({maximized})"));
                }
                return;
            }
            Event::MainEventsCleared if child.is_some() && Instant::now() >= next => Value::Null,
            _ => return,
        };
        let mut logs = vec![];
        let mut config = Value::Null;
        let op = v["op"].as_str().unwrap_or("");
        match op {
            "guiUpdate" if !gui_busy && !smoke => {
                let selected = v["tag"].as_str().map(str::to_owned);
                if selected.is_some() && child.is_some() {
                    let _=web.evaluate_script("window.guiUpdate({error:'Остановите стратегию перед обновлением'})");
                    return;
                }
                gui_busy=true;
                let proxy=smoke_proxy.clone();
                std::thread::spawn(move || {
                    let data=updates::gui_update(selected.as_deref()).unwrap_or_else(|e|json!({"error":e.to_string()}));
                    let _=proxy.send_event(json!({"op":"guiUpdated","data":data}));
                });
            }
            "guiUpdated" => {
                gui_busy=false;
                if v["data"]["restart"]==true {
                    let _=smoke_proxy.send_event(json!({"op":"close"}));
                } else {
                    let _=web.evaluate_script(&format!("window.guiUpdate({})",v["data"]));
                }
            }
            "updates" if !checking && !smoke => {
                checking = true;
                let proxy = smoke_proxy.clone();
                let installed = version.clone();
                let install = v["install"] == true;
                let list = v["list"] == true;
                let tag = v["tag"].as_str().map(str::to_owned);
                std::thread::spawn(move || {
                    let result = if list || tag.is_some() {
                        updates::flow_releases(&installed, tag.as_deref())
                    } else {
                        updates::check(&installed, install)
                    };
                    let data = result
                        .unwrap_or_else(|e| json!({"error":e.to_string()}));
                    let _ = proxy.send_event(json!({"op":"checked","data":data}));
                });
            }
            "checked" => {
                checking = false;
                if v["data"]["latest"].is_string() {
                    let _ = std::fs::write(&stamp, "");
                }
                let _ = web.evaluate_script(&format!("window.systemEvent({})", v["data"]));
            }
            "rollback" if !checking => {
                let data = match std::fs::remove_file(&cache) {
                    Ok(_) => json!({"rollback":true}),
                    Err(e) => json!({"error":e.to_string()}),
                };
                let _ = web.evaluate_script(&format!("window.systemEvent({data})"));
            }
            "startup" if !startup_busy && !smoke => {
                startup_busy = true;
                let proxy = smoke_proxy.clone();
                let enable = v["enabled"] == true;
                std::thread::spawn(move || {
                    let err = updates::startup(enable).err().map(|e| e.to_string());
                    let _=proxy.send_event(json!({"op":"startupResult","data":{"startup":updates::shortcut().exists(),"startupError":err}}));
                });
            }
            "startupResult" => {
                startup_busy = false;
                let _ = web.evaluate_script(&format!("window.systemEvent({})", v["data"]));
            }

            "ready" if smoke => {
                assert!(tray.is_ok());
                for name in ["tray", "restore", "finish"] {
                    smoke_proxy.send_event(json!({"op":name})).unwrap();
                }
            }
            "close" | "finish" if op == "close" || smoke => {
                if smoke {
                    assert!(!hidden);
                }
                if let Some(c) = child.as_mut() {
                    let _ = c.kill();
                    let _ = c.wait();
                }
                if let Ok(dir) = &runtime {
                    let _ = std::fs::remove_dir_all(dir.path());
                }
                *flow = ControlFlow::Exit;
                return;
            }
            "min" => win.set_minimized(true),
            "max" => win.set_maximized(!win.is_maximized()),
            "drag" => {
                let _ = win.drag_window();
            }
            "resize" => {
                let d = match v["dir"].as_str().unwrap_or("") {
                    "n" => North,
                    "s" => South,
                    "e" => East,
                    "w" => West,
                    "ne" => NorthEast,
                    "nw" => NorthWest,
                    "sw" => SouthWest,
                    _ => SouthEast,
                };
                let _ = win.drag_resize_window(d);
            }
            "tray" if tray.is_ok() => {
                hidden = true;
                win.set_visible(false);
                if smoke {
                    assert!(!win.is_visible());
                }
                let _ = web.set_visible(false);
                let _ = web.set_memory_usage_level(MemoryUsageLevel::Low);
            }
            "tray" => logs.push("Трей недоступен".into()),
            "restore" => {
                hidden = false;
                let _ = web.set_memory_usage_level(MemoryUsageLevel::Normal);
                let _ = web.set_visible(true);
                win.set_visible(true);
                win.set_minimized(false);
                win.set_focus();
                if smoke {
                    assert!(win.is_visible());
                }
                logs.append(&mut history);
            }
            "load" => {
                config = std::fs::read(&file)
                    .ok()
                    .and_then(|b| serde_json::from_slice(&b).ok())
                    .unwrap_or_default();
                close_to_tray = config["closeTray"] == true;
                recent = std::fs::read(&recent_path)
                    .ok()
                    .and_then(|b| serde_json::from_slice(&b).ok())
                    .unwrap_or_default();
                recent.truncate(3);
                let last = std::fs::metadata(&stamp)
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_secs());
                let data = json!({"last":last,"startup":updates::shortcut().exists(),"installed":version,"profiles":catalog.take(),"smoke":smoke});
                let _ = web.evaluate_script(&format!("window.systemEvent({data})"));
                if !smoke && std::env::args().any(|a| a == "--login") && config["loginTray"] == true {
                    let _ = smoke_proxy.send_event(json!({"op":"tray"}));
                }
                logs.push(match &runtime {
                    Ok(_) => warning
                        .take()
                        .unwrap_or_else(|| format!("Движок готов · Flowseal {version}")),
                    Err(e) => format!("Ошибка распаковки: {e}"),
                });
            }
            "save" => {
                close_to_tray = v["config"]["closeTray"] == true;
                if let Err(e) = save_settings(&file, &v["config"]) {
                    logs.push(e.to_string())
                }
            }
            "start" | "check" if !gui_busy => {
                let result = runtime
                    .as_ref()
                    .map_err(|e| io::Error::other(e.to_string()))
                    .and_then(|r| prepare(r, &v))
                    .and_then(|cmd| {
                        if op == "check" {
                            return Ok(None);
                        }
                        if let Some(old) = child.as_mut() {
                            if old.try_wait()?.is_none() {
                                old.kill()?;
                            }
                            old.wait()?;
                        }
                        child = None;
                        launch(cmd, tx.clone(), smoke_proxy.clone(), pending.clone()).map(Some)
                    });
                match result {
                    Ok(None) => logs.push("Проверка пройдена · аргументы и файлы доступны".into()),
                    Ok(Some(c)) => {
                        active = json!({"name":v["name"],"args":v["args"]});
                        active_changed = true;
                        if let Some(name) = v["name"].as_str() {
                            recent.retain(|n| n != name);
                            recent.insert(0, name.to_string());
                            recent.truncate(3);
                            let _ = save_settings(&recent_path, &json!(recent));
                        }
                        logs.push(format!("Запуск {}", v["name"].as_str().unwrap_or("winws2"),));
                        child = Some(c);
                        next = Instant::now();
                    }
                    Err(e) => logs.push(e.to_string()),
                }
            }
            "stop" => {
                if let Some(c) = child.as_mut() {
                    match c.kill() {
                        Ok(_) => {
                            let _ = c.wait();
                            child = None;
                            logs.push("Остановлено".into())
                        }
                        Err(e) => logs.push(e.to_string()),
                    }
                }
            }
            _ => (),
        }
        if op == "exited" || op == "output" || child.is_some() && Instant::now() >= next {
            pending.store(false, std::sync::atomic::Ordering::Relaxed);
            logs.extend(rx.try_iter().take(160));
            if let Some(c)=child.as_mut() && let Ok(Some(status))=c.try_wait(){logs.push(format!("winws2 завершён · {status}"));child=None;} next = Instant::now() + Duration::from_secs(30);
        }
        if child.is_none() {
            if !active.is_null() {
                active_changed = true;
            }
            active = Value::Null;
        }
        *flow = if child.is_some() {
            ControlFlow::WaitUntil(next)
        } else {
            ControlFlow::Wait
        };
        if child.is_some() != icon_running {
            icon_running = child.is_some();
            let pixels = status_icon(icon_running);



            if let Ok(tray) = &tray {
                let icon = tray_icon::Icon::from_rgba(pixels, 48, 48).unwrap();
                let _ = tray.set_icon(Some(icon));
                let label = if icon_running { "Запущен" } else { "Остановлен" };
                let _ = tray.set_tooltip(Some(format!("Zapret2-GUI · {label}")));
            }
        }
        if hidden {
            history.extend(logs);
            if history.len() > 80 {
                history.drain(..history.len() - 80);
            }
            return;
        }
        if !logs.is_empty() || op == "restore" {
            let mut msg = json!({"logs":logs,"config":config});
            if active_changed || op == "load" || op == "restore" {
                msg["active"] = active.clone();
                msg["recent"] = json!(recent);
                active_changed = false;
            }
            let _ = web.evaluate_script(&format!("window.receive({msg})"));
            if smoke && op == "load" {
                let _=web.evaluate_script("if(document.querySelector('.cm-content')) window.ipc.postMessage(JSON.stringify({op:'ready'}))");
            }
        }
    });
}

#[test]
fn arguments() {
    assert!(args("cmd.exe").is_err());
    assert!(args("").is_err());
    assert_eq!(
        args("--lua-init=@C:\\My Files\\a.lua\n\n--new")
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn embedded_catalog() {
    let dir = extract().unwrap();
    let items: Value = serde_json::from_str(include_str!("catalog.json")).unwrap();
    assert_eq!(items.as_array().unwrap().len(), 24);
    for item in items.as_array().unwrap() {
        println!("{}", item["name"]);
        prepare(&dir, item).unwrap();
    }
}
