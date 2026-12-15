import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { AlertTriangle, FileQuestion } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trans } from "react-i18next";
import { Link, useSearchParams } from "react-router";
import { queryKeys } from "@/app/queryClient";
import { DevSourceOverview } from "@/components/home/DevSourceOverview";
import { ArchFilter, ArchHiddenNote } from "@/components/package/ArchFilter";
import { PackageCollection } from "@/components/package/PackageCollection";
import { useRatingSummaries } from "@/components/package/RatingsSection";
import { CommandResults } from "@/components/search/CommandResults";
import { FiltersButton, SearchFilters, useSearchFilters } from "@/components/search/SearchFilters";
import { CollectionToolbar } from "@/components/ui/CollectionToolbar";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/States";
import { useDebounce } from "@/hooks/useDebounce";
import {
  catalogByNameKey,
  catalogSearchIndex,
  mergeRepoResults,
  nameKey,
  sourceKey,
  useArchFilter,
  useCatalog,
  useSourceIndex,
} from "@/hooks/usePackages";
import { ARCH_LABEL } from "@/lib/arch";
import { countForExtension, extensionQuery } from "@/lib/openWith";
import { normalize } from "@/lib/utils";
import { isVerified } from "@/lib/verified";
import { isWebOnly } from "@/lib/webOnly";
import { getSource, managers, sortBySourceOrder } from "@/services/managers";
import { sourcePriority } from "@/store/settings";
import { inLockedSource, isDevLock, useSourceScope } from "@/store/sourceLock";
import type { CatalogEntry, PackageSource, RepoSearchResult } from "@/types";
import { intentTerms, matchesIntent } from "@/lib/searchIntents";
import { communityAvailable } from "@/services/community";
import { NO_FILTERS, filterCount, filtersActive, matchesFilters } from "@/lib/searchFilters";
import { suggestQuery } from "@/lib/searchSuggest";
import { byRelevance, score, type Match } from "@/lib/searchRank";

/** Výsledky hledání od všech správců v pořadí podle priority (stabilní funkce – výsledek se sdílí). */
function combineSearches(results: UseQueryResult<RepoSearchResult[]>[]) {
  return {
    repo: results.flatMap((r) => r.data ?? []),
    isFetching: results.some((r) => r.isFetching),
    // Pořadí jako dotazy – které správce se nepodařilo prohledat
    failed: results.map((r) => r.isError),
  };
}

/**
 * Výsledky vyhledávání. Katalog se filtruje okamžitě při každém stisku,
 * dotazy do správců balíčků (pomalejší) se posílají s krátkým zpožděním.
 */
export function SearchPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const query = params.get("q")?.trim() ?? "";
  // Výsledky (25 000 aplikací + desítky karet) se počítají a kreslí s nižší prioritou –
  // React je při dalším stisku přeruší, psaní tak nikdy nečeká na překreslení
  const deferredQuery = useDeferredValue(query);
  const debounced = useDebounce(query, 300);
  const { data: catalogData } = useCatalog();
  // Zamčený zdroj (levý panel): katalog i živé hledání jen v něm
  const { enabled, preferred, lock } = useSourceScope();

  // 1) Okamžité výsledky z katalogu
  const { catalogResults, suggestion } = useMemo(() => {
    const q = normalize(deferredQuery);
    if (!q || !catalogData) return { catalogResults: [] as CatalogEntry[], suggestion: null };
    // Hledání podle účelu česky („stříhání videa“ → video editor – lib/searchIntents.ts)
    const terms = intentTerms(q);
    const matches: Match[] = [];
    for (const record of catalogSearchIndex(catalogData)) {
      // Shoda podle účelu pod přímými shodami (ty mají 1–4)
      const s = score(record, q) || (terms.length && matchesIntent(record, terms) ? 0.5 : 0);
      if (s > 0 && inLockedSource(record.entry, lock)) matches.push({ p: record.entry, s, verified: isVerified(record.entry) });
    }
    // Nic nenalezeno ani v popisu či podle účelu – „Měli jste na mysli…“ (překlep: „fierfox“ → firefox)
    const suggestion = matches.length ? null : suggestQuery(q, catalogSearchIndex(catalogData));
    return { catalogResults: matches.sort(byRelevance).map((x) => x.p), suggestion };
  }, [catalogData, deferredQuery, lock]);

  // Filtry výsledků (kategorie, licence, hodnocení, ověření) – lib/searchFilters
  const [filters, setFilters] = useSearchFilters();
  const filtering = filtersActive(filters);
  const ratings = useRatingSummaries();
  // Lišta filtrů: zavřená, dokud ji uživatel neotevře nebo filtr neplatí (z odkazu)
  const [filtersOpen, setFiltersOpen] = useState<boolean | null>(null);
  const showFilters = filtersOpen ?? filtering;

  // 2) Průběžné výsledky přímo od všech zapnutých správců (balíčky, které katalog nezná).
  // Každý správce zvlášť: rychlé (WinGet, Scoop ~0,1 s) se ukážou hned, nečekají na pomalé (Chocolatey ~3 s).
  const searched = sourcePriority(enabled, preferred);
  const { repo, isFetching, failed } = useQueries({
    queries: searched.map((id) => ({
      queryKey: [...queryKeys.search(debounced), id],
      queryFn: ({ signal }: { signal: AbortSignal }) => managers[id].search(debounced, signal),
      enabled: debounced.length >= 2,
      staleTime: 5 * 60_000,
      // Nepovedené hledání u jednoho správce neopakovat – výsledky ostatních stačí
      retry: false,
    })),
    combine: combineSearches,
  });

  // Výsledky, které patří k aplikaci z katalogu, vynecháme (katalog je ukazuje výše).
  // Balíček se stejným názvem jako aplikace v katalogu, jehož zdroj katalog ještě
  // nezná, se k ní připojí jako další zdroj – kromě aplikace jen z webu výrobce (knihovna
  // „houdini“ z npm není SideFX Houdini). Zbytek se sloučí do profilů podle názvu:
  // stejný název = jeden profil, jiný název = samostatný profil.
  const sourceIndex = useSourceIndex();
  const { filter: archFilter, fits } = useArchFilter();
  const { shownCatalog, repoResults, hiddenByArch } = useMemo(() => {
    const all = catalogData?.catalog.packages ?? [];
    const byName = catalogData ? catalogByNameKey(catalogData) : new Map<string, CatalogEntry>();
    const extra = new Map<string, PackageSource[]>();
    const rest: RepoSearchResult[] = [];
    for (const r of repo) {
      if (sourceIndex.has(sourceKey(r.source, r.packageId))) continue;
      const named = byName.get(nameKey(r.name));
      const entry = named && !isWebOnly(named) ? named : undefined;
      const known = entry && [...entry.sources, ...(extra.get(entry.id) ?? [])].some((s) => s.source === r.source);
      if (entry && !known) extra.set(entry.id, [...(extra.get(entry.id) ?? []), { source: r.source, packageId: r.packageId, version: r.version }]);
      else rest.push(r);
    }
    const withExtra = (e: CatalogEntry) =>
      extra.has(e.id) ? { ...e, sources: sortBySourceOrder([...e.sources, ...extra.get(e.id)!]) } : e;
    // Aplikace z katalogu, ke které se připojil balíček, ale sama dotazu neodpovídala (shoda jen v id balíčku)
    const added = all.filter((p) => extra.has(p.id) && !catalogResults.some((e) => e.id === p.id));
    // Filtr platformy: verze pro jiné procesory (např. „Discord.Discord.arm64“) skrýt, ale spočítat
    const catalogAll = [...catalogResults, ...added].map(withExtra);
    const repoAll = mergeRepoResults(rest);
    const archCatalog = catalogAll.filter(fits);
    const archRepo = repoAll.filter(fits);
    const hiddenByArch = catalogAll.length + repoAll.length - archCatalog.length - archRepo.length;
    // Balíčky přímo od správců kategorii, licenci ani hodnocení neznají – při filtru se skryjí
    const shownCatalog = filtering ? archCatalog.filter((p) => matchesFilters(p, filters, ratings)) : archCatalog;
    const repoResults = filtering ? [] : archRepo;
    return { shownCatalog, repoResults, hiddenByArch };
  }, [repo, sourceIndex, catalogData, catalogResults, fits, filtering, filters, ratings]);

  if (!query) {
    // Zámek na správce pro vývojáře: místo prázdné stránky jeho přehled a oblíbené balíčky
    if (isDevLock(lock)) return <DevSourceOverview source={lock} />;
    return (
      <>
        <PageHeader title={t("search.title")} />
        <EmptyState message={t("search.typeToSearch")} />
      </>
    );
  }

  const searchingRepo = isFetching || query !== debounced;
  const nothing = shownCatalog.length === 0 && repoResults.length === 0 && (filtering || !searchingRepo);
  // Správci, u kterých hledání selhalo (neodpovídá, nečekaný výstup) – výsledky ostatních platí dál
  const failedNames = searched.filter((_, i) => failed[i]).map((id) => getSource(id).label);
  const failedNote = failedNames.length > 0 && !searchingRepo && (
    <p role="status" className="mb-4 flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300">
      <AlertTriangle className="size-4 shrink-0" />
      {t("managerError.searchFailed", { names: failedNames.join(", ") })}
    </p>
  );

  return (
    <>
      <PageHeader
        title={t("search.resultsFor", { query })}
        actions={<FiltersButton open={showFilters} count={filterCount(filters) + (archFilter !== "all" ? 1 : 0)} onClick={() => setFiltersOpen(!showFilters)} />}
      />
      {showFilters && (
        <SearchFilters
          filters={filters}
          // Po zrušení posledního filtru lišta nezmizí pod rukama
          onChange={(next) => {
            setFiltersOpen(true);
            setFilters(next);
          }}
        >
          <ArchFilter />
        </SearchFilters>
      )}
      {/* „Měli jste na mysli…“ – oprava překlepu (lib/searchSuggest) */}
      {suggestion && query === deferredQuery && (
        <p className="mb-5 text-sm">
          <Trans
            i18nKey="search.didYouMean"
            values={{ suggestion }}
            components={{ link: <Link to={withQuery(params, suggestion)} className="font-semibold text-accent hover:underline" /> }}
          />
        </p>
      )}
      {/* Akce HubGetu („aktual“ → Aktualizovat vše, „proto“ → Protokoly…) */}
      <CommandResults query={query} />
      {/* „.psd“ – aplikace, které soubor otevřou */}
      <OpenWithHint query={query} />
      {failedNote}
      {!nothing && <ArchHiddenNote hidden={hiddenByArch} />}
      {nothing ? (
        <EmptyState
          message={
            filtering
              ? t("searchFilters.empty")
              : hiddenByArch > 0 && archFilter !== "all"
                ? t("filters.emptyForArch", { arch: ARCH_LABEL[archFilter] })
                : t("search.empty")
          }
          action={
            // Filtrům nic neodpovídá – zrušit je; jinak aplikace chybí – navrhnout ji (Navržené aplikace)
            filtering ? (
              <button type="button" onClick={() => setFilters(NO_FILTERS)} className="text-sm font-semibold text-accent hover:underline">
                {t("searchFilters.clear")}
              </button>
            ) : (
              communityAvailable() && (
              <Link to={`/requests?name=${encodeURIComponent(query)}`} className="text-sm font-semibold text-accent hover:underline">
                {t("requests.missing")}
              </Link>
              )
            )
          }
        />
      ) : (
        <>
          {shownCatalog.length > 0 && (
            <section className="mb-10">
              <div className="mb-4 flex items-center justify-between gap-4">
                <h2 className="font-display text-lg font-bold">{t("search.fromCatalog")}</h2>
                <CollectionToolbar />
              </div>
              <PackageCollection packages={shownCatalog} />
            </section>
          )}

          {filtering ? (
            <p className="text-sm text-muted">{t("searchFilters.repoHidden")}</p>
          ) : (
            <section>
              <h2 className="mb-4 flex items-center gap-2 font-display text-lg font-bold">
                {t("search.fromRepo")}
                {searchingRepo && <Spinner className="size-4" />}
              </h2>
              {searchingRepo && repoResults.length === 0 ? (
                <p className="text-sm text-muted">{t("search.searchingRepo")}</p>
              ) : (
                repoResults.length > 0 && <PackageCollection packages={repoResults} />
              )}
            </section>
          )}
          {communityAvailable() && (
            <p className="mt-8 text-sm text-muted">
              {t("requests.notFound")}{" "}
              <Link to={`/requests?name=${encodeURIComponent(query)}`} className="font-semibold text-accent hover:underline">
                {t("requests.suggest")}
              </Link>
            </p>
          )}
        </>
      )}
    </>
  );
}

/** Adresa hledání s jiným dotazem a stejnými filtry. */
function withQuery(params: URLSearchParams, q: string): string {
  const next = new URLSearchParams(params);
  next.set("q", q);
  return `/search?${next}`;
}

/** Hledání přípony souboru („.psd“): odkaz na aplikace, které takový soubor otevřou. */
function OpenWithHint({ query }: { query: string }) {
  const { t } = useTranslation();
  const { data } = useCatalog();
  const ext = extensionQuery(query);
  const count = ext && data ? countForExtension(data.catalog.packages, ext) : 0;
  if (!ext || !count) return null;
  return (
    <Link
      to={`/open-with?ext=${encodeURIComponent(ext)}`}
      className="mb-5 flex items-center gap-3 rounded-2xl border border-accent/30 bg-accent/8 px-4 py-3 text-sm transition-colors hover:bg-accent/12"
    >
      <FileQuestion className="size-5 shrink-0 text-accent" />
      <span className="min-w-0 flex-1">{t("openWith.searchHint", { ext, count })}</span>
    </Link>
  );
}
