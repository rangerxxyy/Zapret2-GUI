import { Resvg } from "@resvg/resvg-js";
import fs from "node:fs";
let sizes = [16, 24, 32, 48, 64, 128, 256],
  header = Buffer.alloc(6 + 16 * sizes.length),
  offset = header.length,
  images = [];
header[2] = 1;
header[4] = sizes.length;
sizes.forEach((value, i) => {
  let pic = new Resvg(fs.readFileSync("icon.svg"), {
    fitTo: { mode: "width", value },
  }).render();
  if (value === 48) fs.writeFileSync("icon.rgba", pic.pixels);
  let png = pic.asPng(),
    j = 6 + i * 16;
  header[j] = header[j + 1] = value;
  header[j + 4] = 1;
  header[j + 6] = 32;
  header.writeUInt32LE(png.length, j + 8);
  header.writeUInt32LE(offset, j + 12);
  offset += png.length;
  images.push(png);
});
fs.writeFileSync("icon.ico", Buffer.concat([header, ...images]));
