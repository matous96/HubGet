import { describe, expect, it } from "vitest";
import { referencedIds, starterCatalog } from "./starter-catalog.mjs";

const app = (id, popularity, extra = {}) => ({ id, name: id, popularity, addedAt: "", releaseDate: null, sources: [], ...extra });
const full = {
  schemaVersion: 2,
  generatedAt: "2026-11-19T10:00:00.000Z",
  stats: { total: 26013, bySource: {}, exclusive: {} },
  packages: [
    app("prvni", 90),
    app("druha", 80),
    app("obycejna", 50),
    app("z-kolekce", 20),
    app("nova", 5, { addedAt: "2026-11-18T00:00:00.000Z" }),
    app("aktualizovana", 4, { releaseDate: "2026-11-19T00:00:00.000Z" }),
    app("neznama", 1),
  ],
  webOnly: [app("web", 60)],
};

describe("startovní katalog", () => {
  it("nechá nejoblíbenější, nejnovější a v aplikaci uvedené, v pořadí celého katalogu", () => {
    const starter = starterCatalog(full, new Set(["z-kolekce", "neexistuje"]), { top: 2, fresh: 1 });
    expect(starter.packages.map((p) => p.id)).toEqual(["prvni", "druha", "z-kolekce", "nova", "aktualizovana"]);
  });

  it("označí se jako neúplný a počty nechá za celý katalog", () => {
    const starter = starterCatalog(full, new Set(), { top: 1, fresh: 0 });
    expect(starter).toMatchObject({ partial: true, schemaVersion: 2, generatedAt: full.generatedAt, stats: { total: 26013 } });
    expect(starter.webOnly).toHaveLength(1);
    expect(full).not.toHaveProperty("partial");
  });

  it("bez počtů celého katalogu selže", () => {
    expect(() => starterCatalog({ ...full, stats: undefined }, new Set())).toThrow(/stats/);
  });

  it("najde id z příběhů, kolekcí i sad pro nový počítač", () => {
    const ids = referencedIds();
    expect(ids.size).toBeGreaterThan(50);
    expect(ids.has("videolan-vlc")).toBe(true);
  });
});
