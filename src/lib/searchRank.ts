/**
 * Řazení výsledků hledání v katalogu – stránka hledání, návrhy pod polem hledání
 * (components/layout/SearchSuggestions) i Porovnat řadí stejně.
 *
 * Nahoře má být aplikace, kterou člověk hledá, ne její doplňky: „firefox“ → Mozilla Firefox
 * (ne FirefoxDownloadsView), „vscode“ → Visual Studio Code. Na mezerách a tečkách nezáleží
 * („libre office“, „paint net“), stejně jako na velikosti písmen a diakritice.
 */
import type { SearchRecord } from "@/hooks/usePackages";
import type { CatalogEntry } from "@/types";
import { isRetired } from "./retired";
import { normalize } from "./utils";
import { isVerified } from "./verified";

/** Jak dobře aplikace dotazu odpovídá; od NAME výš jde o shodu v názvu. */
const EXACT = 6;
const WORDS = 5;
const WORD_START = 4;
const NAME = 3;
const ID_OR_PUBLISHER = 2;
const TEXT = 1;
/** Shoda podle účelu („stříhání videa“ – lib/searchIntents), pod všemi přímými shodami. */
export const PURPOSE = 0.5;

/** Oblíbenost (0–100) spolu s přesností shody: celé slovo je víc než jeho začátek, kus slova míň. */
const NAME_BONUS: Record<number, number> = { [WORDS]: 15, [WORD_START]: 0, [NAME]: -25 };

/** Id balíčku („vscode“) platí za přesný název jen u rozšířené aplikace – jinak by si málo známý balíček zabral běžné slovo. */
const KNOWN = 50;

/** „+“ a „#“ rozlišují názvy (C++, C#, Notepad++). */
const SEPARATORS = /[^\p{L}\p{N}+#]+/gu;

/** Slova normalizovaného textu oddělená mezerou, s mezerou i na krajích („ visual studio code “). */
export const toWords = (normalized: string) => ` ${normalized.replace(SEPARATORS, " ").trim()} `;
const joined = (words: string) => words.replaceAll(" ", "");

/** Podoby názvu pro hledání – počítají se jednou pro katalog (catalogSearchIndex). */
export interface NameForms {
  /** Slova názvu (toWords). */
  words: string;
  /** Název bez mezer a interpunkce („libreoffice“). */
  compact: string;
  /** Id balíčků Chocolatey a Scoopu bez interpunkce („ firefox vscode “). */
  ids: string;
}

export function nameForms(entry: CatalogEntry): NameForms {
  const words = toWords(normalize(entry.name));
  const ids = entry.sources.filter((s) => s.source === "chocolatey" || s.source === "scoop").map((s) => joined(toWords(normalize(s.packageId.split("/").pop()!))));
  return {
    words,
    compact: joined(words),
    ids: ` ${ids.join(" ")} `,
  };
}

/** Dotaz připravený k porovnání se všemi aplikacemi. */
export interface PreparedQuery {
  text: string;
  words: string;
  compact: string;
  /** Dotaz od začátku slova s mezerami kdekoli („visualstudiocode“ → Microsoft Visual Studio Code); uprostřed slova
   *  by se trefil náhodou („radmin“ v „Server Administration“). */
  spaced: RegExp;
  /** Začátky slov v libovolném pořadí („adobe reader“ → Adobe Acrobat Reader); jen u víc slov. */
  parts: string[];
}

export function prepareQuery(query: string): PreparedQuery {
  const text = normalize(query.trim());
  const words = toWords(text);
  const parts = words.trim().split(" ");
  const compact = joined(words);
  const spaced = new RegExp(` ${[...compact].map((c) => (c === "+" ? "\\+" : c)).join(" ?")}`, "u");
  return { text, words: words.trim() && words, compact, spaced, parts: parts.length > 1 ? parts.map((p) => ` ${p}`) : [] };
}

/** Relevance aplikace pro dotaz, 0 = neodpovídá. */
export function score(record: SearchRecord, q: PreparedQuery): number {
  if (!q.text) return 0;
  const { words, compact, ids } = record.forms;
  if (record.name === q.text) return EXACT;
  if (q.compact) {
    // Název lišící se jen znaménkem je jiný program („notepad“ není „Notepad--“), pokud není známý
    const known = record.entry.popularity >= KNOWN;
    if (known && (compact === q.compact || ids.includes(` ${q.compact} `))) return EXACT;
    if (words.includes(q.words)) return WORDS;
    if (words.includes(q.words.trimEnd()) || compact.startsWith(q.compact)) return WORD_START;
  }
  if (record.name.includes(q.text) || (q.compact && q.spaced.test(words))) return NAME;
  if (q.parts.length > 0 && q.parts.every((p) => words.includes(p))) return NAME;
  if (record.idPublisher.includes(q.text)) return ID_OR_PUBLISHER;
  return record.extra.includes(q.text) ? TEXT : 0;
}

/** Jen shody v názvu aplikace (návrhy při psaní, Porovnat). */
export const matchesName = (s: number) => s >= NAME;

export interface Match {
  p: CatalogEntry;
  s: number;
  verified: boolean;
  retired: boolean;
}

export const toMatch = (entry: CatalogEntry, s: number): Match => ({ p: entry, s, verified: isVerified(entry), retired: isRetired(entry) });

/**
 * Pořadí výsledků: shody v názvu, v nich hledaná aplikace první, pak ověřené (fajka) a podle
 * oblíbenosti. Shody jen v id, vydavateli a popisu zůstanou pod nimi (i tam ověřené první) –
 * jinak by třeba „obs“ ukázalo GitLab Runner nad Obsidianem. Zastaralé balíčky ve své skupině poslední.
 */
export function byRelevance(a: Match, b: Match): number {
  const inName = Number(matchesName(b.s)) - Number(matchesName(a.s));
  if (inName) return inName;
  const order = Number(a.retired) - Number(b.retired) || Number(b.s === EXACT) - Number(a.s === EXACT) || Number(b.verified) - Number(a.verified);
  if (order) return order;
  if (!matchesName(a.s)) return b.s - a.s || b.p.popularity - a.p.popularity;
  return (NAME_BONUS[b.s] ?? 0) + b.p.popularity - (NAME_BONUS[a.s] ?? 0) - a.p.popularity;
}
