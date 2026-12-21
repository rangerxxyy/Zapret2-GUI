import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const appVersion = readFileSync("Cargo.toml", "utf8").match(
  /^version\s*=\s*"([^"]+)"/m,
)[1];
const bundle = async (entry) =>
  (
    await build({
      define: { __APP_VERSION__: JSON.stringify(appVersion) },
      entryPoints: [entry],
      bundle: true,
      minify: true,
      write: false,
      loader: { ".woff2": "dataurl", ".svg": "dataurl" },
    })
  ).outputFiles[0].text;
writeFileSync(
  "panel.html",
  '<!doctype html><html lang="ru" class="dark"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; img-src data:; font-src data:"><style>' +
    (await bundle("src/glass.css")) +
    '</style><div id="root"></div><script>' +
    (await bundle("src/app.tsx")) +
    "</script></html>",
);
