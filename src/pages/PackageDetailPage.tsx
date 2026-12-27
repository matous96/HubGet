/**
 * Detail aplikace ve stylu App Store:
 *  banner → hlavička (ikona, název, popis, akce) → snímky → pruh s údaji a odkazy →
 *  novinky → hodnocení → sbalené podrobnosti (příkazy, technické údaje, závislosti,
 *  soukromí, informace) → podobné aplikace.
 *
 * Jeden profil aplikace sdružuje všechny zdroje (winget, Scoop, Chocolatey);
 * uživatel si vybere, odkud instalovat.
 */
import { useQuery } from "@tanstack/react-query";
import { CircleAlert, ExternalLink, Info } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useParams } from "react-router";
import { queryKeys } from "@/app/queryClient";
import { LaunchButton, PackageAction } from "@/components/package/PackageAction";
import { PackageBanner } from "@/components/package/PackageBanner";
import { PackageCard } from "@/components/package/PackageCard";
import { PackageCommand } from "@/components/package/PackageCommand";
import { PackageIcon } from "@/components/package/PackageIcon";
import { ArchitectureInfo } from "@/components/package/ArchitectureInfo";
import { PrivacySection } from "@/components/package/PrivacySection";
import { ChannelNotice } from "@/components/package/ChannelLinks";
import { appDescription } from "@/lib/appDescription";
import { appsByPublisher, publisherKey, publisherUrl } from "@/lib/publisher";
import { FloatingJobProgress } from "@/components/package/FloatingJobProgress";
import { DetailMenu } from "@/components/package/DetailMenu";
import { PrivacySwitch } from "@/components/home/PrivacyPanel";
import { SensorAccessNote } from "@/components/home/SensorAccessPanel";
import { privacyIdFor } from "@/lib/privacy";
import { InstallSplitMenu } from "@/components/package/InstallMenu";
import { AdoptNote } from "@/components/package/AdoptPanel";
import { AbandonedNote } from "@/components/package/AbandonedNotice";
import { RollbackButton } from "@/components/package/RollbackDialog";
import { EndOfLifeNote } from "@/components/package/InstalledNotices";
import { InstallChoices } from "@/components/package/InstallChoices";
import { QuickLinks } from "@/components/package/QuickLinks";
import { RatingsSection, ratingsEnabled, useRatingFormat, useRatingSummary } from "@/components/package/RatingsSection";
import { AddScreenshotButton, AppScreenshots, useHasScreenshots } from "@/components/package/AppScreenshots";
import { Dependencies, TechnicalDetails } from "@/components/package/TechnicalDetails";
import { WhatsNew } from "@/components/package/WhatsNew";
import { ReleaseHistory } from "@/components/package/ReleaseHistory";
import { DetailFavoriteButton } from "@/components/package/QuickActions";
import { SafeInstallNote } from "@/components/package/SafeInstallNote";
import { ShareButton } from "@/components/package/ShareButton";
import { OriginBadge, useOriginLabel, WebBadge } from "@/components/package/SourceBadge";
import { UninstallButton } from "@/components/package/UninstallButton";
import { AutoUpdateToggle, InstallerHostWarning, InstallerSignerWarning, UpdatePinBar } from "@/components/package/UpdatePin";
import { NameWithBadge, VerifiedBadge } from "@/components/package/VerifiedBadge";
import { isVerified } from "@/lib/verified";
import { isClosed, licenseKind, openSourceAlternatives } from "@/lib/alternatives";
import { GitHubIcon } from "@/components/ui/BrandIcons";
import { Fold } from "@/components/ui/Fold";
import { Notice } from "@/components/ui/Notice";
import { Shelf, ShelfItem } from "@/components/ui/Shelf";
import { Stars } from "@/components/ui/Stars";
import { EmptyState, Spinner } from "@/components/ui/States";
import {
  fallbackEntry,
  mergeRepoResults,
  parseSourceKey,
  useCatalog,
  useCatalogPartial,
  useCatalogPending,
  useCatalogIndex,
  useEffectiveSource,
  useInstalled,
  usePackageState,
  useModeFilter,
  useSourceIndex,
} from "@/hooks/usePackages";
import { useInstallActions } from "@/hooks/useInstallActions";
import { useRequirements } from "@/hooks/useRequirements";
import { isUnmanagedOrigin } from "@/hooks/useInstalledItems";
import { overlayOpen } from "@/hooks/useOverlay";
import { allArchitectures, ARCH_LABEL } from "@/lib/arch";
import { cn, formatRelative, formatSizeText } from "@/lib/utils";
import { sameVersion } from "@/lib/version";
import { isWebOnly } from "@/lib/webOnly";
import { useGithubStars } from "@/services/github";
import { getOrigin, getSource, isGameStore, searchAll, sourcePackageUrl, steamAppId } from "@/services/managers";
import { useInstallOptions } from "@/store/installOptions";
import { useInstallUi } from "@/store/installUi";
import { usePackageIndex } from "@/store/packageIndex";
import { useRecent } from "@/store/recent";
import { sourcePriority, useSettings } from "@/store/settings";
import { useSourceLock, useSourceScope } from "@/store/sourceLock";
import type { CatalogEntry, InstalledPackage, PackageSource, SourceId } from "@/types";

/** Zamčený zdroj (jen zapnutý) a jeho zrušení. */
function useSourceLockView() {
  const { lock } = useSourceScope();
  const clearLock = useSourceLock((s) => s.clear);
  return { lock, clearLock };
}

/** Stránka detailu: dohledá profil aplikace a předá ho zobrazení. */
export function PackageDetailPage() {
  const { t } = useTranslation();
  const { packageId: appId = "" } = useParams();
  const recordView = useRecent((s) => s.record);
  const { isLoading: catalogLoading } = useCatalog();
  // První spuštění: aplikace z odkazu nemusí být ve startovním výběru – počkat na celý katalog
  const partial = useCatalogPartial();
  const catalogPending = useCatalogPending();
  const { isLoading: installedLoading } = useInstalled();
  const catalogIndex = useCatalogIndex();
  const sourceIndex = useSourceIndex();
  const { installed, job, paused } = usePackageState(appId);
  const installedReady = usePackageIndex((s) => s.installed.size > 0);

  // Profil z katalogu, případně náhradní profil pro balíček mimo katalog
  // (id "zdroj:balíček"): nejdřív z nainstalovaných, jinak dohledáním u správce.
  const fromCatalog = catalogIndex.get(appId);
  const parsed = parseSourceKey(appId);
  const { enabled, preferred } = useSourceScope();
  const needsLookup = !catalogLoading && !installedLoading && !fromCatalog && !!parsed;
  // Hledáme podle názvu balíčku u všech správců a výsledky sloučíme stejně
  // jako ve vyhledávání – profil tak ukáže všechny zdroje, kde aplikace je.
  const lookupTerm = parsed?.packageId.split(/[./]/).pop() ?? "";
  const { data: repoResults, isLoading: repoLoading } = useQuery({
    queryKey: [...queryKeys.search(lookupTerm), enabled],
    queryFn: ({ signal }) => searchAll(lookupTerm, sourcePriority(enabled, preferred), signal),
    enabled: needsLookup,
  });
  const fromRepo = mergeRepoResults(repoResults ?? [], partial).find((e) =>
    e.sources.some((s) => s.source === parsed?.source && s.packageId === parsed?.packageId),
  );
  const entry =
    fromCatalog ??
    // id profilu = id z adresy, aby seděl stav instalace i historie
    (fromRepo && { ...fromRepo, id: appId }) ??
    (installed
      ? fallbackEntry(installed.source, installed.packageId, installed.name, installed.availableVersion ?? installed.installedVersion)
      : undefined);

  // Zápis do historie „Naposledy zobrazené“, jakmile je aplikace známá.
  const entryId = entry?.id;
  const entryName = entry?.name;
  const entryVersion = entry?.latestVersion;
  useEffect(() => {
    if (entryId && entryName) recordView({ id: entryId, name: entryName, version: entryVersion ?? "" });
  }, [entryId, entryName, entryVersion, recordView]);

  // Stránka otevřená podle balíčku, který katalog (už) zná – po prvním spuštění se mezitím stáhl celý.
  // Ne u nainstalovaného (druhá kopie aplikace od jiného správce má vlastní profil) a ne během
  // operace ani s pozastaveným stahováním, ty jsou vedené pod původním id. Bez seznamu nainstalovaných to ještě nejde poznat.
  const moved = !fromCatalog && !installed && !job && !paused && installedReady ? sourceIndex.get(appId) : undefined;
  if (moved) return <Navigate to={`/package/${encodeURIComponent(moved.id)}`} replace />;

  if (catalogLoading || (!entry && (catalogPending || installedLoading || (needsLookup && repoLoading)))) {
    return (
      <div className="flex justify-center py-20">
        <Spinner />
      </div>
    );
  }
  if (!entry) return <EmptyState message={t(partial ? "catalog.partial" : "package.notFound")} />;

  // key = při přechodu na jinou aplikaci se vynuluje zvolený zdroj
  return <PackageDetailView key={entry.id} entry={entry} inCatalog={!!fromCatalog} />;
}

function PackageDetailView({ entry: fullEntry, inCatalog }: { entry: CatalogEntry; inCatalog: boolean }) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const { data: catalogData } = useCatalog();
  const catalogIndex = useCatalogIndex();
  const modeFilter = useModeFilter();
  const { installed, job, paused } = usePackageState(fullEntry.id);
  // Režim jednoho zdroje (levý panel): ostatní zdroje jako by u aplikace nebyly – výběr
  // zdroje, příkazy i technické údaje jen ze zamčeného. Aplikace, která v něm není,
  // zůstane celá, jen ji nejde nainstalovat (upozornění se zrušením filtru).
  const { lock, clearLock } = useSourceLockView();
  const lockedSources = useMemo(() => (lock ? fullEntry.sources.filter((s) => s.source === lock) : []), [fullEntry, lock]);
  const lockedOut = !!lock && lockedSources.length === 0 && !installed;
  const entry = useMemo(
    () => (lockedSources.length ? { ...fullEntry, sources: lockedSources } : fullEntry),
    [fullEntry, lockedSources],
  );
  const [chosen, setChosen] = useState<SourceId | undefined>();
  const [addingShots, setAddingShots] = useState(false);
  const hasScreenshots = useHasScreenshots(entry);
  const originLabel = useOriginLabel();
  // Hra ze Steamu / program mimo správce, který není v katalogu
  const unmanaged = !!installed && !inCatalog && isUnmanagedOrigin(installed.origin);
  // Zdroj uložený v Možnostech instalace platí, dokud uživatel nezvolí jiný
  const savedSource = useInstallOptions((s) => s.byApp[entry.id]?.source);
  // Vypnutá kontrola součtu v Možnostech instalace – indikátor SHA-256 varuje
  const savedSkipHash = useInstallOptions((s) => !!s.byApp[entry.id]?.skipHash);
  const effective = useEffectiveSource(entry, chosen ?? savedSource);
  // Aplikace jen z webu výrobce (DaVinci Resolve) žádný zdroj nemá – ani nainstalovaná
  // (záznam v registru by nabídl starší verze, sadu balíčků a příkaz wingetu)
  const web = isWebOnly(entry);
  const shownSource: PackageSource | undefined = web ? undefined : (effective ?? entry.sources[0]);
  const actions = useInstallActions(entry, effective?.source);
  const openOptions = useInstallUi((s) => s.openOptions);
  const canInstall = actions.status === "available" && !job && !!effective;
  // Karta samotného HubGetu nenabízí instalaci ani volby kolem ní – jen „Už máte“
  const { own } = actions;
  const missing = !installed && !own;
  // Technické údaje jsou sbalené – že aplikace na tomto počítači nepoběží, musí být vidět u tlačítka
  const { device, system, requiredBuild, osOk, wontRun } = useRequirements(entry, shownSource);
  // Tlačítko s průběhem v hlavičce – po posunu dolů průběh ukáže plovoucí pilulka
  const actionRef = useRef<HTMLDivElement>(null);

  // Klávesové zkratky jako v UniGetUI: Ctrl+Enter = instalovat, Alt+Enter = možnosti instalace
  useEffect(() => {
    if (!canInstall) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      // Ne pod otevřeným dialogem nebo prohlížečem snímků (fokus tam nemusí být uvnitř)
      if (e.key !== "Enter" || overlayOpen() || target?.closest("input, textarea, select, [role=dialog]")) return;
      if (e.ctrlKey) {
        e.preventDefault();
        actions.install();
      } else if (e.altKey) {
        e.preventDefault();
        openOptions(entry, effective?.source);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canInstall, actions, openOptions, entry, effective?.source]);

  // Pořadí v hlavní kategorii, alternativy a podobné aplikace (podle popularity).
  const { rank, similar, alternatives, openSource, fromPublisher } = useMemo(() => {
    const all = catalogData?.catalog.packages ?? [];
    // Další aplikace od stejného vývojáře (lib/publisher – sjednocené názvy vydavatele)
    const fromPublisher = inCatalog ? modeFilter(appsByPublisher(all, entry.publisher, entry.id)).slice(0, 10) : [];
    const alternatives = (entry.alternatives ?? [])
      .map((id) => catalogIndex.get(id))
      .filter((p): p is CatalogEntry => !!p);
    // U uzavřené aplikace open-source náhrady (bez těch, které už jsou mezi alternativami)
    const openSource = isClosed(entry) ? openSourceAlternatives(entry, all, catalogIndex).filter((p) => !alternatives.includes(p)) : [];
    const main = entry.categories[0];
    if (!main) return { rank: null, similar: [] as CatalogEntry[], alternatives, openSource, fromPublisher };
    const inCategory = all.filter((p) => p.categories.includes(main)).sort((a, b) => b.popularity - a.popularity);
    const position = inCategory.findIndex((p) => p.id === entry.id);
    return {
      rank: position >= 0 ? position + 1 : null,
      // Alternativy už mají vlastní polici – v „Mohlo by se vám také líbit“ je neopakovat
      similar: inCategory.filter((p) => p.id !== entry.id && !alternatives.includes(p) && !openSource.includes(p) && !fromPublisher.includes(p)).slice(0, 10),
      alternatives,
      openSource,
      fromPublisher,
    };
  }, [catalogData, catalogIndex, entry, inCatalog, modeFilter]);

  const mainCategory = entry.categories[0];
  const version = shownSource?.version || entry.latestVersion;
  const license = licenseKind(entry.license);
  const { data: ratingSummary } = useRatingSummary(entry);
  const ratingFormat = useRatingFormat();
  // Detail načte aktuální počet hvězdiček z GitHub API (karty jen z mezipaměti a katalogu)
  const github = useGithubStars(entry, true);

  return (
    <article className="@container">
      {/* ── Banner ───────────────────────────────────────────────── */}
      <PackageBanner entry={entry} />
      {/* Průběh instalace i po posunu dolů (jako App Store) */}
      <FloatingJobProgress entry={entry} job={job} paused={paused} anchor={actionRef} />

      {/* ── Hlavička ─────────────────────────────────────────────── */}
      {/* Mřížka: ikona přes obě řádky, vedle ní název s popisem a pod nimi akce, vpravo nahoře
          oblíbené, sdílení a nabídka dalších akcí. Velmi úzký detail (container query na <article> – malé okno
          s velkým písmem): menší ikona vedle názvu, ikonová tlačítka a akce pod nimi přes celou šířku. */}
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-8 pt-8 pb-8 @max-2xl:grid-cols-[auto_minmax(0,1fr)] @max-2xl:gap-x-5">
        <PackageIcon
          id={entry.id}
          name={entry.name}
          iconUrl={entry.iconUrl}
          size={150}
          className="icon-lifted row-span-2 @max-2xl:row-span-1 @max-2xl:[zoom:0.6]"
        />
        <div className="col-start-2 row-start-1 min-w-0 pt-3 @max-2xl:pt-0">
          {/* Název a popis jdou označit a zkopírovat (jinak má okno výběr textu vypnutý) */}
          <h1
            className={cn(
              "font-display leading-tight font-semibold tracking-tight",
              // Dlouhý název by se velkým písmem lámal do mnoha řádků
              entry.name.length > 35 ? "text-3xl @max-4xl:text-2xl" : "text-[40px] @max-2xl:text-3xl",
            )}
          >
            <span className="cursor-text select-text">
              <NameWithBadge name={entry.name} verified={isVerified(entry)} size={28} />
            </span>
          </h1>
          <p className="mt-1 line-clamp-2 max-w-4xl cursor-text text-xl text-muted select-text @max-4xl:line-clamp-3 @max-4xl:text-lg">
            {inCatalog ? appDescription(entry) : entry.publisher}
          </p>
          {lockedOut && lock && (
            <p className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
              <span className={cn("size-2 shrink-0 rounded-full", getSource(lock).dot)} />
              <span className="min-w-0 flex-1">{t("sourceLock.notInSource", { source: getSource(lock).label })}</span>
              <button type="button" onClick={clearLock} className="cursor-pointer font-semibold text-accent hover:underline">
                {t("sourceLock.showAll")}
              </button>
            </p>
          )}
        </div>

        {/* Akce a pod nimi tichý řádek s dalšími volbami (jiný zdroj, starší verze…) */}
        <div className={cn("col-span-2 col-start-2 row-start-2 mt-6 flex min-w-0 flex-col gap-4 @max-2xl:col-start-1 @max-2xl:row-start-3", lockedOut && "hidden")}>
          <div className="flex flex-wrap items-center gap-3">
            {/* Při běžící úloze potřebuje průběh pevnou šířku */}
            <div ref={actionRef} className={cn((job || paused) && "w-80")}>
              <PackageAction entry={entry} source={effective?.source} size="lg" />
            </div>
            {/* Starší verze jde i spustit – Otevřít vedle Aktualizovat */}
            {actions.status === "updatable" && !job && !web && <LaunchButton entry={entry} installed={installed} size="lg" />}
            {/* Možnosti instalace: jako správce, interaktivně, ruční instalace…; u nainstalované aplikace
                stejná nabídka jako pravým tlačítkem na kartě (Opravit, zámek verze, stažení instalátoru…) */}
            {(canInstall || (!!installed && !job && !web && !own && !lockedOut)) && <InstallSplitMenu entry={entry} source={effective?.source} />}
            {/* Poslední aktualizace se nepovedla – zpět na verzi před ní */}
            {!web && !job && <RollbackButton entry={entry} installed={installed} />}
            <UninstallButton entry={entry} variant="full" />
          </div>

          {/* Tichý řádek: odkud je nainstalovaná a pravidla aktualizací, nebo ujištění o bezpečné
              instalaci; pod ním se rozbalí jiný zdroj, starší verze a volby instalace */}
          {(installed || !own) && (
            <InstallChoices
              entry={entry}
              pkg={effective}
              installed={installed}
              canInstall={canInstall}
              // Správce bez výběru verze (vcpkg) nabízí jen aktuální verzi
              versions={!!effective && !!getSource(effective.source).supportsVersions && !unmanaged && !web && !own && !job}
              channels={inCatalog}
              busy={!!job}
              onSource={setChosen}
            >
              {installed && (
                <span className="flex items-center gap-2">
                  {t("package.installedVia")}
                  <OriginBadge origin={installed.origin} />
                  {web && <WebBadge />}
                </span>
              )}
              {/* Ne u programů mimo správce a her ze Steamu; u nainstalované jen varování o vypnuté kontrole */}
              {!unmanaged && !web && effective && (!installed || savedSkipHash) && <SafeInstallNote pkg={effective} skipHash={savedSkipHash} />}
              {/* Všechny její správce má uživatel vypnuté – proč je tlačítko Instalovat neaktivní */}
              {!installed && !web && !effective && <span>{t("installOptions.noSource")}</span>}
              {/* Přeskočit nabízenou verzi / zamknout verzi; automatická aktualizace této aplikace */}
              {installed && !web && !own && <UpdatePinBar installed={installed} appName={entry.name} />}
              {installed && !web && !own && <AutoUpdateToggle installed={installed} />}
              {/* Kdy naposledy použila kameru, mikrofon nebo polohu – jen u programu mimo správce, ostatní to mají u Soukromí aplikací */}
              {unmanaged && <SensorAccessNote appId={entry.id} icon />}
            </InstallChoices>
          )}

          {installed && <InstalledNotes installed={installed} entry={entry} web={web} onTrust={actions.update} />}

          {/* Aplikace na tomto počítači nepoběží (starší Windows, jiný procesor) */}
          {missing && shownSource && wontRun && (
            <Notice icon={CircleAlert} className="max-w-2xl">
              {osOk ? t("tech.compat_unsupported", { arch: ARCH_LABEL[device!] }) : t("tech.osTooOld", { os: [system?.osName, system?.osDisplayVersion].filter(Boolean).join(" "), build: requiredBuild })}
            </Notice>
          )}

          {/* Zvolený (nebo jediný zapnutý) zdroj, u kterého nic nedokládá stejného vydavatele */}
          {missing && effective?.unconfirmed && (
            <Notice icon={CircleAlert} className="max-w-2xl">
              {t("package.unconfirmed", { source: getSource(effective.source).label })}
            </Notice>
          )}

          {/* Předběžná verze (Beta, Insiders…): upozornění a cesta zpět na stabilní – jako TestFlight */}
          {inCatalog && <ChannelNotice entry={entry} />}

          {/* Nainstalovaná verze už nedostává bezpečnostní opravy (endoflife.date) */}
          <EndOfLifeNote pkg={installed} />
          {/* Nainstalovaná aplikace se nejspíš už nevyvíjí – s náhradami */}
          {installed && <AbandonedNote entry={entry} />}

          {/* Aplikace jen z webu výrobce: proč ji HubGet nespravuje */}
          {web && (
            <Notice icon={Info} className="max-w-2xl">
              {t("package.webOnlyNote", { name: entry.name, publisher: entry.publisher })}
            </Notice>
          )}
        </div>

        {/* Oblíbené a sdílení vpravo nahoře (jako v App Store), méně časté akce v nabídce */}
        <div className="col-start-3 row-start-1 flex justify-end gap-2 @max-2xl:col-span-2 @max-2xl:col-start-1 @max-2xl:row-start-2 @max-2xl:justify-start @max-2xl:pt-5">
          <DetailFavoriteButton entry={entry} />
          <ShareButton entry={entry} pkg={shownSource} />
          <DetailMenu entry={entry} pkg={shownSource} installedVersion={installed?.installedVersion} />
        </div>
      </header>

      {/* ── Screenshoty (od uživatelů HubGetu, z databáze UniGetUI a popisů balíčků v Chocolatey) ── */}
      <AppScreenshots entry={entry} adding={addingShots} onAdding={setAddingShots} />

      {/* ── Pruh s údaji a pod ním rychlé odkazy: web, GitHub, hlášení chyb, dokumentace ── */}
      <section className="border-y border-line py-5">
        <div className="no-scrollbar flex overflow-x-auto">
          {/* Hodnocení uživatelů (Supabase) – jen u aplikací z katalogu, které už někdo hodnotil */}
          {ratingsEnabled && inCatalog && ratingSummary && ratingSummary.count > 0 && (
            <Stat
              label={t("package.statRating")}
              sub={<Stars value={ratingSummary.average} size={12} className="text-fg/70" />}
            >
              {ratingFormat.average(ratingSummary.average)}
            </Stat>
          )}
          {rank && mainCategory && (
            <Stat label={t("package.statRank")} sub={t(`categories.${mainCategory}`)}>
              {t("package.statRankValue", { rank })}
            </Stat>
          )}
          {entry.publisher && (
            <Stat
              label={t("package.statPublisher")}
              to={inCatalog && publisherKey(entry.publisher) ? publisherUrl(entry.publisher) : undefined}
              title={inCatalog && publisherKey(entry.publisher) ? t("publisher.open", { name: entry.publisher }) : undefined}
              sub={
                isVerified(entry) && (
                  <>
                    <VerifiedBadge size={13} />
                    {t("package.statVerified")}
                  </>
                )
              }
            >
              {entry.publisher}
            </Stat>
          )}
          <Stat
            label={t("package.statVersion")}
            // Pod verzí: nainstalovaná verze (stejná se neopakuje číslem), jinak kdy vyšla poslední aktualizace
            sub={
              installed?.installedVersion
                ? sameVersion(installed.installedVersion, version)
                  ? t("package.statInstalled")
                  : t("package.statYouHave", { version: installed.installedVersion })
                : installed
                  ? originLabel(installed.origin)
                  : entry.releaseDate
                    ? t("package.statReleased", { when: formatRelative(entry.releaseDate, language) })
                    : shownSource
                      ? getSource(shownSource.source).label
                      : t("package.webSource")
            }
          >
            {version || "—"}
          </Stat>
          {/* U her ze Steamu a lokálních programů winget jen „vidí“ instalaci – zdroj ke stažení to není */}
          {!unmanaged && entry.sources.length > 0 && (
            <Stat label={t("package.statSources")} sub={entry.sources.map((s) => getSource(s.source).label).join(" · ")}>
              {entry.sources.length}
            </Stat>
          )}
          {entry.license && (
            <Stat label={t("package.statLicense")} sub={license ? t(`package.${license}`) : ""}>
              {entry.license}
            </Stat>
          )}
          {/* Hvězdičky repozitáře na GitHubu (open source) – aktuální číslo z GitHub API */}
          {github.repo && github.stars !== null && (
            <Stat label={t("github.statLabel")} sub={t("github.statSub", { count: github.stars })}>
              <a
                href={`https://github.com/${github.repo}/stargazers`}
                target="_blank"
                rel="noreferrer"
                title={t("github.stars", { formatted: ratingFormat.count(github.stars) })}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-accent"
              >
                <GitHubIcon className="size-5" />
                {ratingFormat.count(github.stars)}
              </a>
            </Stat>
          )}
          {/* Velikost ke stažení ze zvoleného zdroje („182,9 MB“), pod ní místo na disku */}
          {shownSource?.size ? (
            <Stat
              label={t("package.statSize")}
              sub={shownSource.installedSize ? t("package.statSizeDisk", { disk: formatSizeText(shownSource.installedSize, language) }) : ""}
            >
              {formatSizeText(shownSource.size, language)}
            </Stat>
          ) : null}
        </div>
        <QuickLinks entry={entry}>{!hasScreenshots && ratingsEnabled && <AddScreenshotButton onClick={() => setAddingShots(true)} />}</QuickLinks>
      </section>

      {/* ── Co je nového v aktuální verzi ────────────────────────── */}
      {inCatalog && <WhatsNew entry={entry} />}

      {/* ── Co je nového od nainstalované verze (aktualizace přes víc vydání, GitHub) ── */}
      {inCatalog && <ReleaseHistory entry={entry} installed={installed} />}

      {/* ── Hodnocení hvězdičkami (Supabase; bez něj se nezobrazuje) ── */}
      {ratingsEnabled && inCatalog && <RatingsSection entry={entry} />}

      {!inCatalog && (
        <p className="my-6 flex items-center gap-2 text-sm text-muted">
          <Info className="size-4" />
          {t("package.notInCatalog")}
        </p>
      )}

      {/* ── Sbalené podrobnosti ──────────────────────────────────── */}
      <div className="mb-10 border-t border-line">
        {/* Příkazy všech správců; hry ze Steamu a programy mimo správce přes příkazy nainstalovat nejdou */}
        {!unmanaged && shownSource && (
          <PackageCommand sources={entry.sources} active={shownSource.source} installed={installed} name={entry.name} />
        )}
        {/* Požadavky, SHA-256, rozsah, velikost a závislosti */}
        {!unmanaged && inCatalog && shownSource && (
          <>
            <TechnicalDetails entry={entry} pkg={shownSource} />
            <Dependencies entry={entry} pkg={shownSource} />
          </>
        )}
        {!unmanaged && <PrivacySection entry={entry} installed={!!installed} />}
        <Fold icon={Info} title={t("package.information")}>
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-10 gap-y-6">
            <InfoItem label={t("package.publisher")}>{entry.publisher}</InfoItem>
            {entry.categories.length > 0 && (
              <InfoItem label={t("package.categories")}>
                <div className="flex flex-wrap gap-1.5">
                  {entry.categories.map((c) => (
                    <Link
                      key={c}
                      to={`/categories/${c}`}
                      className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium transition-colors hover:bg-surface-3"
                    >
                      {t(`categories.${c}`)}
                    </Link>
                  ))}
                </div>
              </InfoItem>
            )}
            {/* Aplikace jen z webu výrobce bez zjistitelné verze ji nemá */}
            {entry.latestVersion && <InfoItem label={t("package.latestVersion")}>{entry.latestVersion}</InfoItem>}
            {entry.releaseDate && (
              <InfoItem label={t("package.lastUpdate")}>
                {new Date(entry.releaseDate).toLocaleDateString(language, { day: "numeric", month: "long", year: "numeric" })}
              </InfoItem>
            )}
            {entry.addedAt && (
              <InfoItem label={t("package.statAdded")}>{new Date(entry.addedAt).getFullYear()}</InfoItem>
            )}
            {installed && <InfoItem label={t("package.installedVersion")}>{installed.installedVersion}</InfoItem>}
            {entry.license && <InfoItem label={t("package.license")}>{entry.license}</InfoItem>}
            {shownSource?.installerType && (
              <InfoItem label={t("package.installerType")}>{t(`installerTypes.${shownSource.installerType}`)}</InfoItem>
            )}
            {entry.homepage && (
              <InfoItem label={t("package.website")}>
                {/* V Tauri se odkaz otevře v systémovém prohlížeči (plugin opener – krok 3). */}
                <a
                  href={entry.homepage}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  {new URL(entry.homepage).hostname.replace(/^www\./, "")}
                  <ExternalLink className="size-3.5" />
                </a>
              </InfoItem>
            )}
            {/* Architektury zvoleného zdroje (jinak sjednocení všech) + kompatibilita s tímto PC */}
            {shownSource && ((shownSource.architectures?.length ?? 0) > 0 || allArchitectures(entry.sources).length > 0) ? (
              <InfoItem label={t("arch.label", { source: getSource(shownSource.source).label })}>
                <ArchitectureInfo architectures={shownSource.architectures ?? allArchitectures(entry.sources)} />
              </InfoItem>
            ) : null}
            {/* Aplikace jen z webu výrobce: oficiální stránka ke stažení */}
            {entry.downloadUrl && (
              <InfoItem label={t("package.downloadPage")}>
                <a
                  href={entry.downloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-accent hover:underline"
                >
                  {new URL(entry.downloadUrl).hostname.replace(/^www\./, "")}
                  <ExternalLink className="size-3.5" />
                </a>
              </InfoItem>
            )}
            {/* Id balíčku v každém zdroji s odkazem do repozitáře */}
            {entry.sources.length > 0 && (
              <InfoItem label={t("package.availableIn")}>
                <ul className="flex flex-col gap-1.5">
                  {entry.sources.map((s) => (
                    <li key={s.source} className="flex items-center gap-2 text-sm">
                      <span className={cn("size-2 shrink-0 rounded-full", getSource(s.source).dot)} />
                      <span className="w-28 shrink-0 text-muted">{getSource(s.source).label}</span>
                      <a
                        href={sourcePackageUrl(s.source, s.packageId)}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate font-mono text-xs text-fg hover:text-accent hover:underline"
                      >
                        {s.packageId}
                      </a>
                      {s.size ? (
                        <span className="ml-auto shrink-0 text-xs text-muted tabular-nums">
                          {formatSizeText(s.size, language)}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </InfoItem>
            )}
            {entry.tags.length > 0 && (
              <InfoItem label={t("package.tags")}>
                <div className="flex flex-wrap gap-1.5">
                  {entry.tags.map((tag) => (
                    <Link
                      key={tag}
                      to={`/search?q=${encodeURIComponent(tag)}`}
                      className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs text-muted transition-colors hover:bg-surface-3 hover:text-fg"
                    >
                      #{tag}
                    </Link>
                  ))}
                </div>
              </InfoItem>
            )}
          </dl>
        </Fold>
      </div>

      {/* ── Alternativy (kurátorský výběr, např. Steam → Epic, GOG) ── */}
      {alternatives.length > 0 && (
        <Shelf title={t("package.alternatives", { name: entry.name })} large>
          {alternatives.map((p) => (
            <ShelfItem key={p.id}>
              <PackageCard entry={p} />
            </ShelfItem>
          ))}
        </Shelf>
      )}

      {/* ── Open-source alternativy k uzavřené aplikaci (lib/alternatives) ── */}
      {openSource.length > 0 && (
        <Shelf title={t("package.openSourceAlternatives", { name: entry.name })} large>
          {openSource.map((p) => (
            <ShelfItem key={p.id}>
              <PackageCard entry={p} />
            </ShelfItem>
          ))}
        </Shelf>
      )}

      {/* ── Další aplikace od stejného vývojáře (jako v App Storu) ── */}
      {fromPublisher.length > 0 && (
        <Shelf title={t("publisher.more", { name: entry.publisher })} large action={<Link to={publisherUrl(entry.publisher)} className="text-sm font-semibold text-accent hover:underline">{t("common.seeAll")}</Link>}>
          {fromPublisher.map((p) => (
            <ShelfItem key={p.id}>
              <PackageCard entry={p} />
            </ShelfItem>
          ))}
        </Shelf>
      )}

      {/* ── Mohlo by se vám také líbit ───────────────────────────── */}
      {similar.length > 0 && (
        <Shelf title={t("package.similar")} large>
          {similar.map((p) => (
            <ShelfItem key={p.id}>
              <PackageCard entry={p} />
            </ShelfItem>
          ))}
        </Shelf>
      )}
    </article>
  );
}

/** Poznámky k nainstalované aplikaci: kdo ji spravuje, kde leží, převzetí do správy, varování a soukromí. */
function InstalledNotes({ installed, entry, web, onTrust }: { installed: InstalledPackage; entry: CatalogEntry; web: boolean; onTrust: () => void }) {
  const { t } = useTranslation();
  const privacyId = privacyIdFor(installed.name);
  return (
    <>
      {/* Hry ze Steamu aktualizuje Steam sám; programy mimo správce HubGet jen odinstaluje */}
      {installed.origin === "steam" && (
        <p className="text-xs text-muted">
          {t("package.managedBySteam")}{" "}
          <a href={`steam://nav/games/details/${steamAppId(installed.packageId)}`} className="font-medium text-accent hover:underline">
            {t("package.openInSteam")}
          </a>
        </p>
      )}
      {isGameStore(installed.origin) && installed.origin !== "steam" && (
        <p className="text-xs text-muted">{t("package.managedByStore", { store: getOrigin(installed.origin).label })}</p>
      )}
      {installed.diskLocation ? (
        <p className="text-xs break-all text-muted">
          {t(installed.portable ? "package.portableInstall" : "package.diskInstall", { folder: installed.diskLocation })}
        </p>
      ) : (
        installed.origin === "local" && !web && <p className="text-xs text-muted">{t("package.localInstall")}</p>
      )}
      {/* Instalátor nové verze z jiného serveru (winget) */}
      <InstallerHostWarning installed={installed} />
      {/* Instalátor nové verze podepsal jiný vydavatel – nespuštěno, změnu jde přijmout */}
      <InstallerSignerWarning installed={installed} onTrust={onTrust} />
      {/* Program mimo správce, který je i ve WinGetu – převzít do správy (u převzatého zrušit převzetí) */}
      {!web && <AdoptNote pkg={installed} entry={entry} />}
      {/* Neodesílat telemetrii (Firefox, Chrome, VS Code…) */}
      {privacyId && (
        <div className="max-w-2xl empty:hidden">
          <PrivacySwitch id={privacyId} />
        </div>
      )}
    </>
  );
}

/**
 * Písmo hodnoty podle délky textu: dlouhá verze, licence nebo vydavatel se zmenší,
 * od 12 znaků v úzkém sloupci ještě víc („Notepad++ Team“ by se jinak zkrátil), nejdelší
 * text se zalomí nejvýš na dva řádky (výška pruhu zůstane stejná) a pak zkrátí výpustkou.
 */
const statText = (text: string) =>
  text.length <= 9
    ? "text-2xl truncate py-0.5"
    : text.length <= 11
      ? "text-xl truncate py-0.5"
      : text.length <= 14
        ? "text-[15px]/5 @min-[10rem]/stat:text-xl truncate py-0.5"
        : "text-sm leading-4 line-clamp-2 break-words whitespace-normal";

/**
 * Jeden sloupec pruhu s údaji (popisek / hodnota / podpopisek). Dlouhý text
 * (verze „4.0.1.262721353“, licence „GPL-3.0 or Bitwarden-1.0“) se zmenší
 * a případně zkrátí výpustkou – celý je v bublině – a nikdy nepřeteče do
 * vedlejšího sloupce. `to` = z hodnoty je odkaz (stránka vydavatele). Podpopisek je řádek flexboxu: ikona (fajfka ověření)
 * u textu zůstane svisle na středu.
 */
function Stat({ label, sub, to, title, children }: { label: string; sub: ReactNode; to?: string; title?: string; children: ReactNode }) {
  const text = typeof children === "string" ? children : null;
  return (
    <div className="@container/stat flex min-w-40 flex-1 flex-col items-center justify-start gap-1.5 overflow-hidden border-l border-line px-4 text-center first:border-l-0">
      <span className="text-xs font-medium text-muted">{label}</span>
      <span className="flex h-8 max-w-full items-center justify-center font-display text-2xl leading-none font-semibold text-fg/75">
        {text && to ? (
          <Link to={to} className={cn("min-w-0 transition-colors hover:text-accent hover:underline", statText(text))} title={title ?? text}>
            {text}
          </Link>
        ) : text ? (
          <span className={cn("min-w-0", statText(text))} title={title ?? text}>
            {text}
          </span>
        ) : (
          children
        )}
      </span>
      <span className="flex h-4 max-w-full items-center justify-center gap-1 text-xs leading-4 text-muted">
        {typeof sub === "string" ? (
          <span className="min-w-0 truncate" title={sub}>
            {sub}
          </span>
        ) : (
          sub
        )}
      </span>
    </div>
  );
}

function InfoItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="mb-1 text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}
