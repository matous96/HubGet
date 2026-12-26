/**
 * Automaticky uvolňovat nepoužívané aplikace (jako iPhone: Nastavení → App Store → Uvolnit
 * nepoužívané aplikace). Výchozí vypnuto; první kontrola den po zapnutí, pak jednou denně.
 * HubGet najde aplikace, které uživatel nespustil `autoOffloadMonths` kalendářních měsíců
 * (záznam Windows UserAssist – hooks/useAppUsage), a uvolní je: odinstaluje je se zálohou
 * nastavení (store/jobs → offload). V Dříve nainstalovaných mají mráček
 * a „Nainstalovat znovu“ vrátí i nastavení.
 *
 * Opatrně – raději nechat, než smazat používanou aplikaci. Neuvolní se:
 * - aplikace bez záznamu spuštění, nainstalovaná či obnovená během sledovaného období,
 *   s neznámým datem instalace nebo bez údajů z katalogu (neznámá kategorie),
 * - aplikace na pozadí (antivirus, synchronizace, systémové nástroje), nástroje pro vývojáře
 *   (spouštějí se z terminálu a editoru), běžící, s rozšířením Průzkumníka, hry z herních
 *   obchodů a programy mimo správce,
 * - aplikace, která během období zapsala do své složky s nastavením (spouští ji odkaz
 *   z prohlížeče, jiný program – UserAssist o tom neví) nebo má složku v cestě PATH
 *   (nástroj z příkazové řádky); obojí usage.rs → offload_signals,
 * - aplikace s nastavením větším, než se vejde do zálohy,
 * - nic, když Windows spouštění aplikací nezaznamenává (Start_TrackProgs, NoInstrumentation),
 * - aplikace, jejíž nastavení z dřívějšího uvolnění ještě čeká na vrácení (nová záloha by ho nahradila),
 * - nic bez uložené zálohy nastavení (chyba, příliš velké) a nic s rodičovským zámkem.
 */
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { queryClient } from "@/app/queryClient";
import i18n from "@/i18n";
import { BACKGROUND_CATEGORIES, useUnusedApps, type UnusedApp } from "@/hooks/useAppUsage";
import { isUnmanagedOrigin, useInstalledItems } from "@/hooks/useInstalledItems";
import { useCatalog } from "@/hooks/usePackages";
import { isTauri } from "@/lib/tauri";
import { isWebOnly } from "@/lib/webOnly";
import { notifyEvent } from "@/services/notify";
import { useAutoUpdates } from "@/store/autoUpdates";
import { useHistory } from "@/store/history";
import { useJobs } from "@/store/jobs";
import { writeLog } from "@/store/logs";
import { useOffloaded } from "@/store/offloaded";
import { needsPin } from "@/store/parentalLock";
import type { CategoryId } from "@/types";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;

/** Signály z backendu (usage.rs → offload_signals). */
export interface OffloadSignals {
  tracking: boolean;
  /** Pořadí jako dotaz: používá se jinak (zápis do nastavení od hranice, složka v PATH). */
  active: boolean[];
  /** Pořadí jako dotaz: nastavení se vejde do zálohy. */
  backupOk: boolean[];
}

/** Kategorie, které se automaticky neuvolňují: na pozadí a nástroje pro vývojáře (terminál, editor). */
const KEEP_CATEGORIES = new Set<CategoryId>([...BACKGROUND_CATEGORIES, "development"]);

/** Hranice „nepoužívané“: před `months` kalendářními měsíci (ms). */
export function offloadLimit(months: number, now = Date.now()): number {
  const date = new Date(now);
  date.setMonth(date.getMonth() - months);
  return date.getTime();
}

/**
 * Smí se aplikace uvolnit automaticky? Kromě pravidel Nepoužívaných aplikací (useUnusedApps)
 * ještě jednou vše, co by uvolnění udělalo nebezpečným – i kdyby se ta pravidla změnila.
 * `recent` = aplikace nainstalované nebo obnovené přes HubGet během období.
 */
export function canAutoOffload({ item, lastUsed }: Pick<UnusedApp, "item" | "lastUsed">, limit: number, recent: ReadonlySet<string>): boolean {
  const { entry, pkg } = item;
  if (lastUsed === null || lastUsed >= limit) return false;
  if (pkg.installedAt === undefined || pkg.installedAt >= limit || recent.has(entry.id)) return false;
  if (!entry.sources.length || !entry.categories.length || isWebOnly(entry)) return false;
  if (pkg.diskLocation || isUnmanagedOrigin(pkg.origin)) return false;
  return !entry.categories.some((c) => KEEP_CATEGORIES.has(c));
}

/** Kandidáti na automatické uvolnění (bez signálů z backendu – ty se ptají zvlášť). */
export function useAutoOffloadCandidates(enabled: boolean, months: number) {
  const { data: catalog } = useCatalog();
  const { items, isLoading } = useInstalledItems();
  const history = useHistory((s) => s.items);
  // Hranice se přepočítá při zapnutí (a při každé denní kontrole – komponenta ji drží zapnutou)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const limit = useMemo(() => offloadLimit(months), [months, enabled]);
  const usage = useUnusedApps(items, enabled && !!catalog, Math.ceil((Date.now() - limit) / DAY_MS));
  const recent = useMemo(
    () => new Set(history.filter((h) => h.kind === "install" && h.outcome === "success" && Date.parse(h.finishedAt) >= limit).map((h) => h.appId)),
    [history, limit],
  );
  const apps = useMemo(() => usage.unused.filter((u) => canAutoOffload(u, limit, recent)), [usage.unused, limit, recent]);
  return { apps, limit, ready: !!catalog && !isLoading && usage.ready, updatedAt: usage.updatedAt };
}

/** Signály pro aplikace (sleduje Windows spouštění, zapisovaly do nastavení od `since`). */
export function offloadSignals(apps: UnusedApp[], since: number) {
  return invoke<OffloadSignals>("offload_signals", { apps: apps.map((u) => ({ packageId: u.item.pkg.packageId, name: u.item.pkg.name })), since });
}

/** Aplikace, které projdou i signály z backendu (nic, když Windows spouštění nesleduje). */
export function confirmedBySignals(apps: UnusedApp[], signals: OffloadSignals): UnusedApp[] {
  return signals.tracking ? apps.filter((_, i) => signals.active[i] === false && signals.backupOk[i] === true) : [];
}

/** Bez aplikací, které už mají úlohu, čekají na vrácení nastavení nebo by potřebovaly PIN rodičovského zámku. */
const notBlocked = (apps: UnusedApp[]) => {
  const { jobs } = useJobs.getState();
  const offloaded = useOffloaded.getState().items;
  return apps.filter((u) => !jobs[u.item.entry.id] && !offloaded[u.item.entry.id]?.backup && !needsPin("uninstall", u.item.entry.id));
};

/** Náhled v Nastavení: co by se při příští kontrole uvolnilo. */
export function useAutoOffloadPreview(enabled: boolean, months: number) {
  const candidates = useAutoOffloadCandidates(enabled, months);
  const apps = useMemo(() => notBlocked(candidates.apps), [candidates.apps]);
  const key = apps.map((u) => u.item.entry.id).join("|");
  // I bez kandidátů – sledování spouštění se zjistí vždy (varování v Nastavení)
  const { data: signals, isError } = useQuery({
    queryKey: ["offload-signals", key, candidates.limit],
    queryFn: () => offloadSignals(apps, candidates.limit),
    enabled: enabled && candidates.ready && isTauri(),
    staleTime: 10 * 60_000,
  });
  if (!candidates.ready || (!signals && !isError)) return { loading: true as const };
  if (!signals) return { loading: false as const, tracking: true, apps: [] };
  return { loading: false as const, tracking: signals.tracking, apps: confirmedBySignals(apps, signals) };
}

export function AutoOffloadWatcher() {
  const enabled = useAutoUpdates((s) => s.autoOffload);
  const months = useAutoUpdates((s) => s.autoOffloadMonths);
  const last = useAutoUpdates((s) => s.lastAutoOffload);
  // Hodinový tik: HubGet může běžet v liště dny bez překreslení
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), HOUR_MS);
    return () => clearInterval(timer);
  }, []);
  // Zapnuto bez data (třeba převzaté nastavení): první kontrola až za den
  useEffect(() => {
    if (enabled && !last) useAutoUpdates.getState().set({ lastAutoOffload: new Date().toISOString() });
  }, [enabled, last]);
  const due = isTauri() && enabled && !!last && now - Date.parse(last) >= DAY_MS;

  // Čerstvé údaje o používání: aplikace mohla být spuštěná od posledního načtení
  const [dueSince, setDueSince] = useState<number | null>(null);
  useEffect(() => {
    if (!due) return setDueSince(null);
    setDueSince(Date.now());
    void queryClient.invalidateQueries({ queryKey: ["app-usage"] });
  }, [due]);

  const { apps, limit, ready, updatedAt } = useAutoOffloadCandidates(due, months);
  const running = useRef(false);

  useEffect(() => {
    if (!due || dueSince === null || !ready || updatedAt < dueSince || running.current) return;
    running.current = true;
    void (async () => {
      try {
        const candidates = notBlocked(apps);
        if (!candidates.length) return;
        const chosen = confirmedBySignals(candidates, await offloadSignals(candidates, limit));
        if (!chosen.length) return;
        const { enqueue } = useJobs.getState();
        for (const { item } of chosen) {
          enqueue({ appId: item.entry.id, appName: item.entry.name, source: item.pkg.source, packageId: item.pkg.packageId, kind: "uninstall", offload: true, background: true });
        }
        const message = i18n.t("autoOffload.started", { count: chosen.length, names: chosen.map((u) => u.item.entry.name).join(", ") });
        notifyEvent({ type: "info", tone: "info", title: null, message, toast: message, record: true });
      } catch (error) {
        // Signály nejdou zjistit – raději nic neuvolnit; zkusí se zítra
        writeLog("winget", "warning", i18n.t("autoOffload.failed", { error: String(error) }));
      } finally {
        useAutoUpdates.getState().set({ lastAutoOffload: new Date().toISOString() });
        running.current = false;
      }
    })();
  }, [due, dueSince, ready, updatedAt, apps, limit]);

  return null;
}
