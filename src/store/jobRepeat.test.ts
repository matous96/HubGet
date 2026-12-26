import { beforeEach, describe, expect, it, vi } from "vitest";

// Skutečná fronta úloh s náhradním správcem – nic se neinstaluje, žádná síť
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, { window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }) });
});

// Běžící procesy aplikace: test určí, co se „najde“, zavření je vždy úspěšné
const running = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/services/processes", async (original) => ({
  ...(await original<typeof import("@/services/processes")>()),
  findAppProcesses: async () => running.list,
  findFileUsers: async () => running.list,
  closeApp: async () => {
    running.list = [];
    return { alive: [], waiting: [] };
  },
  endProcesses: async () => [],
}));

import { queryClient, queryKeys } from "@/app/queryClient";
import { managers } from "@/services/managers";
import type { OperationRequest, OperationResult } from "@/services/managers/types";
import type { InstalledPackage } from "@/types";
import { useAppInUse } from "./appInUse";
import { useAutoUpdates } from "./autoUpdates";
import { useHistory } from "./history";
import { useJobs, type EnqueueRequest } from "./jobs";
import { useLeftovers } from "./leftovers";
import { useListFailures } from "./listFailures";
import { usePackageIndex } from "./packageIndex";
import { usePausedJobs } from "./pausedJobs";
import { useSettings } from "./settings";
import { retryRequest, useFailedBatch } from "./updateFixes";
import { useUpdatePins } from "./updatePins";
import { userRequestOf } from "@/lib/jobRequest";

const calls: OperationRequest[] = [];
let results: (OperationResult | Promise<OperationResult>)[] = [];
const original = managers.winget;
managers.winget = new Proxy(original, {
  get(target, key) {
    if (key === "startOperation") {
      return (request: OperationRequest) => {
        calls.push(request);
        const done = Promise.resolve<OperationResult>(results.shift() ?? { outcome: "success" }).then((result) => {
          // Soubory drží běžící aplikace
          if (result.errorKey === "inUse" || result.errorKey === "inUseByOther") running.list = [{ pid: 1, name: "x.exe", certain: true, visible: true, gui: true }];
          return result;
        });
        return { done, cancel: () => undefined };
      };
    }
    if (key === "isAvailable") return async () => true;
    return Reflect.get(target, key);
  },
});

const app = { appId: "x", appName: "X", source: "winget" as const, packageId: "X.Y" };
const rollback: EnqueueRequest = { ...app, kind: "install", version: "1.0", replaceInstalled: true, skipVersion: "2.0" };
const offload: EnqueueRequest = { ...app, kind: "uninstall", offload: true };
const failed: OperationResult = { outcome: "error", error: "chyba", errorKey: "unknown" };

const leftovers = vi.fn(async () => undefined);
const ops = () => calls.map((c) => (c.version ? `${c.kind} ${c.version}` : c.kind));
/** Zařadí úlohu a počká, až fronta doběhne. */
async function run(request: EnqueueRequest, ...outcomes: OperationResult[]) {
  calls.length = 0;
  results = outcomes;
  useJobs.getState().enqueue(request);
  await done();
}
async function done() {
  await vi.waitFor(() => expect(useJobs.getState().jobs).toEqual({}), 5000);
  await new Promise((r) => setTimeout(r, 20));
}
const skipped = () => JSON.stringify(useUpdatePins.getState().pins);

beforeEach(() => {
  queryClient.clear();
  // Nové načtení vrátí, co si test nastavil
  queryClient.setQueryDefaults(queryKeys.installed, { retry: false, queryFn: () => queryClient.getQueryData(queryKeys.installed) ?? [] });
  useHistory.setState({ items: [] });
  useFailedBatch.getState().clear();
  useUpdatePins.setState({ pins: {} });
  usePausedJobs.setState({ items: {} });
  useAppInUse.getState().close();
  leftovers.mockClear();
  useLeftovers.setState({ check: leftovers });
  useSettings.setState({ forceCloseRunning: false });
  useListFailures.setState({ sources: [] });
  usePackageIndex.setState({ installed: new Map() });
  running.list = [];
});

describe("opakování „Uvolnit aplikaci“ zůstane uvolněním", () => {
  // Uvolnit jde jen nainstalovanou aplikaci se známou verzí (k ní patří záloha nastavení)
  const markInstalled = () => {
    const pkg: InstalledPackage = { source: "winget", packageId: "X.Y", name: "X", installedVersion: "2.0", availableVersion: null, origin: "winget" };
    queryClient.setQueryData(queryKeys.installed, [pkg]);
  };
  beforeEach(markInstalled);

  it("bez chyby se zbytky nehledají, u obyčejné odinstalace ano", async () => {
    await run(offload);
    expect(leftovers).not.toHaveBeenCalled();
    await run({ ...app, kind: "uninstall" });
    expect(leftovers).toHaveBeenCalledTimes(1);
  });

  it("Zkusit neúspěšné znovu, z historie i z průvodce chybou", async () => {
    await run(offload, failed);
    const [entry] = useHistory.getState().items;
    const requests = [useFailedBatch.getState().items[0], userRequestOf(entry), retryRequest(entry)];
    for (const request of requests) {
      expect(request).toMatchObject({ kind: "uninstall", offload: true });
      markInstalled();
      await run(request);
      expect(ops()).toEqual(["uninstall"]);
    }
    expect(leftovers).not.toHaveBeenCalled();
  });

  it("automatické zavření běžící aplikace a hned druhý pokus", async () => {
    useSettings.setState({ forceCloseRunning: true });
    for (const errorKey of ["inUse", "inUseByOther"]) {
      useHistory.setState({ items: [] });
      markInstalled();
      await run(offload, { outcome: "error", errorKey, error: "běží" });
      expect(ops()).toEqual(["uninstall", "uninstall"]);
      expect(useHistory.getState().items).toMatchObject([{ outcome: "success", offload: true }]);
    }
    expect(leftovers).not.toHaveBeenCalled();
  });

  it("souběh instalací: samostatné opakování", async () => {
    useAutoUpdates.setState({ parallelJobs: 3 });
    for (const [request, expected] of [
      [offload, ["install", "uninstall", "uninstall"]],
      [rollback, ["install", "uninstall", "uninstall", "install 1.0"]],
    ] as const) {
      calls.length = 0;
      markInstalled();
      let release!: (result: OperationResult) => void;
      results = [new Promise((resolve) => (release = resolve)), { outcome: "error", errorKey: "busy", error: "busy" }];
      useJobs.getState().enqueue({ ...app, appId: "o", packageId: "O.O", kind: "install" });
      await vi.waitFor(() => expect(calls).toHaveLength(1));
      useJobs.getState().enqueue(request);
      await vi.waitFor(() => expect(calls).toHaveLength(2));
      await new Promise((r) => setTimeout(r, 20));
      release({ outcome: "success" });
      await done();
      expect(ops()).toEqual(expected);
    }
    expect(leftovers).not.toHaveBeenCalled();
    expect(skipped()).toContain("2.0");
  });

  it("po zavření běžící aplikace", async () => {
    await run(offload, { outcome: "error", errorKey: "inUse", error: "běží" });
    const request = useAppInUse.getState().request!;
    expect(request).toMatchObject({ offload: true });
    // Uživatel ji v dialogu zavřel
    running.list = [];
    await run(request);
    expect(leftovers).not.toHaveBeenCalled();
  });

  it("automatické uvolnění opakuje uživatel – už ne na pozadí", () => {
    expect(userRequestOf({ ...offload, background: true })).toEqual(offload);
  });
});

describe("vrácení na starší verzi", () => {
  it("odinstaluje novější, nainstaluje starší a vadnou přeskočí", async () => {
    await run(rollback);
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    expect(skipped()).toContain("2.0");
  });

  it("po pozastavení pokračuje jen instalací a vadnou verzi přeskočí taky", async () => {
    await run(rollback, { outcome: "success" }, { outcome: "cancelled", paused: true });
    expect(skipped()).not.toContain("2.0");
    expect(usePausedJobs.getState().items.x.request.replaceInstalled).toBeUndefined();
    calls.length = 0;
    useJobs.getState().resume("x");
    await done();
    expect(ops()).toEqual(["install 1.0"]);
    expect(skipped()).toContain("2.0");
  });

  it("aplikace nainstalovaná pod jiným id (jazyková varianta, bez id wingetu, přenosná) není pryč", async () => {
    for (const packageId of ["X.Y.cs", "ARP\\User\\X64\\X", "DISK\\X"]) {
      const pkg: InstalledPackage = { source: "winget", packageId, name: "X", installedVersion: "2.0", availableVersion: null, origin: "winget" };
      queryClient.setQueryData(queryKeys.installed, [pkg]);
      usePackageIndex.setState({ installed: new Map([["x", pkg]]) });
      // Odinstalace se nepovede – starší verze se přes novější neinstaluje
      await run(rollback, failed);
      expect(ops(), packageId).toEqual(["uninstall"]);
    }
  });

  it("starší verze nejde nainstalovat až po pozastavení: aplikace nezůstane odinstalovaná", async () => {
    await run(rollback, { outcome: "success" }, { outcome: "cancelled", paused: true });
    calls.length = 0;
    results = [failed, { outcome: "success" }];
    useJobs.getState().resume("x");
    await done();
    expect(ops()).toEqual(["install 1.0", "install"]);
    expect(skipped()).not.toContain("2.0");
    // Nejnovější je zpátky – další pokus ji zase musí odinstalovat
    const [request] = useFailedBatch.getState().items;
    expect(request).toMatchObject({ version: "1.0", replaceInstalled: true, skipVersion: "2.0" });
    expect(request.restoreLatest).toBeUndefined();
    expect(useHistory.getState().items.find((i) => i.version === "1.0")).toMatchObject({ outcome: "error", replaceInstalled: true });
  });

  it("pozastavenou úlohu z pozadí pokračuje uživatel", async () => {
    await run({ ...app, kind: "update", background: true, targetVersion: "3.0" }, { outcome: "cancelled", paused: true });
    const { request } = usePausedJobs.getState().items.x;
    expect(request).toMatchObject({ kind: "update", targetVersion: "3.0" });
    expect(request.background).toBeUndefined();
  });

  it("neúspěšná odinstalace se z historie zopakuje jako vrácení, ne jako odinstalace", async () => {
    await run(rollback, failed);
    expect(ops()).toEqual(["uninstall"]);
    const { items } = useHistory.getState();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "install", version: "1.0", outcome: "error", replaceInstalled: true, skipVersion: "2.0" });
    await run(userRequestOf(items[0]));
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    expect(leftovers).not.toHaveBeenCalled();
  });

  it("sledovaná instalace zůstane sledovaná i z historie", async () => {
    await run({ ...app, kind: "install", track: true }, failed);
    expect(userRequestOf(useHistory.getState().items[0])).toMatchObject({ track: true });
  });

  it("starší verze nejde nainstalovat: vrátí se nejnovější a opakování ji zase odinstaluje", async () => {
    await run(rollback, { outcome: "success" }, failed, { outcome: "success" });
    expect(ops()).toEqual(["uninstall", "install 1.0", "install"]);
    expect(useFailedBatch.getState().items[0]).toMatchObject({ replaceInstalled: true, skipVersion: "2.0" });
  });

  it("aplikace zůstala odinstalovaná: opakování už jen instaluje", async () => {
    await run(rollback, { outcome: "success" }, failed, failed);
    const [request] = useFailedBatch.getState().items;
    expect(request).toMatchObject({ version: "1.0", skipVersion: "2.0" });
    expect(request.replaceInstalled).toBeUndefined();
    // Z historie to rozhodne načtený seznam nainstalovaných
    const entry = useHistory.getState().items.find((i) => i.version === "1.0")!;
    queryClient.setQueryData(queryKeys.installed, []);
    // Nejde-li starší verze nainstalovat, nejnovější se nevnucuje – aplikaci předtím někdo odinstaloval
    await run(userRequestOf(entry), failed);
    expect(ops()).toEqual(["install 1.0"]);
    // Seznam bez aplikací wingetu (jeho výpis selhal) nic neříká – raději odinstalovat
    queryClient.setQueryData(queryKeys.installed, []);
    useListFailures.setState({ sources: ["winget"] });
    await run(userRequestOf(entry));
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    useListFailures.setState({ sources: [] });
    // Totéž, když je winget v Nastavení vypnutý
    queryClient.setQueryData(queryKeys.installed, []);
    useSettings.setState({ enabledSources: ["scoop"] });
    await run(userRequestOf(entry));
    expect(ops()).toEqual(["uninstall", "install 1.0"]);
    useSettings.setState({ enabledSources: ["winget", "scoop"] });
    queryClient.setQueryData(queryKeys.installed, []);
    await run(userRequestOf(entry));
    expect(ops()).toEqual(["install 1.0"]);
    expect(skipped()).toContain("2.0");
  });
});

describe("HubGet sám sebe přes správce balíčků", () => {
  it("neinstaluje ani neaktualizuje, odinstalovat jde", async () => {
    const own = { ...app, appId: "hubget", packageId: "HubGet.HubGet" };
    for (const kind of ["install", "update"] as const) {
      await run({ ...own, kind });
      expect(ops()).toEqual([]);
    }
    await run({ ...own, kind: "uninstall" });
    expect(ops()).toEqual(["uninstall"]);
  });
});
