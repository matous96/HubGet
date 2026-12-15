// Úklid rozhraní: varování, která se při něm nesmí ztratit, a ovládání nabídek z klávesnice
import { describe, expect, it } from "vitest";
import { hostChangesFrom, hostsUnknown } from "@/store/installerUrls";
import type { InstalledPackage } from "@/types";
import { nextIndex } from "./menuKeys";
import { fitGroups as fitAll, rowPadding, type SidebarGroup } from "./sidebarFit";
import { windowScale } from "./windowScale";

const item = (id: string, over: Partial<InstalledPackage> = {}) => ({
  entry: { id },
  pkg: { packageId: id, source: "winget", origin: "winget", installedVersion: "1.0", availableVersion: "2.0", ...over } as InstalledPackage,
});

describe("jiný server instalátoru v seznamu aktualizací", () => {
  const urls = {
    "a@1.0": "https://github.com/x/a-1.exe",
    "a@2.0": "https://evil.example/a-2.exe",
    "b@1.0": "https://www.vendor.com/b-1.exe",
    "b@2.0": "https://vendor.com/b-2.exe",
    "c@1.0": "https://vendor.com/c-1.exe",
    "c@2.0": null,
  };

  it("varuje jen před skutečně jiným serverem", () => {
    const changes = hostChangesFrom([item("a"), item("b"), item("c"), item("d")], urls);
    expect([...changes.keys()]).toEqual(["a"]);
    expect(changes.get("a")).toMatchObject({ from: "github.com", to: "evil.example" });
  });

  it("nezjištěná adresa se pozná od zjištěné a chybějící", () => {
    expect(hostsUnknown([item("a"), item("c")], urls)).toBe(false);
    expect(hostsUnknown([item("a"), item("d")], urls)).toBe(true);
    expect(hostsUnknown([item("d", { source: "scoop" })], urls)).toBe(false);
  });

  it("jiný správce nebo balíček bez aktualizace se neposuzuje", () => {
    expect(hostChangesFrom([item("a", { source: "scoop" }), item("a", { availableVersion: undefined })], urls).size).toBe(0);
  });
});

describe("šipky v nabídce", () => {
  it("jdou dokola a Home / End skočí na kraj", () => {
    expect(nextIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextIndex("Home", 2, 3)).toBe(0);
    expect(nextIndex("End", 0, 3)).toBe(2);
  });

  it("bez fokusu v nabídce začnou na kraji, ostatní klávesy nechají být", () => {
    expect(nextIndex("ArrowDown", -1, 3)).toBe(0);
    expect(nextIndex("ArrowUp", -1, 3)).toBe(2);
    expect(nextIndex("a", 0, 3)).toBeNull();
    expect(nextIndex("ArrowDown", -1, 0)).toBeNull();
  });
});

describe("volné místo v postranním panelu", () => {
  const fitGroups = (free: number, list: SidebarGroup[]) => fitAll(free, list).fits;
  const library = { id: "library", need: 114 };
  const sources = { id: "sources", need: 170 };
  const discover = { id: "discover", need: 38 };
  const groups = (shown: string[] = [], pinned: string[] = [], order = [library, sources, discover]) =>
    order.map((g) => ({
      ...g,
      used: shown.includes(g.id) ? g.need : 0,
      pinned: pinned.includes(g.id),
    }));

  it("rozbalí, co se vejde, v daném pořadí", () => {
    expect(fitGroups(400, groups())).toEqual({ library: true, sources: true, discover: true });
    expect(fitGroups(295, groups())).toEqual({ library: true, sources: true, discover: false });
    expect(fitGroups(160, groups())).toEqual({ library: true, sources: false, discover: true });
    expect(fitGroups(20, groups())).toEqual({ library: false, sources: false, discover: false });
  });

  it("po rozbalení vyjde totéž – panel se nepřeklápí", () => {
    for (const free of [20, 40, 120, 160, 290, 310, 400]) {
      const first = fitGroups(free, groups());
      const shown = Object.keys(first).filter((id) => first[id]);
      const rest = free - groups(shown).reduce((sum, g) => sum + g.used, 0);
      expect(fitGroups(rest, groups(shown))).toEqual(first);
    }
  });

  it("ručně otevřené zdroje mají přednost před ostatními", () => {
    const order = [sources, library, discover];
    expect(fitGroups(200, groups([], ["sources"], order))).toEqual({ library: false, sources: true, discover: false });
    expect(fitGroups(100, groups([], ["sources"], order))).toEqual({ library: false, sources: false, discover: false });
  });

  it("otevření Objevovat → Další nesbalí Knihovnu", () => {
    expect(fitGroups(120, groups([], ["discover"]))).toEqual({ library: true, sources: false, discover: false });
  });
});

describe("velké okno", () => {
  it("výchozí a menší okno rozhraní nemění", () => {
    expect(windowScale(1440, 920)).toBe(1);
    expect(windowScale(1024, 640)).toBe(1);
    expect(windowScale(1536, 824)).toBe(1);
    // Maximalizované Full HD je jen o chlup vyšší než výchozí okno
    expect(windowScale(1920, 1032)).toBe(1);
  });

  it("maximalizované okno na velkém monitoru rozhraní zvětší, nejvýš o polovinu", () => {
    expect(windowScale(2048, 1104)).toBe(1.1);
    expect(windowScale(2560, 1392)).toBe(1.35);
    expect(windowScale(3840, 2112)).toBe(1.5);
    // Široké, ale nízké okno: rozhoduje výška, ať se obsah vejde
    expect(windowScale(3440, 920)).toBe(1);
  });

  it("zbylé místo v panelu se rozdělí mezi řádky", () => {
    expect(fitAll(120, [{ id: "library", need: 108, used: 0 }])).toEqual({ fits: { library: true }, left: 12 });
    expect(rowPadding(100, 20)).toBe(2.5);
    expect(rowPadding(1000, 20)).toBe(5);
    expect(rowPadding(10, 20)).toBe(0);
    expect(rowPadding(-40, 20)).toBe(0);
    expect(rowPadding(100, 0)).toBe(0);
  });
});
