// Balíčky HubGetu pro WinGet, Chocolatey a Scoop (scripts/packages.mjs).
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chocolateyFiles, scoopManifest, wingetFiles } from "./packages.mjs";

const REPO = "https://github.com/matous96/HubGet";
const release = {
  version: "1.2.3",
  date: "2026-01-31",
  exe: { url: `${REPO}/releases/download/v1.2.3/HubGet_1.2.3_x64-setup.exe`, sha256: "a".repeat(64) },
  msi: { url: `${REPO}/releases/download/v1.2.3/HubGet_1.2.3_x64_en-US.msi`, sha256: "b".repeat(64), productCode: "{D0022FC4-0F0F-4709-9110-5CF66BB69CCD}" },
};
const config = JSON.parse(readFileSync(new URL("../src-tauri/tauri.conf.json", import.meta.url), "utf8"));

describe("WinGet", () => {
  const files = wingetFiles(release);
  const installer = files["HubGet.HubGet.installer.yaml"];

  it("má tři soubory se stejným id a verzí", () => {
    expect(Object.keys(files)).toHaveLength(3);
    for (const text of Object.values(files)) expect(text).toMatch(/^PackageIdentifier: HubGet\.HubGet\nPackageVersion: 1\.2\.3$/m);
  });

  it("EXE je pro uživatele, MSI pro celý počítač, každý se svým součtem", () => {
    const [, exe, msi] = installer.split("- Architecture: x64");
    expect(exe).toContain("InstallerType: nullsoft\n  Scope: user");
    expect(exe).toContain(`InstallerSha256: ${"A".repeat(64)}`);
    expect(msi).toContain("InstallerType: wix\n  Scope: machine");
    expect(msi).toContain(`InstallerSha256: ${"B".repeat(64)}`);
    expect(msi).toContain(release.msi.productCode);
  });

  it("údaje sedí s instalátorem v tauri.conf.json", () => {
    expect(installer).toContain(`UpgradeCode: '{${config.bundle.windows.wix.upgradeCode.toUpperCase()}}'`);
    expect(installer).toContain(`ProductCode: ${config.productName}\n`);
    expect(files["HubGet.HubGet.locale.en-US.yaml"]).toContain(`Publisher: ${config.bundle.publisher}\n`);
    for (const scheme of config.plugins["deep-link"].desktop.schemes) expect(installer).toContain(`- ${scheme}\n`);
  });
});

describe("Chocolatey", () => {
  const files = chocolateyFiles(release);

  it("instaluje MSI ověřené součtem", () => {
    const script = files["tools/chocolateyinstall.ps1"];
    expect(script).toContain(`url64bit       = '${release.msi.url}'`);
    expect(script).toContain(`checksum64     = '${release.msi.sha256}'`);
  });

  it("nevrátí HubGet ke starší verzi, než na jakou se sám aktualizoval", () => {
    const script = files["tools/chocolateyinstall.ps1"];
    expect(script).toContain("[version]$_.DisplayVersion -ge [version]'1.2.3'");
    expect(script.indexOf("return")).toBeLessThan(script.indexOf("Install-ChocolateyPackage"));
  });

  it("odinstaluje verzi, která v počítači je – ne ProductCode z balíčku", () => {
    const script = files["tools/chocolateyuninstall.ps1"];
    expect(script).toContain("Get-UninstallRegistryKey -SoftwareName 'HubGet'");
    expect(script).toContain('"$($_.PSChildName) /qn /norestart"');
    // Podvržený záznam v HKCU by jinak odinstaloval cizí program s právy správce
    expect(script).toContain("$_.PSPath -like '*HKEY_LOCAL_MACHINE*' -and $_.PSChildName -match '^\\{[0-9A-F-]{36}\\}$'");
    expect(Object.values(files).join()).not.toContain(release.msi.productCode);
  });

  it("splní pravidla repozitáře: bez štítku chocolatey, ikona ne přímo z GitHubu", () => {
    const nuspec = files["hubget.nuspec"];
    expect(/<tags>(.*)<\/tags>/.exec(nuspec)?.[1].split(" ")).not.toContain("chocolatey");
    expect(/<iconUrl>(.*)<\/iconUrl>/.exec(nuspec)?.[1]).toMatch(/^https:\/\/cdn\.jsdelivr\.net\/gh\/matous96\/HubGet@v1\.2\.3\//);
    expect(existsSync(new URL("../src-tauri/icons/128x128@2x.png", import.meta.url))).toBe(true);
  });
});

describe("MSI", () => {
  it("nepřevezme složku HubGetu z EXE – hledá ji tam, kam si ji EXE zapisuje", () => {
    const { wix } = config.bundle.windows;
    const fragment = readFileSync(new URL(`../src-tauri/${wix.fragmentPaths[0]}`, import.meta.url), "utf8");
    expect(fragment).toContain(`<ComponentGroup Id="${wix.componentGroupRefs[0]}" />`);
    expect(fragment).toContain(`Key="Software\\${config.bundle.publisher}\\${config.productName}"`);
    expect(fragment).toContain('<SetProperty Id="INSTALLDIR" Value="{}" After="AppSearch"');
  });
});

describe("Scoop", () => {
  const manifest = scoopManifest(release);

  it("adresa pro automatickou aktualizaci dá stejný soubor", () => {
    expect(manifest.autoupdate.architecture["64bit"].url.replaceAll("$version", release.version)).toBe(manifest.architecture["64bit"].url);
  });

  it("při aktualizaci nic neuklízí a při odinstalaci jen záznamy vedoucí do Scoopu", () => {
    const script = manifest.post_uninstall.join("\n");
    expect(manifest.post_uninstall[0]).toBe("if ($cmd -ne 'uninstall') { return }");
    for (const line of manifest.post_uninstall.filter((l) => /Remove-Item/.test(l))) expect(line).toContain('-like "*\\apps\\$app\\*"');
    expect(script.match(/Remove-Item/g)).toHaveLength(2);
  });
});
