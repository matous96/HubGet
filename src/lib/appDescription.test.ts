import { afterEach, beforeAll, expect, test } from "vitest";
import { catalogSearchIndex } from "@/hooks/usePackages";
import i18n, { i18nReady, LANGUAGES } from "@/i18n";
import { appDescription } from "@/lib/appDescription";
import type { LoadedCatalog } from "@/services/catalog";
import type { CatalogEntry } from "@/types";

const files = import.meta.glob<Record<string, string>>("../i18n/descriptions/*.json", { eager: true, import: "default" });
const byLanguage = new Map(Object.entries(files).map(([path, texts]) => [path.match(/(\w+)\.json$/)![1], texts]));
const codes = [...byLanguage.keys()];

const app = (id: string, description: string) => ({ id, name: id, publisher: "", description, tags: [], sources: [] }) as unknown as CatalogEntry;
const vlc = app("videolan-vlc", "VLC is a free and open source multimedia player");
const unknown = app("example-unknown", "Some rarely used tool");

let start: string;
beforeAll(async () => {
  await i18nReady;
  start = i18n.language;
});
afterEach(() => i18n.changeLanguage(start));

test("popisy mají všechny jazyky kromě angličtiny", () => {
  expect(codes.sort()).toEqual(LANGUAGES.map((l) => l.code as string).filter((code) => code !== "en").sort());
});

test.each(codes)("%s popisuje stejné aplikace a krátce", (code) => {
  const texts = byLanguage.get(code)!;
  expect(Object.keys(texts)).toEqual(Object.keys(byLanguage.get("cs")!));
  // Karta má na popis dva řádky; popis je heslo, ne věta – bez tečky na konci
  expect(Object.entries(texts).filter(([, text]) => text.length < 5 || text.length > 90 || text !== text.trim() || /[.。!！|]$/.test(text))).toEqual([]);
});

test("popis je v jazyce aplikace, bez překladu anglicky z katalogu", async () => {
  for (const code of codes) {
    await i18n.changeLanguage(code);
    expect(appDescription(vlc)).toBe(byLanguage.get(code)!["videolan-vlc"]);
    expect(appDescription(unknown)).toBe(unknown.description);
  }
  await i18n.changeLanguage("en");
  expect(appDescription(vlc)).toBe(vlc.description);
});

test("hledání zná popis v jazyce aplikace i anglický a po změně jazyka se obnoví", async () => {
  const data = { source: "local", catalog: { packages: [vlc] } } as LoadedCatalog;
  await i18n.changeLanguage("cs");
  const czech = catalogSearchIndex(data);
  expect(czech[0].extra).toContain("prehravac");
  expect(czech[0].extra).toContain("multimedia player");
  expect(catalogSearchIndex(data)).toBe(czech);
  await i18n.changeLanguage("en");
  expect(catalogSearchIndex(data)[0].extra).not.toContain("prehravac");
});
