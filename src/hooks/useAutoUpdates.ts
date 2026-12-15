/**
 * Automatická kontrola a instalace aktualizací balíčků na pozadí (Nastavení →
 * Aktualizace balíčků, po vzoru UniGetUI). Běží, dokud je HubGet spuštěný –
 * i schovaný u hodin:
 *  - každou minutu se podívá, jestli je kontrola / instalace na řadě: v pevném
 *    intervalu, nebo každý den / ve vybrané dny v zadaný čas (lib/schedule.ts),
 *  - zmeškaný termín (HubGet neběžel, počítač spal) dožene se zpožděním, hned,
 *    nebo počká na další termín – podle nastavení,
 *  - kontrola = nové načtení seznamu nainstalovaných u správců (dostupné verze),
 *    během ní je ikona u hodin modrá (useTrayStatus),
 *  - nové aktualizace oznámí (Nastavení → Oznámení, bez vynechaných správců)
 *    a podle nastavení zařadí do fronty – všechny, nebo jen vybrané aplikace,
 *    s uloženými volbami instalace. Na baterii, při úspoře baterie a na měřeném
 *    připojení podle voleb ne – oznámí, že aktualizace čekají, a zkusí to znovu
 *    za čtvrt hodiny. Aktualizaci, jejíž instalátor se stahuje z jiného serveru
 *    než u nainstalované verze (winget), vynechá a oznámí. Chyby zapíše fronta
 *    do historie oznámení.
 */
import { invoke } from "@tauri-apps/api/core";
import { useEffect } from "react";
import { queryClient, queryKeys } from "@/app/queryClient";
import i18n from "@/i18n";
import { dueTime, type Schedule } from "@/lib/schedule";
import { isTauri } from "@/lib/tauri";
import { refreshChocoOutdated, refreshScoopBuckets } from "@/services/managers";
import { notifyEvent } from "@/services/notify";
import { IDLE_MINUTES, INTERVAL_MS, useAutoUpdates } from "@/store/autoUpdates";
import { updateOptionsFor } from "@/store/installOptions";
import { installerHostChange } from "@/store/installerUrls";
import { useJobs } from "@/store/jobs";
import { useNotificationPrefs } from "@/store/notificationPrefs";
import { useSettings } from "@/store/settings";
import { AUTO_FAILURE_LIMIT, useUpdateHolds, versionKey } from "@/store/updateHolds";
import { pinKey, useUpdatePins } from "@/store/updatePins";
import { applyUpdateRules, currentUpdateRules } from "@/store/updateRules";
import { isSecurityUpdate } from "./useSecurityUpdates";
import { communityHoldExpired, holdByCommunity } from "@/store/reliability";
import { isMajorUpdate } from "@/lib/majorUpdate";
import { writeLog } from "@/store/logs";
import { useAfterBatch } from "@/store/updateFixes";
import type { InstalledPackage } from "@/types";
import { isUnmanagedOrigin, useInstalledItems, type InstalledItem } from "./useInstalledItems";
import { withAdoptedPackages } from "./usePackages";
import { useAdopted } from "@/store/adopted";
import type { LoadedCatalog } from "@/services/catalog";

/** Aktuální spárování nainstalovaných s katalogem (id karty a název) – z hooku níže. */
let currentItems: InstalledItem[] = [];

/** Proč se automatická instalace nespustila. */
export type SkipReason = "battery" | "saver" | "metered" | "busy" | "active";

/** Výsledek kontroly: počet dostupných aktualizací a kolik se jich zařadilo k instalaci. */
export interface CheckResult {
  available: number;
  queued: number;
  skipped?: SkipReason;
}

type Task = "check" | "install";

/** Zmeškaný termín „se zpožděním“ se dožene tolik po spuštění / probuzení. */
const MISSED_DELAY = 10 * 60_000;
/** Instalace odložená kvůli baterii nebo připojení se zkusí znovu za tuto dobu. */
const RETRY_DELAY = 15 * 60_000;

/** Od kdy plánovač běží bez přerušení (spuštění HubGetu, probuzení počítače). */
let aliveSince = Date.now();
let lastTick = Date.now();
/** Přeskočené termíny (podle úlohy) – další se počítá od nich. */
const skipped: Record<Task, number | null> = { check: null, install: null };
/** Kdy dohnat zmeškaný termín (zpoždění po spuštění). */
const catchUpAt: Record<Task, number | null> = { check: null, install: null };
/** Odložená automatická instalace – kdy to zkusit znovu. */
let retryAt: number | null = null;
/** Verze, u kterých už zaznělo varování o jiném serveru instalátoru („zdroj:id@verze“). */
const hostWarned = new Set<string>();
/** Verze, které automatické aktualizace přeskočily kvůli hlášením komunity (zápis do protokolu jednou). */
const communityWarned = new Set<string>();
/** Nové hlavní verze, u kterých už protokol hlásil, že čekají na ruční aktualizaci (jednou za běh). */
const majorWarned = new Set<string>();

/** Aktualizace k instalaci z posledního načtení (s pravidly: zámky, minimální stáří…). */
function currentUpdatable(): InstalledPackage[] {
  const raw = queryClient.getQueriesData<InstalledPackage[]>({ queryKey: queryKeys.installed }).flatMap(([, d]) => d ?? []);
  // Převzaté programy (store/adopted.ts) se aktualizují jako balíčky wingetu
  const adopted = withAdoptedPackages(raw, queryClient.getQueryData<LoadedCatalog>(queryKeys.catalog), useAdopted.getState().items);
  const updatable = applyUpdateRules(adopted, currentUpdateRules()).filter((p) => p.availableVersion && !isUnmanagedOrigin(p.origin));
  return [...new Map(updatable.map((p) => [pinKey(p), p])).values()];
}

/** Načte znovu seznam nainstalovaných u správců a zapíše nově viděné verze. */
async function refreshInstalled() {
  // Nejdřív dostupné verze od správců, výpis nainstalovaných je pak použije: dotaz na repozitář
  // Chocolatey a obnova bucketů Scoopu (jinak zůstanou ve stavu po posledním ručním `scoop update`)
  const enabled = useSettings.getState().enabledSources;
  if (isTauri()) {
    await Promise.all([
      enabled.includes("chocolatey") && refreshChocoOutdated().catch(() => undefined),
      enabled.includes("scoop") && refreshScoopBuckets().catch(() => undefined),
    ]);
  }
  await queryClient.refetchQueries({ queryKey: queryKeys.installed });
  const raw = queryClient.getQueriesData<InstalledPackage[]>({ queryKey: queryKeys.installed }).flatMap(([, d]) => d ?? []);
  const holds = useUpdateHolds.getState();
  holds.see(raw);
  // Pravidla (minimální stáří) podle aktuálního času
  holds.tick();
}

/** Zkontroluje aktualizace hned (tlačítko „Spustit tuto úlohu nyní“ i plánovač). */
/** Po probuzení: tak dlouho bez vstupu = u počítače nikdo nesedí, probudil ho HubGet (s). */
const WAKE_IDLE_SECONDS = 5 * 60;
/** Jak dlouho po probuzení se počítá s tím, že ho probudil HubGet. */
const RESUME_WINDOW_MS = 15 * 60_000;
/** Nejdéle držet počítač vzhůru po probuzení (zaseknutá fronta). */
const WAKE_HOLD_MS = 3 * 60 * 60_000;

/**
 * Probudil se počítač před chvílí ze spánku (nebo HubGet právě spustila úloha)? Plánovač níže
 * po mezeře mezi tiky (spánek) posune aliveSince; časovač od probuzení ještě nemusel tiknout.
 */
const recentlyResumed = (now = Date.now()) => now - lastTick > 3 * 60_000 || now - aliveSince < RESUME_WINDOW_MS;

/** Po aktualizacích ze spánku pustit počítač (keep_awake „wake“), až fronta doběhne – nejdéle WAKE_HOLD_MS. */
function releaseWakeWhenDone() {
  let unsubscribe = () => undefined as void;
  let cap: ReturnType<typeof setTimeout> | undefined;
  const release = () => {
    unsubscribe();
    if (cap) clearTimeout(cap);
    void invoke("keep_awake", { reason: "wake", on: false }).catch(() => undefined);
  };
  const idle = () => !Object.keys(useJobs.getState().jobs).length;
  if (idle()) return release();
  unsubscribe = useJobs.subscribe(() => {
    if (idle()) release();
  });
  cap = setTimeout(release, WAKE_HOLD_MS);
}

/**
 * Aktualizace ze spánku (úloha Plánovače úloh probudí počítač – wake.rs → `hubget --cli wake`):
 * čerstvý seznam aktualizací, instalace podle pravidel automatických aktualizací a potom – když
 * u počítače nikdo nepracuje – uspání (odpočet, který jde zrušit; po prázdné dávce hned).
 */
export async function runWakeUpdates() {
  if (!isTauri()) return;
  const { wakeEnabled, wakeSleepAfter, autoInstall } = useAutoUpdates.getState();
  // Jen se zapnutou volbou – zbylá úloha v Plánovači ani ručně zadané „hubget wake“ nic nespustí
  if (!wakeEnabled || autoInstall === "off") return;
  const resumed = recentlyResumed();
  // Počítač probuzený časovačem by Windows za pár minut zase uspaly – držet ho vzhůru, dokud fronta běží
  await invoke("keep_awake", { reason: "wake", on: true }).catch(() => undefined);
  // Čas od posledního vstupu se počítá i přes spánek – po probuzení úlohou je dlouhý
  const status = await invoke<{ idleSeconds: number; busy: boolean }>("power_network_status").catch(() => null);
  // Uspat jen počítač, který opravdu spal a u kterého nikdo nepracuje (ne noční render nebo stahování)
  const nobody = resumed && !!status && status.idleSeconds >= WAKE_IDLE_SECONDS && !status.busy;
  writeLog("winget", "info", i18n.t("wake.started"));
  await refreshInstalled();
  const { queued } = await installUpdates(currentUpdatable());
  releaseWakeWhenDone();
  if (!wakeSleepAfter || !nobody) return;
  useAfterBatch.getState().setAction("sleep");
  if (!queued && !Object.keys(useJobs.getState().jobs).length) useAfterBatch.getState().batchEnded();
}

export async function runUpdateCheck(): Promise<CheckResult> {
  const state = useAutoUpdates.getState();
  if (state.checking) return { available: 0, queued: 0 };
  state.set({ checking: true });
  try {
    await refreshInstalled();
    const unique = currentUpdatable();
    useAutoUpdates.getState().set({ lastCheck: new Date().toISOString() });

    // Oznámit jen nově nalezené aktualizace (stejné se neopakují každou hodinu) a ne od vynechaných správců
    const ignored = useNotificationPrefs.getState().updatesIgnoredSources;
    const announced = unique.filter((p) => !ignored.includes(p.source));
    const signature = announced.map((p) => `${pinKey(p)}@${p.availableVersion}`).sort().join("|");
    if (announced.length && signature !== useAutoUpdates.getState().lastNotified) {
      useAutoUpdates.getState().set({ lastNotified: signature });
      // Bezpečnostní aktualizace v oznámení první a zvlášť spočítané
      const security = announced.filter((p) => isSecurityUpdate(p));
      const names = [...security, ...announced.filter((p) => !security.includes(p))].slice(0, 3).map((p) => p.name).join(", ");
      notifyEvent({
        type: "updates",
        tone: security.length ? "error" : "info",
        title: null,
        message: security.length
          ? i18n.t("autoUpdates.foundSecurity", { total: announced.length, security: security.length, names })
          : i18n.t("autoUpdates.found", { count: announced.length, names }),
        record: true,
        // Tlačítka v oznámení Windows: Aktualizovat vše, Zobrazit
        actions: "updates",
      });
    }
    // Instalace po každé kontrole; jinak má vlastní plán
    const afterCheck = useAutoUpdates.getState().installRepeat === "afterCheck";
    return { available: unique.length, ...(afterCheck ? await installUpdates(unique) : { queued: 0 }) };
  } finally {
    useAutoUpdates.getState().set({ checking: false });
  }
}

/** Naplánovaná instalace (každý den / ve vybrané dny): čerstvý seznam a instalace podle nastavení. */
async function runScheduledInstall() {
  useAutoUpdates.getState().set({ lastInstall: new Date().toISOString() });
  await refreshInstalled();
  await installUpdates(currentUpdatable());
}

/** Zařadí aktualizace k instalaci podle nastavení (vše / vybrané, baterie, úspora, měřené připojení). */
async function installUpdates(updatable: InstalledPackage[]): Promise<Omit<CheckResult, "available">> {
  const { autoInstall, selected, skipOnBattery, skipOnSaver, skipOnMetered, skipWhileBusy, onlyWhenIdle } = useAutoUpdates.getState();
  // Verze, jejichž automatická aktualizace už AUTO_FAILURE_LIMIT× selhala nebo potřebuje práva
  // správce (Čeká na potvrzení), zůstanou na uživateli
  const { failed, needsAdmin, firstSeen } = useUpdateHolds.getState();
  const { pausedUntil, majorManual } = useAutoUpdates.getState();
  // Pozastaveno (1 / 3 / 7 dní) – nic neinstalovat, kontrola a oznámení běží dál
  if (pausedUntil && pausedUntil > Date.now()) {
    writeLog("winget", "info", i18n.t("autoPause.skipped", { until: new Date(pausedUntil).toLocaleString(i18n.language) }));
    return { queued: 0 };
  }
  const chosen = (autoInstall === "all" ? updatable : updatable.filter((p) => selected.includes(pinKey(p)))).filter((p) => {
    const key = versionKey(p, p.availableVersion!);
    // Nová hlavní verze (OBS 32 → 33) jen na kliknutí – mění ovládání i nastavení nejčastěji
    if (majorManual && isMajorUpdate(p.installedVersion, p.availableVersion)) {
      if (!majorWarned.has(key)) {
        majorWarned.add(key);
        writeLog(p.source, "info", i18n.t("majorUpdate.skippedAuto", { name: p.name, version: p.availableVersion }));
      }
      return false;
    }
    // Verze, se kterou má komunita problémy (store/reliability.ts), počká – bezpečnostní ne, a nejvýš
    // COMMUNITY_HOLD_DAYS: hlášení jsou anonymní a falešná by jinak aktualizaci zastavila napořád
    if (holdByCommunity(p) && !isSecurityUpdate(p) && !communityHoldExpired(firstSeen[key])) {
      if (!communityWarned.has(key)) {
        communityWarned.add(key);
        writeLog(p.source, "info", i18n.t("reliability.skippedAuto", { name: p.name, version: p.availableVersion }));
      }
      return false;
    }
    return (failed[key] ?? 0) < AUTO_FAILURE_LIMIT && !needsAdmin[key];
  });
  if (autoInstall === "off" || !chosen.length || !isTauri()) {
    retryAt = null;
    return { queued: 0 };
  }
  const status = await invoke<{ onBattery: boolean; metered: boolean; batterySaver: boolean; busy: boolean; idleSeconds: number }>(
    "power_network_status",
  ).catch(() => null);
  const blocked: SkipReason | undefined =
    status?.onBattery && skipOnBattery
      ? "battery"
      : status?.batterySaver && skipOnSaver
        ? "saver"
        : status?.metered && skipOnMetered
          ? "metered"
          : // Hra, video přes celou obrazovku, prezentace – instalace by zpomalila a vyskakovala oznámení
            status?.busy && skipWhileBusy
            ? "busy"
            : // Uživatel u počítače pracuje – počkat, až bude chvíli nečinný
              status && onlyWhenIdle && status.idleSeconds < IDLE_MINUTES * 60
              ? "active"
              : undefined;
  if (blocked) {
    // Poprvé oznámit, že aktualizace čekají; pak to zkoušet znovu
    if (retryAt === null) {
      notifyEvent({
        type: "updates",
        tone: "info",
        title: null,
        message: i18n.t(`autoUpdates.waiting_${blocked}`, { count: chosen.length }),
        record: true,
      });
    }
    retryAt = Date.now() + RETRY_DELAY;
    return { queued: 0, skipped: blocked };
  }
  retryAt = null;

  const { jobs, enqueue } = useJobs.getState();
  let queued = 0;
  for (const pkg of chosen) {
    // Karta z katalogu, pokud ji aplikace má (průběh na kartě), jinak zdroj:id
    const item = currentItems.find((i) => i.pkg.source === pkg.source && i.pkg.packageId === pkg.packageId);
    const appId = item?.entry.id ?? `${pkg.source}:${pkg.packageId}`;
    if (jobs[appId]) continue;
    // Instalátor nové verze z jiného serveru (winget) – automaticky ne, jen jednou oznámit
    const change = await installerHostChange(pkg);
    if (change) {
      const key = versionKey(pkg, pkg.availableVersion!);
      if (!hostWarned.has(key)) {
        hostWarned.add(key);
        notifyEvent({
          type: "updates",
          tone: "error",
          title: item?.entry.name ?? pkg.name,
          message: i18n.t("hostChange.skipped", { version: pkg.availableVersion, from: change.from, to: change.to }),
          record: true,
        });
      }
      continue;
    }
    enqueue({
      appId,
      appName: item?.entry.name ?? pkg.name,
      source: pkg.source,
      packageId: pkg.packageId,
      kind: "update",
      // Uložené volby aplikace (jako správce, parametry…) platí i pro automatickou aktualizaci
      options: updateOptionsFor(appId, pkg, item?.entry),
      background: true,
      targetVersion: pkg.availableVersion ?? undefined,
    });
    queued++;
  }
  return { queued };
}

/** Plán kontroly / instalace z nastavení. */
function scheduleOf(task: Task): Schedule {
  const s = useAutoUpdates.getState();
  if (task === "check") {
    return s.checkRepeat === "interval"
      ? { repeat: "interval", intervalMs: INTERVAL_MS[s.interval] }
      : { repeat: s.checkRepeat, time: s.checkTime, days: s.checkDays };
  }
  return { repeat: s.installRepeat === "days" ? "days" : "daily", time: s.installTime, days: s.installDays };
}

/** Spustí úlohu, je-li na řadě; zmeškaný termín podle nastavení dožene, nebo přeskočí. */
function runIfDue(task: Task, run: () => Promise<unknown>) {
  const now = Date.now();
  const s = useAutoUpdates.getState();
  const schedule = scheduleOf(task);
  const timed = schedule.repeat !== "interval";
  const times = [task === "check" ? s.lastCheck : s.lastInstall, timed ? (task === "check" ? s.checkPlannedAt : s.installPlannedAt) : null]
    .map((t) => (t ? Date.parse(t) : null))
    .concat(skipped[task]);
  const known = times.filter((t): t is number => t !== null && !Number.isNaN(t));
  // Úloha v čase, která ještě nikdy neběžela: první termín až od teď
  if (timed && !known.length) {
    skipped[task] = now;
    return;
  }
  const due = dueTime(schedule, known.length ? Math.max(...known) : null, now);
  if (due === null) {
    catchUpAt[task] = null;
    return;
  }
  // Termín propásnutý, když HubGet neběžel nebo počítač spal
  if (due < aliveSince - 60_000) {
    const policy = s.missed;
    if (policy === "skip") {
      skipped[task] = now;
      return;
    }
    if (policy === "delay") {
      catchUpAt[task] ??= aliveSince + MISSED_DELAY;
      if (now < catchUpAt[task]!) return;
    }
  }
  catchUpAt[task] = null;
  void run();
}

/** Plánovač – připojený v hlavním rozvržení (Layout). */
export function useAutoUpdateScheduler() {
  const { items } = useInstalledItems();
  currentItems = items;

  // Nově nabízené verze – od kdy je HubGet vidí (minimální stáří u verzí, které katalog nezná)
  useEffect(() => {
    if (items.length) useUpdateHolds.getState().see(items.map((i) => i.pkg));
  }, [items]);

  // Prošlá odložení aktualizací zrušit – aktualizace se tím zase nabídne
  useEffect(() => {
    const prune = () => useUpdatePins.getState().pruneExpired();
    prune();
    const timer = window.setInterval(prune, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const tick = () => {
      const now = Date.now();
      // Probuzení ze spánku: od minulé minuty uběhlo mnohem víc
      if (now - lastTick > 3 * 60_000) aliveSince = now;
      lastTick = now;
      // Minimální stáří aktualizací přepočítat jednou za hodinu
      const holds = useUpdateHolds.getState();
      if (now - holds.clock > 60 * 60_000) holds.tick();

      const s = useAutoUpdates.getState();
      if (s.checking) return;
      if (s.autoCheck) runIfDue("check", runUpdateCheck);
      if (s.autoInstall !== "off" && s.installRepeat !== "afterCheck") runIfDue("install", runScheduledInstall);
      // Odložená instalace (baterie, měřené připojení) – zkusit znovu
      if (retryAt !== null && now >= retryAt) void installUpdates(currentUpdatable());
    };
    // První kontrola chvíli po spuštění (ať nezdržuje načtení aplikace), pak každou minutu
    const first = window.setTimeout(tick, 30_000);
    const timer = window.setInterval(tick, 60_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, []);
}
