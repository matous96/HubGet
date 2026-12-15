// Další funkce jako v obchodech s aplikacemi: návrhy při psaní a nedávná hledání, kamera/mikrofon/
// poloha, hlasy „Užitečná recenze“ a Moje recenze
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { msixFamily, packagedOwner, withOwners, type SensorUse } from "@/components/home/SensorAccessPanel";
import { appSuggestions, matchingRecent, uniqueByName } from "@/components/layout/SearchSuggestions";
import { catalogSearchIndex } from "@/hooks/usePackages";
import type { InstalledItem } from "@/hooks/useInstalledItems";
import { mockReviewsService, type Review } from "@/services/reviews";
import { RECENT_LIMIT, withRecent } from "@/store/searchHistory";
import type { CatalogEntry, InstalledPackage } from "@/types";
import { sortReviews } from "./reviewSort";

const entry = (id: string, over: Partial<CatalogEntry> = {}): CatalogEntry =>
  ({ id, name: id, publisher: "", description: "", categories: ["productivity"], tags: [], iconUrl: null, homepage: null, license: "MIT", latestVersion: "1.0", popularity: 0, addedAt: "2026-01-01", sources: [{ source: "winget", packageId: id, version: "1.0" }], ...over }) as CatalogEntry;

describe("nedávná hledání", () => {
  it("nový dotaz nahoře, stejný jen jednou, nejvýš limit", () => {
    expect(withRecent(["vlc", "obs"], "Firefox")).toEqual(["Firefox", "vlc", "obs"]);
    // Stejný dotaz bez ohledu na velikost písmen a diakritiku se jen přesune nahoru
    expect(withRecent(["Firefox", "vlc"], "  VLC ")).toEqual(["VLC", "Firefox"]);
    expect(withRecent(["prohlížeč"], "prohlizec")).toEqual(["prohlizec"]);
    // Jedno písmeno se nepamatuje
    expect(withRecent(["vlc"], "a")).toEqual(["vlc"]);
    const many = Array.from({ length: RECENT_LIMIT }, (_, i) => `hledani ${i}`);
    expect(withRecent(many, "nove")).toHaveLength(RECENT_LIMIT);
    expect(withRecent(many, "nove")[0]).toBe("nove");
  });

  it("při psaní jen odpovídající, bez přesné shody", () => {
    const recent = ["video editor", "vlc", "Visual Studio Code", "obs", "video converter", "video player"];
    expect(matchingRecent(recent, "")).toEqual(recent);
    expect(matchingRecent(recent, "vlc")).toEqual([]);
    expect(matchingRecent(recent, "video")).toEqual(["video editor", "video converter", "video player"]);
    expect(matchingRecent(recent, "vi")).toHaveLength(3);
  });
});

describe("návrhy aplikací", () => {
  it("jen shody v názvu, začátek názvu a popularita první", () => {
    const records = catalogSearchIndex({
      catalog: {
        packages: [
          entry("firefox-dev", { name: "Firefox Developer Edition", popularity: 40 }),
          entry("firefox", { name: "Firefox", popularity: 95 }),
          entry("waterfox", { name: "Waterfox", popularity: 30 }),
          entry("browser", { name: "Browser", description: "Like firefox, but faster", popularity: 99 }),
        ],
      },
    } as never);
    expect(appSuggestions(records, "fire").map((p) => p.id)).toEqual(["firefox", "firefox-dev"]);
    expect(appSuggestions(records, "fox").map((p) => p.id)).toEqual(["firefox", "firefox-dev", "waterfox"]);
    expect(appSuggestions(records, "zzz")).toEqual([]);
  });

  it("stejný název jen jednou", () => {
    const list = [entry("obs", { name: "OBS Studio" }), entry("obs-dup", { name: "OBS  studio" }), entry("obsidian", { name: "Obsidian" })];
    expect(uniqueByName(list).map((p) => p.id)).toEqual(["obs", "obsidian"]);
  });
});

describe("kamera, mikrofon a poloha", () => {
  const item = (id: string, name: string): InstalledItem => ({ entry: entry(id, { name }), pkg: { name, packageId: id } as InstalledPackage });
  const items = [item("whatsapp", "WhatsApp"), item("teams", "Microsoft Teams"), item("zoom", "Zoom")];
  const use = (over: Partial<SensorUse>): SensorUse => ({ capability: "camera", name: "", target: "", packaged: false, system: false, lastStart: 1, lastStop: 2, appIndex: null, ...over });

  it("aplikace ze Storu podle názvu balíčku", () => {
    expect(packagedOwner("5319275A.WhatsAppDesktop_cv1g1gvanyjgm", items)?.entry.id).toBe("whatsapp");
    // Jiný název balíčku – nic (raději bez odkazu než s chybným)
    expect(packagedOwner("MSTeams_8wekyb3d8bbwe", items)).toBeUndefined();
    expect(packagedOwner("Microsoft.ZuneMusic_8wekyb3d8bbwe", items)).toBeUndefined();
  });

  it("přesně podle id balíčku MSIX, součásti Windows jen přesně", () => {
    expect(msixFamily("MSIX\\Microsoft.WindowsTerminal_1.21.2361.0_x64__8wekyb3d8bbwe")).toBe("microsoft.windowsterminal_8wekyb3d8bbwe");
    expect(msixFamily("Microsoft.WindowsTerminal")).toBeNull();
    const teams = { entry: entry("teams", { name: "Microsoft Teams" }), pkg: { name: "Microsoft Teams", packageId: "MSIX\\MSTeams_25.1.0.0_x64__8wekyb3d8bbwe" } as InstalledPackage };
    const xbox = item("xbox", "Xbox");
    expect(packagedOwner("MSTeams_8wekyb3d8bbwe", [teams, xbox])?.entry.id).toBe("teams");
    // Herní panel (součást Windows) se aplikaci Xbox podle názvu nepřiřadí
    expect(packagedOwner("Microsoft.XboxGamingOverlay_8wekyb3d8bbwe", [xbox], true)).toBeUndefined();
    expect(packagedOwner("Microsoft.XboxGamingOverlay_8wekyb3d8bbwe", [xbox])?.entry.id).toBe("xbox");
  });

  it("program podle indexu z backendu, neznámý bez aplikace", () => {
    const rows = withOwners([use({ appIndex: 2, target: "C:\\Zoom\\Zoom.exe" }), use({ target: "C:\\Tools\\x.exe" }), use({ packaged: true, target: "5319275A.WhatsAppDesktop_x" })], items);
    expect(rows.map((r) => r.item?.entry.id)).toEqual(["zoom", undefined, "whatsapp"]);
  });
});

describe("užitečné recenze", () => {
  const review = (id: string, rating: Review["rating"], date: string): Review => ({ id, rating, title: id, body: "", author: "", date });
  const list = [review("a", 5, "2026-12-01"), review("b", 1, "2026-12-05"), review("c", 4, "2026-12-03")];

  it("Nejužitečnější podle hlasů, při shodě nejnovější", () => {
    const votes = new Map([["a", { count: 2 }], ["c", { count: 9 }]]);
    expect(sortReviews(list, "helpful", null, votes).map((r) => r.id)).toEqual(["c", "a", "b"]);
    // Bez hlasů od nejnovější; filtr hvězdiček platí i tady
    expect(sortReviews(list, "helpful", null).map((r) => r.id)).toEqual(["b", "c", "a"]);
    expect(sortReviews(list, "helpful", 4, votes).map((r) => r.id)).toEqual(["c"]);
  });
});

describe("ukázková služba recenzí", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => store.clear(),
      key: () => null,
      length: 0,
    } satisfies Storage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("hlas „Užitečná“ jde dát a vzít zpět", async () => {
    const [first] = await mockReviewsService.getReviews("app");
    const before = (await mockReviewsService.getHelpful("app")).get(first.id)!;
    expect(await mockReviewsService.toggleHelpful(first.id)).toBe(true);
    const after = (await mockReviewsService.getHelpful("app")).get(first.id)!;
    expect(after).toEqual({ count: before.count + 1, voted: true });
    expect(await mockReviewsService.toggleHelpful(first.id)).toBe(false);
    expect((await mockReviewsService.getHelpful("app")).get(first.id)).toEqual(before);
  });

  it("Moje recenze: výpis od nejnovější a smazání", async () => {
    await mockReviewsService.submit("older", { rating: 4, title: "Dobré", body: "Text" });
    await new Promise((r) => setTimeout(r, 5));
    await mockReviewsService.submit("newer", { rating: 2, title: "", body: "" });
    expect((await mockReviewsService.getAllMine()).map((r) => [r.appId, r.rating, r.title])).toEqual([
      ["newer", 2, ""],
      ["older", 4, "Dobré"],
    ]);
    await mockReviewsService.remove("older");
    expect((await mockReviewsService.getAllMine()).map((r) => r.appId)).toEqual(["newer"]);
    expect(await mockReviewsService.getMine("older")).toBeNull();
  });
});
