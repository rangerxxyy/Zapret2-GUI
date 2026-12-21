import fs from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
if (
  createHash("sha256").update(fs.readFileSync("flow.zip")).digest("hex") !==
  "d684dd566ff286a4c4fc5615e06455058859f01e98142e2853468a9509ac3d70"
)
  throw Error("Incorrect Flowseal archive");
fs.mkdirSync("engine", { recursive: true });
execFileSync("tar", [
  "-xf",
  "flow.zip",
  "-C",
  "engine",
  "--strip-components",
  "1",
]);
const read = (p) => fs.readFileSync("engine/" + p, "utf8");
const svc = read("service.bat");
let vars = {
  BIN: "",
  LUA: "../lua/",
  LISTS: "../lists/",
  GameFilterTCP: "12",
  GameFilterUDP: "12",
  YoutubeWSActions: svc.match(/:youtube_ws_mode ws-disorder "([^"]+)"/)[1],
};
for (let k of ["YoutubeWSOptions", "YoutubeWSProfile"])
  vars[k] = svc
    .split('set "' + k + "=--")[1]
    .split(/\r?\n/)[0]
    .slice(0, -1)
    .replace(/^/, "--")
    .replaceAll("\\", "/");
const profiles = fs
  .readdirSync("engine")
  .filter((f) => /^general.*\.bat$/i.test(f))
  .sort((a, b) =>
    a === "general.bat"
      ? -1
      : b === "general.bat"
        ? 1
        : a.localeCompare(b, "en", { numeric: true }),
  )
  .map((f) => {
    let raw = read(f).split('winws2.exe"')[1].replaceAll("^", " ");
    for (let i = 0; i < 2; i++)
      raw = raw.replace(/%(\w+)%/g, (_, k) => vars[k] ?? "%" + k + "%");
    let args = raw
      .trim()
      .split(/\s+(?=--)/)
      .map((s) => s.replaceAll('"', ""))
      .join("\n");
    if (/[%^]/.test(args) || !args.startsWith("--")) throw Error(f);
    args = args
      .replaceAll("../lua/", "..\\lua\\")
      .replaceAll("../lists/", "..\\lists\\");
    return { name: f === "general.bat" ? "General" : f.slice(9, -5), args };
  });
if (profiles.length !== 24) throw Error("count");
fs.writeFileSync("src/catalog.json", JSON.stringify(profiles));
for (let n of ["list-general", "list-exclude", "ipset-exclude"])
  fs.writeFileSync(
    "engine/lists/" + n + "-user.txt",
    n === "ipset-exclude" ? "203.0.113.113/32\n" : "domain.example.abc\n",
  );
let files = ["bin", "lua", "lists"].flatMap((d) =>
  fs.readdirSync("engine/" + d).map((f) => d + "/" + f),
);
fs.writeFileSync(
  "payload.rs",
  "&[" +
    files
      .map((f) => '("' + f + '",include_bytes!("engine/' + f + '") as &[u8])')
      .join(",") +
    "]",
);
console.log(profiles.map((p) => p.name));
