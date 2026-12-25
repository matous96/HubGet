/**
 * Lišta filtrů výsledků hledání (lib/searchFilters): kategorie, licence, hodnocení (jen když
 * HubGet hodnocení komunity má) a „Jen ověření“. Stav je v adrese stránky.
 */
import { BadgeCheck, SlidersHorizontal, X } from "lucide-react";
import { useCallback, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { ratingsEnabled } from "@/components/package/RatingsSection";
import { useVisibleCategories } from "@/hooks/useCategories";
import { LICENSE_FILTERS, NO_FILTERS, RATING_FILTERS, filtersActive, type SearchFilters as Filters } from "@/lib/searchFilters";
import { cn } from "@/lib/utils";

const pill = "h-8 cursor-pointer rounded-full border border-line bg-surface-2 px-3 text-sm outline-none focus:border-accent/50";

/** Filtry z adresy (?cat, ?lic, ?rating, ?verified) a jejich změna. */
export function useSearchFilters(): [Filters, (next: Partial<Filters>) => void] {
  const [params, setParams] = useSearchParams();
  const categories = useVisibleCategories();
  const filters = useMemo<Filters>(() => {
    const lic = params.get("lic");
    const rating = params.get("rating");
    const cat = params.get("cat");
    return {
      // Neznámá (nebo skrytá) kategorie z adresy by vyfiltrovala vše, zatímco výběr ukazuje „Všechny“
      category: cat && categories.some((c) => c.id === cat) ? cat : "all",
      license: (LICENSE_FILTERS as readonly string[]).includes(lic ?? "") ? (lic as Filters["license"]) : "all",
      rating: ratingsEnabled && (RATING_FILTERS as readonly string[]).includes(rating ?? "") ? (rating as Filters["rating"]) : "all",
      verified: params.get("verified") === "1",
    };
  }, [params, categories]);
  const set = useCallback(
    (next: Partial<Filters>) =>
      setParams(
        (current) => {
          const updated = new URLSearchParams(current);
          const put = (key: string, value: string, empty: string) => (value === empty ? updated.delete(key) : updated.set(key, value));
          if (next.category !== undefined) put("cat", next.category, "all");
          if (next.license !== undefined) put("lic", next.license, "all");
          if (next.rating !== undefined) put("rating", next.rating, "all");
          if (next.verified !== undefined) put("verified", next.verified ? "1" : "", "");
          return updated;
        },
        { replace: true },
      ),
    [setParams],
  );
  return [filters, set];
}

/** Tlačítko „Filtry“ v záhlaví výsledků s počtem platných – lišta se ukáže až po kliknutí (nebo když nějaký platí). */
export function FiltersButton({ open, count, onClick }: { open: boolean; count: number; onClick: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 cursor-pointer items-center gap-2 rounded-full border px-4 text-sm font-medium transition-colors",
        count ? "border-accent/50 bg-accent/12 text-accent" : "border-line bg-surface hover:bg-surface-2",
      )}
    >
      <SlidersHorizontal className="size-4" />
      {t("searchFilters.button")}
      {count > 0 && <span className="rounded-full bg-accent px-1.5 text-[11px] leading-5 font-semibold text-accent-fg tabular-nums">{count}</span>}
    </button>
  );
}

export function SearchFilters({ filters, onChange, children }: { filters: Filters; onChange: (next: Partial<Filters>) => void; children?: ReactNode }) {
  const { t } = useTranslation();
  const categories = useVisibleCategories();
  return (
    <div role="group" aria-label={t("searchFilters.label")} className="mb-5 flex flex-wrap items-center gap-2">
      <select value={filters.category} onChange={(e) => onChange({ category: e.target.value })} aria-label={t("searchFilters.category")} className={pill}>
        <option value="all">{t("searchFilters.allCategories")}</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {t(`categories.${c.id}`)}
          </option>
        ))}
      </select>
      <select
        value={filters.license}
        onChange={(e) => onChange({ license: e.target.value as Filters["license"] })}
        aria-label={t("searchFilters.license")}
        className={pill}
      >
        {LICENSE_FILTERS.map((v) => (
          <option key={v} value={v}>
            {t(`searchFilters.lic.${v}`)}
          </option>
        ))}
      </select>
      {ratingsEnabled && (
        <select
          value={filters.rating}
          onChange={(e) => onChange({ rating: e.target.value as Filters["rating"] })}
          aria-label={t("searchFilters.rating")}
          className={pill}
        >
          {RATING_FILTERS.map((v) => (
            <option key={v} value={v}>
              {v === "all" ? t("searchFilters.anyRating") : t("searchFilters.minRating", { value: v.replace(".", t("searchFilters.decimal")) })}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        aria-pressed={filters.verified}
        onClick={() => onChange({ verified: !filters.verified })}
        className={cn(pill, "inline-flex items-center gap-1.5", filters.verified && "border-accent/50 bg-accent/12 text-accent")}
      >
        <BadgeCheck className="size-4" />
        {t("searchFilters.verified")}
      </button>
      {children}
      {filtersActive(filters) && (
        <button type="button" onClick={() => onChange(NO_FILTERS)} className="inline-flex h-8 items-center gap-1 rounded-full px-2 text-sm font-semibold text-accent hover:underline">
          <X className="size-4" />
          {t("searchFilters.clear")}
        </button>
      )}
    </div>
  );
}
