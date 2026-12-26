/**
 * Návrhy pod polem hledání (jako v Google Play, App Storu a Microsoft Storu):
 *  - prázdné pole: nedávná hledání (store/searchHistory – jen v tomto počítači, jdou smazat)
 *    a právě oblíbené aplikace (lib/trending),
 *  - při psaní: odpovídající nedávná hledání a aplikace z katalogu podle názvu – kliknutím
 *    rovnou detail aplikace.
 * Výběr šipkami, Enter, Escape a Shift+Delete (smazání nedávného hledání) obsluhuje TopBar.
 */
import { History, TrendingUp, X } from "lucide-react";
import { useDeferredValue, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PackageIcon } from "@/components/package/PackageIcon";
import { VerifiedBadge } from "@/components/package/VerifiedBadge";
import { catalogSearchIndex, nameKey, useCatalog, useModeFilter } from "@/hooks/usePackages";
import { byRelevance, matchesName, prepareQuery, score, toMatch, type Match } from "@/lib/searchRank";
import { trendingScore } from "@/lib/trending";
import { cn, normalize } from "@/lib/utils";
import { isVerified } from "@/lib/verified";
import { useSearchHistory } from "@/store/searchHistory";
import type { CatalogEntry } from "@/types";

export type Suggestion = { kind: "recent"; query: string } | { kind: "app"; entry: CatalogEntry };

/** Kolik aplikací nabídnout. */
const APPS_LIMIT = 5;
/** Kolik nedávných hledání ukázat při psaní (prázdné pole ukáže všechna). */
const RECENT_WHILE_TYPING = 3;

/** Nejlepší shody v názvu aplikace (stejné pořadí jako stránka hledání). */
export function appSuggestions(records: ReturnType<typeof catalogSearchIndex>, q: string): CatalogEntry[] {
  const query = prepareQuery(q);
  const matches: Match[] = [];
  for (const record of records) {
    const s = score(record, query);
    if (matchesName(s)) matches.push(toMatch(record.entry, s));
  }
  return matches.sort(byRelevance).map((m) => m.p);
}

/** Každý název jen jednou (katalog má občas dvě položky „OBS Studio“) – první = nejrelevantnější. */
export function uniqueByName(entries: readonly CatalogEntry[]): CatalogEntry[] {
  const seen = new Set<string>();
  return entries.filter((e) => {
    const key = nameKey(e.name);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Vydavatel k zobrazení – ne adresa (některé manifesty mají místo jména odkaz). */
const shownPublisher = (publisher: string) => (/^https?:\/\//i.test(publisher) ? "" : publisher);

/** Nedávná hledání, která obsahují psaný text (bez přesné shody – ta už v poli je). */
export function matchingRecent(recent: readonly string[], q: string): string[] {
  if (!q) return [...recent];
  return recent.filter((r) => normalize(r) !== q && normalize(r).includes(q)).slice(0, RECENT_WHILE_TYPING);
}

/** Návrhy pro aktuální text pole (výpočet jen při otevřeném seznamu). */
export function useSearchSuggestions(value: string, open: boolean) {
  const { i18n } = useTranslation();
  const recent = useSearchHistory((s) => s.recent);
  const { data: catalog } = useCatalog();
  const modeFilter = useModeFilter();
  // Shody v 26 000 názvech s nižší prioritou – psaní nečeká
  const q = useDeferredValue(normalize(value.trim()));

  const apps = useMemo(() => {
    if (!open || !catalog) return [];
    if (!q) {
      const now = Date.now();
      const ranked = modeFilter(catalog.catalog.packages)
        .map((entry) => ({ entry, rank: trendingScore(entry, now) }))
        .sort((a, b) => b.rank - a.rank)
        .slice(0, APPS_LIMIT * 2)
        .map((x) => x.entry);
      return uniqueByName(ranked).slice(0, APPS_LIMIT);
    }
    return uniqueByName(modeFilter(appSuggestions(catalogSearchIndex(catalog), q))).slice(0, APPS_LIMIT);
    // Jazyk: hledá se i v popisech v jazyce aplikace (catalogSearchIndex)
  }, [open, catalog, q, modeFilter, i18n.language]);

  const options = useMemo<Suggestion[]>(
    () => [...matchingRecent(recent, q).map((query) => ({ kind: "recent" as const, query })), ...apps.map((entry) => ({ kind: "app" as const, entry }))],
    [recent, q, apps],
  );
  return { options, trending: !q };
}

interface Props {
  id: string;
  options: Suggestion[];
  /** Aplikace jsou oblíbené (prázdné pole), ne shody s textem. */
  trending: boolean;
  active: number;
  onChoose: (option: Suggestion) => void;
  onRemove: (query: string) => void;
  onClear: () => void;
}

export function SearchSuggestions({ id, options, trending, active, onChoose, onRemove, onClear }: Props) {
  const { t } = useTranslation();
  const recentCount = options.filter((o) => o.kind === "recent").length;
  const option = (o: Suggestion, i: number) => {
    const selected = i === active;
    const row = cn(
      "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm",
      selected ? "bg-accent/12 text-fg ring-1 ring-accent/40 ring-inset" : "hover:bg-surface-2",
    );
    if (o.kind === "recent") {
      return (
        <div key={`r:${o.query}`} id={`${id}-${i}`} role="option" aria-selected={selected} className={row} onClick={() => onChoose(o)}>
          <History className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{o.query}</span>
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("searchSuggest.remove", { query: o.query })}
            title={t("searchSuggest.remove", { query: o.query })}
            className="-mr-1 grid size-6 shrink-0 place-items-center rounded-full text-muted hover:bg-surface-3 hover:text-fg"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(o.query);
            }}
          >
            <X className="size-3.5" />
          </button>
        </div>
      );
    }
    const { entry } = o;
    return (
      <div key={`a:${entry.id}`} id={`${id}-${i}`} role="option" aria-selected={selected} className={row} onClick={() => onChoose(o)}>
        <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={28} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1 font-medium">
            <span className="truncate">{entry.name}</span>
            {isVerified(entry) && <VerifiedBadge size={13} className="shrink-0" />}
          </span>
          <span className={cn("block truncate text-xs", selected ? "text-fg/80" : "text-muted")}>{shownPublisher(entry.publisher)}</span>
        </span>
      </div>
    );
  };

  return (
    <div
      id={id}
      role="listbox"
      aria-label={t("searchSuggest.label")}
      // Kliknutí do seznamu nesmí vzít fokus poli (zavřelo by seznam dřív, než se kliknutí provede)
      onMouseDown={(e) => e.preventDefault()}
      className="absolute top-full right-0 left-0 z-40 mt-2 max-h-[min(70vh,32rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-1.5 shadow-lg"
    >
      {recentCount > 0 && (
        <div role="group" aria-labelledby={`${id}-recent`}>
          <div className="flex items-center justify-between px-3 pt-1.5 pb-1">
            <span id={`${id}-recent`} className="text-xs font-medium text-muted">
              {t("searchSuggest.recent")}
            </span>
            {trending && (
              <button type="button" tabIndex={-1} onClick={onClear} className="text-xs font-semibold text-accent hover:underline">
                {t("searchSuggest.clear")}
              </button>
            )}
          </div>
          {options.slice(0, recentCount).map(option)}
        </div>
      )}
      {options.length > recentCount && (
        <div role="group" aria-labelledby={`${id}-apps`} className={cn(recentCount > 0 && "mt-1 border-t border-line pt-1")}>
          <span id={`${id}-apps`} className="flex items-center gap-1.5 px-3 pt-1.5 pb-1 text-xs font-medium text-muted">
            {trending && <TrendingUp className="size-3" aria-hidden />}
            {t(trending ? "searchSuggest.trending" : "searchSuggest.apps")}
          </span>
          {options.slice(recentCount).map((o, i) => option(o, recentCount + i))}
        </div>
      )}
    </div>
  );
}
