/**
 * Řazení výsledků hledání v katalogu – stránka hledání i návrhy pod polem hledání
 * (components/layout/SearchSuggestions) řadí stejně.
 */
import type { SearchRecord } from "@/hooks/usePackages";
import type { CatalogEntry } from "@/types";

/**
 * Relevance výsledku: shoda na začátku názvu > v názvu > v id/vydavateli > ve štítcích
 * a popisu. 0 = neodpovídá. Texty jsou předem normalizované (catalogSearchIndex).
 */
export function score(record: SearchRecord, q: string): number {
  if (record.name.startsWith(q)) return 4;
  if (record.name.includes(q)) return 3;
  if (record.idPublisher.includes(q)) return 2;
  if (record.extra.includes(q)) return 1;
  return 0;
}

export interface Match {
  p: CatalogEntry;
  s: number;
  verified: boolean;
}

/**
 * Pořadí výsledků: nejdřív shody v názvu, v nich ověřené aplikace (fajka) nahoře,
 * pak relevance a popularita. Shody jen v popisu zůstanou pod nimi (i tam ověřené
 * první) – jinak by třeba „obs“ ukázalo GitLab Runner nad Obsidianem.
 */
export function byRelevance(a: Match, b: Match): number {
  const inName = (m: Match) => (m.s >= 3 ? 1 : 0);
  return inName(b) - inName(a) || Number(b.verified) - Number(a.verified) || b.s - a.s || b.p.popularity - a.p.popularity;
}
