/**
 * Vývojář aplikace (stránka /publisher/:name, police „Další aplikace od…“ v detailu – jako
 * stránka vývojáře v App Storu, Google Play a Microsoft Storu). Vydavatelé jsou v katalogu
 * zapsaní různě („Mozilla“, „Mozilla Foundation“, „Microsoft Corporation“) – klíč je sjednotí.
 */
import { publisherKey as legalKey } from "@/lib/verified";
import type { CatalogEntry } from "@/types";

/** Obecná slova na konci názvu, která vydavatele nerozlišují („Blender Foundation“ = „Blender“). */
const GENERIC = new Set(["foundation", "software", "technologies", "team", "project"]);

/**
 * Klíč vydavatele: verified.publisherKey (malá písmena, bez diakritiky a právních forem) bez
 * interpunkce a obecných slov na konci a „the“ na začátku („The GIMP Team“ → „gimp“).
 */
export function publisherKey(name: string | null | undefined): string {
  const words = legalKey(name ?? "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  while (words.length > 1 && GENERIC.has(words[words.length - 1])) words.pop();
  if (words.length > 1 && words[0] === "the") words.shift();
  return words.join(" ");
}

const indexes = new WeakMap<readonly CatalogEntry[], Map<string, CatalogEntry[]>>();

/** Klíč vydavatele → jeho aplikace od nejoblíbenější (jednou pro katalog). */
function publisherIndex(all: readonly CatalogEntry[]): Map<string, CatalogEntry[]> {
  let index = indexes.get(all);
  if (!index) {
    index = new Map();
    for (const p of all) {
      const key = publisherKey(p.publisher);
      if (!key) continue;
      const list = index.get(key);
      if (list) list.push(p);
      else index.set(key, [p]);
    }
    for (const list of index.values()) list.sort((a, b) => b.popularity - a.popularity);
    indexes.set(all, index);
  }
  return index;
}

/** Aplikace vydavatele z katalogu, od nejoblíbenější (bez `except`). */
export function appsByPublisher(all: readonly CatalogEntry[], publisher: string, except?: string): CatalogEntry[] {
  const key = publisherKey(publisher);
  if (!key) return [];
  return (publisherIndex(all).get(key) ?? []).filter((p) => p.id !== except);
}

/** Odkaz na stránku vývojáře. */
export const publisherUrl = (publisher: string) => `/publisher/${encodeURIComponent(publisher)}`;
