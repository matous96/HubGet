// Pořadí výsledků hledání: hledaná aplikace první, její doplňky a zastaralé balíčky pod ní.
// Názvy, id a oblíbenost jsou ze skutečného katalogu.
import { describe, expect, it } from "vitest";
import { appSuggestions } from "@/components/layout/SearchSuggestions";
import { catalogSearchIndex, inOverviews, sortPackages } from "@/hooks/usePackages";
import type { CatalogEntry, SourceId } from "@/types";
import { isRetired, sortName } from "./retired";
import { byRelevance, prepareQuery, score, toMatch } from "./searchRank";

const app = (name: string, publisher: string, popularity: number, ids: Partial<Record<SourceId, string>>, over: Partial<CatalogEntry> = {}): CatalogEntry =>
  ({
    id: name,
    name,
    publisher,
    popularity,
    verified: true,
    description: "",
    categories: ["development"],
    tags: [],
    sources: Object.entries(ids).map(([source, packageId]) => ({ source, packageId, version: "1.0" })),
    ...over,
  }) as unknown as CatalogEntry;

const packages = [
  app("FirefoxDownloadsView", "Nir Sofer", 33, { chocolatey: "firefoxdownloadsview" }),
  app("Firefox Developer Edition", "Mozilla", 14, { winget: "Mozilla.Firefox.DeveloperEdition" }),
  app("Mozilla Firefox", "Mozilla", 100, { winget: "Mozilla.Firefox", chocolatey: "Firefox", scoop: "extras/firefox" }),
  app("Chrome Remote Desktop Host", "Google LLC", 69, { chocolatey: "chrome-remote-desktop-host" }),
  app("ChromeCacheView", "Nir Sofer", 55, { chocolatey: "chromecacheview" }),
  app("Google Chrome", "Google LLC", 100, { winget: "Google.Chrome", chocolatey: "GoogleChrome" }),
  app("[Deprecated] Visual Studio Code", "Microsoft", 58, { chocolatey: "VisualStudioCode" }),
  app("Python VSCode Extension", "Microsoft", 52, { chocolatey: "vscode-python" }),
  app("Visual Studio Code C# Extension", "Microsoft", 49, { chocolatey: "vscode-csharp" }),
  app("Microsoft Visual Studio Code", "Microsoft Corporation", 100, { winget: "Microsoft.VisualStudioCode", chocolatey: "vscode", scoop: "extras/vscode" }),
  app("Py7Zip", "Miurahr", 20, { chocolatey: "py7zip" }),
  app("TC Plugin: 7zip", "Total Commander", 30, { chocolatey: "tc-7zip" }),
  app("7-Zip", "Igor Pavlov", 97, { winget: "7zip.7zip", chocolatey: "7zip" }),
  app("LibreOffice Help Pack", "The Document Foundation", 67, { chocolatey: "libreoffice-help" }),
  app("LibreOffice", "The Document Foundation", 83, { chocolatey: "libreoffice" }),
  app("Microsoft .NET CF 3.5 Power Toys", "Microsoft", 35, { chocolatey: "powertoys-netcf" }, { verified: false }),
  app("PowerToys", "Microsoft", 99, { chocolatey: "powertoys" }),
  app("paint.net", "dotPDN LLC", 93, { chocolatey: "paint.net" }),
  app("[Deprecated] Adobe Reader DC Update", "Adobe", 67, { chocolatey: "adobereader-update" }),
  app("Adobe Reader 11.0.7 French", "Adobe", 54, { chocolatey: "simnetsa-adobereader-fr" }, { verified: false }),
  app("Adobe Acrobat Reader DC", "Adobe", 84, { chocolatey: "adobereader" }),
  app("ZoomIt", "Microsoft", 68, { chocolatey: "zoomit" }),
  app("Zoom Plugin for Microsoft Outlook", "Zoom", 65, { chocolatey: "Zoom-Outlook" }),
  app("Zoom Workplace", "Zoom", 100, { winget: "Zoom.Zoom", chocolatey: "zoom" }, { verified: false }),
  app("git-fire", "git-fire", 4, { winget: "git-fire.git-fire" }, { verified: false }),
  app("ReactOS Notepad", "ReactOS Development Team", 31, { chocolatey: "reactos-notepad" }, { verified: false }),
  app("Notepad--", "Ye Zhaoliang", 13, { winget: "zyt.notepad--" }, { verified: false }),
  app("Notepad++", "Notepad++ Team", 95, { chocolatey: "notepadplusplus" }),
  // Málo známé aplikace, jejichž název bez vydavatele je běžné slovo
  app("shadowsocks-windows", "shadowsocks", 58, { scoop: "extras/shadowsocks" }, { verified: false }),
  app("Windows Terminal", "Microsoft Corporation", 92, { winget: "Microsoft.WindowsTerminal" }),
  app("GOM Player", "GOM & Company", 61, { chocolatey: "gom-player" }, { verified: false }),
  app("VLC media player", "VideoLAN", 100, { chocolatey: "vlc" }),
  app("Nitro Reader", "Nitro", 51, { chocolatey: "nitroreader" }, { verified: false }),
  app("Foxit PDF Reader", "Foxit Software Inc.", 94, { chocolatey: "foxitreader" }),
  app("Tabular Editor", "Tabular Editor ApS", 52, { chocolatey: "tabular-editor" }, { verified: false }),
  // Stejně ověřené: rozhoduje oblíbenost spolu s přesností shody
  app("Geek Uninstaller", "Geek", 76, { chocolatey: "geekuninstaller" }, { verified: false }),
  app("Revo Uninstaller", "VS Revo Group", 82, { chocolatey: "revo-uninstaller" }, { verified: false }),
  app("Zipline Tool", "Zipline", 60, { winget: "Zipline.Tool" }, { verified: false }),
  app("Fast Zip", "Fast", 50, { winget: "Fast.Zip" }, { verified: false }),
  app("Bandizip", "Bandisoft", 70, { chocolatey: "bandizip" }, { verified: false }),
  app("DDUtility", "Microsoft", 60, { winget: "Microsoft.DDUtility" }),
  app("Display Driver Uninstaller", "Wagnardsoft", 70, { chocolatey: "ddu" }, { verified: false }),
  app("Remote Server Administration Tools", "Microsoft", 54, { chocolatey: "rsat" }),
  app("Radmin VPN", "Famatech", 59, { chocolatey: "radmin-vpn" }, { verified: false }),
  app("Mailbird", "Mailbird", 75, { chocolatey: "mailbird" }, { verified: false }),
  app("Proton Mail", "Proton AG", 54, { winget: "Proton.ProtonMail" }),
  app("VSDC Free Video Editor", "Flash-Integro", 64, { winget: "FlashIntegro.VSDC.Editor" }, { verified: false }),
  app("PDF-XChange Editor", "PDF-XChange Co Ltd.", 74, { winget: "PDF-XChange.Editor" }),
  app("Obsidian", "Obsidian", 79, { chocolatey: "obsidian" }, { verified: false }),
  app("OBS Studio", "OBS Project", 72, { chocolatey: "obs-studio" }),
  app("GitLab Runner", "GitLab", 83, { chocolatey: "gitlab-runner" }, { description: "Runs jobs, see obs-build" }),
];
const records = catalogSearchIndex({ catalog: { packages } } as never);
const first = (q: string) => appSuggestions(records, q)[0]?.name;
const search = (q: string) =>
  records
    .map((r) => toMatch(r.entry, score(r, prepareQuery(q))))
    .filter((m) => m.s > 0)
    .sort(byRelevance)
    .map((m) => m.p.name);

describe("hledaná aplikace je první", () => {
  it.each([
    ["firefox", "Mozilla Firefox"],
    ["fire", "Mozilla Firefox"],
    ["chrome", "Google Chrome"],
    ["chr", "Google Chrome"],
    ["zoom", "Zoom Workplace"],
    ["7zip", "7-Zip"],
    ["visual studio code", "Microsoft Visual Studio Code"],
    ["vscode", "Microsoft Visual Studio Code"],
    ["VS Code", "Microsoft Visual Studio Code"],
    ["adobe reader", "Adobe Acrobat Reader DC"],
    ["obs", "OBS Studio"],
    // Zkratka jen v id balíčku Chocolatey
    ["ddu", "Display Driver Uninstaller"],
    ["mozilla.firefox", "Mozilla Firefox"],
  ])("%s → %s", (query, name) => expect(first(query)).toBe(name));

  it.each([
    ["7 zip", "7-Zip"],
    ["libre office", "LibreOffice"],
    ["power toys", "PowerToys"],
    ["paint net", "paint.net"],
    ["paintnet", "paint.net"],
  ])("na mezerách a tečkách nezáleží: %s → %s", (query, name) => expect(first(query)).toBe(name));

  it("slova v jiném pořadí nebo s jiným slovem mezi nimi", () => {
    expect(first("reader adobe")).toBe("Adobe Acrobat Reader DC");
    expect(first("code studio")).toBe("Microsoft Visual Studio Code");
  });

  it("název lišící se znaménkem je jiný program a cizí id balíčku název nezabere", () => {
    expect(first("notepad")).toBe("Notepad++");
    expect(first("notepad--")).toBe("Notepad--");
    // „Editor“ je jen konec id FlashIntegro.VSDC.Editor
    expect(first("editor")).toBe("PDF-XChange Editor");
  });

  it.each([
    ["windows", "Windows Terminal"],
    ["code", "Microsoft Visual Studio Code"],
    ["player", "VLC media player"],
    ["reader", "Foxit PDF Reader"],
    ["uninstaller", "Revo Uninstaller"],
  ])("běžné slovo ukáže nejznámější aplikaci: %s → %s", (query, name) => expect(first(query)).toBe(name));

  it("ověřená aplikace je před oblíbenější neověřenou", () => {
    expect(search("mail")).toEqual(["Proton Mail", "Mailbird"]);
  });

  it("celé slovo má přednost před začátkem slova a ten před kusem uvnitř slova", () => {
    const names = search("zip").filter((n) => ["Fast Zip", "Zipline Tool", "Bandizip"].includes(n));
    expect(names).toEqual(["Fast Zip", "Zipline Tool", "Bandizip"]);
  });

  it("název napsaný dohromady najde i s vydavatelem na začátku, ale jen od začátku slova", () => {
    expect(first("visualstudiocode")).toBe("Microsoft Visual Studio Code");
    // „vlC MEdia“, „ServeR ADMINistration“
    expect(search("cme")).toEqual([]);
    expect(search("radmin")).toEqual(["Radmin VPN"]);
  });

  it("jen znaky, prázdný dotaz a nesmysl nic nerozbijí", () => {
    for (const q of ["", "   ", "???", "🙂", "zzqx", "a".repeat(300)]) expect(search(q)).toEqual([]);
    expect(search("c#")).toEqual(["Visual Studio Code C# Extension"]);
  });

  it("shoda jen v popisu zůstane pod shodami v názvu", () => {
    expect(search("obs")).toEqual(["OBS Studio", "Obsidian", "GitLab Runner"]);
  });
});

describe("zastaralé balíčky", () => {
  it("ve výsledcích jsou až za ostatními shodami v názvu", () => {
    expect(search("visual studio code").at(-1)).toBe("[Deprecated] Visual Studio Code");
    expect(search("adobe reader").at(-1)).toBe("[Deprecated] Adobe Reader DC Update");
  });

  it("pozná označení v názvu a na začátku popisu", () => {
    const is = (name: string, description = "") => isRetired({ name, description });
    expect(is("[RETIRED] Immunet AntiVirus")).toBe(true);
    expect(is("Google Chrome (64-bit only) [deprecated]")).toBe(true);
    expect(is("Adobe Shockwave Player (Final Version - EOL)")).toBe(true);
    expect(is("SkyDrive", "This package is deprecated. Use onedrive instead.")).toBe(true);
    expect(is("msysgit", "[Deprecated - please use Git package now] msysgit")).toBe(true);
    expect(is("Obsolete Detector")).toBe(false);
    expect(is("Mprocs", "Run multiple commands in parallel (Deprecated, please use `main/dekit` instead).")).toBe(true);
    expect(is("Lint", "Finds deprecated calls in your code")).toBe(false);
    expect(is("Scanner", "Deprecated API scanner for Java")).toBe(false);
    expect(is("Scanner", "一个用于查找 deprecated API 的工具")).toBe(false);
    expect(is("Scanner", "Finds old calls (deprecated APIs)")).toBe(false);
  });

  it("v přehledech obchodu nejsou, na vyžádání ano (stránka vydavatele)", () => {
    const retired = app("[Deprecated] Visual Studio Code", "Microsoft", 58, { chocolatey: "VisualStudioCode" });
    const current = app("Windows Terminal", "Microsoft", 92, { winget: "Microsoft.WindowsTerminal" });
    const npmOnly = app("eslint", "npm", 80, { npm: "eslint" });
    expect([retired, current].map((e) => inOverviews(e, false, null))).toEqual([false, true]);
    expect(inOverviews(retired, false, null, true)).toBe(true);
    expect(inOverviews(current, false, "chocolatey")).toBe(false);
    expect([false, true].map((developer) => inOverviews(npmOnly, developer, null))).toEqual([false, true]);
  });

  it("podle názvu se řadí bez značky na začátku", () => {
    expect(sortName("[Deprecated] Ajour (OpenGL)")).toBe("Ajour (OpenGL)");
    expect(sortName("[Beta]")).toBe("[Beta]");
    const list = [app("[Deprecated] Visual Studio Code", "", 1, {}), app("Audacity", "", 1, {}), app("Zoom", "", 1, {})];
    expect(sortPackages(list, "name", "cs").map((p) => p.name)).toEqual(["Audacity", "[Deprecated] Visual Studio Code", "Zoom"]);
  });
});
