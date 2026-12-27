import { expect, it, vi } from "vitest";

// Rozdělané uvolnění po restartu HubGetu: rozhodne se, až je načtený seznam i katalog.
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }),
    document: { hasFocus: () => true, documentElement: {} },
  });
});
const finished = vi.hoisted(() => [] as unknown[]);
const listing = vi.hoisted(() => ({ packages: [] as object[], registryOnly: false }));
vi.mock("@/lib/tauri", async (original) => ({ ...(await original<object>()), isTauri: () => true }));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<object>()),
  invoke: async (command: string, args: object) => {
    if (command === "winget_installed") return listing;
    if (command === "settings_offload_finish") finished.push(args);
    return null;
  },
}));

import { queryClient, queryKeys } from "@/app/queryClient";
import { wingetManager } from "@/services/managers/winget";
import type { CatalogEntry, InstalledPackage } from "@/types";
import "./jobs";
import { useListFailures } from "./listFailures";
import { useOffloaded } from "./offloaded";
import { usePackageIndex } from "./packageIndex";

it("po startu počká na seznam i katalog a pak zálohu dokončí", async () => {
  vi.useFakeTimers();
  useOffloaded.getState().begin("x", { request: { appId: "x", appName: "X", source: "winget", packageId: "X.Y", kind: "uninstall", offload: true }, version: "2.0", backup: true, at: 0 });
  queryClient.setQueryDefaults(queryKeys.installed, { queryFn: () => wingetManager.getInstalled() });
  queryClient.setQueryData(queryKeys.installed, []);
  const other = { source: "winget", packageId: "Z.Z", name: "Z" } as InstalledPackage;

  usePackageIndex.setState({ installed: new Map([["z", other]]) });
  await vi.advanceTimersByTimeAsync(70_000);
  usePackageIndex.setState({ installed: new Map(), catalog: new Map([["z", { id: "z", sources: [] } as unknown as CatalogEntry]]) });
  await vi.advanceTimersByTimeAsync(70_000);
  expect(Object.keys(useOffloaded.getState().pending)).toEqual(["x"]);

  // Startovní výběr katalogu nestačí – aplikaci pod jiným id nemusí znát
  usePackageIndex.setState({ installed: new Map([["z", other]]), partial: true });
  await vi.advanceTimersByTimeAsync(70_000);
  expect(Object.keys(useOffloaded.getState().pending)).toEqual(["x"]);

  usePackageIndex.setState({ partial: false });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(finished).toEqual([{ appId: "x", version: "2.0", done: true }]);
  expect(useOffloaded.getState()).toMatchObject({ items: { x: { version: "2.0", backup: true } }, pending: {} });
});

it("výpis jen podle registru se pozná a po dalším správném zapomene", async () => {
  for (const registryOnly of [true, false]) {
    listing.registryOnly = registryOnly;
    expect(await wingetManager.getInstalled()).toEqual([]);
    expect(useListFailures.getState().registryOnly).toBe(registryOnly);
  }
});
