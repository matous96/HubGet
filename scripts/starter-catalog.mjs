// Startovní katalog přibalený k instalátoru: nejoblíbenější, nejnovější a v aplikaci přímo
// uvedené aplikace místo všech 26 000. Celý katalog dělal ze 8 MB instalátoru skoro polovinu –
// HubGet si ho stáhne hned po prvním spuštění (src/services/catalog.ts → watchRemote).
//
//   node scripts/starter-catalog.mjs <celý katalog.json> <výstup.json>
//
// Spouští ho workflow Vydání. Výstup má `partial: true` – podle toho aplikace pozná, že aplikace,
// která v něm chybí, nemusí chybět v celém katalogu. Počty v `stats` zůstávají za celý katalog.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
/** Kolik nejoblíbenějších aplikací. */
export const TOP = 1000;
/** Kolik naposledy přidaných a naposledy aktualizovaných (záložky Nové a Aktualizované na Domů). */
export const FRESH = 100;

/** Id aplikací zapsaná přímo v aplikaci (příběhy, kolekce, sady pro nový počítač…). */
export function referencedIds(dir = join(root, "src", "data")) {
  const ids = new Set();
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
    for (const [, id] of readFileSync(join(dir, file), "utf8").matchAll(/"([a-z0-9][a-z0-9._+-]*)"/g)) ids.add(id);
  }
  return ids;
}

export function starterCatalog(catalog, referenced, { top = TOP, fresh = FRESH } = {}) {
  if (!catalog.stats) throw new Error("Katalog nemá počty (stats) – aplikace by ukazovala jen velikost startovního výběru");
  const best = (count, score) => [...catalog.packages].sort((a, b) => score(b) - score(a)).slice(0, count);
  const time = (date) => (date ? Date.parse(date) || 0 : 0);
  const chosen = new Set([
    ...best(top, (p) => p.popularity),
    ...best(fresh, (p) => time(p.addedAt)),
    ...best(fresh, (p) => time(p.releaseDate)),
    ...catalog.packages.filter((p) => referenced.has(p.id)),
  ]);
  // V pořadí celého katalogu (podle popularity)
  return { ...catalog, partial: true, packages: catalog.packages.filter((p) => chosen.has(p)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || resolve(input) === resolve(output)) {
    console.error("Použití: node scripts/starter-catalog.mjs <celý katalog.json> <výstup.json>");
    process.exit(2);
  }
  const catalog = JSON.parse(readFileSync(input, "utf8"));
  const starter = starterCatalog(catalog, referencedIds());
  const text = JSON.stringify(starter);
  writeFileSync(output, text);
  console.log(`startovní katalog: ${starter.packages.length} z ${catalog.packages.length} aplikací, ${(Buffer.byteLength(text) / 1024).toFixed(0)} kB`);
}
