/**
 * Zbytky po odinstalaci (src-tauri/src/leftovers.rs). Po úspěšné odinstalaci
 * se hledají složky aplikace v AppData; s pokročilou odinstalací (Nastavení)
 * i v Program Files, ProgramData, zástupcích a v registru Windows. Byla-li
 * instalace sledovaná (tracker.rs), přidají se zaznamenané položky, které ještě
 * existují a patří aplikaci – nezávisle na pokročilé odinstalaci.
 *  - Nalezené zbytky ukáže LeftoversDialog se zaškrtávacím seznamem; po odinstalaci
 *    víc aplikací jeden po druhém,
 *  - dokud je nainstalovaná jiná kopie aplikace (od jiného správce), nenabídne se nic,
 *  - s automatickým úklidem (jen spolu s pokročilou odinstalací) se smažou
 *    rovnou a přijde jen nenápadné oznámení.
 * Soubory a složky jdou do Koše, klíče registru se před smazáním zálohují.
 */
import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { queryClient, queryKeys } from "@/app/queryClient";
import i18n from "@/i18n";
import { otherCopy } from "@/lib/otherCopy";
import { isTauri } from "@/lib/tauri";
import type { LoadedCatalog } from "@/services/catalog";
import { notifyEvent } from "@/services/notify";
import { traceKey } from "@/services/tracker";
import type { InstalledPackage, Job } from "@/types";
import { useSecurity } from "./security";
import { useSettings } from "./settings";

export type LeftoverKind = "folder" | "file" | "registry" | "value";

export interface Leftover {
  /** Cesta, u registru klíč („HKCU\Software\…“), u hodnoty „klíč Run|název“. */
  path: string;
  kind: LeftoverKind;
  size: number;
  /** Počet souborů, u registru počet hodnot. */
  files: number;
  /** Smazání vyžaduje práva správce (Program Files, ProgramData, HKLM). */
  admin: boolean;
}

export interface Removal {
  removed: string[];
  failed: string[];
  /** Vyžaduje práva správce a nesmazalo se (povýšení zakázané nebo UAC odmítnut). */
  needsAdmin: string[];
  /** Složka se zálohou smazaných klíčů registru. */
  backup: string | null;
}

interface Scan {
  items: Leftover[];
  /** Aplikace je pořád nainstalovaná (jiná kopie, nebo odinstalátor ještě nedoběhl). */
  stillInstalled: boolean;
  /** Kolik položek přidal záznam instalace. */
  traced: number;
}

/**
 * Kdy hledat (ms od konce odinstalace): odinstalátory NSIS / MSI a Squirrel
 * dokončují úklid (záznam v registru, zástupce, klíče) až chvíli po návratu
 * správce – první hledání proto počká a dokud záznam trvá, nenabídne nic
 * (aplikace by vypadala nainstalovaná) a zkusí to znovu.
 */
const SCAN_AT = [2500, 6000, 12000];

/** Aplikace, po které se hledá. */
type Uninstalled = Pick<Job, "appId" | "appName" | "source" | "packageId">;

/** Je podle posledních výpisů správců nainstalovaná i jiná kopie aplikace? */
function hasOtherCopy(job: Uninstalled): boolean {
  const entry = queryClient.getQueryData<LoadedCatalog>(queryKeys.catalog)?.catalog.packages.find((p) => p.id === job.appId);
  return queryClient
    .getQueriesData<InstalledPackage[]>({ queryKey: queryKeys.installed })
    .some(([, list]) => otherCopy(list ?? [], entry, job) !== undefined);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Nález čekající na rozhodnutí uživatele; `deep` = pokročilá odinstalace, `traced` = počet položek ze záznamu instalace. */
interface Finding {
  job: Uninstalled;
  appName: string;
  items: Leftover[];
  deep: boolean;
  traced: number;
}

interface LeftoversState {
  /** Nález v otevřeném dialogu. */
  pending: Finding | null;
  /** Další nálezy (odinstalace víc aplikací naráz) – přijdou na řadu po zavření dialogu. */
  waiting: Finding[];
  /** Najde zbytky po odinstalované aplikaci a otevře dialog, nebo je rovnou smaže. */
  check: (job: Uninstalled) => Promise<void>;
  /** Smaže vybrané zbytky (z dialogu). */
  remove: (paths: string[]) => Promise<Removal>;
  dismiss: () => void;
}

/**
 * Smazání zbytků – s oprávněním správce (jedno UAC), pokud ho Nastavení nezakazuje. Přibyla-li od hledání
 * jiná kopie aplikace, nesmaže se nic (ostatní změny pozná backend).
 */
async function removeItems(job: Uninstalled, paths: string[]): Promise<Removal> {
  if (hasOtherCopy(job)) return { removed: [], failed: paths, needsAdmin: [], backup: null };
  return invoke<Removal>("remove_leftovers", { paths, appName: job.appName, elevate: !useSecurity.getState().elevationProhibited });
}

/** Automatický úklid: smaže vše nalezené a ohlásí jen výsledek. */
async function autoClean(job: Uninstalled, items: Leftover[]) {
  const { appName } = job;
  try {
    const result = await removeItems(job, items.map((i) => i.path));
    const left = result.failed.length + result.needsAdmin.length;
    const message = [
      i18n.t("leftovers.autoRemoved", { count: result.removed.length }),
      left ? i18n.t("leftovers.autoLeft", { count: left }) : "",
    ]
      .filter(Boolean)
      .join(" ");
    notifyEvent({ type: "info", tone: left && !result.removed.length ? "error" : "success", title: appName, message, record: true });
  } catch (error) {
    notifyEvent({ type: "info", tone: "error", title: appName, message: i18n.t("leftovers.failed"), record: true });
    console.warn("Automatický úklid zbytků selhal:", error);
  }
}

/** Další nález po zavření dialogu – jen je-li v něm pořád tenhle. */
const next = (closed: Finding | null) => (s: LeftoversState) =>
  s.pending === closed ? { pending: s.waiting[0] ?? null, waiting: s.waiting.slice(1) } : s;

/** Nález, jehož zbytky se právě mažou. */
let removing: Finding | null = null;

/**
 * Zařadí nález do fronty. Předchozí nález téže aplikace (odinstalované obě její kopie, nová instalace při
 * čekajícím dialogu) nahradí: smazat jde jen to, co nabídlo poslední hledání.
 */
const enqueue = (appName: string, finding: Finding | null) => (s: LeftoversState) => {
  const outdated = (f: Finding) => f.appName === appName && f !== removing;
  const queue = s.pending ? [s.pending, ...s.waiting] : s.waiting;
  const at = queue.findIndex(outdated);
  const kept = queue.filter((f) => !outdated(f));
  if (finding) kept.splice(at < 0 ? kept.length : at, 0, finding);
  return { pending: kept[0] ?? null, waiting: kept.slice(1) };
};

export const useLeftovers = create<LeftoversState>()((set, get) => ({
  pending: null,
  waiting: [],

  check: async (job) => {
    if (!isTauri()) return;
    const { appName, packageId, source } = job;
    const { advancedUninstall, autoCleanup } = useSettings.getState();
    try {
      let scan: Scan = { items: [], stillInstalled: true, traced: 0 };
      let scanned = false;
      let waited = 0;
      for (const at of SCAN_AT) {
        await sleep(at - waited);
        waited = at;
        if (hasOtherCopy(job)) {
          // Tentýž program pod jiným id (Chocolatey a winget) mohl v seznamu zůstat, než odinstalátor doběhl
          await queryClient.refetchQueries({ queryKey: queryKeys.installed }, { cancelRefetch: false });
          if (hasOtherCopy(job)) continue;
        }
        scan = await invoke<Scan>("leftover_scan", { name: appName, packageId, deep: advancedUninstall, traceKey: traceKey(source, packageId) });
        scanned = true;
        if (!scan.stillInstalled) break;
      }
      const { items, traced } = scan;
      const auto = advancedUninstall && autoCleanup;
      const finding: Finding = { job, appName, items, deep: advancedUninstall || traced > 0, traced };
      if (scanned) set(enqueue(appName, items.length && !auto ? finding : null));
      if (items.length && auto) await autoClean(job, items);
    } catch (error) {
      console.warn("Hledání zbytků po odinstalaci selhalo:", error);
    }
  },

  remove: async (paths) => {
    const finding = get().pending;
    if (!finding) return { removed: [], failed: paths, needsAdmin: [], backup: null };
    removing = finding;
    try {
      return await removeItems(finding.job, paths);
    } finally {
      removing = null;
      set(next(finding));
    }
  },

  dismiss: () => set((s) => next(s.pending)(s)),
}));
