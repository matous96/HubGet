import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, { window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }) });
});
const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", async (original) => ({ ...(await original<object>()), invoke }));
vi.mock("@/lib/tauri", async (original) => ({ ...(await original<object>()), isTauri: () => true }));

import { QueryObserver } from "@tanstack/react-query";
import { queryClient, queryKeys } from "@/app/queryClient";
import type { InstalledPackage } from "@/types";
import { useLeftovers } from "./leftovers";
import { useSettings } from "./settings";

const signal = { appId: "signal", appName: "Signal", source: "winget" as const, packageId: "OpenWhisperSystems.Signal" };
const scoopCopy: InstalledPackage = { source: "scoop", packageId: "extras/signal", name: "signal", installedVersion: "7.0", availableVersion: null, origin: "scoop" };
const item = { path: "C:\\Users\\x\\AppData\\Roaming\\Signal", kind: "folder", size: 1, files: 1, admin: false };
const installed = (list: InstalledPackage[]) => queryClient.setQueryData([...queryKeys.installed, "test"], list);
const commands = () => invoke.mock.calls.map(([command]) => command);

beforeEach(() => {
  vi.useFakeTimers();
  queryClient.clear();
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) =>
    command === "leftover_scan" ? { items: [item], stillInstalled: false, traced: 0 } : { removed: [item.path], failed: [], needsAdmin: [], backup: null },
  );
  useLeftovers.setState({ pending: null, waiting: [] });
  useSettings.setState({ advancedUninstall: false, autoCleanup: false });
});
afterEach(() => vi.useRealTimers());

/** Spustí hledání a nechá doběhnout všechny pokusy. */
async function check(job: typeof signal) {
  const done = useLeftovers.getState().check(job);
  await vi.advanceTimersByTimeAsync(20_000);
  await done;
}

describe("zbytky po odinstalaci víc aplikací", () => {
  const discord = { ...signal, appId: "discord", appName: "Discord", packageId: "Discord.Discord" };

  it("se nabídnou postupně a zavře se jen potvrzený dialog", async () => {
    installed([]);
    await Promise.all([check(signal), check(discord)]);
    const { pending, waiting, remove } = useLeftovers.getState();
    expect([pending?.appName, waiting.map((f) => f.appName)]).toEqual(["Signal", ["Discord"]]);
    let finish: (value: unknown) => void = () => undefined;
    invoke.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const removing = remove([item.path]);
    await vi.advanceTimersByTimeAsync(0);
    expect(invoke).toHaveBeenLastCalledWith("remove_leftovers", expect.objectContaining({ appName: "Signal", paths: [item.path] }));
    expect(useLeftovers.getState().pending?.appName).toBe("Signal");
    finish({ removed: [item.path], failed: [], needsAdmin: [], backup: null });
    await removing;
    expect(useLeftovers.getState()).toMatchObject({ pending: { appName: "Discord" }, waiting: [] });
    useLeftovers.getState().dismiss();
    expect(useLeftovers.getState().pending).toBeNull();
  });

  it("dokončené mazání nezavře dialog, který mezitím přišel na řadu", async () => {
    installed([]);
    await Promise.all([check(signal), check(discord)]);
    let finish: (value: unknown) => void = () => undefined;
    invoke.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const removing = useLeftovers.getState().remove([item.path]);
    useLeftovers.getState().dismiss();
    expect(useLeftovers.getState().pending?.appName).toBe("Discord");
    finish({ removed: [item.path], failed: [], needsAdmin: [], backup: null });
    await removing;
    expect(useLeftovers.getState().pending?.appName).toBe("Discord");
  });
});

describe("nové hledání téže aplikace", () => {
  const discord = { ...signal, appId: "discord", appName: "Discord", packageId: "Discord.Discord" };
  const found = (path: string) => ({ items: [{ ...item, path }], stillInstalled: false, traced: 0 });
  const paths = () => {
    const { pending, waiting } = useLeftovers.getState();
    return [pending, ...waiting].map((f) => f?.items.map((i) => i.path).join() ?? null);
  };

  it("nahradí předchozí nález na jeho místě ve frontě", async () => {
    installed([]);
    invoke.mockImplementation(async (_: string, args: { name: string }) => found(`${args.name} 1`));
    await Promise.all([check(signal), check(discord)]);
    invoke.mockImplementation(async (_: string, args: { name: string }) => found(`${args.name} 2`));
    await check(signal);
    expect(paths()).toEqual(["Signal 2", "Discord 1"]);
    await check(discord);
    expect(paths()).toEqual(["Signal 2", "Discord 2"]);
  });

  it("bez nálezu zavře zastaralý dialog", async () => {
    installed([]);
    await check(signal);
    invoke.mockImplementation(async () => ({ items: [], stillInstalled: false, traced: 0 }));
    await check(signal);
    expect(paths()).toEqual([null]);
  });

  it("počká, až doběhne mazání předchozího nálezu", async () => {
    installed([]);
    await check(signal);
    let finish: (value: unknown) => void = () => undefined;
    invoke.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const removal = useLeftovers.getState().remove([item.path]);
    invoke.mockImplementation(async () => found("druhý"));
    await check(signal);
    expect(paths()).toEqual([item.path, "druhý"]);
    finish({ removed: [item.path], failed: [], needsAdmin: [], backup: null });
    await removal;
    expect(paths()).toEqual(["druhý"]);
  });

  it("se opakuje, dokud odinstalátor nedoběhne", async () => {
    installed([]);
    invoke.mockResolvedValueOnce({ items: [], stillInstalled: true, traced: 0 });
    await check(signal);
    expect(commands()).toEqual(["leftover_scan", "leftover_scan"]);
    expect(paths()).toEqual([item.path]);
  });
});

describe("zbytky po odinstalaci jedné ze dvou kopií", () => {
  it("se nesmažou, když kopie přibyla při otevřeném dialogu", async () => {
    installed([]);
    await check(signal);
    installed([scoopCopy]);
    const result = await useLeftovers.getState().remove([item.path]);
    expect(result).toMatchObject({ removed: [], failed: [item.path] });
    expect(commands()).toEqual(["leftover_scan"]);
  });

  it("zastaralý seznam se před dalším pokusem načte znovu", async () => {
    // Chocolatey a winget vidí tentýž program: po odinstalaci přes Chocolatey zůstal v seznamu záznam wingetu
    const stale: InstalledPackage = { ...scoopCopy, source: "winget", packageId: "OpenWhisperSystems.Signal", origin: "winget", name: "Signal" };
    const load = vi.fn(async () => [] as InstalledPackage[]);
    const observer = new QueryObserver(queryClient, { queryKey: [...queryKeys.installed, "test"], queryFn: load, staleTime: Infinity, initialData: [stale] });
    const stop = observer.subscribe(() => undefined);
    await check({ ...signal, source: "chocolatey" as never, packageId: "signal" });
    stop();
    expect(load).toHaveBeenCalledTimes(1);
    expect(useLeftovers.getState().pending?.appName).toBe("Signal");
  });

  it("se nenabídnou ani samy nesmažou, dokud druhá kopie zůstává", async () => {
    installed([scoopCopy]);
    for (const automatic of [false, true]) {
      useSettings.setState({ advancedUninstall: automatic, autoCleanup: automatic });
      const done = useLeftovers.getState().check(signal);
      await vi.advanceTimersByTimeAsync(20_000);
      await done;
      expect(useLeftovers.getState().pending).toBeNull();
      expect(commands()).toEqual([]);
    }
  });

  it("se nabídnou, když je kopie pryč (i až při dalším načtení seznamu)", async () => {
    installed([scoopCopy]);
    const done = useLeftovers.getState().check(signal);
    await vi.advanceTimersByTimeAsync(3000);
    expect(commands()).toEqual([]);
    installed([]);
    await vi.advanceTimersByTimeAsync(20_000);
    await done;
    expect(commands()).toEqual(["leftover_scan"]);
    expect(useLeftovers.getState().pending).toMatchObject({ appName: "Signal", items: [item] });
  });
});
