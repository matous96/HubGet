// Funkce jako v obchodech s aplikacemi: vývojář, oprava překlepů, filtry hledání, řazení recenzí,
// Výběr redakce a automatické uvolňování nepoužívaných aplikací
import { describe, expect, it } from "vitest";
import { canAutoOffload, confirmedBySignals, offloadLimit } from "@/components/home/AutoOffload";
import { EDITORS_CHOICE } from "@/data/editorial";
import type { InstalledItem } from "@/hooks/useInstalledItems";
import type { RatingSummary, Review } from "@/services/reviews";
import type { CatalogEntry, InstalledPackage } from "@/types";
import { editorsChoiceWhy, isEditorsChoice } from "./editorsChoice";
import { appsByPublisher, publisherKey, publisherUrl } from "./publisher";
import { sortReviews } from "./reviewSort";
import { NO_FILTERS, filterCount, filtersActive, matchesFilters } from "./searchFilters";
import { editDistance, suggestQuery, tolerance } from "./searchSuggest";
import { normalize } from "./utils";

const entry = (id: string, over: Partial<CatalogEntry> = {}): CatalogEntry =>
  ({ id, name: id, publisher: "", description: "", categories: ["productivity"], tags: [], iconUrl: null, homepage: null, license: "MIT", latestVersion: "1.0", popularity: 0, addedAt: "2026-01-01", sources: [{ source: "winget", packageId: id, version: "1.0" }], ...over }) as CatalogEntry;

describe("vývojář aplikace", () => {
  it("sjednotí zápisy jednoho vydavatele", () => {
    expect(publisherKey("Mozilla Foundation")).toBe(publisherKey("Mozilla"));
    expect(publisherKey("Microsoft Corp.")).toBe(publisherKey("Microsoft Corporation"));
    expect(publisherKey("The GIMP Team")).toBe("gimp");
    expect(publisherKey("Docker, Inc.")).toBe("docker");
    // Samotné obecné slovo zůstane, prázdný vydavatel nic nespojí
    expect(publisherKey("Foundation")).toBe("foundation");
    expect(publisherKey("")).toBe("");
    expect(publisherKey(null)).toBe("");
    // Různí vydavatelé se nespojí
    expect(publisherKey("Mozilla")).not.toBe(publisherKey("Microsoft"));
  });

  it("aplikace vydavatele od nejoblíbenější, bez aktuální", () => {
    const all = [
      entry("thunderbird", { publisher: "Mozilla", popularity: 50 }),
      entry("firefox", { publisher: "Mozilla Foundation", popularity: 90 }),
      entry("vscode", { publisher: "Microsoft Corporation", popularity: 99 }),
      entry("nameless", { publisher: "" }),
    ];
    expect(appsByPublisher(all, "Mozilla").map((p) => p.id)).toEqual(["firefox", "thunderbird"]);
    expect(appsByPublisher(all, "Mozilla", "firefox").map((p) => p.id)).toEqual(["thunderbird"]);
    expect(appsByPublisher(all, "")).toEqual([]);
    expect(publisherUrl("A/B & C")).toBe("/publisher/A%2FB%20%26%20C");
  });
});

describe("Měli jste na mysli…", () => {
  const records = ["Mozilla Firefox", "Obsidian", "Spotify", "VLC media player", "7-Zip"].map((name, i) => ({ name: normalize(name), entry: { popularity: i } }));

  it("vzdálenost slov i s prohozením písmen", () => {
    expect(editDistance("fierfox", "firefox", 2)).toBe(1);
    expect(editDistance("spotfy", "spotify", 2)).toBe(1);
    expect(editDistance("abc", "xyz", 1)).toBe(2);
    expect(tolerance(3)).toBe(0);
    expect(tolerance(5)).toBe(1);
    expect(tolerance(8)).toBe(2);
  });

  it("opraví překlep jen tehdy, když opravený dotaz něco najde", () => {
    expect(suggestQuery("fierfox", records)).toBe("firefox");
    expect(suggestQuery("Obsidain", records)).toBe("obsidian");
    // Správné slovo, krátké slovo a nesmysl se neopravují
    // „libre office“ hledání najde i bez mezery v názvu
    expect(suggestQuery("libre ofice", [...records, { name: "libreoffice", entry: { popularity: 83 } }, { name: "libre office help", entry: { popularity: 1 } }])).toBe("libre office");
    expect(suggestQuery("vlc plaeyr", records)).toBe("vlc player");
    expect(suggestQuery("firefox", records)).toBeNull();
    expect(suggestQuery("vlx", records)).toBeNull();
    expect(suggestQuery("qqqqqqq", records)).toBeNull();
    expect(suggestQuery("", records)).toBeNull();
  });
});

describe("filtry hledání", () => {
  const ratings = new Map<string, RatingSummary>([
    ["good", { average: 4.6, count: 10, histogram: [8, 1, 1, 0, 0] }],
    ["ok", { average: 4.1, count: 3, histogram: [1, 2, 0, 0, 0] }],
  ]);

  it("bez filtrů projde vše", () => {
    expect(filtersActive(NO_FILTERS)).toBe(false);
    expect(matchesFilters(entry("x", { license: null }), NO_FILTERS, ratings)).toBe(true);
  });

  it("počet platných filtrů na tlačítku", () => {
    expect(filterCount(NO_FILTERS)).toBe(0);
    expect(filterCount({ ...NO_FILTERS, license: "open", verified: true })).toBe(2);
    expect(filtersActive({ ...NO_FILTERS, rating: "4" })).toBe(true);
  });

  it("kategorie, licence, hodnocení a ověření", () => {
    const f = (over: Partial<typeof NO_FILTERS>) => ({ ...NO_FILTERS, ...over });
    expect(matchesFilters(entry("a", { categories: ["games"] }), f({ category: "games" }), ratings)).toBe(true);
    expect(matchesFilters(entry("a"), f({ category: "games" }), ratings)).toBe(false);
    expect(matchesFilters(entry("a", { license: "GPL-3.0" }), f({ license: "open" }), ratings)).toBe(true);
    expect(matchesFilters(entry("a", { license: "Freeware" }), f({ license: "open" }), ratings)).toBe(false);
    expect(matchesFilters(entry("a", { license: "Freeware" }), f({ license: "free" }), ratings)).toBe(true);
    expect(matchesFilters(entry("a", { license: "Proprietary" }), f({ license: "free" }), ratings)).toBe(false);
    expect(matchesFilters(entry("good"), f({ rating: "4.5" }), ratings)).toBe(true);
    expect(matchesFilters(entry("ok"), f({ rating: "4.5" }), ratings)).toBe(false);
    expect(matchesFilters(entry("ok"), f({ rating: "4" }), ratings)).toBe(true);
    expect(matchesFilters(entry("unrated"), f({ rating: "4" }), ratings)).toBe(false);
    expect(matchesFilters(entry("v", { verified: true } as Partial<CatalogEntry>), f({ verified: true }), ratings)).toBe(true);
    expect(matchesFilters(entry("n", { verified: false } as Partial<CatalogEntry>), f({ verified: true }), ratings)).toBe(false);
  });
});

describe("řazení recenzí", () => {
  const review = (id: string, rating: Review["rating"], date: string): Review => ({ id, rating, date, title: "", body: "", author: "" });
  const list = [review("mine", 3, "2026-01-01"), review("new5", 5, "2026-03-01"), review("old5", 5, "2026-02-01"), review("one", 1, "2026-02-15")];

  it("výchozí pořadí serveru, příznivé a kritické s novějšími první", () => {
    expect(sortReviews(list, "recent", null).map((r) => r.id)).toEqual(["mine", "new5", "old5", "one"]);
    expect(sortReviews(list, "favorable", null).map((r) => r.id)).toEqual(["new5", "old5", "mine", "one"]);
    expect(sortReviews(list, "critical", null).map((r) => r.id)).toEqual(["one", "mine", "new5", "old5"]);
  });

  it("filtr podle hvězdiček a nemění původní seznam", () => {
    expect(sortReviews(list, "recent", 5).map((r) => r.id)).toEqual(["new5", "old5"]);
    expect(sortReviews(list, "recent", 2)).toEqual([]);
    sortReviews(list, "critical", null);
    expect(list[0].id).toBe("mine");
  });
});

describe("Výběr redakce", () => {
  it("bez duplicit a s českým i anglickým zdůvodněním", () => {
    const ids = EDITORS_CHOICE.map((p) => p.appId);
    expect(new Set(ids).size).toBe(ids.length);
    for (const pick of EDITORS_CHOICE) {
      expect(pick.why.cs.length).toBeGreaterThan(10);
      expect(pick.why.en?.length).toBeGreaterThan(10);
    }
    expect(isEditorsChoice("videolan-vlc")).toBe(true);
    expect(isEditorsChoice("neexistuje")).toBe(false);
    expect(editorsChoiceWhy("videolan-vlc", "de")).toBe(EDITORS_CHOICE.find((p) => p.appId === "videolan-vlc")!.why.en);
    expect(editorsChoiceWhy("neexistuje", "cs")).toBeNull();
  });
});

describe("automatické uvolnění", () => {
  const DAY = 24 * 60 * 60_000;
  const now = Date.parse("2026-12-10T12:00:00Z");
  const limit = offloadLimit(6, now);
  const old = limit - 30 * DAY;
  const item = (over: Partial<CatalogEntry> = {}, pkg: Partial<InstalledPackage> = {}): InstalledItem => ({
    entry: entry("app", over),
    pkg: { source: "winget", packageId: "App.App", name: "App", origin: "winget", installedAt: old, ...pkg } as InstalledPackage,
  });
  const none = new Set<string>();

  it("hranice v kalendářních měsících", () => {
    expect(new Date(offloadLimit(6, now)).toISOString().slice(0, 10)).toBe("2026-06-10");
    expect(new Date(offloadLimit(12, now)).toISOString().slice(0, 10)).toBe("2025-12-10");
  });

  it("dávno nespuštěnou a dávno nainstalovanou aplikaci ano", () => {
    expect(canAutoOffload({ item: item(), lastUsed: old }, limit, none)).toBe(true);
  });

  it("bez záznamu, nedávno spuštěnou, nedávno nainstalovanou či obnovenou ne", () => {
    expect(canAutoOffload({ item: item(), lastUsed: null }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item(), lastUsed: limit + DAY }, limit, none)).toBe(false);
    // Obnovená z Dříve nainstalovaných: starý záznam spuštění, ale nové datum instalace
    expect(canAutoOffload({ item: item({}, { installedAt: limit + DAY }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({}, { installedAt: undefined }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item(), lastUsed: old }, limit, new Set(["app"]))).toBe(false);
  });

  it("na pozadí, pro vývojáře, bez kategorie, hry, mimo správce a na jiném disku ne", () => {
    expect(canAutoOffload({ item: item({ categories: ["security"] }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({ categories: ["development"] }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({ categories: [] }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({}, { origin: "steam" } as Partial<InstalledPackage>), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({}, { origin: "local" } as Partial<InstalledPackage>), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({ sources: [] }), lastUsed: old }, limit, none)).toBe(false);
    expect(canAutoOffload({ item: item({}, { diskLocation: "D:\\Apps" }), lastUsed: old }, limit, none)).toBe(false);
  });

  it("signály: bez sledování spouštění nic, se zápisem do nastavení ne", () => {
    const apps = [{ item: item(), lastUsed: old, size: null }, { item: item({ name: "B" }), lastUsed: old, size: null }];
    expect(confirmedBySignals(apps, { tracking: false, active: [false, false], backupOk: [true, true] })).toEqual([]);
    expect(confirmedBySignals(apps, { tracking: true, active: [true, false], backupOk: [true, true] })).toEqual([apps[1]]);
    // Nastavení se do zálohy nevejde – neuvolnit
    expect(confirmedBySignals(apps, { tracking: true, active: [false, false], backupOk: [false, true] })).toEqual([apps[1]]);
    // Chybějící odpověď pro aplikaci = neuvolnit
    expect(confirmedBySignals(apps, { tracking: true, active: [false], backupOk: [true] })).toEqual([apps[0]]);
  });
});
