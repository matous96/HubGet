// Všechny ikony aplikace (src-tauri/icons) z předloh v assets/:
//   unibox-logo.svg   – logo (24 px a víc)
//   unibox-mark.svg   – logo s hranami na mřížce 16 × 16 (16 px a nejmenší dlaždice)
//   unibox-test.svg   – ikona okna testovací verze
//   tray-icon*.svg    – jednobarevné ikony u hodin
// icon.ico se skládá ručně z PNG záznamů, protože `tauri icon` umí jen jednu předlohu.
//   node scripts/build-icons.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const icons = join(root, "src-tauri", "icons");
const work = mkdtempSync(join(tmpdir(), "unibox-icons-"));
const tauriIcon = (...args) =>
  execFileSync(process.execPath, [join(root, "node_modules", "@tauri-apps", "cli", "tauri.js"), "icon", ...args], { cwd: root, stdio: "pipe" });

const SOURCES = { logo: "assets/unibox-logo.svg", mark: "assets/unibox-mark.svg" };
/** Záznamy v icon.ico: velikost → předloha. */
const ICO = [
  [16, "mark"],
  [24, "logo"],
  [32, "logo"],
  [48, "logo"],
  [64, "logo"],
  [256, "logo"],
];
/** Ikony mimo sadu `tauri icon`: soubor → předloha a velikost (zmenšují je až tray.rs a window_icon.rs). */
const EXTRA = {
  "tray.png": ["assets/tray-icon.svg", 64],
  "tray-dark.png": ["assets/tray-icon-dark.svg", 64],
  "tray-test.png": ["assets/tray-icon-test.svg", 64],
  "tray-test-dark.png": ["assets/tray-icon-test-dark.svg", 64],
  "window-test.png": ["assets/unibox-test.svg", 256],
};

try {
  for (const [name, source] of Object.entries(SOURCES)) {
    // Úplná sada PNG (Windows Store / MSIX, icon.png…) a velikosti pro ICO
    tauriIcon(source, "-o", join(work, name));
    const sizes = ICO.filter(([, from]) => from === name).flatMap(([size]) => ["-p", String(size)]);
    if (sizes.length) {
      mkdirSync(join(work, `${name}-ico`));
      tauriIcon(source, "-o", join(work, `${name}-ico`), ...sizes);
    }
  }

  for (const [file, [source, size]] of Object.entries(EXTRA)) {
    const out = join(work, file.replace(".png", ""));
    mkdirSync(out);
    tauriIcon(source, "-o", out, "-p", String(size));
    copyFileSync(join(out, `${size}x${size}.png`), join(icons, file));
  }

  // Soubory, které repozitář má a `tauri icon` je vytváří
  const existing = readdirSync(icons).filter((file) => file.endsWith(".png") && existsSync(join(work, "logo", file)));
  for (const file of existing) copyFileSync(join(work, file === "Square30x30Logo.png" ? "mark" : "logo", file), join(icons, file));

  const frames = ICO.map(([size, from]) => ({ size, data: readFileSync(join(work, `${from}-ico`, `${size}x${size}.png`)) }));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // rezervováno
  header.writeUInt16LE(1, 2); // typ: ikona
  header.writeUInt16LE(frames.length, 4);
  let offset = 6 + frames.length * 16;
  const entries = frames.map(({ size, data }) => {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt16LE(1, 4); // roviny
    entry.writeUInt16LE(32, 6); // bitů na pixel
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    offset += data.length;
    return entry;
  });
  writeFileSync(join(icons, "icon.ico"), Buffer.concat([header, ...entries, ...frames.map((frame) => frame.data)]));
  console.log("icon.ico:", ICO.map(([size, from]) => `${size} (${from})`).join(", "));
  console.log("PNG:", existing.length + Object.keys(EXTRA).length, "souborů");
} finally {
  rmSync(work, { recursive: true, force: true });
}
