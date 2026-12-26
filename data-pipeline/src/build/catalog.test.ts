import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CatalogEntry } from "../../../src/types/index.ts";
import { fetchJson } from "../lib/http.ts";
import { firstSeenFrom, loadNewcomers, uniqueIds } from "./catalog.ts";

// Zveřejněný katalog nikdy ze sítě
vi.mock("../lib/http.ts", async (original) => ({ ...(await original<typeof import("../lib/http.ts")>()), fetchJson: vi.fn() }));

vi.mock("node:fs/promises", async (original) => ({ ...(await original<typeof import("node:fs/promises")>()), readFile: vi.fn() }));

describe("uniqueIds", () => {
  it("první si id nechá, další dostane příponu", () => {
    expect(uniqueIds(["choco-ncrunch-vs2013", "vlc", "choco-ncrunch-vs2013", "choco-ncrunch-vs2013"])).toEqual([
      "choco-ncrunch-vs2013",
      "vlc",
      "choco-ncrunch-vs2013-2",
      "choco-ncrunch-vs2013-3",
    ]);
  });

  it("přípona nevezme id jiné aplikaci – ani té, která je v pořadí až za ní", () => {
    expect(uniqueIds(["app", "app", "app-2"])).toEqual(["app", "app-3", "app-2"]);
  });

  it("jedinečná id se nemění", () => {
    const ids = ["a", "b", "a-2"];
    expect(uniqueIds(ids)).toEqual(ids);
  });

  it("zavedenému balíčku nevezme id novější, ani když je populárnější", () => {
    expect(uniqueIds(["google-chrome", "vlc", "google-chrome"], ["2026-12-26T00:00:00.000Z", "", ""])).toEqual(["google-chrome-2", "vlc", "google-chrome"]);
    expect(uniqueIds(["app", "app"], ["2026-12-26T00:00:00.000Z", "2026-05-01T00:00:00.000Z"])).toEqual(["app-2", "app"]);
  });
});

const published = [
  { id: "notepadplusplus-notepadplusplus", sources: [{ source: "winget", packageId: "Notepad++.Notepad++" }] },
  { id: "google-chrome", addedAt: "2026-05-01T00:00:00.000Z", sources: [{ source: "winget", packageId: "Google.Chrome", variants: [{ packageId: "Google.Chrome.EXE", code: "EXE" }, { packageId: "Google.Chrome.cs", code: "cs", addedAt: "2026-12-01T00:00:00.000Z" }] }, { source: "chocolatey", packageId: "googlechrome" }] },
  { id: "choco-git", sources: [{ source: "chocolatey", packageId: "git" }] },
] as unknown as CatalogEntry[];

it("historie ze zveřejněného katalogu: balíček zná jen ten, kdo v něm opravdu je", () => {
  const history = firstSeenFrom(published, { "notepadplusplus-notepadplusplus": "", "old-card": "2026-01-01T00:00:00.000Z" });
  expect(history).toEqual({
    // Napodobenina „NotepadPlusPlus.NotepadPlusPlus“ má stejné id karty, záznam nemá
    "notepadplusplus-notepadplusplus": "",
    "winget:notepad++.notepad++": "",
    "google-chrome": "2026-05-01T00:00:00.000Z",
    "winget:google.chrome": "2026-05-01T00:00:00.000Z",
    "winget:google.chrome.exe": "2026-05-01T00:00:00.000Z",
    // Přibyla na kartu později – po obnově nesmí zestárnout
    "winget:google.chrome.cs": "2026-12-01T00:00:00.000Z",
    "chocolatey:googlechrome": "2026-05-01T00:00:00.000Z",
    "choco-git": "",
    "chocolatey:git": "",
    "old-card": "2026-01-01T00:00:00.000Z",
  });
});

describe("loadNewcomers", () => {
  const winget = [{ id: "Google.Chrome" }, { id: "Google.Chrome_" }, { id: "Zed.Zed" }];
  const history = (value: string | Error) => vi.mocked(readFile).mockImplementation(() => (value instanceof Error ? Promise.reject(value) : Promise.resolve(value)));
  const lost = [new Error("ENOENT"), "{}", "{poškozený", JSON.stringify({ "google-chrome": "" })];
  beforeEach(() => {
    vi.mocked(fetchJson).mockReset().mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("nový je balíček bez záznamu nebo známý méně než 90 dní – úplná historie se ze sítě nedoplňuje", async () => {
    const recent = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString();
    history(JSON.stringify({ "winget:google.chrome": "2020-01-01T00:00:00.000Z", "winget:zed.zed": recent }));
    expect([...(await loadNewcomers(winget))]).toEqual(["google.chrome_", "zed.zed"]);
    expect(fetchJson).not.toHaveBeenCalled();
  });

  it("ztracenou i starší historii obnoví ze zveřejněného katalogu", async () => {
    vi.mocked(fetchJson).mockResolvedValue({ packages: published });
    for (const value of lost) {
      history(value);
      expect([...(await loadNewcomers(winget))]).toEqual(["google.chrome_", "zed.zed"]);
    }
  });

  it("bez historie i zveřejněného katalogu (výpadek, 404, prázdný) se nic nevydá", async () => {
    for (const value of lost) {
      history(value);
      await expect(loadNewcomers(winget)).rejects.toThrow("nové balíčky wingetu by nešlo poznat");
    }
    vi.mocked(fetchJson).mockResolvedValue({ packages: [], webOnly: published });
    await expect(loadNewcomers(winget)).rejects.toThrow("nové balíčky wingetu by nešlo poznat");
  });

  it("úplně první katalog začíná od nuly jen na výslovné přání", async () => {
    history(lost[0]);
    vi.stubEnv("HUBGET_FIRST_CATALOG", "0");
    await expect(loadNewcomers(winget)).rejects.toThrow();
    vi.stubEnv("HUBGET_FIRST_CATALOG", "1");
    expect((await loadNewcomers(winget)).size).toBe(0);
  });
});
