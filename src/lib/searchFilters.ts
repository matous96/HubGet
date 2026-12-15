/**
 * Filtry výsledků hledání (jako v Microsoft Storu a Google Play): kategorie, licence
 * (zdarma / open source), hodnocení komunity a jen ověření vydavatelé. Stav je v adrese
 * (?cat=…&lic=…&rating=…&verified=1), takže se drží při návratu zpět.
 */
import { licenseKind } from "@/lib/alternatives";
import { isVerified } from "@/lib/verified";
import type { RatingSummary } from "@/services/reviews";
import type { CatalogEntry } from "@/types";

export const LICENSE_FILTERS = ["all", "free", "open"] as const;
export type LicenseFilter = (typeof LICENSE_FILTERS)[number];
export const RATING_FILTERS = ["all", "4", "4.5"] as const;
export type RatingFilter = (typeof RATING_FILTERS)[number];

export interface SearchFilters {
  /** Id kategorie nebo "all". */
  category: string;
  license: LicenseFilter;
  rating: RatingFilter;
  verified: boolean;
}

export const NO_FILTERS: SearchFilters = { category: "all", license: "all", rating: "all", verified: false };

/** Kolik filtrů platí (číslo na tlačítku Filtry). */
export const filterCount = (f: SearchFilters) => [f.category !== "all", f.license !== "all", f.rating !== "all", f.verified].filter(Boolean).length;

export const filtersActive = (f: SearchFilters) => filterCount(f) > 0;

/** Odpovídá aplikace filtrům? Hodnocení jen podle souhrnů komunity (bez hodnocení = neprojde). */
export function matchesFilters(entry: CatalogEntry, f: SearchFilters, ratings: ReadonlyMap<string, RatingSummary>): boolean {
  if (f.category !== "all" && !entry.categories.includes(f.category as CatalogEntry["categories"][number])) return false;
  if (f.license !== "all") {
    const kind = licenseKind(entry.license);
    if (f.license === "open" ? kind !== "licenseOpen" : kind !== "licenseOpen" && kind !== "licenseFree") return false;
  }
  if (f.rating !== "all") {
    const summary = ratings.get(entry.id);
    if (!summary?.count || summary.average < Number(f.rating)) return false;
  }
  return !f.verified || isVerified(entry);
}
