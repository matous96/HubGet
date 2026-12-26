import { beforeEach, describe, expect, it, vi } from "vitest";

// Aplikace a její nastavení nesmí zmizet: zrušené vrácení, uvolnění bez zálohy, stará záloha.
// Skutečná fronta úloh s náhradním správcem a náhradním backendem – nic se neinstaluje.
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }),
    document: { hasFocus: () => true, documentElement: {} },
  });
});
// Zálohy jako skutečný backend: jedna před aktualizací a jedna z uvolnění (platí, až se aplikace odinstaluje),
// obnoví se jen ke své verzi, neúplná při uvolnění nenahradí předchozí
const backend = vi.hoisted(() => ({ backup: "saved", updates: {} as Record<string, string>, offloaded: {} as Record<string, string>, prepared: {} as Record<string, string>, restore: null as null | (() => Promise<boolean>), calls: [] as string[], searched: 0, open: false, full: false, waiting: null as string | null, saving: null as null | (() => Promise<void>), finishing: null as null | (() => Promise<void>) }));
vi.mock("@/lib/tauri", async (original) => ({ ...(await original<object>()), isTauri: () => true }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke: async (command: string, args: { appId: string; version: string; offload: boolean; done: boolean; waiting: string | null }) => {
    backend.calls.push(command);
    if (command === "settings_backup") {
      backend.waiting = args.waiting;
      await backend.saving?.();
      if (backend.backup === "error") throw new Error("disk");
      if (backend.backup === "saved" || (backend.backup === "partial" && !args.offload)) (args.offload ? backend.prepared : backend.updates)[args.appId] = args.version;
      return { outcome: backend.backup, bytes: 1 };
    }
    if (command === "settings_offload_finish") {
      await backend.finishing?.();
      if (backend.full) throw new Error("plný disk");
      if (args.done) backend.offloaded[args.appId] = backend.prepared[args.appId];
      delete backend.prepared[args.appId];
    }
    if (command !== "settings_restore") return null;
    return backend.restore ? backend.restore() : (args.offload ? backend.offloaded : backend.updates)[args.appId] === args.version;
  },
}));
vi.mock("@/services/processes", async (original) => ({
  ...(await original<object>()),
  // Běžící aplikace se ptá na uložení práce, dokud test nezruší `open`
  findAppProcesses: async () => {
    backend.searched++;
    return backend.open ? [{ pid: 1, name: "x.exe", visible: true, certain: true }] : [];
  },
  closeApp: async (pids: number[]) => ({ alive: pids, waiting: pids }),
  appCloseState: async (pids: number[]) => ({ alive: pids, waiting: pids }),
  findFileUsers: async () => [],
  endProcesses: async () => [],
}));

import { queryClient, queryKeys } from "@/app/queryClient";
import { managers } from "@/services/managers";
import type { OperationRequest, OperationResult } from "@/services/managers/types";
import type { CatalogEntry, InstalledPackage } from "@/types";
import { useAutoUpdates } from "./autoUpdates";
import { useFallbackOffer } from "./fallbackOffer";
import { useHistory } from "./history";
import { restoreOffloaded, resumeOffloads, useJobs, type EnqueueRequest } from "./jobs";
import { useLeftovers } from "./leftovers";
import { useListFailures } from "./listFailures";
import { useLogs } from "./logs";
import { useOffloaded } from "./offloaded";
import { usePackageIndex } from "./packageIndex";
import { usePausedJobs } from "./pausedJobs";
import { useSettings } from "./settings";
import { useToasts } from "./toasts";
import { useFailedBatch } from "./updateFixes";

type Step = (cancelled: Promise<void>) => Promise<OperationResult>;
const toasts: string[] = [];
const calls: OperationRequest[] = [];
let steps: Step[] = [];
for (const id of ["winget", "chocolatey"] as const) {
  managers[id] = new Proxy(managers[id], {
    get(target, key) {
      if (key === "startOperation") {
        return (request: OperationRequest) => {
          calls.push(request);
          let cancel!: () => void;
          const cancelled = new Promise<void>((resolve) => (cancel = resolve));
          const done = (steps.shift() ?? success)(cancelled).then((result) => {
            if (result.outcome === "success" && request.packageId === "X.Y") {
              if (request.kind === "uninstall") really(false);
              else if (request.kind !== "download") really(true, request.version);
            }
            return result;
          });
          return { done, cancel };
        };
      }
      if (key === "isAvailable") return async () => true;
      if (key === "getStatus") return async () => ({ available: true, version: "1" });
      return Reflect.get(target, key);
    },
  });
}

const success: Step = async () => ({ outcome: "success" });
/** Odinstalátor aplikaci odebere, ale vrátí chybu. */
const failedButGone: Step = async () => {
  really(false);
  return { outcome: "error", error: "1603" };
};
const untilCancelled: Step = (cancelled) => cancelled.then(() => ({ outcome: "cancelled" }));
const paused: Step = async () => ({ outcome: "cancelled", paused: true });
const failed: Step = async () => ({ outcome: "error", error: "404" });
const unavailable: Step = async () => ({ outcome: "error", errorKey: "linkBroken", error: "404" });

const app = { appId: "x", appName: "X", source: "winget" as const, packageId: "X.Y" };
const rollback: EnqueueRequest = { ...app, kind: "install", version: "1.0", replaceInstalled: true, skipVersion: "2.0" };
const offload: EnqueueRequest = { ...app, kind: "uninstall", offload: true };
const installed: InstalledPackage = { source: "winget", packageId: "X.Y", name: "X", installedVersion: "2.0", availableVersion: null, origin: "winget" };

const ops = () => calls.map((c) => (c.version ? `${c.kind} ${c.version}` : c.kind));
const done = async () => {
  await vi.waitFor(() => expect(useJobs.getState().jobs).toEqual({}), 5000);
  await new Promise((resolve) => setTimeout(resolve, 30));
};
const run = async (request: EnqueueRequest) => {
  useJobs.getState().enqueue(request);
  await done();
};
const logged = (text: string) => useLogs.getState().entries.filter((entry) => entry.text.includes(text)).length;
/** Kolikrát to HubGet uživateli řekl (oznámení v rohu okna po chvíli zmizí). */
const told = (text: string) => toasts.filter((message) => message.includes(text)).length;
const leftOut = () => told("zůstala odinstalovaná");
const inCatalog = (entry: object) => {
  const full = { id: "x", name: "X", tags: [], categories: [], ...entry } as unknown as CatalogEntry;
  queryClient.setQueryData(queryKeys.catalog, { catalog: { packages: [full] }, source: "bundled" });
  usePackageIndex.setState({ catalog: new Map([["x", full]]) });
};
const restores = () => backend.calls.filter((command) => command === "settings_restore").length;
/** Co je opravdu v počítači; HubGet to zjistí, až seznam znovu načte (`delay` ms). */
const pc = { apps: [] as InstalledPackage[], delay: 0, fail: false };
const really = (is: boolean, version = "2.0") => void (pc.apps = is ? [{ ...installed, installedVersion: version }] : []);
const markInstalled = (is: boolean, version = "2.0") => {
  really(is, version);
  queryClient.setQueryData(queryKeys.installed, pc.apps);
  usePackageIndex.setState({ installed: new Map(pc.apps.map((p) => ["x", p])) });
};
queryClient.getQueryCache().subscribe((event) => {
  if (event.type !== "updated" || event.action.type !== "success") return;
  // Párování s kartami dopočítá React o chvíli později – i po úpravě seznamu bez načtení
  setTimeout(() => {
    const list = queryClient.getQueryData<InstalledPackage[]>(queryKeys.installed) ?? [];
    usePackageIndex.setState({ installed: new Map(list.map((p) => [p.packageId === "Z.Z" ? "z" : "x", p])) });
  }, 60);
});

beforeEach(() => {
  calls.length = 0;
  steps = [];
  backend.calls.length = 0;
  backend.backup = "saved";
  backend.restore = null;
  Object.assign(backend, { updates: {}, offloaded: {}, prepared: {}, open: false, full: false, waiting: null, saving: null, finishing: null });
  backend.searched = 0;
  vi.useRealTimers();
  queryClient.clear();
  Object.assign(pc, { delay: 0, fail: false });
  useListFailures.setState({ sources: [], registryOnly: false });
  queryClient.setQueryDefaults(queryKeys.installed, {
    retry: false,
    queryFn: async () => {
      const { apps, delay, fail } = pc;
      await new Promise((resolve) => setTimeout(resolve, delay));
      if (fail) throw new Error("seznam nejde načíst");
      return [...apps];
    },
  });
  useLogs.setState({ entries: [] });
  toasts.length = 0;
  useToasts.setState({ push: (_tone, message) => void toasts.push(message) });
  useFailedBatch.setState({ items: [] });
  useAutoUpdates.setState({ parallelJobs: 1 });
  usePackageIndex.setState({ catalog: new Map() });
  useHistory.setState({ items: [] });
  useFallbackOffer.setState({ offers: [] });
  useLeftovers.setState({ check: async () => undefined });
  useOffloaded.setState({ items: {}, pending: {} });
  usePausedJobs.setState({ items: {} });
  vi.stubGlobal("navigator", { onLine: true, userAgent: "" });
  markInstalled(true);
});

describe("vrácení na starší verzi", () => {
  it("zrušené po odinstalaci novější: nejnovější se nainstaluje zpátky", async () => {
    steps = [success, untilCancelled];
    useJobs.getState().enqueue(rollback);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    useJobs.getState().cancel("x");
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
  });

  /** Zrušit vrácení uprostřed odinstalace novější verze; čas pak řídí test. */
  const cancelUninstall = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    steps = [untilCancelled];
    useJobs.getState().enqueue(rollback);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    useJobs.getState().cancel("x");
    await done();
    expect(ops()).toEqual(["uninstall"]);
  };

  it.each([
    ["aplikace zůstala: nic neinstaluje", true, ["uninstall"]],
    ["odinstalátor přesto doběhl: nejnovější se nainstaluje zpátky", false, ["uninstall", "install"]],
  ])("zrušené ještě během odinstalace, %s", async (_, stays, expected) => {
    await cancelUninstall();
    markInstalled(stays as boolean);
    await vi.advanceTimersByTimeAsync(70_000);
    await done();
    expect(ops()).toEqual(expected);
    expect(leftOut()).toBe(0);
  });

  it("odinstalátor ohlásil chybu, ale aplikaci odebral: starší se nainstaluje, a nejde-li to, vrátí se nejnovější", async () => {
    steps = [failedButGone];
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    expect(useHistory.getState().items.map((item) => [item.kind, item.outcome])).toEqual([["install", "success"], ["uninstall", "success"]]);
    markInstalled(true);
    calls.length = 0;
    steps = [failedButGone, failed];
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
  });

  it("výpis wingetu selhal a programy jsou jen podle registru: aplikaci nepřeinstaluje", async () => {
    await cancelUninstall();
    really(false);
    useListFailures.setState({ registryOnly: true });
    await vi.advanceTimersByTimeAsync(90_000);
    await done();
    expect(ops()).toEqual(["uninstall"]);
    expect(leftOut()).toBe(0);
  });

  it("aplikace je zpátky odjinud a uživatel místo pozastavené starší verze zvolí jinou: po zrušení se nic neinstaluje", async () => {
    usePausedJobs.getState().add("x", { request: { ...rollback, replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    let finish!: () => void;
    steps = [() => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue({ ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "update" });
    useJobs.getState().enqueue({ ...rollback, version: "1.5" });
    useJobs.getState().cancel("x");
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    finish();
    await done();
    expect(ops()).toEqual(["update"]);
  });

  it("starší verzi z historie místo pozastavené nejde nainstalovat: nejnovější se vrátí", async () => {
    usePausedJobs.getState().add("x", { request: { ...rollback, replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    markInstalled(false);
    steps = [failed];
    await run({ ...rollback, version: "1.5" });
    expect(ops()).toEqual(["install 1.5", "install"]);
  });

  it("vrácení zrušené při ověřování a aplikaci pak uživatel odinstaloval: nevrací se", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    pc.delay = 300;
    steps = [failed];
    useJobs.getState().enqueue(rollback);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(100);
    useJobs.getState().cancel("x");
    let finish!: () => void;
    steps = [() => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue({ ...app, kind: "uninstall" });
    await vi.advanceTimersByTimeAsync(1_000);
    finish();
    await done();
    await vi.advanceTimersByTimeAsync(70_000);
    await done();
    expect(ops()).toEqual(["uninstall", "uninstall"]);
    expect(leftOut()).toBe(0);
  });

  it("aplikaci, kterou po zrušení odinstaloval uživatel, HubGet nevnucuje", async () => {
    await cancelUninstall();
    await run({ ...app, kind: "uninstall" });
    markInstalled(false);
    await vi.advanceTimersByTimeAsync(70_000);
    await done();
    expect(ops()).toEqual(["uninstall", "uninstall"]);
    expect(leftOut()).toBe(0);
  });

  it("aplikaci, která zmizela až později (i v Nastavení Windows), jen připomene", async () => {
    await cancelUninstall();
    await vi.advanceTimersByTimeAsync(20_000);
    markInstalled(false);
    await vi.advanceTimersByTimeAsync(60_000);
    await done();
    expect(ops()).toEqual(["uninstall"]);
    expect(leftOut()).toBe(1);
  });

  it("odinstalátor doběhl, zatímco se stahoval instalátor téže aplikace: nejnovější se vrátí", async () => {
    await cancelUninstall();
    let finish!: () => void;
    steps = [() => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue({ ...app, kind: "download" });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    markInstalled(false);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ops()).toEqual(["uninstall", "download"]);
    finish();
    await done();
    await vi.advanceTimersByTimeAsync(10_000);
    await done();
    expect(ops()).toEqual(["uninstall", "download", "install"]);
  });

  it("zrušené při čekání na zavření aplikace po pokračování: nejnovější se vrátí jen jednou", async () => {
    steps = [success, paused];
    await run(rollback);
    markInstalled(false);
    backend.open = true;
    useJobs.getState().resume("x");
    await vi.waitFor(() => expect(useJobs.getState().jobs.x.progress.phase).toBe("closingApp"));
    useJobs.getState().cancel("x");
    backend.open = false;
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(told("nainstaluje zpátky")).toBe(1);
  });

  it("zrušené vracení při čekání na zavření aplikace to řekne jen jednou", async () => {
    steps = [success, failed, paused];
    await run(rollback);
    backend.open = true;
    useJobs.getState().resume("x");
    await vi.waitFor(() => expect(useJobs.getState().jobs.x.progress.phase).toBe("closingApp"));
    useJobs.getState().cancel("x");
    await done();
    // Úloha zjistí zrušení až při další kontrole běžící aplikace
    await new Promise((resolve) => setTimeout(resolve, 1200));
    expect(leftOut()).toBe(1);
  });

  it("vracení nejnovější verze jde pozastavit a pokračovat", async () => {
    steps = [success, failed, paused];
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(usePausedJobs.getState().items.x.request).toMatchObject({ kind: "install", returning: true });
    useJobs.getState().resume("x");
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install", "install"]);
  });

  it("zrušené vracení nejnovější verze se neopakuje a chyba starší zůstane k zopakování", async () => {
    steps = [success, failed, untilCancelled];
    useJobs.getState().enqueue(rollback);
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    useJobs.getState().cancel("x");
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(useFailedBatch.getState().items).toHaveLength(1);
    expect(leftOut()).toBe(1);
    expect(useHistory.getState().items.map((item) => item.outcome)).toEqual(expect.arrayContaining(["error", "cancelled"]));
  });

  it("zrušení po instalaci starší verze už nejnovější nevrací", async () => {
    steps = [success, paused];
    await run(rollback);
    let finish!: (restored: boolean) => void;
    backend.restore = () => new Promise((resolve) => (finish = resolve));
    useJobs.getState().resume("x");
    await vi.waitFor(() => expect(restores()).toBe(1));
    useJobs.getState().cancel("x");
    finish(true);
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install 1.0"]);
  });

  it("zrušené ve frontě po pokračování: nejnovější se vrátí jednou", async () => {
    steps = [success, paused, untilCancelled];
    await run(rollback);
    useJobs.getState().enqueue({ ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "install" });
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    useJobs.getState().resume("x");
    useJobs.getState().cancel("x");
    useJobs.getState().cancel("z");
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install", "install"]);
    expect(calls.at(-1)?.packageId).toBe("X.Y");
  });

  it("aplikaci, kterou odinstaloval uživatel, nevnucuje", async () => {
    markInstalled(false);
    steps = [failed];
    await run(rollback);
    expect(ops()).toEqual(["install 1.0"]);
  });

  it("pozastavené vrácení nezruší stažení instalátoru; jiná zvolená verze převezme i vrácení nejnovější", async () => {
    steps = [success, paused];
    await run(rollback);
    markInstalled(false);
    await run({ ...app, kind: "download" });
    expect(usePausedJobs.getState().items.x.request).toMatchObject({ restoreLatest: true });
    steps = [failed];
    await run({ ...app, kind: "install", version: "1.1" });
    expect(ops()).toEqual(["uninstall", "install 1.0", "download", "install 1.1", "install"]);
    expect(usePausedJobs.getState().items).toEqual({});
  });

  it("ani pozastavené stažení instalátoru pozastavené vrácení nepřepíše", async () => {
    steps = [success, paused, paused];
    await run(rollback);
    markInstalled(false);
    await run({ ...app, kind: "download" });
    expect(usePausedJobs.getState().items.x.request).toMatchObject({ kind: "install", restoreLatest: true });
  });

  it("místo pozastaveného vracení jiná verze z jiného zdroje: nejde-li, vrátí se původní balíček", async () => {
    useSettings.setState({ enabledSources: ["winget", "chocolatey"] });
    steps = [success, failed, paused];
    await run(rollback);
    markInstalled(false);
    steps = [failed];
    await run({ ...app, source: "chocolatey", packageId: "x", kind: "install", version: "1.1" });
    expect(calls.slice(3).map((c) => [c.kind, c.packageId, c.version])).toEqual([
      ["install", "x", "1.1"],
      ["install", "X.Y", undefined],
    ]);
    // Zopakování: nainstalovaný je zase původní balíček, tak se odinstaluje ten
    markInstalled(true);
    const request = useFailedBatch.getState().items.find((item) => item.version === "1.1")!;
    calls.length = 0;
    await run(request);
    expect(calls.map((c) => [c.kind, c.packageId])).toEqual([
      ["uninstall", "X.Y"],
      ["install", "x"],
    ]);
  });

  it("místo pozastaveného vracení obyčejná instalace: vrátí se původní jazyková varianta, zrušení to řekne", async () => {
    inCatalog({ sources: [{ source: "winget", packageId: "X.Y", version: "2.0", variants: [{ packageId: "X.Y.de", code: "de" }] }] });
    usePausedJobs.getState().add("x", { request: { ...rollback, packageId: "X.Y.cs", replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    markInstalled(false);
    steps = [untilCancelled];
    useJobs.getState().enqueue({ ...app, kind: "install" });
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    useJobs.getState().cancel("x");
    await done();
    expect(calls.map((c) => [c.kind, c.packageId])).toEqual([["install", "X.Y.cs"]]);
    expect(leftOut()).toBe(1);
  });

  it("výslovně zvolená jazyková varianta má přednost před původní", async () => {
    inCatalog({ sources: [{ source: "winget", packageId: "X.Y", version: "2.0", variants: [{ packageId: "X.Y.de", code: "de" }] }] });
    usePausedJobs.getState().add("x", { request: { ...rollback, packageId: "X.Y.cs", replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    markInstalled(false);
    await run({ ...app, packageId: "X.Y.de", kind: "install" });
    expect(calls.map((c) => c.packageId)).toEqual(["X.Y.de"]);
  });

  it("starší verze z jiného zdroje si pamatuje původní balíček – i v historii a po pozastavení", async () => {
    useSettings.setState({ enabledSources: ["winget", "chocolatey"] });
    const elsewhere: EnqueueRequest = { ...rollback, source: "chocolatey", packageId: "x", returnTo: { source: "winget", packageId: "X.Y" } };
    steps = [failed];
    await run(elsewhere);
    expect(calls.map((c) => [c.kind, c.packageId])).toEqual([["uninstall", "X.Y"]]);
    expect(useHistory.getState().items[0]).toMatchObject({ replaceInstalled: true, returnTo: { source: "winget", packageId: "X.Y" } });

    calls.length = 0;
    usePausedJobs.getState().add("x", { request: { ...elsewhere, replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    markInstalled(false);
    steps = [failed];
    await run({ ...app, kind: "install" });
    // Vrácení původního balíčku se nepovedlo – nic dalšího se nezkouší
    expect(calls.map((c) => [c.kind, c.packageId])).toEqual([["install", "X.Y"]]);
  });

  it("místo pozastaveného vracení nejnovější z jiného zdroje: nejde-li, vrátí se původní balíček", async () => {
    useSettings.setState({ enabledSources: ["winget", "chocolatey"] });
    usePausedJobs.getState().add("x", { request: { ...rollback, replaceInstalled: undefined, restoreLatest: true }, percent: null, at: 0 });
    markInstalled(false);
    steps = [failed];
    await run({ ...app, source: "chocolatey", packageId: "x", kind: "install" });
    expect(calls.map((c) => [c.kind, c.packageId])).toEqual([["install", "x"], ["install", "X.Y"]]);
    // Zopakovat = obyčejná instalace, nic neodinstalovat
    expect(useFailedBatch.getState().items).toHaveLength(1);
    expect(useFailedBatch.getState().items[0].replaceInstalled).toBeUndefined();
    expect(useHistory.getState().items.at(-1)?.replaceInstalled).toBeUndefined();
  });

  it("zahozené pozastavené vracení nejnovější řekne, že aplikace zůstala odinstalovaná", () => {
    usePausedJobs.getState().add("x", { request: { ...app, kind: "install", returning: true }, percent: null, at: 0 });
    useJobs.getState().discardPaused("x");
    expect(leftOut()).toBe(1);
    expect(calls).toEqual([]);
  });

  it("chyba vracení upraví opakování starší verze, ne jinou neúspěšnou operaci", async () => {
    steps = [failed, untilCancelled, success, failed, failed];
    useJobs.getState().enqueue({ ...app, kind: "repair" });
    useJobs.getState().enqueue({ ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "install" });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    useJobs.getState().enqueue(rollback);
    useJobs.getState().cancel("z");
    await done();
    const [other, again] = useFailedBatch.getState().items;
    expect(other).toMatchObject({ appId: "x", kind: "repair" });
    expect(other.restoreLatest).toBeUndefined();
    expect(again).toMatchObject({ appId: "x", version: "1.0", restoreLatest: true });
    expect(again.replaceInstalled).toBeUndefined();
  });

  it("vrátí se stejný balíček, ne jeho jazyková varianta", async () => {
    useSettings.setState({ language: "cs" });
    inCatalog({ sources: [{ source: "winget", packageId: "X.Y", version: "2.0", variants: [{ packageId: "X.Y.cs", code: "cs" }] }] });
    steps = [success, failed];
    await run(rollback);
    expect(calls.map((c) => c.packageId)).toEqual(["X.Y", "X.Y", "X.Y"]);
    // Obyčejná instalace variantu použije
    await run({ ...app, kind: "install" });
    expect(calls.at(-1)?.packageId).toBe("X.Y.cs");
  });

  it("nevrácené nastavení ohlásí", async () => {
    backend.restore = () => Promise.reject(new Error("drží jiný program"));
    await run(rollback);
    expect(logged("zůstalo současné")).toBe(1);
  });

  it("zahozené pozastavené stahování: nejnovější se nainstaluje zpátky", async () => {
    steps = [success, paused];
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    useJobs.getState().discardPaused("x");
    await done();
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(usePausedJobs.getState().items).toEqual({});
  });

  it("zahozené pozastavené stahování obyčejné instalace nic neinstaluje", async () => {
    steps = [paused];
    await run({ ...app, kind: "install" });
    useJobs.getState().discardPaused("x");
    await done();
    expect(ops()).toEqual(["install"]);
  });

  it("bez připojení k internetu se novější verze neodinstaluje", async () => {
    vi.stubGlobal("navigator", { onLine: false, userAgent: "" });
    await run(rollback);
    expect(ops()).toEqual([]);
    expect(backend.searched, "běžící aplikace se nezavírá").toBe(0);
    expect(useJobs.getState().jobs).toEqual({});
  });

  it("nejde-li zvolená verze stáhnout, jiný správce se místo ní nenabízí", async () => {
    const sources = [
      { source: "winget", packageId: "X.Y", version: "2.0" },
      { source: "chocolatey", packageId: "x", version: "2.0" },
    ];
    inCatalog({ sources });
    steps = [success, unavailable, success];
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(useFallbackOffer.getState().offers).toEqual([]);
    // Obyčejnou instalaci jiný správce nahradit může
    steps = [unavailable];
    await run({ ...app, kind: "install" });
    await vi.waitFor(() => expect(useFallbackOffer.getState().offers).toHaveLength(1));
  });
});

describe("jiný zdroj na pozadí", () => {
  it.each([
    ["jiného zdroje", undefined, true, ["X.Y"]],
    ["zvoleného zdroje", true, undefined, ["X.Y"]],
    ["žádného", undefined, undefined, ["X.Y", "x"]],
  ])("nedoložený vydavatel %s", async (_, own, other, expected) => {
    useSettings.setState({ enabledSources: ["winget", "chocolatey"] });
    markInstalled(false);
    inCatalog({
      sources: [
        { source: "winget", packageId: "X.Y", version: "2.0", unconfirmed: own },
        { source: "chocolatey", packageId: "x", version: "2.0", unconfirmed: other },
      ],
    });
    steps = [unavailable];
    await run({ ...app, kind: "install", background: true });
    expect(calls.map((c) => c.packageId)).toEqual(expected);
  });
});

describe("záloha před aktualizací", () => {
  it("neúplnou zapíše do protokolu", async () => {
    backend.backup = "partial";
    await run({ ...app, kind: "update" });
    expect(ops()).toEqual(["update"]);
    expect(logged("není úplná")).toBe(1);
  });
});

describe("odinstalátor skončil chybou, ale aplikaci odebral", () => {
  const other = { ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "uninstall" as const };

  it.each([
    ["uvolnění", offload, ["uninstall", "uninstall"]],
    ["vrácení verze", rollback, ["uninstall", "uninstall", "install 1.0"]],
  ])("%s: konec jiné úlohy uprostřed ověřování nic nepokazí", async (_, request, expected) => {
    useAutoUpdates.setState({ parallelJobs: 3 });
    pc.delay = 300;
    let finish!: () => void;
    steps = [failedButGone, () => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue(request);
    useJobs.getState().enqueue(other);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 100));
    finish();
    await done();
    expect(ops()).toEqual(expected);
    if (request === offload) expect([backend.offloaded.x, useOffloaded.getState().items.x?.backup]).toEqual(["2.0", true]);
  });

  it("až za chvíli: záloha platí a vracená aplikace nezmizí", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    steps = [failed];
    await run(offload);
    really(false);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });

    markInstalled(true);
    calls.length = 0;
    steps = [failed];
    await run(rollback);
    really(false);
    await vi.advanceTimersByTimeAsync(20_000);
    await done();
    expect(ops()).toEqual(["uninstall", "install"]);
  });

  it("obyčejné odinstalaci chybu nechá", async () => {
    steps = [failedButGone];
    await run({ ...app, kind: "uninstall" });
    expect(useHistory.getState().items[0].outcome).toBe("error");
  });
});

describe("uvolnění aplikace", () => {
  it("neúplná záloha nenahradí předchozí", async () => {
    backend.offloaded.x = "1.0";
    backend.backup = "partial";
    await run(offload);
    expect(backend.offloaded.x).toBe("1.0");
  });

  it.each([
    ["nepovedené nechá dřívější zálohu", "saved", failed, "1.0", { version: "1.0", backup: true, onRequest: true }],
    ["bez nastavení nechá dřívější zálohu", "nothing", success, "1.0", { version: "1.0", backup: true, onRequest: true }],
    ["dřívější zálohu nahradí až po odinstalaci", "saved", success, "2.0", { version: "2.0", backup: true }],
  ])("druhé uvolnění s nevráceným nastavením: %s", async (_, backup, step, stored, record) => {
    backend.offloaded.x = "1.0";
    useOffloaded.getState().add("x", { version: "1.0", backup: true, onRequest: true, at: 0 });
    backend.backup = backup;
    steps = [step];
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await run(offload);
    // Po chybě se záloha zahodí, až když je jisté, že aplikace zůstala
    await vi.advanceTimersByTimeAsync(70_000);
    expect(useOffloaded.getState().pending).toEqual({});
    expect(backend.offloaded.x).toBe(stored);
    expect(backend.prepared).toEqual({});
    expect(useOffloaded.getState().items.x).toMatchObject(record);
    expect(logged("je v Koši")).toBe(stored === "2.0" ? 1 : 0);
  });

  it("odinstalátor ohlásil chybu, ale aplikaci odebral: záloha platí", async () => {
    steps = [failedButGone];
    await run(offload);
    expect([backend.offloaded.x, backend.prepared.x]).toEqual(["2.0", undefined]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
    expect(useFailedBatch.getState().items).toEqual([]);
  });

  /** Uvolnění zrušené uprostřed odinstalace; čas pak řídí test. */
  const cancelOffload = async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    steps = [untilCancelled];
    useJobs.getState().enqueue(offload);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    useJobs.getState().cancel("x");
    await done();
    expect(backend.prepared.x).toBe("2.0");
  };

  it.each([
    ["aplikace zůstala: záloha se zahodí", true, undefined],
    ["odinstalátor přesto doběhl: záloha platí", false, "2.0"],
  ])("zrušené uvolnění, %s", async (_, stays, stored) => {
    await cancelOffload();
    markInstalled(stays);
    await vi.advanceTimersByTimeAsync(70_000);
    expect([backend.offloaded.x, backend.prepared.x]).toEqual([stored, undefined]);
    expect(useOffloaded.getState().items.x?.backup).toBe(stored && true);
    expect(ops()).toEqual(["uninstall"]);
  });

  it.each([
    ["aplikaci, která zmizela, uživatel hned instaluje: nastavení se vrátí", false, { ...app, kind: "install" }, 1],
    ["aplikace zůstala a uživatel ji aktualizuje: záloha se zahodí", true, { ...app, kind: "update" }, 0],
  ] as const)("zrušené uvolnění, %s", async (_, stays, next, restored) => {
    await cancelOffload();
    markInstalled(stays);
    await run(next);
    expect(logged("jako před uvolněním")).toBe(restored);
    await vi.advanceTimersByTimeAsync(70_000);
    expect([backend.prepared, backend.offloaded.x]).toEqual([{}, stays ? undefined : "2.0"]);
    expect(ops()).toEqual(["uninstall", next.kind]);
  });

  it("zrušené během zálohy: připravená se zahodí, hned zopakované uvolnění si ji nechá", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let saved!: () => void;
    backend.saving = () => new Promise((resolve) => (saved = resolve));
    const start = async () => {
      const before = backend.calls.length;
      useJobs.getState().enqueue(offload);
      await vi.waitFor(() => expect(backend.calls.slice(before)).toContain("settings_backup"));
      return saved;
    };
    const first = await start();
    useJobs.getState().cancel("x");
    first();
    await vi.advanceTimersByTimeAsync(70_000);
    expect([ops(), backend.prepared, useOffloaded.getState().pending]).toEqual([[], {}, {}]);

    const second = await start();
    useJobs.getState().cancel("x");
    const third = await start();
    second();
    third();
    await done();
    expect(ops()).toEqual(["uninstall"]);
    expect(backend.calls.filter((command) => command === "settings_offload_finish")).toHaveLength(2);
    expect(backend.offloaded.x).toBe("2.0");
  });

  it.each(["saved", "nothing"])("znovu uvolnit, když první odinstalátor mezitím maže nastavení (%s): platí první záloha", async (second) => {
    await cancelOffload();
    backend.backup = second;
    await run(offload);
    expect(backend.calls.filter((command) => command === "settings_backup")).toHaveLength(1);
    expect(ops()).toEqual(["uninstall", "uninstall"]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
    expect([backend.offloaded.x, backend.prepared]).toEqual(["2.0", {}]);
  });

  it("znovu uvolnit, když první odinstalátor přece jen doběhl: hotovo bez další odinstalace", async () => {
    await cancelOffload();
    really(false);
    await run(offload);
    expect(ops()).toEqual(["uninstall"]);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
    expect(useFailedBatch.getState().items).toEqual([]);
    expect(told("zůstalo uložené")).toBe(1);
  });

  it("seznam nejde načíst a uživatel aplikaci instaluje: nastavení čeká na požádání", async () => {
    await cancelOffload();
    markInstalled(false);
    pc.fail = true;
    useListFailures.setState({ sources: ["winget"] });
    await run({ ...app, kind: "install" });
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true, onRequest: true });
    expect([logged("jako před uvolněním"), logged("pořád uložené")]).toEqual([0, 1]);
  });

  it("seznam nejde načíst, ale aplikace v něm naposled byla: za uvolněnou se nevydává", async () => {
    await cancelOffload();
    pc.fail = true;
    await run({ ...app, kind: "install" });
    expect(useOffloaded.getState().items).toEqual({});
    expect(Object.keys(useOffloaded.getState().pending)).toEqual(["x"]);
  });

  it("balíček správce, který se teď nevypisuje (režim bez vývojářských), není pryč", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useSettings.setState({ enabledSources: ["winget", "npm"], userMode: "regular" });
    useOffloaded.getState().begin("n", { request: { ...offload, appId: "n", source: "npm", packageId: "n" }, version: "2.0", backup: true, at: 0 });
    resumeOffloads();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(Object.keys(useOffloaded.getState().pending)).toEqual(["n"]);
    useSettings.setState({ userMode: "developer" });
    resumeOffloads();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(useOffloaded.getState()).toMatchObject({ items: { n: { version: "2.0", backup: true } }, pending: {} });
    useSettings.setState({ enabledSources: ["winget"], userMode: "regular" });
  });

  it("odinstalátor běžel dlouho, než ho uživatel zrušil: hned zopakované uvolnění převezme první zálohu", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    steps = [untilCancelled];
    useJobs.getState().enqueue(offload);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(120_000);
    useJobs.getState().cancel("x");
    await done();
    backend.backup = "nothing";
    await run(offload);
    expect(backend.calls.filter((command) => command === "settings_backup")).toHaveLength(1);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
  });

  it("instalace počká, až se záloha dokončí, a nastavení vrátí", async () => {
    await cancelOffload();
    let finish!: () => void;
    backend.finishing = () => new Promise((resolve) => (finish = resolve));
    markInstalled(false);
    await vi.advanceTimersByTimeAsync(5_000);
    useJobs.getState().enqueue({ ...app, kind: "install" });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(ops()).toEqual(["uninstall"]);
    finish();
    await done();
    expect(ops()).toEqual(["uninstall", "install"]);
    expect([told("zůstalo uložené"), logged("jako před uvolněním")]).toEqual([1, 1]);
  });

  it("zrušené při ověřování a hned zopakované: konec prvního nezahodí zálohu druhého", async () => {
    pc.delay = 300;
    steps = [failed];
    useJobs.getState().enqueue(offload);
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    useJobs.getState().cancel("x");
    await run(offload);
    expect(ops()).toEqual(["uninstall", "uninstall"]);
    expect([backend.offloaded.x, backend.prepared]).toEqual(["2.0", {}]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
  });

  it("aplikace zmizela, HubGet o tom ještě neví a uživatel ji aktualizuje: záloha zůstane", async () => {
    await cancelOffload();
    really(false);
    steps = [failed];
    await run({ ...app, kind: "update" });
    expect([backend.offloaded.x, backend.prepared]).toEqual(["2.0", {}]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
  });

  it("aplikace zmizela uprostřed kontroly a uživatel ji aktualizuje: starý seznam o záloze nerozhodne", async () => {
    pc.delay = 1_000;
    await cancelOffload();
    await vi.advanceTimersByTimeAsync(4_300);
    really(false);
    steps = [failed];
    await run({ ...app, kind: "update" });
    await vi.advanceTimersByTimeAsync(70_000);
    expect([backend.offloaded.x, backend.prepared]).toEqual(["2.0", {}]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
  });

  it("aplikace zmizela a při poslední kontrole skončila jiná úloha: záloha zůstane", async () => {
    pc.delay = 1_000;
    await cancelOffload();
    // Kontroly: 4, 13, 29 a 60 s po zrušení (načtení trvá sekundu)
    await vi.advanceTimersByTimeAsync(40_000);
    really(false);
    let finish!: () => void;
    steps = [() => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue({ ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "uninstall" });
    for (let i = 0; i < 40 && queryClient.isFetching() === 0; i++) await vi.advanceTimersByTimeAsync(500);
    await vi.advanceTimersByTimeAsync(300);
    finish();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
  });

  it("odinstalátor dobíhá, zatímco uživatel spustil aktualizaci: záloha se nezahodí", async () => {
    await cancelOffload();
    steps = [failed];
    await run({ ...app, kind: "update" });
    really(false);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
  });

  it("záloha se zrovna zahazuje a uživatel aplikaci uvolní znovu: vznikne nová", async () => {
    await cancelOffload();
    let finish!: () => void;
    backend.finishing = () => new Promise((resolve) => (finish = resolve));
    for (let i = 0; i < 200 && !finish; i++) await vi.advanceTimersByTimeAsync(500);
    backend.finishing = null;
    useJobs.getState().enqueue(offload);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(ops()).toEqual(["uninstall"]);
    finish();
    await done();
    expect(backend.calls.filter((command) => command === "settings_backup")).toHaveLength(2);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
    expect(backend.offloaded.x).toBe("2.0");
  });

  it("obyčejná odinstalace po zrušeném uvolnění: doběhlo-li, je hotovo; jinak se záloha zahodí", async () => {
    await cancelOffload();
    really(false);
    await run({ ...app, kind: "uninstall" });
    expect(ops()).toEqual(["uninstall"]);
    expect(useFailedBatch.getState().items).toEqual([]);

    markInstalled(true);
    useOffloaded.setState({ items: {}, pending: {} });
    calls.length = 0;
    await cancelOffload();
    await run({ ...app, kind: "uninstall" });
    expect(ops()).toEqual(["uninstall", "uninstall"]);
    await vi.advanceTimersByTimeAsync(70_000);
    expect([useOffloaded.getState().items, useOffloaded.getState().pending]).toEqual([{}, {}]);
  });

  it("vrácení verze po zrušeném uvolnění: zrušené i nepovedené záznam uzavře a o uvolnění nemluví", async () => {
    await cancelOffload();
    steps = [untilCancelled];
    useJobs.getState().enqueue(rollback);
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    useJobs.getState().cancel("x");
    await done();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(useOffloaded.getState()).toMatchObject({ items: {}, pending: {} });
    expect(backend.prepared).toEqual({});

    calls.length = 0;
    await cancelOffload();
    steps = [success, failed];
    await run(rollback);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(ops()).toEqual(["uninstall", "uninstall", "install 1.0", "install"]);
    expect(useOffloaded.getState()).toMatchObject({ items: {}, pending: {} });
    expect([told("zůstalo uložené"), logged("jako před uvolněním")]).toEqual([0, 0]);
  });

  it("zrušení ještě před odinstalací starou zálohu neomladí: další uvolnění udělá novou", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    useOffloaded.getState().begin("x", { request: offload, version: "2.0", backup: true, at: Date.now() - 3 * 86_400_000 });
    backend.open = true;
    useJobs.getState().enqueue(offload);
    await vi.waitFor(() => expect(useJobs.getState().jobs.x.progress.phase).toBe("closingApp"));
    useJobs.getState().cancel("x");
    backend.open = false;
    await done();
    await vi.advanceTimersByTimeAsync(3_000);
    await run(offload);
    expect(backend.calls.filter((command) => command === "settings_backup")).toHaveLength(1);
    expect(ops()).toEqual(["uninstall"]);
  });

  it.each([["uvolnit", true], ["odinstalovat", undefined]])("odinstalátor doběhl a záloha se právě dokončuje, uživatel dá znovu %s: hotovo bez chyby", async (_, again) => {
    await cancelOffload();
    really(false);
    let finish!: () => void;
    backend.finishing = () => new Promise((resolve) => (finish = resolve));
    for (let i = 0; i < 200 && !finish; i++) await vi.advanceTimersByTimeAsync(100);
    useJobs.getState().enqueue({ ...app, kind: "uninstall", offload: again });
    await vi.advanceTimersByTimeAsync(1_000);
    finish();
    await done();
    expect(ops()).toEqual(["uninstall"]);
    expect(useFailedBatch.getState().items).toEqual([]);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
    expect(told("zůstalo uložené")).toBe(1);
  });

  it("příliš velké nastavení nezahodí zálohu z dřívějška, nepovedená záloha ano", async () => {
    const earlier = { request: offload, version: "1.0", backup: true, at: 0 };
    for (const [outcome, kept] of [["tooLarge", true], ["error", false]] as const) {
      useOffloaded.getState().begin("x", earlier);
      backend.backup = outcome;
      await run(offload);
      expect("x" in useOffloaded.getState().pending, outcome).toBe(kept);
    }
  });

  it("dokud může odinstalátor dobíhat, aplikaci nic na pozadí nemění", async () => {
    await cancelOffload();
    useJobs.getState().enqueue({ ...app, kind: "update", background: true });
    expect(useJobs.getState().jobs).toEqual({});
    await vi.advanceTimersByTimeAsync(70_000);
    expect(useOffloaded.getState().pending).toEqual({});
    await run({ ...app, kind: "update", background: true });
    expect(ops()).toEqual(["uninstall", "update"]);
  });

  it("další operaci uživatel vyřadil ještě z fronty: o záloze se rozhodne dál", async () => {
    await cancelOffload();
    let finish!: () => void;
    steps = [() => new Promise((resolve) => (finish = () => resolve({ outcome: "success" })))];
    useJobs.getState().enqueue({ ...app, appId: "z", appName: "Z", packageId: "Z.Z", kind: "update" });
    useJobs.getState().enqueue({ ...app, kind: "update" });
    useJobs.getState().cancel("x");
    really(false);
    await vi.advanceTimersByTimeAsync(70_000);
    expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    finish();
    await done();
  });

  it.each([
    ["odinstalovala se: záloha platí", () => really(false), { version: "2.0", backup: true }, []],
    ["zůstala: záloha se zahodí", () => undefined, undefined, []],
    ["seznam nejde načíst: záloha čeká dál", () => void (pc.fail = true), undefined, ["x"]],
    ["seznam je jen podle registru: záloha čeká dál", () => (really(false), useListFailures.setState({ registryOnly: true })), undefined, ["x"]],
  ] as [string, () => unknown, object | undefined, string[]][])("HubGet skončil uprostřed uvolnění, aplikace %s", async (_, change, record, left) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    backend.prepared.x = "2.0";
    useOffloaded.getState().begin("x", { request: offload, version: "2.0", backup: true, at: 0 });
    change();
    resumeOffloads();
    await vi.advanceTimersByTimeAsync(90_000);
    expect(Object.keys(useOffloaded.getState().pending)).toEqual(left);
    if (record) expect(useOffloaded.getState().items.x).toMatchObject(record);
    else expect(useOffloaded.getState().items).toEqual({});
    expect([backend.offloaded.x, backend.prepared.x]).toEqual([record ? "2.0" : undefined, left.length ? "2.0" : undefined]);
  });

  it("uvolnění během vracení nastavení: nový záznam zůstane", async () => {
    let restored!: () => void;
    backend.restore = () => new Promise((resolve) => (restored = () => resolve(true)));
    useOffloaded.getState().add("x", { version: "1.0", backup: true, onRequest: true, at: 0 });
    const restoring = restoreOffloaded(app);
    await run(offload);
    expect(backend.waiting).toBe("1.0");
    restored();
    await restoring;
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: true });
  });

  it("nedokončená záloha odinstalované aplikace se nevydává za uloženou a dřívější platí dál", async () => {
    backend.full = true;
    await run(offload);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup: false });
    useOffloaded.getState().add("x", { version: "1.0", backup: true, at: 0 });
    markInstalled(true);
    await run(offload);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "1.0", backup: true });
    expect([told("nepodařilo dokončit"), told("zůstalo uložené"), told("je v Koši")]).toEqual([2, 0, 0]);
  });

  it("vrácení aktualizace nevrátí nastavení z doby před uvolněním", async () => {
    backend.offloaded.x = "1.0";
    useOffloaded.getState().add("x", { version: "1.0", backup: true, onRequest: true, at: 0 });
    await run(rollback);
    expect(logged("obnovené ze zálohy")).toBe(0);
    expect(backend.offloaded.x).toBe("1.0");
  });

  it("aktualizace nepřepíše zálohu, která čeká na vrácení", async () => {
    await run(offload);
    markInstalled(false);
    backend.restore = () => Promise.reject(new Error("drží jiný program"));
    await run({ ...app, kind: "install" });
    backend.restore = null;
    const newer = { ...installed, installedVersion: "2.5" };
    queryClient.setQueryData(queryKeys.installed, [newer]);
    usePackageIndex.setState({ installed: new Map([["x", newer]]) });
    await run({ ...app, kind: "update" });
    expect([backend.offloaded.x, backend.updates.x]).toEqual(["2.0", "2.5"]);
    await restoreOffloaded(app);
    expect(logged("jako před uvolněním")).toBe(1);
  });

  it("chybějící zálohu ohlásí", async () => {
    useOffloaded.getState().add("x", { version: "1.0", backup: true, at: 0 });
    await restoreOffloaded(app);
    expect(logged("už není k dispozici")).toBe(1);
    expect(useOffloaded.getState().items).toEqual({});
  });

  it("nastavení se nevrací dvakrát zároveň", async () => {
    useOffloaded.getState().add("x", { version: "1.0", backup: true, at: 0 });
    let finish!: (restored: boolean) => void;
    backend.restore = () => new Promise((resolve) => (finish = resolve));
    const both = [restoreOffloaded(app), restoreOffloaded(app)];
    finish(true);
    await Promise.all(both);
    expect(restores()).toBe(1);
  });

  it.each(["partial", "tooLarge", "error"])("bez úplné zálohy nastavení (%s) se neodinstaluje", async (outcome) => {
    backend.backup = outcome;
    await run(offload);
    expect(ops()).toEqual([]);
    expect(useOffloaded.getState().items).toEqual({});
  });

  it.each([["saved", true], ["nothing", false]])("s výsledkem zálohy %s se odinstaluje", async (outcome, backup) => {
    backend.backup = outcome as string;
    await run(offload);
    expect(ops()).toEqual(["uninstall"]);
    expect(useOffloaded.getState().items.x).toMatchObject({ version: "2.0", backup });
  });

  it("po opětovné instalaci se nastavení vrátí a záznam zmizí", async () => {
    await run(offload);
    markInstalled(false);
    await run({ ...app, kind: "install" });
    expect(restores()).toBe(1);
    expect(useOffloaded.getState().items).toEqual({});
  });

  it("aplikaci mezitím nainstalovanou odjinud stará záloha nepřepíše", async () => {
    useOffloaded.getState().add("x", { version: "1.0", backup: true, at: 0 });
    backend.offloaded.x = "1.0";
    await run({ ...app, kind: "install", version: "2.1" });
    expect(restores() + logged("pořád uložené")).toBe(0);
    // Ani po obyčejné odinstalaci a nové instalaci
    await run({ ...app, kind: "uninstall" });
    markInstalled(false);
    await run({ ...app, kind: "install" });
    expect(restores()).toBe(0);
    expect(logged("pořád uložené"), "připomenutí").toBe(1);
    // Na požádání ano
    await restoreOffloaded(app);
    expect(restores()).toBe(1);
    expect(useOffloaded.getState().items).toEqual({});
  });

  it("nejde-li nastavení vrátit (aplikace běží), záloha se nezapomene", async () => {
    await run(offload);
    markInstalled(false);
    backend.restore = () => Promise.reject(new Error("drží jiný program"));
    await run({ ...app, kind: "install" });
    expect(useOffloaded.getState().items.x).toMatchObject({ backup: true, onRequest: true });
    expect(logged("zatím nevrátilo")).toBe(1);
    backend.restore = null;
    await restoreOffloaded(app);
    expect(useOffloaded.getState().items).toEqual({});
  });
});
