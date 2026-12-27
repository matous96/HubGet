/**
 * Fronta operací nad balíčky.
 *
 * Operace běží souběžně – kolik najednou, určuje Nastavení → Aktualizace balíčků → Souběžné
 * operace; které spolu smí běžet, lib/jobConcurrency.ts (souběžně jen winget, sledovaná
 * a interaktivní instalace samy). Příprava úlohy (místo na disku, chybějící správce, zavření
 * běžící aplikace – s dialogy) probíhá u úloh postupně, dialogy se tak nepřekrývají. Instalace
 * MSI, která narazí na souběžnou instalaci, se zopakuje sama, až ostatní doběhnou.
 * Každá aplikace může mít v jednu chvíli nejvýš jednu
 * úlohu, klíčem je kanonické id aplikace – karta tak snadno najde svůj
 * průběh bez ohledu na to, ze kterého zdroje se instaluje.
 *
 * Výsledek každé operace (i kroky záložního zdroje) se zapíše do centra
 * oznámení (zvoneček v horní liště, store/notifications.ts) – chyby i s kódem.
 *
 * Záložní zdroj instalace: když instalace ze zvoleného zdroje selže tak, že by
 * jiný správce mohl pomoct (nefunkční odkaz v manifestu wingetu – chyba 404,
 * jiný soubor na stejné adrese, běžící jiná instalace…), HubGet nabídne
 * instalaci od dalších zapnutých správců, kteří aplikaci mají (FallbackOfferDialog).
 * Úlohy na pozadí (bez uživatele) zkusí ostatní nainstalované správce samy.
 *
 * Běžící aplikace: před instalací, aktualizací a odinstalací se zavřou její
 * procesy (prepareProcesses), po odinstalaci procesy, které ze složky aplikace
 * dál běží (endLeftoverProcesses) – instalátor by jinak narazil na chybu
 * „aplikace právě běží“ a soubory by zůstaly zamčené.
 *
 * Sledování instalace (Nastavení, nebo „Nainstalovat se sledováním“): snímek
 * disku a registru před instalací a po ní (services/tracker.ts) – po
 * odinstalaci se zaznamenané položky nabídnou ke smazání se zbytky.
 */
import { invoke } from "@tauri-apps/api/core";
import { useMemo } from "react";
import { create } from "zustand";
import { queryClient, queryKeys } from "@/app/queryClient";
import i18n from "@/i18n";
import { getSource, managers, type OperationHandle, type OperationRequest, type OperationResult } from "@/services/managers";
import { adoptedIdOf } from "./adopted";
import { checksSigner, useSigners } from "./signers";
import type { LoadedCatalog } from "@/services/catalog";
import { notifyEvent, type NotifyEventType } from "@/services/notify";
import {
  appCloseState,
  closableInBackground,
  closeApp,
  closeProcesses,
  endProcesses,
  findAppProcesses,
  findFileUsers,
  type RunningProcess,
} from "@/services/processes";
import { traceBegin, traceDiscard, traceEnd, traceKey } from "@/services/tracker";
import { languageVariant } from "@/lib/installerLanguage";
import { jobsToStart } from "@/lib/jobConcurrency";
import { recordPhaseDuration } from "@/lib/phaseEstimate";
import { isTauri } from "@/lib/tauri";
import { isOwnPackage } from "@/lib/ownPackage";
import type { InstalledPackage, InstallOptions, Job, OperationKind, OperationOutcome, OperationPhase, PackageChoice, PackageSource, SourceId } from "@/types";
import { refreshAfterOperation } from "./afterOperation";
import { appAllowed, sourceAllowed } from "./orgPolicy";
import { usePackageIndex } from "./packageIndex";
import { reportJobOutcome } from "./reliability";
import { reportInstall } from "./installStats";
import { useListFailures } from "./listFailures";
import { useToasts } from "./toasts";
import { useHistory } from "./history";
import { useLeftovers } from "./leftovers";
import { useOffloaded, type PendingOffload } from "./offloaded";
import { usePausedJobs } from "./pausedJobs";
import { useAfterBatch, useFailedBatch } from "./updateFixes";
import { useAutoUpdates } from "./autoUpdates";
import { needsPin, usePinPrompt } from "./parentalLock";
import { skipBadVersion } from "./rollback";
import { writeLog } from "./logs";
import { diskShortage } from "@/lib/diskSpace";
import { requestOf } from "@/lib/jobRequest";
import { formatSizeText } from "@/lib/utils";
import { useAppInUse } from "./appInUse";
import { useFallbackOffer } from "./fallbackOffer";
import { useInstalledVia } from "./installedVia";
import { useManagerSetup } from "./managerSetup";
import { useNotificationPrefs } from "./notificationPrefs";
import { applySecurityPolicy } from "./security";
import { activeSources, sourcePriority, useSettings } from "./settings";
import { sourceScope } from "./sourceLock";
import type { ToastTone } from "./toasts";
import { AUTO_FAILURE_LIMIT, useUpdateHolds, versionKey } from "./updateHolds";

export interface EnqueueRequest {
  appId: string;
  appName: string;
  source: SourceId;
  packageId: string;
  kind: OperationKind;
  /** Konkrétní verze (jen u instalace). */
  version?: string;
  /** Starší verze místo nainstalované novější – nejdřív odinstalovat (Job.replaceInstalled). */
  replaceInstalled?: boolean;
  /** Novější verze už je odinstalovaná – nejde-li starší nainstalovat, vrátit nejnovější (Job.restoreLatest). */
  restoreLatest?: boolean;
  /** Balíček, který se má vrátit místo zvolené verze z jiného zdroje (Job.returnTo). */
  returnTo?: PackageChoice;
  /** Vrácení aplikace, kterou HubGet odinstaloval kvůli starší verzi (Job.returning). */
  returning?: boolean;
  /** Vrácení aktualizace: po úspěchu verzi přeskočit (Job.skipVersion). */
  skipVersion?: string;
  /** Volby instalace (jako správce, interaktivně…). */
  options?: InstallOptions;
  /** Automatická aktualizace na pozadí – bez dotazů (zavření běžící aplikace, instalace správce). */
  background?: boolean;
  /** Sledovat instalaci snímkem systému („Nainstalovat se sledováním“). */
  track?: boolean;
  /** Automatická aktualizace: nabízená verze. */
  targetVersion?: string;
  /** Uvolnit aplikaci – odinstalovat a nechat nastavení (Job.offload). */
  offload?: boolean;
  /** Běžet samostatně (Job.solo). */
  solo?: boolean;
  /** Opakování už schválené operace (po zavření aplikace, souběhu MSI, pozastavení) – rodičovský zámek se znovu neptá. */
  confirmed?: boolean;
}

interface JobsState {
  /** Aktivní a čekající úlohy podle id aplikace. */
  jobs: Record<string, Job>;
  enqueue: (request: EnqueueRequest) => void;
  cancel: (appId: string) => void;
  /** Pozastaví stahování instalátoru (jen když ho stahuje HubGet sám – progress.pausable). */
  pause: (appId: string) => void;
  /** Pozastavené stahování znovu do fronty – naváže, kde skončilo (store/pausedJobs). */
  resume: (appId: string) => void;
  /** Zahodí pozastavené stahování. */
  discardPaused: (appId: string) => void;
}

// Mimo React stav – nemusí vyvolávat překreslení.
const queue: string[] = [];
const handles = new Map<string, OperationHandle>();
/**
 * Právě běžící úlohy: číslo běhu → id aplikace (souběžných může být víc – lib/jobConcurrency.ts).
 * Podle čísla běhu, ne aplikace: opakování (po zavření aplikace, po souběhu MSI) zařadí úlohu
 * stejné aplikace ještě předtím, než ta původní doběhne.
 */
const active = new Map<number, { appId: string; jobId: string; offload?: boolean }>();
let lastRun = 0;
/** Plánovač fronty (nastaví ho store) – po změně počtu souběžných operací spustit další úlohy. */
let pumpQueue: () => void = () => undefined;
/**
 * Příprava úloh jedna po druhé: místo na disku, chybějící správce a zavření běžící aplikace se
 * můžou ptát dialogem – souběžné úlohy by dialogy otevřely přes sebe.
 */
let preparing: Promise<unknown> = Promise.resolve();
function oneByOne<T>(work: () => Promise<T>): Promise<T> {
  const turn = preparing.then(work, work);
  preparing = turn.catch(() => undefined);
  return turn;
}
/** Výsledky právě probíhající dávky operací (do vyprázdnění fronty) – pro souhrnné oznámení. */
let batch: Record<OperationOutcome, number> = { success: 0, error: 0, cancelled: 0 };
/**
 * Stahování dopředu (winget.rs → prefetch_ahead): zatímco běží úlohy, další dvě ve frontě si
 * stáhnou instalátor – postupně, jedna za druhou (souběžně s právě běžící operací). Úloha, která na
 * instalátor narazí během stahování, počká, až doběhne (operations.rs → IN_FLIGHT).
 */
const AHEAD_COUNT = 2;
const aheadStarted = new Set<string>();
let aheadChain: Promise<unknown> = Promise.resolve();

function prefetchQueued() {
  if (!isTauri()) return;
  for (const appId of queue.slice(0, AHEAD_COUNT)) {
    const job = useJobs.getState().jobs[appId];
    if (!job || job.source !== "winget" || (job.kind !== "install" && job.kind !== "update") || aheadStarted.has(job.id)) continue;
    aheadStarted.add(job.id);
    const request = adoptedRequest(job, { kind: job.kind, packageId: job.packageId, version: job.version, options: applySecurityPolicy(job.options), name: job.appName });
    aheadChain = aheadChain.then(() => (useJobs.getState().jobs[appId] ? invoke("prefetch_ahead", { request }).catch(() => false) : false));
  }
}

/**
 * Aplikace v jazyce HubGetu (lib/installerLanguage.ts): u instalace a stažení z wingetu jazyková
 * varianta balíčku z katalogu („Mozilla.Firefox.cs“) – jen povolená firemními zásadami. Konkrétní
 * verze, výslovně zvolená varianta (jiné id než základní balíček) a vracená aplikace zůstanou, jak jsou.
 */
function localizeInstall(request: EnqueueRequest): Pick<EnqueueRequest, "packageId" | "options"> {
  const { appId, source, packageId, kind, options, version, returning } = request;
  if (returning || source !== "winget" || (kind !== "install" && kind !== "download") || useAutoUpdates.getState().installerLanguage !== "app") return { packageId, options };
  const language = useSettings.getState().language;
  const pkg = usePackageIndex.getState().catalog.get(appId)?.sources.find((s) => s.source === "winget" && s.packageId === packageId);
  const found = version ? null : languageVariant(pkg?.variants, language);
  const variant = found && appAllowed(source, found) ? found : null;
  return { packageId: variant ?? packageId, options };
}

/** Neúspěšné operace spuštěné uživatelem v této dávce – na konci do „Zkusit neúspěšné znovu“. */
let batchFailed: EnqueueRequest[] = [];

/**
 * Chyby, kdy instalátor ze zdroje nejde získat, ale jiný správce může aplikaci
 * mít: nefunkční odkaz (HTTP 403/404/410), jiný soubor na stejné adrese
 * (nesouhlasí kontrolní součet), jiné selhání stažení. Bez připojení
 * k internetu (network) by jiný zdroj nepomohl.
 */
const UNAVAILABLE_INSTALLER = new Set(["linkBroken", "hashMismatch", "downloadFailed"]);

/**
 * Chyby, po kterých má smysl nabídnout jiný zdroj: k nedostupnému instalátoru
 * i běžící jiná instalace (Scoop instaluje bez MSI), balíček ve zdroji chybí
 * nebo nemá instalátor pro tento počítač, instalátor sám selhal.
 * Běžící aplikaci (inUse) řeší AppInUseDialog – jiný správce by narazil taky.
 */
const OFFER_FALLBACK = new Set([...UNAVAILABLE_INSTALLER, "busy", "notFound", "noInstaller", "installerFailed", "installerCrashed"]);

/**
 * Je správce zdroje nainstalovaný? Když ne (Chocolatey, Scoop), zeptá se
 * uživatele, jestli ho nainstalovat (ManagerSetupDialog), a počká na odpověď.
 * Správce „připravujeme“ (vývojářské) nebo neznámý stav – operace to zkusí sama.
 */
async function managerReady(source: SourceId, background?: boolean): Promise<boolean> {
  const status = await queryClient
    .fetchQuery({ queryKey: queryKeys.managerStatus(source), queryFn: () => managers[source].getStatus(), staleTime: 60_000 })
    .catch(() => null);
  if (!status || status.available || status.planned) return true;
  if (background) return false;
  const installed = await useManagerSetup.getState().request(source);
  if (installed) await queryClient.invalidateQueries({ queryKey: queryKeys.managerStatus(source) });
  return installed;
}

/**
 * Další zdroje aplikace podle priority z nastavení: zapnutí správci aplikací
 * (Chocolatey, Scoop…), kteří aplikaci mají. Aplikace mimo katalog je nemá.
 */
function otherSources(job: Job): PackageSource[] {
  const entry = queryClient.getQueryData<LoadedCatalog>(queryKeys.catalog)?.catalog.packages.find((p) => p.id === job.appId);
  // Zamčený zdroj (režim jednoho zdroje v levém panelu) – jiné zdroje se nenabízejí
  if (!entry || sourceScope().lock) return [];
  const { enabledSources, preferredSource } = useSettings.getState();
  return sourcePriority(enabledSources, preferredSource)
    .filter((id) => id !== job.source && getSource(id).group === "apps")
    .map((id) => entry.sources.find((s) => s.source === id))
    .filter((s): s is PackageSource => !!s);
}

/** Je správce zdroje nainstalovaný? Stav sdílí s Nastavením (stejný klíč dotazu). */
async function managerAvailable(source: SourceId): Promise<boolean> {
  const status = await queryClient
    .fetchQuery({ queryKey: queryKeys.managerStatus(source), queryFn: () => managers[source].getStatus(), staleTime: 60_000 })
    .catch(() => null);
  return !!status?.available;
}

/**
 * Záložní zdroje pro automatický pokus (úlohy na pozadí): jen nainstalovaní správci a balíčky, u kterých
 * katalog dokládá stejného vydavatele – jinak by se bez ptaní nainstaloval cizí program stejného názvu.
 */
async function fallbackSources(job: Job): Promise<PackageSource[]> {
  const entry = queryClient.getQueryData<LoadedCatalog>(queryKeys.catalog)?.catalog.packages.find((p) => p.id === job.appId);
  if (entry?.sources.find((s) => s.source === job.source)?.unconfirmed) return [];
  const usable: PackageSource[] = [];
  for (const candidate of otherSources(job)) if (!candidate.unconfirmed && (await managerAvailable(candidate.source))) usable.push(candidate);
  return usable;
}

/** Názvy procesů bez opakování („obs64.exe, obs-ffmpeg-mux.exe“; cizí programy jménem – „Microsoft Edge“). */
const processNames = (processes: { name: string; description?: string }[]) => [...new Set(processes.map((p) => p.description ?? p.name))].join(", ");

/**
 * Před instalací, aktualizací a odinstalací zavře běžící procesy aplikace –
 * jinak instalátor běžící soubory nepřepíše (winget „inUse“, OBS u hodin):
 *  - procesy na pozadí, které aplikaci jistě patří (bez okna, okenní program),
 *    ukončí bez dotazu (Nastavení → Odinstalace a běžící aplikace) a zapíše to,
 *  - aplikaci s oknem, proces nalezený jen podle názvu a proces, který ukončit
 *    nešlo, nechá na uživateli (AppRunningDialog – zavřít jedním kliknutím).
 * Vrací false, když uživatel operaci zrušil. Úlohy na pozadí (automatické
 * aktualizace) aplikace nezavírají.
 */
/**
 * Automatická aktualizace: běží-li aplikace v okně, počká (nikdo ji nechce zavírat uprostřed
 * práce a instalátor by ji stejně nepřepsal) – zkusí se při příští kontrole. Procesy bez okna
 * (ikona u hodin, proces v paměti) se podle Nastavení ukončí jako u ruční aktualizace.
 */
async function backgroundReady(job: Job): Promise<boolean> {
  const found = await findAppProcesses(job.packageId, job.appName).catch(() => []);
  if (!found.length) return true;
  const quiet = useSettings.getState().closeBackgroundProcesses ? found.filter(closableInBackground) : [];
  if (quiet.length < found.length) return false;
  const alive = await endProcesses(quiet.map((p) => p.pid)).catch(() => quiet.map((p) => p.pid));
  if (alive.length) return false;
  writeLog(job.source, "warning", i18n.t("logs.msg.endedProcesses", { name: job.appName, processes: processNames(quiet) }));
  return true;
}

/** Nainstalovaný balíček úlohy podle posledního výpisu správců (mezipaměť dotazu „installed“). */
function installedPackageOf(job: Pick<Job, "source" | "packageId">): InstalledPackage | undefined {
  const adoptedFrom = adoptedIdOf(job);
  for (const [, data] of queryClient.getQueriesData<InstalledPackage[]>({ queryKey: queryKeys.installed })) {
    const found = data?.find((p) => p.source === job.source && (p.packageId === job.packageId || p.packageId === adoptedFrom));
    if (found) return found;
  }
  return undefined;
}

type AppRef = Pick<Job, "appId" | "source" | "packageId">;
type Presence = "there" | "gone" | "unknown";

/**
 * Je aplikace v načteném seznamu nainstalovaných? Nenačtený seznam ani výpadek či vypnutí správce nic
 * neříká. Rozhoduje i párování s kartou aplikace: jazyková varianta (Mozilla.Firefox.cs), program bez
 * id wingetu a přenosná aplikace jsou v seznamu pod jiným id, než má katalog.
 */
function presence(app: AppRef): Presence {
  if (usePackageIndex.getState().installed.has(app.appId) || installedPackageOf(app)) return "there";
  const { sources, registryOnly } = useListFailures.getState();
  const { enabledSources, userMode } = useSettings.getState();
  const listed =
    activeSources(enabledSources, userMode).includes(app.source) &&
    !sources.includes(app.source) &&
    !(app.source === "winget" && registryOnly) &&
    queryClient.getQueriesData<InstalledPackage[]>({ queryKey: queryKeys.installed }).some(([, data]) => data);
  return listed ? "gone" : "unknown";
}

const knownMissing = (app: AppRef) => presence(app) === "gone";

/** Pořadí událostí: kdy začalo načítání seznamu a od kdy pocházejí data, která teď platí. */
let listClock = 0;
const listStarted = new WeakMap<object, number>();
const listLoaded = new WeakMap<object, number>();
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== "updated" || event.query.queryKey[0] !== queryKeys.installed[0]) return;
  if (event.action.type === "fetch") listStarted.set(event.query, ++listClock);
  else if (event.action.type === "success" && !event.action.manual) listLoaded.set(event.query, listStarted.get(event.query) ?? 0);
});

/**
 * Zjistí znovu, co je nainstalované, a řekne, jestli je tam aplikace. Platí jen seznam, který se začal
 * načítat až teď: konec jiné úlohy načítání zruší a vrátí starý (refreshAfterOperation).
 */
async function freshPresence(app: AppRef): Promise<Presence> {
  const since = ++listClock;
  for (let i = 0; i < FRESH_LIST_TRIES; i++) {
    await queryClient.refetchQueries({ queryKey: queryKeys.installed }, { cancelRefetch: false });
    const lists = queryClient.getQueryCache().findAll({ queryKey: queryKeys.installed });
    if (!lists.length || !lists.every((list) => (listLoaded.get(list) ?? 0) > since)) {
      await sleep(300);
      continue;
    }
    // Párování s kartou z tohohle seznamu dopočítá React až teď – do té doby platí ze starého
    const index = usePackageIndex.getState().installed;
    for (let j = 0; j < 20 && !installedPackageOf(app) && usePackageIndex.getState().installed === index; j++) await sleep(50);
    return presence(app);
  }
  return "unknown";
}
const FRESH_LIST_TRIES = 6;

/**
 * Požadavek pro správce u převzatého programu: aktualizace = instalace nejnovější verze přes
 * winget (instalátor ji nainstaluje přes starou – winget program pod id balíčku nezná, `upgrade`
 * by ho nenašel), odinstalace a oprava přes původní záznam ve Windows.
 */
function adoptedRequest(job: Job, request: OperationRequest): OperationRequest {
  const arp = adoptedIdOf(job);
  if (!arp) return request;
  if (job.kind === "update") return { ...request, kind: "install", version: undefined };
  if (job.kind === "uninstall" || job.kind === "repair") return { ...request, packageId: arp };
  return request;
}

/**
 * Záloha nastavení aplikace (AppData) před aktualizací – při vrácení aktualizace se obnoví
 * i ono (settings_backup.rs). Nastavení „Zálohovat nastavení aplikací“; chyba aktualizaci nezastaví.
 */
async function backupSettings(job: Job) {
  const version = installedPackageOf(job)?.installedVersion;
  if (!isTauri() || !version || !useSettings.getState().backupSettings) return;
  const result = await saveSettings(job, version, false);
  if (result?.outcome === "partial") writeLog(job.source, "warning", i18n.t("logs.msg.settingsBackupPartial", { name: job.appName }));
}

/** Záloha nastavení; `offload` = před uvolněním aplikace (zvlášť, platí až po odinstalaci). Null = nepovedla se. */
function saveSettings(job: Job, version: string, offload: boolean) {
  const waiting = useOffloaded.getState().items[job.appId];
  return invoke<{ outcome: string }>("settings_backup", {
    appId: job.appId,
    name: job.appName,
    packageId: job.packageId,
    version,
    offload,
    waiting: waiting?.backup ? waiting.version : null,
  }).catch((error) => {
    writeLog(job.source, "warning", i18n.t("logs.msg.settingsBackupFailed", { name: job.appName, error: String(error) }));
    return null;
  });
}

/**
 * Uvolnit aplikaci: nastavení zálohovat vždy (i s vypnutou zálohou před aktualizací) –
 * odinstalátor ho mohl smazat; po Nainstalovat znovu se vrátí (restoreOffloaded).
 */
async function offloadBackup(job: Job): Promise<boolean> {
  const version = installedPackageOf(job)?.installedVersion;
  if (!version) return false;
  const { pending, begin } = useOffloaded.getState();
  const request = requestOf(job);
  const earlier = pending[job.appId]?.backup ? pending[job.appId] : undefined;
  // Skončilo před chvílí: odinstalátor mezitím mohl část nastavení smazat – platí záloha z té doby
  if (earlier?.version === version && Date.now() - earlier.at < REUSE_BACKUP_MS) {
    begin(job.appId, { ...earlier, request });
    return true;
  }
  const outcome = isTauri() ? (await saveSettings(job, version, true))?.outcome : "nothing";
  if (outcome === "saved") begin(job.appId, { request, version, backup: true, at: Date.now() });
  // Aplikace žádné nastavení v AppData nemá – není co ztratit (ani dřívější záloha)
  else if (outcome === "nothing") begin(job.appId, earlier ? { ...earlier, request } : { request, version, backup: false, at: Date.now() });
  // Nepovedená záloha připravenou zahodila; příliš velké nastavení se ani nezačalo kopírovat
  else if (outcome !== "tooLarge") useOffloaded.getState().settle(job.appId);
  return outcome === "saved" || outcome === "nothing";
}
/** Jak dlouho po nepovedeném uvolnění platí jeho záloha i pro další pokus (než je jisté, že odinstalátor neběží). */
const REUSE_BACKUP_MS = 60_000;

/** Hlavní program aplikace a stav jeho podpisu (signatures.rs → check_signatures). */
interface AppSignature {
  status: "signed" | "unsigned" | "invalid" | "unknown";
  file: string | null;
}

async function mainProgram(job: Job): Promise<AppSignature | null> {
  if (!isTauri()) return null;
  const result = await invoke<AppSignature[]>("check_signatures", { apps: [{ packageId: job.packageId, name: job.appName }] }).catch(() => null);
  return result?.[0] ?? null;
}

/** Za jak dlouho po aktualizaci kontrolovat program (zápisy instalátoru, první spuštění aplikace). */
const POST_CHECK_MS = 15_000;

/**
 * Kontrola po aktualizaci: hlavní program aplikace, který před aktualizací existoval, musí být
 * na místě, a když byl podepsaný, musí mít platný podpis. Jinak varování s radou vrátit aplikaci
 * na předchozí verzi (detail aplikace → Vrátit). Bez nálezu jen záznam do protokolu.
 */
async function checkAfterUpdate(job: Job, before: AppSignature) {
  if (!before.file) return;
  await sleep(POST_CHECK_MS);
  const after = await mainProgram(job);
  if (!after) return;
  const problem = after.status === "unknown" || !after.file ? "missing" : before.status === "signed" && after.status === "invalid" ? "invalid" : before.status === "signed" && after.status === "unsigned" ? "unsigned" : null;
  if (!problem) {
    writeLog(job.source, "info", i18n.t("postCheck.ok", { name: job.appName }));
    return;
  }
  const message = i18n.t(`postCheck.${problem}`, { name: job.appName, file: before.file });
  writeLog(job.source, "warning", message);
  notifyEvent({ type: "info", tone: "error", title: job.appName, message, toast: message, record: { kind: job.kind, source: job.source, appId: job.appId } });
}

/**
 * Konec rozdělaného uvolnění aplikace. Odinstalovala se: zapamatovat, že její záloha platí, a oznámit, že
 * nastavení zůstalo (na pozadí stačí běžné oznámení o odinstalaci). Jinak připravenou zálohu zahodit.
 * Když zálohu nejde dokončit, říct to vždy – slib uloženého nastavení by neplatil.
 */
async function finishOffload(appId: string, done: boolean, onRequest = false) {
  const info = useOffloaded.getState().pending[appId];
  if (!info) return;
  // Dvakrát by se zahodila záloha, která už platí
  const running = finishing.get(info) ?? endOffload(appId, info, done, onRequest);
  finishing.set(info, running);
  await running;
}
/** Uvolnění, která se právě dokončují. */
const finishing = new WeakMap<PendingOffload, Promise<void>>();

async function endOffload(appId: string, info: PendingOffload, done: boolean, onRequest: boolean) {
  const { appName: name, source, background } = info.request;
  const saved =
    info.backup &&
    (await invoke("settings_offload_finish", { appId, version: info.version, done }).then(
      () => true,
      (error) => {
        writeLog(source, "warning", i18n.t("logs.msg.settingsBackupFailed", { name, error: String(error) }));
        return false;
      },
    ));
  const { items, settle } = useOffloaded.getState();
  if (!done) return settle(appId);
  const waiting = items[appId]?.backup ? items[appId] : undefined;
  // Bez nové zálohy (aplikace teď žádné nastavení nemá) zůstává ta z dřívějšího uvolnění
  settle(appId, waiting && !saved ? { ...waiting, at: Date.now() } : { version: info.version, backup: saved, at: Date.now(), ...(onRequest && { onRequest }) });
  if (info.backup && !saved) return useToasts.getState().push("error", i18n.t("offload.unfinished", { name }));
  const message = i18n.t(waiting && saved ? "offload.doneReplaced" : "offload.done", { name });
  writeLog(source, "info", message);
  if (!background) useToasts.getState().push("success", message);
}

/**
 * Před další operací s aplikací rozhodne o jejím rozdělaném uvolnění (zrušeném, nebo když HubGet
 * mezitím skončil) – operace by ji jinak změnila. True = odinstalátor doběhl, aplikace je pryč.
 */
async function settleOffload(job: Job): Promise<boolean> {
  const current = () => useOffloaded.getState().pending[job.appId];
  if (job.kind === "download" || !current()) return false;
  // Právě se zahazuje nebo dokončuje – další uvolnění by převzalo zálohu, která zmizí
  await finishing.get(current());
  const pending = current();
  if (!pending) return presence(job) === "gone";
  const state = await freshPresence(pending.request);
  // Seznam nejde načíst: kdo ji instaluje, tomu nejspíš chybí. Jisté to není – nastavení jen na požádání
  const guess = state === "unknown" && job.kind === "install" && presence(pending.request) === "unknown";
  if (state === "gone" || guess) await finishOffload(job.appId, true, guess);
  // Obyčejná odinstalace a vrácení verze aplikaci odeberou samy – záloha už k ničemu není. Jinak
  // odinstalátor možná teprve dobíhá: další uvolnění zálohu převezme (offloadBackup), po jiné
  // operaci rozhodne watchOffload
  else if (state === "there" && !job.offload && (job.kind === "uninstall" || job.replaceInstalled)) await finishOffload(job.appId, false);
  return state === "gone";
}

/**
 * Uvolnění skončilo jinak než úspěchem, nebo ho nedokončila operace po něm: chvíli počkat, jestli
 * odinstalátor nedoběhne, a pak rozhodnout o záloze. `ended` = uvolnění skončilo právě teď.
 */
function watchOffload(appId: string, ended = false) {
  const pending = useOffloaded.getState().pending[appId];
  if (!pending || interruptedWatch.has(appId) || useJobs.getState().jobs[appId] || [...active.values()].some((run) => run.appId === appId)) return;
  if (ended) useOffloaded.getState().begin(appId, { ...pending, at: Date.now() });
  void watchInterrupted(pending.request, () => void finishOffload(appId, true), () => void finishOffload(appId, false));
}

/** Rozdělaná uvolnění z minula (HubGet skončil dřív, než bylo jasné, jak dopadla). */
export function resumeOffloads() {
  for (const appId of Object.keys(useOffloaded.getState().pending)) watchOffload(appId);
}
// Až je načtený seznam i celý katalog – bez karet by aplikace pod jiným id vypadala jako odinstalovaná
const stopWaiting = usePackageIndex.subscribe(({ catalog, installed, partial }) => {
  if (!catalog.size || partial || !installed.size) return;
  stopWaiting();
  resumeOffloads();
});

/** Aplikace, kterým se nastavení právě vrací – po instalaci samo a zároveň z nabídky by si složky braly navzájem. */
const restoring = new Set<string>();

/**
 * Uvolněná aplikace je zase nainstalovaná: nastavení ze zálohy zpět na místo – hned po instalaci,
 * nebo na požádání z nabídky aplikace. Když to nejde (aplikace běží), záznam zůstane.
 */
export async function restoreOffloaded(app: Pick<Job, "appId" | "appName" | "source">) {
  const { items, remove, setOnRequest } = useOffloaded.getState();
  const offloaded = items[app.appId];
  if (!offloaded || restoring.has(app.appId)) return;
  // V AppData nic nebylo – není co vracet
  if (!offloaded.backup || !isTauri()) return remove(app.appId);
  restoring.add(app.appId);
  const restored = await invoke<boolean>("settings_restore", { appId: app.appId, version: offloaded.version, offload: true }).catch((error) => {
    writeLog(app.source, "warning", `${app.appName}: ${String(error)}`);
    return null;
  });
  restoring.delete(app.appId);
  if (restored === null) setOnRequest(app.appId);
  // Aplikaci mezitím uživatel uvolnil znovu – její nová záloha teprve čeká
  else if (useOffloaded.getState().items[app.appId]?.at === offloaded.at) remove(app.appId);
  reportOffloadedSettings(app, restored ? "restored" : restored === null ? "restoreFailed" : "restoreMissing");
}

/** Co je s nastavením uvolněné aplikace: vrácené, zatím ne, záloha chybí, nebo čeká na uživatele. */
function reportOffloadedSettings(app: Pick<Job, "appId" | "appName" | "source">, state: "restored" | "restoreFailed" | "restoreMissing" | "waiting") {
  const message = i18n.t(`offload.${state}`, { name: app.appName });
  const tone = state === "restored" ? "success" : state === "waiting" ? "info" : "error";
  writeLog(app.source, tone === "error" ? "warning" : "info", message);
  notifyEvent({ type: "info", tone, title: app.appName, message, toast: message, record: { kind: "install", source: app.source, appId: app.appId } });
}

/** Po vrácení aktualizace obnoví nastavení zálohované před ní (je-li záloha k této verzi). */
async function restoreSettings(job: Job, version: string) {
  if (!isTauri()) return;
  const restored = await invoke<boolean>("settings_restore", { appId: job.appId, version, offload: false }).catch((error) => {
    writeLog(job.source, "warning", `${job.appName}: ${String(error)}`);
    return null;
  });
  // Záloha k této verzi není
  if (restored === false) return;
  const message = i18n.t(restored ? "rollback.settingsRestored" : "rollback.settingsFailed", { name: job.appName, version });
  writeLog(job.source, restored ? "info" : "warning", message);
  notifyEvent({ type: "info", tone: restored ? "success" : "error", title: job.appName, message, toast: message, record: { kind: job.kind, source: job.source, appId: job.appId } });
}

/**
 * Kdy po zrušené odinstalaci zkontrolovat, jestli aplikace přesto nezmizela (pauzy mezi kontrolami).
 * Hned po zrušení ji HubGet vrátí sám; později ji už mohl odinstalovat i uživatel ve Windows, proto
 * jen řekne, kde ji vrátit.
 */
const INTERRUPTED_CHECKS = [
  { wait: 4_000, bringBack: true },
  { wait: 8_000, bringBack: true },
  { wait: 15_000, bringBack: false },
  { wait: 30_000, bringBack: false },
];
/** Aplikace, u kterých se to právě hlídá – jen jednou, a dokud si uživatel nezvolí něco jiného. */
const interruptedWatch = new Map<string, object>();

/**
 * Zrušená nebo neúspěšná odinstalace: ukončit jde jen správce – odinstalátor (NSIS se spouští znovu
 * z dočasné složky, MSI běží ve službě) může práci dokončit i bez něj. Chvíli hlídat, jestli aplikace
 * nezmizí (`gone`, `soon` = hned po zrušení), nebo je jisté, že zůstala (`stayed`).
 */
async function watchInterrupted(app: AppRef, gone: (soon: boolean) => void, stayed?: () => void) {
  const watch = {};
  interruptedWatch.set(app.appId, watch);
  // Každá další operace uživatele s aplikací hlídání ukončí (enqueue)
  const watched = () => interruptedWatch.get(app.appId) === watch;
  let state: Presence = "unknown";
  for (const check of INTERRUPTED_CHECKS) {
    await sleep(check.wait);
    if (!watched()) return;
    state = await freshPresence(app);
    if (!watched()) return;
    // Stahuje se jen instalátor téže aplikace – vrátit ji až potom
    if (state !== "gone" || (check.bringBack && useJobs.getState().jobs[app.appId])) continue;
    interruptedWatch.delete(app.appId);
    return gone(check.bringBack);
  }
  interruptedWatch.delete(app.appId);
  if (state === "there") stayed?.();
}

/** Operace na pozadí, kterou backend nespustil (nebo nezopakoval), protože by potřebovala dialog UAC. */
const needsAdminLater = (job: Job, result: OperationResult) => !!job.background && result.errorKey === "needsAdmin";

/**
 * Operace, které po chybě „aplikace běží“ (winget inUse) fronta sama zopakovala po zavření
 * aplikace – podruhé už se nezkouší, nabídne se dialog (AppInUseDialog).
 */
const inUseRetried = new Set<string>();
const inUseKey = (job: Job) => `${job.source}:${job.packageId}:${job.kind}`;

/** Jak dlouho čekat, až uživatel uloží práci a aplikaci zavře; pak se operace zruší (fronta stojí). */
const CLOSE_WAIT_LIMIT_MS = 15 * 60_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Záznam do protokolu a oznámení (v rohu okna a ve zvonečku) o zavírání aplikace. */
function reportClosing(job: Job, key: "appClosed" | "otherAppsClosed" | "appClosing" | "appCloseTimeout", params: Record<string, string>) {
  writeLog(job.source, key === "appClosed" || key === "otherAppsClosed" ? "warning" : "info", i18n.t(`logs.msg.${key}`, params));
  notifyEvent({
    type: "info",
    tone: "info",
    title: job.appName,
    message: i18n.t(`notifications.${key}`, params),
    toast: i18n.t(`toast.${key}`, params),
    record: { kind: job.kind, source: job.source, appId: job.appId },
  });
}

/**
 * Zavře běžící aplikaci bez dialogu HubGetu a bez ztráty rozdělané práce
 * (Nastavení „Zavírat běžící aplikace bez dotazu“, výchozí): backend ji požádá
 * o zavření jako křížkem; co se schová k hodinám nebo zamrzne, ukončí natvrdo.
 * Aplikace, která se ptá na uložení (Word, grafický editor…), zůstane běžet –
 * karta ukazuje „Čeká na zavření aplikace“ a operace pokračuje, až ji uživatel
 * zavře (zbylé procesy bez okna pak natvrdo). `onWaiting` přepne kartu do čekání.
 * False = operace se nespustí (uživatel ji zrušil, nebo vypršelo čekání).
 * `retry`: po chybě „aplikace běží“ – aplikace se ptá na uložení → nečekat (nabídne se dialog).
 * `closed`: oznámení o zavření – aplikace sama, nebo cizí programy, které držely její soubory.
 */
async function closeRunningApp(
  job: Job,
  found: RunningProcess[],
  onWaiting?: () => void,
  closed: "appClosed" | "otherAppsClosed" = "appClosed",
): Promise<boolean> {
  const pids = found.map((p) => p.pid);
  let state = await closeApp(pids).catch(() => ({ alive: pids, waiting: [] as number[] }));
  const params = { name: job.appName, processes: "" };
  if (state.waiting.length) {
    if (!onWaiting) return false;
    onWaiting();
    reportClosing(job, "appClosing", params);
    const deadline = Date.now() + CLOSE_WAIT_LIMIT_MS;
    while (state.alive.length) {
      await sleep(1000);
      // Uživatel úlohu zrušil (aplikace už může mít novou)
      if (useJobs.getState().jobs[job.appId]?.id !== job.id) return false;
      state = await appCloseState(state.alive).catch(() => state);
      // Okno zavřel (nebo zamrzlo) – co zůstalo bez okna (ikona u hodin, pomocné procesy), natvrdo
      if (state.alive.length && !state.waiting.length) {
        state = { alive: await closeProcesses(state.alive, true).catch(() => state.alive), waiting: [] };
        break;
      }
      if (Date.now() > deadline) {
        reportClosing(job, "appCloseTimeout", params);
        return false;
      }
    }
  }
  const ended = found.filter((p) => !state.alive.includes(p.pid));
  if (ended.length) reportClosing(job, closed, { ...params, processes: processNames(ended) });
  return true;
}

/**
 * Chyba „aplikace běží“ se zavíráním bez dotazu: aplikace mohla naběhnout až během
 * operace, nebo ji předem nešlo najít – zavřít ji a operaci jednou zopakovat, bez
 * dialogu. Když se aplikace ptá na uložení práce, nic se nezavře a nabídne se dialog.
 *
 * Chyba „soubory aplikace drží jiný program“ (inUseByOther): ten se zavře stejně a operace
 * se zopakuje. Nejčastěji je to jen pomocný proces bez okna – služba kamery v Edgi nebo
 * v aplikaci Claude s načtenou virtuální kamerou OBS; jeho ukončení okno programu nezavře
 * a program si službu spustí znovu. Takové procesy zavře i automatická aktualizace na pozadí;
 * program s oknem jen aktualizace spuštěná uživatelem (na pozadí se počká na příští pokus).
 * True = zařazeno znovu.
 */
async function retryAfterClosing(job: Job, result: OperationResult, request: EnqueueRequest, enqueue: (request: EnqueueRequest) => void): Promise<boolean> {
  const retried = inUseRetried.delete(inUseKey(job));
  const otherApps = result.errorKey === "inUseByOther";
  if (retried || result.outcome !== "error" || (result.errorKey !== "inUse" && !otherApps)) return false;
  const settings = useSettings.getState();
  if (!(job.background ? settings.closeBackgroundProcesses : settings.forceCloseRunning)) return false;
  if (otherApps) {
    const found = await findFileUsers(job.packageId, job.appName).catch(() => []);
    if (!found.length || (job.background && found.some((p) => p.visible))) return false;
    if (!(await closeRunningApp(job, found, undefined, "otherAppsClosed"))) return false;
  } else {
    if (job.background) return false;
    const found = await findAppProcesses(job.packageId, job.appName).catch(() => []);
    if (!found.length || !(await closeRunningApp(job, found))) return false;
  }
  inUseRetried.add(inUseKey(job));
  // Neúspěšný pokus do historie nepatří – zapíše se až opakování
  useHistory.getState().remove(job.id);
  // Pomocné procesy (služba kamery v Edgi / Claude) se po ukončení do pár sekund spustí znovu –
  // při opakování je backend ukončuje po celou dobu operace (running::HolderWatch)
  enqueue({ ...request, ...(otherApps && { options: { ...request.options, closeFileUsers: true } }), confirmed: true });
  return true;
}

async function prepareProcesses(job: Job, onWaiting: () => void): Promise<boolean> {
  if (job.background || job.kind === "download") return true;
  const found = await findAppProcesses(job.packageId, job.appName).catch(() => []);
  if (!found.length) return true;
  // „Zavírat běžící aplikace bez dotazu“ (výchozí): zavřít bez dialogu, s ohledem na neuloženou
  // práci – stejné procesy, jaké by dialog nabídl ukončit (i nalezené jen podle názvu: aplikace
  // v Electronu jako Claude nebo Discord nemají v registru složku instalace)
  if (useSettings.getState().forceCloseRunning) return closeRunningApp(job, found, onWaiting);
  let remaining = found;
  const quiet = useSettings.getState().closeBackgroundProcesses ? found.filter(closableInBackground) : [];
  if (quiet.length) {
    const alive = await endProcesses(quiet.map((p) => p.pid)).catch(() => quiet.map((p) => p.pid));
    const ended = quiet.filter((p) => !alive.includes(p.pid));
    if (ended.length) {
      const params = { name: job.appName, processes: processNames(ended) };
      writeLog(job.source, "warning", i18n.t("logs.msg.endedProcesses", params));
      notifyEvent({
        type: "info",
        tone: "info",
        title: job.appName,
        message: i18n.t("notifications.endedProcesses", params),
        toast: i18n.t("toast.endedProcesses", params),
        record: { kind: job.kind, source: job.source, appId: job.appId },
      });
    }
    remaining = found.filter((p) => !ended.includes(p));
  }
  if (!remaining.length) return true;
  return useAppInUse.getState().ask({ appName: job.appName, kind: job.kind, processes: remaining });
}

/**
 * Po odinstalaci ukončí procesy, které ze složky aplikace dál běží (rezidentní
 * proces, pomocník u hodin) – držely by soubory a příští instalace by narazila.
 * Jen procesy ze složky instalace (backend si ji pamatuje z doby před
 * odinstalací), ne procesy nalezené jen podle názvu.
 */
async function endLeftoverProcesses(job: Job) {
  const found = (await findAppProcesses(job.packageId, job.appName).catch(() => [])).filter((p) => p.certain);
  if (!found.length) return;
  const alive = await endProcesses(found.map((p) => p.pid)).catch(() => found.map((p) => p.pid));
  const ended = found.filter((p) => !alive.includes(p.pid));
  if (ended.length) writeLog(job.source, "warning", i18n.t("logs.msg.endedLeftoverProcesses", { name: job.appName, processes: processNames(ended) }));
}

/** Sledovat instalaci / aktualizaci snímkem systému? (Nastavení, nebo výslovně u úlohy) */
const shouldTrack = (job: Job) =>
  isTauri() && (job.kind === "install" || job.kind === "update") && (!!job.track || useSettings.getState().trackInstalls);

/**
 * Dokončí sledování: po úspěchu uloží rozdíl snímků k aplikaci, jinak snímek
 * zahodí. Instalátory (Squirrel, NSIS) dopisují ještě chvíli po návratu
 * správce – druhý snímek proto počká; fronta mezitím další instalaci nespustí.
 */
async function finishTrace(token: number, job: Job, success: boolean) {
  try {
    if (!success) return await traceDiscard(token);
    await new Promise((r) => setTimeout(r, 3000));
    const count = await traceEnd(token, traceKey(job.source, job.packageId), job.appName);
    if (count) writeLog(job.source, "info", i18n.t("logs.msg.traced", { name: job.appName, count }));
  } catch (error) {
    console.warn("Sledování instalace selhalo:", error);
  }
}

/** Nabídne instalaci z jiného zdroje (FallbackOfferDialog); u nenainstalovaného správce s poznámkou. */
async function offerFallback(job: Job, error: string, sources: PackageSource[]) {
  const candidates = await Promise.all(sources.map(async (source) => ({ source, ready: await managerAvailable(source.source) })));
  useFallbackOffer.getState().open({ appId: job.appId, appName: job.appName, failedSource: job.source, error, candidates });
}

export const useJobs = create<JobsState>()((set, get) => {
  /** Upraví jednu úlohu (pokud ještě existuje). */
  const patch = (appId: string, changes: Partial<Job>) => {
    const job = get().jobs[appId];
    if (job) set({ jobs: { ...get().jobs, [appId]: { ...job, ...changes } } });
  };

  const remove = (appId: string) => {
    const rest = { ...get().jobs };
    delete rest[appId];
    set({ jobs: rest });
  };

  /**
   * Jeden pokus úlohy u správce jejího zdroje: spustí operaci a zapíše ji do historie. `whole` = operace, jejíž je tohle jen krok
   * (odinstalace před starší verzí): neúspěch kroku se zapíše jako neúspěch celku, aby se z historie
   * zopakoval celek, ne samotná odinstalace.
   */
  const attempt = async (job: Job, whole: Job = job): Promise<OperationResult> => {
    const startedAt = new Date().toISOString();
    // Aktualizace: verze před ní a nabízená verze – v historii kvůli „Vrátit na předchozí verzi“
    const before = job.kind === "update" ? installedPackageOf(job) : undefined;
    // Tiché oznámení o běžící operaci (jen s předvolbou, v okně nic – průběh je na kartě)
    notifyEvent({
      type: "progress",
      tone: "info",
      title: job.appName,
      message: i18n.t("notifications.progress", { kind: i18n.t(`history.kind.${job.kind}`), source: getSource(job.source).label }),
      toast: false,
    });
    // Začátek aktuální fáze – odhad procent u instalace a její skutečná délka pro příště
    // (bez zúžení typu na null – mění se v callbacku)
    let phase = null as OperationPhase | null;
    let phaseSince = Date.now();
    // Stahovalo se – instalace na kartě pokračuje v jednom procentu za stahováním
    let downloaded = false;
    // Vydavatel minulého instalátoru (store/signers.ts) – jiný nebo chybějící podpis backend zastaví
    const signerKey = `${job.source}:${job.packageId}`;
    const expectedSigner = checksSigner(job.source, job.kind) ? useSigners.getState().known[signerKey] : undefined;
    // Uživatel povolil tuhle verzi, i když podpis nejde ověřit – jiného vydavatele backend zastaví dál
    const signerVersion = job.version ?? job.targetVersion ?? before?.availableVersion ?? undefined;
    const allowUnverified = !!expectedSigner && useSigners.getState().allowsUnverified(signerKey, signerVersion);
    const options = expectedSigner !== undefined ? { ...job.options, expectedSigner, ...(allowUnverified && { allowUnverified }) } : job.options;
    const handle = managers[job.source].startOperation(
      // Vlastní argumenty, příkazy před / po instalaci a „jako správce“ jen podle Nastavení → Oprávnění správce
      adoptedRequest(job, {
        kind: job.kind,
        packageId: job.packageId,
        version: job.version,
        options: applySecurityPolicy(options),
        name: job.appName,
        background: job.background,
      }),
      (progress) => {
        if (progress.phase !== phase) {
          // Délka stahování pro příště – podíl stahování na celkovém procentu
          if (phase === "downloading") recordPhaseDuration(job, phase, Date.now() - phaseSince);
          phase = progress.phase;
          phaseSince = Date.now();
        }
        if (progress.phase === "downloading") downloaded = true;
        patch(job.appId, { progress: { ...progress, since: phaseSince, downloaded } });
      },
    );
    handles.set(job.appId, handle);
    let result = await handle.done;
    handles.delete(job.appId);
    // Odinstalátor ohlásil chybu, ale aplikaci odebral. Uvolnění by přišlo o zálohu nastavení a při
    // instalaci starší verze by aplikace zmizela bez náhrady – platí, co je v počítači
    // Kvůli běžící aplikaci odinstalátor ani nezačal – zavřít ji a zkusit znovu hned, bez načítání seznamu
    const running = result.errorKey === "inUse" || result.errorKey === "inUseByOther";
    if (result.outcome === "error" && !running && job.kind === "uninstall" && (job.offload || whole !== job) && (await freshPresence(job)) === "gone") {
      writeLog(job.source, "warning", i18n.t("logs.msg.uninstalledAnyway", { name: job.appName, error: result.error ?? "" }));
      result = { outcome: "success" };
    }
    // Vydavatel instalátoru: zapamatovat po úspěchu, zastavenou změnu nabídnout k přijetí v detailu
    if (checksSigner(job.source, job.kind) && result.signer !== undefined) {
      if (result.outcome === "success") useSigners.getState().remember(signerKey, result.signer);
      else if (expectedSigner !== undefined && (result.errorKey === "signerChanged" || result.errorKey === "signatureMissing")) {
        useSigners.getState().markChanged(signerKey, { from: expectedSigner, to: result.signer, version: job.targetVersion ?? before?.availableVersion ?? undefined });
      }
    }
    // Podpis nešlo ověřit (instalátor nešel předem stáhnout) – v detailu aplikace jde jednou povolit
    if (expectedSigner && result.errorKey === "signatureUnverified") {
      useSigners.getState().markChanged(signerKey, { from: expectedSigner, to: "", unverified: true, version: signerVersion });
    }
    if (result.outcome === "success" && phase) recordPhaseDuration(job, phase, Date.now() - phaseSince);
    // Na pozadí přeskočeno kvůli právům správce – nic neproběhlo, do historie operací nepatří
    if (needsAdminLater(job, result)) return result;
    // Pozastavené stahování do historie nepatří – úloha bude pokračovat
    if (result.paused) return result;

    const recorded = result.outcome === "success" ? job : whole;
    useHistory.getState().add({
      id: recorded.id,
      appId: job.appId,
      appName: job.appName,
      source: job.source,
      packageId: job.packageId,
      kind: recorded.kind,
      version: recorded.version,
      ...(recorded.track && { track: true }),
      // Z historie se rozhoduje znovu podle toho, co je právě nainstalované (knownMissing)
      ...(recorded.version && (recorded.replaceInstalled || recorded.restoreLatest) && { replaceInstalled: true, returnTo: recorded.returnTo }),
      ...(recorded.skipVersion && { skipVersion: recorded.skipVersion }),
      ...(recorded.offload && { offload: true }),
      ...(before?.installedVersion && { fromVersion: before.installedVersion }),
      ...((job.targetVersion ?? before?.availableVersion) && { toVersion: job.targetVersion ?? before?.availableVersion ?? undefined }),
      options: recorded.options,
      outcome: result.outcome,
      error: result.error,
      ...(result.errorKey && { errorKey: result.errorKey }),
      background: job.background,
      startedAt,
      finishedAt: new Date().toISOString(),
    });
    return result;
  };

  /**
   * Novější verzi už HubGet odinstaloval a starší se nedoinstalovala (chyba, nebo ji uživatel zrušil) –
   * aplikace nesmí zmizet: nainstalovat zpátky nejnovější, jako samostatnou úlohu s vlastním výsledkem,
   * kterou jde pozastavit i zrušit.
   */
  const bringBack = (request: EnqueueRequest) => {
    const { appId, appName } = request;
    const { source, packageId, options } = request.returnTo ?? request;
    useToasts.getState().push("info", i18n.t("rollback.bringBack", { name: appName }));
    get().enqueue({ appId, appName, source, packageId, kind: "install", options, returning: true, confirmed: true });
  };

  /** Aplikace zůstala odinstalovaná (uživatel zrušil i její vracení) – říct, kde ji vrátit (jen aplikace z katalogu). */
  const reportLeftOut = ({ appId, appName, source }: Pick<Job, "appId" | "appName" | "source">) => {
    const message = i18n.t(usePackageIndex.getState().catalog.has(appId) ? "rollback.leftOut" : "rollback.leftOutPlain", { name: appName });
    notifyEvent({ type: "info", tone: "info", title: appName, message, toast: message, record: { kind: "uninstall", source, appId } });
  };

  /** Úloha běží sama – sledovaná instalace (snímek systému), interaktivní, opakování po souběhu MSI. */
  const runsAlone = (job: Job) => shouldTrack(job) || !!job.options?.interactive || !!job.solo;

  /**
   * Spustí z fronty tolik úloh, kolik dovolí Nastavení a pravidla souběhu (lib/jobConcurrency.ts);
   * volá se po zařazení úlohy a po skončení každé běžící.
   */
  const pump = () => {
    pumpQueue = pump;
    for (const appId of [...queue]) if (!get().jobs[appId]) queue.splice(queue.indexOf(appId), 1);
    // Běžící = úloha, která pořád patří svému běhu (zrušená a znovu zařazená aplikace je nová úloha)
    const running: Job[] = [];
    for (const { appId, jobId } of active.values()) {
      const job = get().jobs[appId];
      if (job && job.id === jobId && !running.includes(job)) running.push(job);
    }
    const queued = queue.map((id) => get().jobs[id]).filter((j): j is Job => !!j);
    for (const job of jobsToStart(queued, running, useAutoUpdates.getState().parallelJobs, runsAlone)) {
      queue.splice(queue.indexOf(job.appId), 1);
      const run = ++lastRun;
      active.set(run, { appId: job.appId, jobId: job.id });
      void startJob(run, job.appId);
    }
  };

  /**
   * Spustí úlohu. Nečekaná chyba (dialog, oznámení…) frontu nezastaví: úloha se vyřadí
   * a pokračuje se dalšími – jinak by zůstala „běžící“ a zabírala místo ve frontě.
   */
  const startJob = async (run: number, appId: string) => {
    try {
      await runJob(run, appId);
    } catch (error) {
      console.error("Fronta operací:", error);
      // Jen vlastní úlohu – ne novou úlohu téže aplikace, zařazenou po zrušení této
      if (get().jobs[appId]?.id === active.get(run)?.jobId) {
        handles.delete(appId);
        remove(appId);
      }
    } finally {
      const { offload } = active.get(run) ?? {};
      active.delete(run);
      watchOffload(appId, offload);
      if (!queue.length && !active.size) endBatch();
      pump();
    }
  };

  /**
   * Konec dávky (fronta prázdná, nic neběží – i když poslední úloha skončila dřív, přeskočením nebo
   * zrušením): souhrnné oznámení, nabídka Zkusit neúspěšné znovu, Po dokončení uspat / vypnout.
   */
  const endBatch = () => {
    const total = batch.success + batch.error + batch.cancelled;
    if (useNotificationPrefs.getState().batchSummary && total > 1) {
      notifyEvent({
        type: "summary",
        tone: batch.error ? "error" : "success",
        title: null,
        message: i18n.t("notifications.summary", { success: batch.success, failed: batch.error, cancelled: batch.cancelled }),
      });
    }
    batch = { success: 0, error: 0, cancelled: 0 };
    if (batchFailed.length) useFailedBatch.getState().set(batchFailed);
    batchFailed = [];
    useAfterBatch.getState().batchEnded();
  };

  const runJob = async (run: number, appId: string) => {
    let job = get().jobs[appId];
    if (!job) return;
    /** Úloha pořád patří tomuto běhu (nezrušil ji uživatel a nezařadil znovu)? */
    const mine = () => get().jobs[appId]?.id === job.id;
    /** Běží teď jiná úloha než tahle? */
    const othersRunning = () => [...active.keys()].some((other) => other !== run);
    // Souběžně běží jiná úloha – výsledek „probíhá jiná instalace“ (MSI) se pak zopakuje samostatně
    let alongside = othersRunning();

    // Další úlohy ve frontě si zatím stáhnou instalátor (winget) – pak se jen ověří a nainstalují
    prefetchQueued();
    // Automatická aktualizace běžící aplikace počká na příští kontrolu – bez oznámení
    if (job.background && job.kind === "update" && !(await backgroundReady(job))) {
      writeLog(job.source, "info", i18n.t("logs.msg.skippedRunning", { name: job.appName }));
      if (mine()) remove(appId);
      return;
    }
    const first = job;
    const uninstalled = await settleOffload(job);
    // Uvolněná aplikace je mezitím zpátky odjinud (z webu výrobce) – uživatel ji používá se současným
    // nastavením a to ze zálohy ho nesmí samo přepsat
    const wasInstalled = usePackageIndex.getState().installed.has(appId);
    if (wasInstalled) useOffloaded.getState().setOnRequest(appId);
    // Verze, na kterou se aktualizuje – pro hlášení spolehlivosti verzí (store/reliability.ts)
    const updateTarget = job.kind === "update" ? (job.targetVersion ?? usePackageIndex.getState().installed.get(job.appId)?.availableVersion ?? undefined) : undefined;
    // Chybějící správce (Chocolatey, Scoop) – nejdřív výzva k jeho instalaci;
    // běžící aplikaci zavřít (nebo se zeptat), ať ji instalátor může přepsat
    let result: OperationResult = { outcome: "cancelled" };
    // Novější verze už je odinstalovaná (místo ní starší) – opakování ji znovu neodinstalovává…
    let removedNewer = !!job.restoreLatest;
    // …a odinstaloval ji HubGet: nejde-li starší nainstalovat, vrátit aspoň nejnovější
    let restorable = removedNewer;
    // Odinstalace novější verze zrušená nebo s chybou – jestli zmizela, ukáže až čas (watchInterrupted)
    let interrupted = false;
    // Bez internetu by se starší verze nestáhla (a ani nejnovější nevrátila) – ani nezavírat aplikaci
    const offline = !!job.replaceInstalled && job.kind === "install" && navigator.onLine === false && !knownMissing(job);
    // Kontrola po aktualizaci: hlavní program a jeho podpis před aktualizací (checkAfterUpdate)
    let beforeSignature: AppSignature | null = null;
    // Snímek systému před instalací (sledování instalace)
    let trace: number | null = null;
    // Čekání, až uživatel uloží práci a zavře běžící aplikaci – fáze na kartě (zrušit jde křížkem)
    const waitingForApp = () => patch(appId, { progress: { phase: "closingApp", percent: null, since: Date.now() } });
    // Málo místa na disku: operaci nespustit (instalátor by spadl v polovině) a poradit úklid;
    // chybějící správce a běžící aplikace – dialogy, proto příprava úloh jedna po druhé
    const prepared = job;
    const [shortage, ready] = offline ? [null, false] : await oneByOne(async () => {
      const lack = await diskShortage(prepared);
      if (lack) return [lack, false] as const;
      return [null, (await managerReady(prepared.source, prepared.background)) && (await prepareProcesses(prepared, waitingForApp))] as const;
    });
    if (offline) {
      result = { outcome: "error", error: i18n.t("rollback.offline", { version: job.version }) };
      writeLog(job.source, "warning", `${job.appName}: ${result.error}`);
    } else if (shortage) {
      const size = (bytes: number) => formatSizeText(bytes, i18n.language);
      result = {
        outcome: "error",
        errorKey: "diskFull",
        error: i18n.t("disk.shortage", { drive: shortage.drive, free: size(shortage.free), needed: size(shortage.needed) }),
      };
      writeLog(job.source, "warning", `${job.appName}: ${result.error}`);
    } else if (ready) {
      // Aplikace je zavřená – do hlášení průběhu od správce zase „ve frontě“
      if (mine() && get().jobs[appId]?.progress.phase === "closingApp") patch(appId, { progress: { phase: "queued", percent: null } });
      if (shouldTrack(job)) trace = await traceBegin().catch(() => null);
      // Uživatel úlohu zrušil během přípravy (snímek systému, zjišťování běžících procesů) – úloha
      // z karty zmizela, operace se tedy nespustí (jinak by proběhla bez průběhu na kartě)
      if (!mine()) {
        if (trace !== null) await traceDiscard(trace).catch(() => undefined);
        return;
      }
      if (job.kind === "uninstall" && uninstalled) {
        // Odinstalátor ze zrušeného uvolnění přece jen doběhl – není co odinstalovat
        result = { outcome: "success" };
      } else if (job.replaceInstalled && job.kind === "install") {
        // Starší verze místo novější: správce downgrade odmítá – nejdřív odinstalovat (nastavení
        // a data aplikace odinstalátor obvykle nechá), pak nainstalovat zvolenou verzi
        // (při opakování z historie už může být pryč)
        const gone = knownMissing(job);
        let removed: OperationResult = { outcome: "success" };
        // Nainstalovaná je původní aplikace, i když má starší verze přijít odjinud (returnTo)
        if (!gone) removed = await attempt({ ...job, ...job.returnTo, id: crypto.randomUUID(), kind: "uninstall", version: undefined, options: undefined, replaceInstalled: undefined, skipVersion: undefined }, job);
        removedNewer = removed.outcome === "success";
        // Nejde-li starší nainstalovat, nejnovější se vrátí, jen když ji odinstaloval HubGet, ne uživatel
        restorable = !gone || !!job.restoreLatest;
        interrupted = !removedNewer;
        if (!removedNewer) result = removed;
        // Zrušeno po odinstalaci – ohlásit zrušení, ne úspěch odinstalace jako instalaci
        else if (!mine()) result = { outcome: "cancelled" };
        else result = await attempt(job);
      } else {
        if (job.kind === "update") await backupSettings(job);
        if (job.kind === "update") beforeSignature = await mainProgram(job);
        const saved = !job.offload || (await offloadBackup(job));
        // Zrušeno během zálohy – nic nespouštět (aplikace mohla mezitím dostat novou úlohu)
        if (!mine()) return;
        // Uvolnit jen s uloženým nastavením (nebo když aplikace žádné nemá) – jinak by se po
        // obnovení nevrátilo, co uvolnění slibuje
        if (!saved) {
          result = { outcome: "error", error: i18n.t("offload.noBackup") };
          writeLog(job.source, "warning", `${job.appName}: ${result.error}`);
        } else {
          // Teprve teď se odinstalátor spouští – zrušení před ním na stáří zálohy nic nemění
          active.set(run, { appId, jobId: job.id, offload: job.offload });
          result = await attempt(job);
        }
      }
      // Starší verze je na místě – zrušení úlohy během dokončování už nejnovější nevrací (cancel)
      if (result.outcome === "success" && mine()) patch(appId, { restoreLatest: undefined });
      // Vrácená aktualizace (i dokončená až po pozastavení): vadnou verzi přeskočit
      // a vrátit nastavení z doby před ní (záloha před aktualizací)
      if (result.outcome === "success" && job.kind === "install" && job.skipVersion) {
        skipBadVersion(job, job.skipVersion, job.appName);
        if (job.version) await restoreSettings(job, job.version);
      }
    }
    // Spolehlivost verzí od komunity (jen se zapnutým sdílením): výsledek aktualizace, vrácená verze
    reportJobOutcome(job, result, updateTarget);
    // Žebříček instalací v HubGetu (dobrovolně, anonymně – store/installStats.ts)
    reportInstall(job, result);

    // Úloha na pozadí (nikdo se nedívá): instalátor ze zdroje nejde stáhnout → stejná
    // aplikace u dalších nainstalovaných správců, dokud se instalace nepovede.
    // V popředí se místo toho nabídne výběr zdroje (offerFallback níže).
    const fallbacks: SourceId[] = [];
    if (job.background && job.kind === "install" && result.outcome === "error" && UNAVAILABLE_INSTALLER.has(result.errorKey ?? "")) {
      for (const next of await fallbackSources(job)) {
        // Uživatel úlohu mezitím zrušil (mezi pokusy žádný proces neběží)
        if (!mine()) {
          result = { outcome: "cancelled" };
          break;
        }
        const labels = { name: job.appName, from: getSource(job.source).label, to: getSource(next.source).label };
        // Poprvé instalátor nešel stáhnout, potom selhala i předchozí záložní instalace
        const key = fallbacks.length === 0 ? "fallback" : "fallbackNext";
        writeLog(job.source, "warning", i18n.t(`logs.msg.${key}`, labels));
        notifyEvent({
          type: "info",
          tone: "info",
          title: job.appName,
          message: i18n.t(`notifications.${key}`, { ...labels, error: result.error ?? "" }),
          toast: i18n.t(`toast.${key}`, labels),
          record: { kind: job.kind, source: job.source, appId },
        });
        // Volby a verze patřily původnímu zdroji – záložní instaluje nejnovější verzi s výchozími volbami
        job = {
          ...job,
          id: crypto.randomUUID(),
          source: next.source,
          packageId: next.packageId,
          version: undefined,
          options: undefined,
          progress: { phase: "queued", percent: null },
        };
        patch(appId, job);
        active.set(run, { appId, jobId: job.id });
        fallbacks.push(next.source);
        result = await attempt(job);
        if (result.outcome !== "error") break;
      }
    }

    // Druhý snímek a uložení rozdílu (zdroj a id podle toho, přes kterého správce se instalovalo)
    if (trace !== null) await finishTrace(trace, job, result.outcome === "success");

    const lastProgress = mine() ? get().jobs[appId]?.progress : undefined;
    // Souběžně běžela jiná úloha – i taková, která začala a skončila během této
    alongside ||= othersRunning() || lastRun > run;
    // Uvolněná aplikace: zapamatovat (Dříve nainstalované) a uložit zálohu. Jinak o ní rozhodne watchOffload
    if (job.offload && result.outcome === "success") await finishOffload(appId, true);
    // Zrušenou čekající úlohu s odinstalovanou novější verzí už vrátilo zrušení samo (cancel)
    const returned = !mine() && (!!job.restoreLatest || !!job.returning);
    if (mine()) remove(appId);

    // Stejná operace pro zopakování – starší verze místo novější už po odinstalaci jen jako instalace
    const again = requestOf(job);
    if (job.replaceInstalled || job.restoreLatest) {
      again.replaceInstalled = removedNewer ? undefined : true;
      again.restoreLatest = removedNewer && restorable ? true : undefined;
    }

    // Pozastavené stahování: úloha čeká mimo frontu na Pokračovat (rozstažený instalátor zůstal).
    // Pokračuje ji uživatel – i aktualizaci, která začala na pozadí.
    if (result.paused) {
      const request: EnqueueRequest = { ...again, background: undefined, confirmed: true };
      // Pouhé stažení instalátoru nepřepíše pozastavené vracení aplikace – bez něj by zůstala odinstalovaná
      const before = usePausedJobs.getState().items[appId]?.request;
      if (job.kind !== "download" || !(before?.restoreLatest || before?.returning))
        usePausedJobs.getState().add(appId, { request, percent: lastProgress?.percent ?? null, at: Date.now() });
      writeLog(job.source, "info", i18n.t("logs.msg.paused", { name: job.appName }));
      return;
    }

    // Aplikace naběhla během operace (nebo ji předem nešlo najít) a instalátor ji nemohl přepsat –
    // se zavíráním bez dotazu ji zavřít a operaci jednou zopakovat, bez dialogu
    if (await retryAfterClosing(job, result, again, get().enqueue)) return;

    // Instalace MSI narazila na jinou souběžnou instalaci (Windows Installer dovolí jen jednu) –
    // zopakovat samostatně, až ostatní doběhnou; jen jednou a jen když opravdu něco běželo souběžně
    if (result.outcome === "error" && result.errorKey === "busy" && alongside && !job.solo) {
      useHistory.getState().remove(job.id);
      writeLog(job.source, "info", i18n.t("logs.msg.busyRetrySolo", { name: job.appName }));
      get().enqueue({ ...again, solo: true, confirmed: true });
      return;
    }

    // Automatická aktualizace, která potřebuje práva správce: na pozadí bez dialogu UAC – verze
    // počká na ruční aktualizaci (Dostupné aktualizace) a jednou se to klidně oznámí do zvonečku
    if (needsAdminLater(job, result)) {
      writeLog(job.source, "info", i18n.t("logs.msg.needsAdmin", { name: job.appName }));
      if (job.kind === "update" && job.targetVersion && useUpdateHolds.getState().holdForManual(versionKey(job, job.targetVersion))) {
        notifyEvent({
          type: "info",
          tone: "info",
          title: job.appName,
          message: i18n.t("autoUpdates.needsAdmin", { version: job.targetVersion }),
          record: { kind: job.kind, source: job.source, appId },
          popup: false,
        });
      }
      return;
    }

    // Oznámení výsledku (včetně zdroje, přes který se instalovalo) podle Nastavení → Oznámení:
    // krátce v rohu okna / ve Windows a trvale v historii (zvoneček) – tam bez názvu aplikace,
    // ten má záznam zvlášť
    const { outcome, error, restartRequired } = result;
    // U konkrétní verze ji uvedeme v názvu („Steam 2.10.91.85“)
    const params = {
      name: job.version ? `${job.appName} ${job.version}` : job.appName,
      source: getSource(job.source).label,
      kind: i18n.t(`history.kind.${job.kind}`),
      from: getSource(first.source).label,
      sources: fallbacks.map((s) => getSource(s).label).join(", "),
      error: error ?? "",
    };
    // [druh události, tón, klíč oznámení v rohu, klíč záznamu v historii]
    const [type, tone, toastKey, noteKey]: [NotifyEventType, ToastTone, string, string] =
      outcome === "success" && restartRequired
        ? ["success", "info", "toast.restartRequired", "notifications.restartRequired"]
        : outcome === "success"
          ? ["success", "success", `toast.${job.kind}Done`, `notifications.${job.kind}Done`]
          : outcome === "cancelled"
            ? ["info", "info", "toast.cancelled", "notifications.cancelled"]
            : fallbacks.length > 0
              ? ["failure", "error", "toast.fallbackFailed", "notifications.fallbackFailed"]
              : ["failure", "error", "toast.failed", "notifications.failed"];
    // Selhání automatické aktualizace jen do historie (zvoneček) – HubGet to zkusí příště;
    // po AUTO_FAILURE_LIMIT pokusech o stejnou verzi ji nechá na uživateli a jednou to klidně oznámí
    const quietFailure = !!job.background && outcome === "error";
    if (quietFailure && job.kind === "update" && job.targetVersion) {
      const failures = useUpdateHolds.getState().recordAutoFailure(versionKey(job, job.targetVersion));
      if (failures === AUTO_FAILURE_LIMIT) {
        notifyEvent({
          type: "failure",
          tone: "info",
          title: job.appName,
          message: i18n.t("autoUpdates.gaveUp", { version: job.targetVersion }),
          record: { kind: job.kind, source: job.source, appId },
        });
      }
    }
    if (!quietFailure) batch[outcome]++;
    // Starší verze se nenainstalovala a novější už HubGet odinstaloval – vrátit ji (níže)
    const bringsBack = outcome !== "success" && removedNewer && restorable && !returned;
    if (outcome === "error" && !job.background) {
      // Vrácení se nepovedlo: opakuje se původní operace, jen už bez odinstalace
      const failed = job.returning ? batchFailed.find((request) => request.appId === appId && request.replaceInstalled) : undefined;
      if (failed) Object.assign(failed, { replaceInstalled: undefined, restoreLatest: true });
      else batchFailed.push(bringsBack ? { ...again, replaceInstalled: !!job.version || undefined, restoreLatest: undefined } : again);
    }
    const batchTotal = batch.success + batch.error + batch.cancelled;
    // Dávka pokračuje: něco čeká ve frontě, nebo ještě běží jiná souběžná úloha
    const more = queue.length > 0 || othersRunning();
    // Během dávky víc operací jednotlivé úspěchy jen do historie – na konci přijde souhrn
    const summarize = useNotificationPrefs.getState().batchSummary && (more || batchTotal > 1);
    // Instalace v popředí selhala, ale aplikace je i u jiných správců → nabídnout je (ne místo
    // zvolené verze: jiný správce by nainstaloval nejnovější, třeba přes tu, která se vrátila)
    const alternatives =
      job.kind === "install" && outcome === "error" && !job.background && !job.version && !bringsBack && OFFER_FALLBACK.has(result.errorKey ?? "")
        ? otherSources(job)
        : [];
    notifyEvent({
      type,
      // Selhání na pozadí do zvonečku jako informace – bez červeného počtu nových chyb
      tone: quietFailure ? "info" : tone,
      title: params.name,
      message: i18n.t(noteKey, params),
      // S nabídkou jiného zdroje chybu vysvětlí dialog – v rohu okna se neopakuje
      toast: alternatives.length ? false : i18n.t(toastKey, params),
      record: { kind: job.kind, source: job.source, appId },
      popup: !(summarize && outcome === "success") && !quietFailure,
      // Tlačítka v oznámení Windows: po instalaci či aktualizaci Otevřít, po chybě Podrobnosti
      actions: outcome === "success" ? (job.kind === "install" || job.kind === "update" ? "installed" : undefined) : outcome === "error" ? "failed" : undefined,
      appId,
    });
    if (alternatives.length) void offerFallback(job, error ?? "", alternatives);

    // Přes kterého správce je aplikace nainstalovaná (štítek a správa i po restartu)
    if (outcome === "success" && job.kind === "install") useInstalledVia.getState().installed(job.source, job.packageId);
    if (outcome === "success" && job.kind === "uninstall") useInstalledVia.getState().removed(job.source, job.packageId);
    // Po opětovné instalaci uvolněné aplikace vrátit nastavení
    const offloaded = useOffloaded.getState().items[appId];
    if (outcome === "success" && job.kind === "install" && offloaded) {
      if (!offloaded.onRequest) void restoreOffloaded(job);
      // Vrátit ho už jednou nešlo – připomenout, kde ho uživatel vrátí
      else if (offloaded.backup && !wasInstalled) reportOffloadedSettings(job, "waiting");
    }
    if (bringsBack) bringBack(again);
    if (job.returning && outcome === "cancelled" && !returned) reportLeftOut(job);
    // Dokud si uživatel nezvolil něco jiného
    if (interrupted && !get().jobs[appId]) void watchInterrupted({ ...job, ...job.returnTo }, (soon) => (soon ? bringBack(again) : reportLeftOut(job)));
    // Aplikace běží (OBS při aktualizaci…) – nabídnout ji zavřít a zkusit znovu; soubory aplikace
    // drží jiný program (virtuální kamera OBS v prohlížeči) – nabídnout zavřít ten
    const inUse = result.errorKey === "inUse" || result.errorKey === "inUseByOther";
    if (outcome === "error" && inUse && !job.background && !bringsBack) useAppInUse.getState().open(again, result.errorKey === "inUseByOther");

    // Stav v UI hned podle výsledku, pak ověření u správce (na pozadí – další úloha nečeká)
    void refreshAfterOperation(job, outcome === "success");
    // Po aktualizaci ověřit, že hlavní program je na místě a jeho podpis platí
    if (outcome === "success" && job.kind === "update" && beforeSignature) void checkAfterUpdate(job, beforeSignature);
    // Po odinstalaci ukončit procesy, které ze složky aplikace dál běží, pak najít zbytky
    // (složky, při pokročilé odinstalaci i registr) a nabídnout je smazat / smazat je
    if (job.kind === "uninstall" && outcome === "success") {
      // Uvolněná aplikace si nastavení a data nechává – zbytky se nenabízejí ke smazání
      void endLeftoverProcesses(job).then(() => {
        if (!job.offload) return useLeftovers.getState().check(job);
      });
    }
  };

  return {
    jobs: {},

    enqueue: (request) => {
      const { appId, appName, source, kind, version, replaceInstalled, skipVersion, background, track, targetVersion, offload, solo } = request;
      if (get().jobs[appId]) return; // už ve frontě nebo běží
      // Odinstalátor možná ještě dobíhá – co běží na pozadí, počká na příští kontrolu
      if (background && kind !== "download" && interruptedWatch.has(appId)) return;
      // HubGet sám sebe přes správce neinstaluje ani neaktualizuje: instalátor by ho ukončil
      // uprostřed fronty, nebo vedle založil druhou kopii. Aktualizuje se dialogem UpdateDialog.
      if (kind !== "uninstall" && isOwnPackage(request)) {
        if (!background) useToasts.getState().push("info", i18n.t("appUpdate.own"));
        return;
      }
      // Rodičovský zámek: instalace a odinstalace jen s PINem; na pozadí (bez uživatele) se vynechá
      if (!request.confirmed && needsPin(kind, appId)) {
        if (background) writeLog(source, "info", i18n.t("parental.skipped", { name: appName }));
        else void usePinPrompt.getState().ask(kind, { appId, appName }).then((ok) => ok && get().enqueue(request));
        return;
      }
      // Pozastavená starší verze (nebo vracení nejnovější), ale uživatel zvolil Instalovat znovu – aplikace je
      // pořád odinstalovaná. Nejnovější od téhož správce je vrácení té původní (i s její jazykovou variantou);
      // jiná verze nebo jiný správce můžou selhat, pak se vrátí původní
      const paused = kind === "install" && !(replaceInstalled && presence(request) === "there") ? usePausedJobs.getState().items[appId]?.request : undefined;
      const original: PackageChoice | undefined =
        paused?.restoreLatest || paused?.returning ? (paused.returnTo ?? { source: paused.source, packageId: paused.packageId, options: paused.options }) : undefined;
      const instead = !!original && (!!version || original.source !== source);
      const restoreLatest = request.restoreLatest || instead || undefined;
      const returnTo = request.returnTo ?? (instead ? original : undefined);
      const returning = request.returning || (!!original && !instead) || undefined;
      const isBase = usePackageIndex.getState().catalog.get(appId)?.sources.some((s) => s.source === source && s.packageId === request.packageId);
      const { packageId, options } =
        returning && original && isBase ? { packageId: original.packageId, options: request.options ?? original.options } : localizeInstall({ ...request, returning });
      // Firemní zásady: neschválená aplikace / zakázaný správce (backend ji odmítne i sám)
      if ((kind === "install" || kind === "update") && (!sourceAllowed(source) || (kind === "install" && !appAllowed(source, packageId)))) {
        useToasts.getState().push("error", i18n.t(sourceAllowed(source) ? "orgPolicy.appBlocked" : "orgPolicy.sourceBlocked", { name: appName, source: getSource(source).label }));
        return;
      }
      set({
        jobs: {
          ...get().jobs,
          [appId]: {
            id: crypto.randomUUID(),
            appId,
            appName,
            source,
            packageId,
            kind,
            version,
            replaceInstalled,
            restoreLatest,
            returnTo,
            returning,
            skipVersion,
            options,
            background,
            track,
            targetVersion,
            offload,
            solo,
            progress: { phase: "queued", percent: null },
          },
        },
      });
      // Pozastavené stahování téže aplikace: nová úloha na rozstažený instalátor naváže sama
      // (pouhé stažení souboru pozastavenou instalaci nenahrazuje)
      if (kind !== "download") {
        usePausedJobs.getState().remove(appId);
        interruptedWatch.delete(appId);
      }
      queue.push(appId);
      pump();
    },

    pause: (appId) => {
      void handles.get(appId)?.pause?.();
    },

    resume: (appId) => {
      const paused = usePausedJobs.getState().items[appId];
      if (!paused) return;
      usePausedJobs.getState().remove(appId);
      get().enqueue(paused.request);
    },

    discardPaused: (appId) => {
      const paused = usePausedJobs.getState().items[appId];
      usePausedJobs.getState().remove(appId);
      if (paused?.request.restoreLatest) bringBack(paused.request);
      else if (paused?.request.returning) reportLeftOut(paused.request);
    },

    cancel: (appId) => {
      const handle = handles.get(appId);
      if (handle) {
        handle.cancel(); // běžící úloha – výsledek dořeší runJob
        return;
      }
      // Čekající úloha – jen ji vyřadíme z fronty (a zastavíme stahování dopředu)
      const index = queue.indexOf(appId);
      if (index >= 0) queue.splice(index, 1);
      const waiting = get().jobs[appId];
      if (waiting && isTauri()) void invoke("cancel_prefetch_ahead", { packageId: waiting.packageId }).catch(() => undefined);
      remove(appId);
      if (waiting?.restoreLatest) bringBack(waiting);
      else if (waiting?.returning) reportLeftOut(waiting);
      watchOffload(appId);
    },
  };
});

// Víc souběžných operací v Nastavení – hned spustit další čekající úlohy
useAutoUpdates.subscribe((state, prev) => {
  if (state.parallelJobs !== prev.parallelJobs) pumpQueue();
});

/** Id aplikací s úlohou jako jeden řetězec – při změně průběhu (procent) zůstane stejný. */
const busyKey = (s: JobsState) => Object.keys(s.jobs).join("\n");

/**
 * Aplikace, které mají ve frontě úlohu. Pro komponenty, které potřebují jen
 * vědět „už se instaluje“: na rozdíl od celého `jobs` se nepřekreslí při každé
 * změně průběhu stahování (několikrát za sekundu), jen když úloha přibude nebo skončí.
 */
export function useBusyAppIds(): ReadonlySet<string> {
  const key = useJobs(busyKey);
  return useMemo(() => new Set(key ? key.split("\n") : []), [key]);
}
