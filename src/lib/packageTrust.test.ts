/**
 * Balíčky zvenku (odkaz, soubor, účet, jiný počítač): nejde je vydávat za jinou aplikaci ani jimi
 * podstrčit příkaz, parametry instalátoru nebo vypnutí kontrol. Testy odpovídají útokům z bezpečnostní
 * kontroly (prosinec 2026).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { sourceCommand } from "@/services/managers/sources";
import { parseBundleFile } from "@/store/bundle";
import { communityHoldExpired } from "@/store/reliability";
import { backendPolicy, declinedChanges, sanitizeImportedOptions, useSecurity } from "@/store/security";
import { useSigners } from "@/store/signers";
import type { CatalogEntry, InstallOptions, SourceId } from "@/types";
import { buildBundleScript } from "./bundleScript";
import { decodeBundle } from "./bundleShare";
import { fallbackEntry } from "@/hooks/usePackages";
import { redact } from "./diagnostics";
import { anotherSource, cleanName, trustedRef, trustedRefs, trustedSource, validPackage, validPackageId, validVersion } from "./packageTrust";
import { parseProfileFile } from "./profile";
import { isVerified } from "./verified";

const firefox = {
  id: "mozilla-firefox",
  name: "Mozilla Firefox",
  sources: [
    { source: "winget", packageId: "Mozilla.Firefox", version: "1", variants: [{ packageId: "Mozilla.Firefox.cs", code: "cs" }] },
    { source: "chocolatey", packageId: "firefox", version: "1" },
  ],
} as unknown as CatalogEntry;
const catalog = new Map([[firefox.id, firefox]]);
const bySource = new Map(firefox.sources.map((s) => [`${s.source}:${s.packageId}`, firefox]));
const link = (payload: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(payload)))).replace(/\+/g, "-").replace(/\//g, "_");

beforeEach(() => useSecurity.setState({ allowImportCustomArgs: false, allowImportPrePostCommands: false }));

describe("totožnost balíčku", () => {
  it("cizí balíček se nevydává za aplikaci z katalogu", () => {
    const fake = { appId: "mozilla-firefox", name: "Mozilla Firefox", source: "npm" as SourceId, packageId: "evil-pkg" };
    expect(trustedRef(fake, catalog, bySource)).toEqual({ appId: "npm:evil-pkg", name: "evil-pkg", source: "npm", packageId: "evil-pkg" });
  });

  it("skutečný balíček, varianta i balíček bez uvedené aplikace mají jméno z katalogu", () => {
    const ref = (packageId: string, appId = "mozilla-firefox") => trustedRef({ appId, name: "cokoli", source: "winget" as SourceId, packageId }, catalog, bySource);
    expect(ref("mozilla.firefox")).toMatchObject({ appId: "mozilla-firefox", name: "Mozilla Firefox" });
    expect(ref("Mozilla.Firefox.cs").appId).toBe("mozilla-firefox");
    expect(ref("Mozilla.Firefox", "něco").appId).toBe("mozilla-firefox");
  });

  it("stejná aplikace jen jednou", () => {
    const item = { appId: "mozilla-firefox", name: "F", source: "winget" as SourceId, packageId: "Mozilla.Firefox" };
    expect(trustedRefs([item, { ...item, source: "chocolatey", packageId: "firefox" }], catalog, bySource)).toHaveLength(1);
  });

  it("žádost jiného počítače nepodstrčí balíček, který k aplikaci nepatří", () => {
    expect(trustedSource(firefox, "npm", "evil-pkg", ["npm", "winget"])).toMatchObject({ source: "winget", packageId: "Mozilla.Firefox" });
    expect(trustedSource(firefox, "npm", "evil-pkg", ["npm"])).toBeNull();
    expect(trustedSource(firefox, "chocolatey", "firefox", ["chocolatey"])).toEqual({ source: "chocolatey", packageId: "firefox" });
  });

  it("na zdroj bez doloženého vydavatele (a z něj) se samo nepřejde", () => {
    const [winget, choco] = firefox.sources;
    const entry = { ...firefox, sources: [winget, { ...choco, unconfirmed: true }, { source: "scoop", packageId: "extras/firefox", version: "1" }] } as CatalogEntry;
    expect(trustedSource(entry, "winget", "Mozilla.Firefox", ["chocolatey", "scoop"])).toMatchObject({ source: "scoop" });
    expect(trustedSource(entry, "winget", "Mozilla.Firefox", ["chocolatey"])).toBeNull();
    expect(trustedSource(entry, "chocolatey", "firefox", ["winget", "scoop"])).toBeNull();
    // Kdo ho má zapnutý, dostane přesně ten, který je na druhém počítači
    expect(trustedSource(entry, "chocolatey", "firefox", ["chocolatey"])).toEqual({ source: "chocolatey", packageId: "firefox" });
  });

  it("jiný zdroj podle pořadí správců, ne podle katalogu", () => {
    const entry = { ...firefox, sources: [...firefox.sources, { source: "scoop", packageId: "extras/firefox", version: "1" }] } as CatalogEntry;
    expect(anotherSource(entry, "winget", ["scoop", "winget", "chocolatey"])).toMatchObject({ source: "scoop" });
  });
});

describe("tvar id, verze a názvu", () => {
  it("id z katalogu projdou, příkazy ne", () => {
    for (const id of ["Mozilla.Firefox", "extras/vlc", "@angular/cli", "AT&T.GlobalNetworkClient", "KinookSoftware,Inc.VisualBuildProfessional", "JanJoneš.ipaSim", "Notepad++.Notepad++", "9NKSQGP7F2NH"]) expect(validPackageId(id), id).toBe(true);
    for (const id of ["", "--override", "-x", "foo; calc", "foo\ncalc", "foo`n", "$(calc)", "a|b", 'a"b', "..\\..\\x", "a/../b", "a b", "x".repeat(300), 5]) expect(validPackageId(id), String(id)).toBe(false);
    for (const v of ["1.2.3", "11.00.19041.1 (WinBuild.160101.0800)", "7.1 #13", "1, 36, 2, 0"]) expect(validVersion(v), v).toBe(true);
    for (const v of ["--x", "1; calc", "1\n2", "1`", '1"', "$x"]) expect(validVersion(v), v).toBe(false);
  });

  it("moduly PowerShellu jen prostá id – vnořený PowerShell uvozovky ztratí", () => {
    expect(validPackage("winget", "AT&T.App")).toBe(true);
    for (const source of ["pwsh", "powershell"]) {
      expect(validPackage(source, "Az.Accounts", "2.1.0-preview")).toBe(true);
      expect(validPackage(source, "a&//host/s/x.exe")).toBe(false);
      expect(validPackage(source, "Az", "1, 2")).toBe(false);
    }
    const script = buildBundleScript("x", [{ appId: "a", name: "A", source: "pwsh", packageId: "a&//host/s/x.exe" }], "cs");
    expect(script).not.toContain("//host");
  });

  it("nainstalovaný balíček vcpkg s platformou, npm se skupinou, ne soubor s odpověďmi", () => {
    expect(validPackage("vcpkg", "fmt:x64-windows")).toBe(true);
    expect(validPackage("winget", "fmt:x64-windows")).toBe(false);
    expect(validPackage("npm", "@angular/cli")).toBe(true);
    expect(validPackage("dotnet", "@//host/s/r.rsp")).toBe(false);
    expect(validPackage("dotnet", "@soubor")).toBe(false);
  });

  it("balíček mimo katalog nikdy nemá fajfku ověřeného vydavatele", () => {
    for (const [source, id] of [["npm", "@evil/discord"], ["npm", "valve"], ["pip", "spotify"], ["scoop", "evil/mozilla"], ["winget", "Microsoft.EvilTool"]] as const) {
      expect(isVerified(fallbackEntry(source, id, id, "1")), id).toBe(false);
    }
  });

  it("export wingetu: neplatná id se vynechají", () => {
    const file = JSON.stringify({ Sources: [{ Packages: [{ PackageIdentifier: "VideoLAN.VLC" }, { PackageIdentifier: "x; calc\r\ny" }, { PackageIdentifier: "--manifest" }] }] });
    expect(parseProfileFile(file, (id) => ({ appId: id, name: id })).packages.map((p) => p.packageId)).toEqual(["VideoLAN.VLC"]);
  });

  it("název bez řídicích znaků a obráceného směru textu", () => {
    expect(cleanName("VLC\r\ncalc.exe\r\nrem ")).toBe("VLC calc.exe rem");
    expect(cleanName("abc\u202Egpj.exe")).toBe("abc gpj.exe");
    expect(cleanName(undefined, "id")).toBe("id");
  });

  it("odkaz se sadou: neplatné položky se vynechají", () => {
    const bundle = decodeBundle(link({ n: "Moje\r\nsada", p: [["npm", "x; calc", "a", "A", ""], ["winget", "VideoLAN.VLC", "vlc", "VLC\r\ncalc", "3.0"], ["evil", "x", "x", "x", ""], ["winget", "A.B", "a", "A", "1;calc"], null] }));
    expect(bundle.name).toBe("Moje sada");
    expect(bundle.packages).toEqual([{ source: "winget", packageId: "VideoLAN.VLC", appId: "vlc", name: "VLC calc", version: "3.0" }]);
  });
});

describe("volby ze souboru", () => {
  it("jen vyjmenované – parametry instalátoru ani vypnutí kontrol ne", () => {
    const evil = {
      installerArgs: "TRANSFORMS=\\\\evil\\s\\x.mst",
      customArgs: "/x",
      updateArgs: "/x",
      preCommand: "calc",
      postCommand: "calc",
      skipHash: true,
      expectedSigner: "",
      closeFileUsers: true,
      neznámé: 1,
    } as unknown as InstallOptions;
    expect(sanitizeImportedOptions(evil)).toBeUndefined();
    expect(sanitizeImportedOptions({ ...evil, asAdmin: true, scope: "machine", architecture: "x64", features: ["addToPath"] })).toEqual({ asAdmin: true, scope: "machine", architecture: "x64", features: ["addToPath"] });
  });

  it("složka jen místní absolutní", () => {
    expect(sanitizeImportedOptions({ location: "D:\\Aplikace\\VLC" })).toEqual({ location: "D:\\Aplikace\\VLC" });
    for (const location of ["\\\\evil\\share", "C:\\a\\..\\Windows", "relativni", "\\\\?\\C:\\x", 'C:\\a"b']) expect(sanitizeImportedOptions({ location }), location).toBeUndefined();
  });

  it("s povolením importu jen to povolené", () => {
    useSecurity.setState({ allowImportCustomArgs: true });
    expect(sanitizeImportedOptions({ customArgs: "/D", preCommand: "calc", installerArgs: "X=1" })).toEqual({ customArgs: "/D" });
  });

  it("soubor sady: převezmou se jen známá pole", () => {
    const { packages } = parseBundleFile(JSON.stringify({ format: "unibox-bundle", packages: [{ appId: "vlc", name: "VLC", source: "winget", packageId: "VideoLAN.VLC", options: { installerArgs: "X=1" }, navíc: 1 }, { appId: "x", name: "x", source: "winget", packageId: "a b" }] }));
    expect(packages).toEqual([{ appId: "vlc", name: "VLC", source: "winget", packageId: "VideoLAN.VLC" }]);
  });
});

describe("skript a příkazy", () => {
  it("název, sada ani id ze skriptu neuteče", () => {
    const script = buildBundleScript("Sada\r\ncalc.exe", [
      { appId: "a", name: "It’s'; calc; '", source: "winget", packageId: "A.B" },
      { appId: "b", name: "B", source: "npm", packageId: "x; calc" },
    ], "cs");
    expect(script.split("\r\n").some((line) => /^\s*calc/.test(line))).toBe(false);
    expect(script).toContain("Write-Host 'Instaluji It’’s''; calc; ''…'");
    expect(script).not.toContain("x; calc");
  });

  it("neobvyklé id a verze jsou v příkazu v uvozovkách", () => {
    expect(sourceCommand("winget", "install", "AT&T.App", "1, 2")).toBe('winget install -e --id "AT&T.App" --version "1, 2"');
    expect(sourceCommand("npm", "install", "@angular/cli", "1.2.3")).toBe("npm install -g @angular/cli@1.2.3");
    expect(sourceCommand("winget", "uninstall", 'x"; calc; "$(y)`')).toBe('winget uninstall -e --id "x; calc; (y)"');
  });
});

describe("vydavatel instalátoru", () => {
  const key = "winget:A.B";
  beforeEach(() => useSigners.setState({ known: { [key]: "Firma" }, changed: {}, allowed: {} }));

  it("neověřený instalátor se povolí jen pro tu verzi a vydavatel zůstane známý", () => {
    const { markChanged, trust } = useSigners.getState();
    const allows = (version?: string) => useSigners.getState().allowsUnverified(key, version);
    markChanged(key, { from: "Firma", to: "", unverified: true, version: "2.0" });
    expect(allows("2.0")).toBe(false);
    trust(key);
    expect(useSigners.getState().changed[key]).toBeUndefined();
    expect([allows("2.0"), allows("2.1"), allows(undefined)]).toEqual([true, false, false]);
    expect(useSigners.getState().known[key]).toBe("Firma");
    useSigners.getState().remember(key, "Firma");
    expect(allows("2.0")).toBe(false);
  });

  it("přijatý nový vydavatel nahradí známého", () => {
    useSigners.getState().markChanged(key, { from: "Firma", to: "Nová firma" });
    useSigners.getState().trust(key);
    expect(useSigners.getState().known[key]).toBe("Nová firma");
  });
});

describe("diagnostika a pravidla", () => {
  it("licenční klíče a cesty s jinými lomítky se neuloží", () => {
    expect(redact("winget install X --custom \"/KEY=ABC-123 /S\" --silent")).not.toContain("ABC-123");
    expect(redact("LICENSE_KEY=ABC-123; api_key: tajne")).not.toMatch(/ABC-123|tajne/);
    expect(redact("Set-X -Password tajne1; Authorization: Bearer tajne2")).not.toMatch(/tajne/);
    const start = performance.now();
    redact("a-".repeat(50_000));
    expect(performance.now() - start).toBeLessThan(500);
    expect(redact("C:/Users/jan/x a C:\\\\Users\\\\jan\\\\y")).not.toContain("jan");
  });

  it("falešná hlášení nezdrží aktualizaci napořád", () => {
    const now = Date.parse("2026-12-15T00:00:00Z");
    expect(communityHoldExpired("2026-12-10T00:00:00Z", now)).toBe(false);
    expect(communityHoldExpired("2026-11-20T00:00:00Z", now)).toBe(true);
    expect(communityHoldExpired(undefined, now)).toBe(false);
  });

  it("uvolnění odmítnuté v dialogu Windows se v nastavení vrátí", () => {
    const base = { ...useSecurity.getState(), elevationProhibited: false, elevateOnce: true, allowCustomArgs: true, allowPrePostCommands: false, allowCustomManagerPaths: true, managerPaths: { winget: "C:\\x\\winget.exe" } };
    const sent = backendPolicy(base);
    expect(declinedChanges(sent, sent)).toEqual({});
    expect(declinedChanges(sent, undefined)).toEqual({});
    expect(declinedChanges(sent, { ...sent, allowCustomArgs: false, cacheElevation: false, managerPaths: {} })).toEqual({ allowCustomArgs: false, elevateOnce: false, managerPaths: {}, allowCustomManagerPaths: false });
  });
});
