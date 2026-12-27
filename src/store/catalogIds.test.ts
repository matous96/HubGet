import { beforeEach, expect, it, vi } from "vitest";

vi.mock("@/services/supabase", () => ({ supabase: null }));

import type { CatalogEntry } from "@/types";
import { adoptCatalogIds } from "./catalogIds";
import { useFavorites, type FavoriteItem } from "./favorites";
import { useHistory, type HistoryEntry } from "./history";
import { usePausedJobs, type PausedJob } from "./pausedJobs";
import { useRecent, type RecentItem } from "./recent";
import { useTrials, type Trial } from "./trials";

const index = new Map([["winget:Vendor.App", { id: "vendor-app" } as CatalogEntry]]);
const favorite = (appId: string) => ({ appId, name: appId, version: "1", addedAt: "" }) satisfies FavoriteItem;
const viewed = (id: string) => ({ id, name: id, version: "1", viewedAt: "" }) satisfies RecentItem;
const trial = (at: number) => ({ name: "App", at, source: "winget", packageId: "Vendor.App" }) satisfies Trial;

beforeEach(() => {
  useFavorites.setState({ items: [] });
  useRecent.setState({ items: [] });
  useHistory.setState({ items: [] });
  useTrials.setState({ items: {} });
  usePausedJobs.setState({ items: {} });
});

it("záznamy uložené před stažením celého katalogu přejdou na profil aplikace", () => {
  useFavorites.setState({ items: [favorite("winget:Vendor.App"), favorite("scoop:extras/neco"), favorite("vlc")] });
  useRecent.setState({ items: [viewed("winget:Vendor.App")] });
  useHistory.setState({ items: ["winget:Vendor.App", "winget:Vendor.App"].map((appId, i) => ({ id: String(i), appId }) as HistoryEntry) });
  useTrials.setState({ items: { "winget:Vendor.App": trial(1), vlc: trial(2) } });
  usePausedJobs.setState({ items: { "winget:Vendor.App": { request: { appId: "winget:Vendor.App" }, percent: 40, at: 0 } as PausedJob } });

  adoptCatalogIds(index, new Map([["vendor-app", {}]]));

  expect(useFavorites.getState().items.map((i) => i.appId)).toEqual(["vendor-app", "scoop:extras/neco", "vlc"]);
  expect(useRecent.getState().items.map((i) => i.id)).toEqual(["vendor-app"]);
  expect(useHistory.getState().items.map((i) => i.appId)).toEqual(["vendor-app", "vendor-app"]);
  expect(Object.keys(useTrials.getState().items).sort()).toEqual(["vendor-app", "vlc"]);
  expect(usePausedJobs.getState().items).toEqual({ "vendor-app": { request: { appId: "vendor-app" }, percent: 40, at: 0 } });
});

it("druhá kopie aplikace od jiného správce si nechá vlastní historii", () => {
  useHistory.setState({ items: [{ id: "1", appId: "winget:Vendor.App" } as HistoryEntry] });
  adoptCatalogIds(index, new Map([["vendor-app", {}], ["winget:Vendor.App", {}]]));
  expect(useHistory.getState().items[0].appId).toBe("winget:Vendor.App");
});

it("aplikace uložená pod oběma id zůstane jednou a beze změny se do úložiště nesahá", () => {
  useFavorites.setState({ items: [favorite("vendor-app"), favorite("winget:Vendor.App")] });
  useTrials.setState({ items: { "vendor-app": trial(5), "winget:Vendor.App": trial(1) } });
  adoptCatalogIds(index, new Map());
  expect(useFavorites.getState().items.map((i) => i.appId)).toEqual(["vendor-app"]);
  expect(useTrials.getState().items).toEqual({ "vendor-app": trial(5) });

  const before = useFavorites.getState().items;
  adoptCatalogIds(index, new Map());
  adoptCatalogIds(new Map(), new Map());
  expect(useFavorites.getState().items).toBe(before);
});
