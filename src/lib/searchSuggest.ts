/**
 * „Měli jste na mysli…“ (jako Google Play a App Store): dotaz s překlepem („fierfox“), který
 * v názvech aplikací nic nenašel, se opraví na nejbližší slova z názvů v katalogu
 * (Damerau–Levenshtein: záměna, vynechání, přidání a prohození dvou písmen). Krátká slova se
 * neopravují (příliš mnoho shod), u stejné vzdálenosti vyhraje slovo z oblíbenější aplikace.
 * Návrh se nabídne jen tehdy, když opravený dotaz v názvech opravdu něco najde.
 */
import { toWords } from "@/lib/searchRank";
import { normalize } from "@/lib/utils";

interface Named {
  /** Normalizovaný název (catalogSearchIndex). */
  name: string;
  entry: { popularity: number };
}

const SPLIT = /[^\p{L}\p{N}+#]+/u;
const vocabularies = new WeakMap<readonly Named[], Map<string, number>>();

/** Slova z názvů aplikací → nejvyšší popularita aplikace, ve které se vyskytují (jednou pro katalog). */
function vocabulary(records: readonly Named[]): Map<string, number> {
  let vocab = vocabularies.get(records);
  if (!vocab) {
    vocab = new Map();
    for (const r of records) {
      for (const word of r.name.split(SPLIT)) {
        if (word.length < 2) continue;
        if ((vocab.get(word) ?? -1) < r.entry.popularity) vocab.set(word, r.entry.popularity);
      }
    }
    vocabularies.set(records, vocab);
  }
  return vocab;
}

/** Kolik překlepů se ve slově toleruje (krátká slova žádný). */
export const tolerance = (length: number) => (length < 4 ? 0 : length < 7 ? 1 : 2);

/** Vzdálenost dvou slov (optimal string alignment); nad `max` vrátí max + 1. */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prev2[j - 2] + 1);
      row.push(d);
      best = Math.min(best, d);
    }
    // Celý řádek je nad limitem – dál už jen hůř
    if (best > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** Opravený dotaz, nebo null (není co opravit nebo opravený dotaz nic nenajde). */
export function suggestQuery(query: string, records: readonly Named[]): string | null {
  const words = normalize(query).split(SPLIT).filter(Boolean);
  if (!words.length) return null;
  const vocab = vocabulary(records);
  let changed = false;
  const fixed = words.map((word) => {
    if (vocab.has(word)) return word;
    const max = tolerance(word.length);
    if (!max) return word;
    let best: string | null = null;
    let bestDistance = max + 1;
    let bestPopularity = -1;
    for (const [candidate, popularity] of vocab) {
      if (Math.abs(candidate.length - word.length) > max) continue;
      const d = editDistance(word, candidate, Math.min(max, bestDistance));
      if (d < bestDistance || (d === bestDistance && d <= max && popularity > bestPopularity)) {
        best = candidate;
        bestDistance = d;
        bestPopularity = popularity;
      }
    }
    if (!best || bestDistance > max) return word;
    changed = true;
    return best;
  });
  if (!changed) return null;
  const suggestion = fixed.join(" ");
  // Jako hledání: na mezerách nezáleží („libre office“ → LibreOffice) a mezi slovy může být jiné („vlc player“ → VLC media player)
  const compact = fixed.join("");
  const found = (name: string) => name.replaceAll(" ", "").includes(compact) || fixed.every((word) => name.includes(` ${word}`));
  return records.some((r) => found(toWords(r.name))) ? suggestion : null;
}
