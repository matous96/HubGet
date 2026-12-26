// HubGet pro správce balíčků: ze zveřejněného vydání na GitHubu připraví složku packaging/
//   winget/      manifest pro microsoft/winget-pkgs (odešle ho scripts/winget-pr.mjs)
//   chocolatey/  zdroj balíčku pro community.chocolatey.org (odesílá workflow Správci balíčků)
//   scoop/       manifest pro bucket matous96/scoop-hubget (ten se pak aktualizuje sám)
//
//   pnpm packages            → poslední vydání
//   pnpm packages 0.3.9      → konkrétní verze
//
// Kontrolní součty se počítají ze stažených instalátorů a musí sedět s těmi, které uvádí GitHub.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "https://github.com/matous96/HubGet";
export const WINGET_ID = "HubGet.HubGet";
/** UpgradeCode instalátoru MSI (tauri.conf.json → bundle.windows.wix.upgradeCode). */
const UPGRADE_CODE = "{83D1D49D-F9B7-5631-9B6F-D3DE240A2612}";
const WINGET_SCHEMA = "1.28.0";

const SUMMARY = "One store for every app on Windows – WinGet, Chocolatey and Scoop in one place";
const DESCRIPTION = [
  "HubGet is a free and open-source app store for Windows 10 and 11. It installs, updates and removes apps from the official WinGet, Chocolatey and Scoop repositories in one window.",
  "Features include one-click installation, updating all apps at once, automatic updates, app collections, screenshots and reviews, and a check of leftovers after uninstalling. A developer mode adds npm, Bun, pip, Cargo, vcpkg, .NET Tool and PowerShell packages.",
  "HubGet has no ads and is available in English, Czech, German, Spanish, French, Portuguese and Chinese.",
];

/**
 * @typedef {{ url: string, sha256: string }} Asset
 * @typedef {{ version: string, date: string, exe: Asset, msi: Asset & { productCode: string } }} Release
 */

/** Tři soubory manifestu WinGetu. EXE instaluje pro uživatele, MSI pro celý počítač. @param {Release} r */
export function wingetFiles(r) {
  const file = (type, lines) =>
    `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${WINGET_SCHEMA}.schema.json\n\n` +
    [`PackageIdentifier: ${WINGET_ID}`, `PackageVersion: ${r.version}`, ...lines, `ManifestType: ${type}`, `ManifestVersion: ${WINGET_SCHEMA}`, ""].join("\n");
  return {
    [`${WINGET_ID}.yaml`]: file("version", ["DefaultLocale: en-US"]),
    [`${WINGET_ID}.installer.yaml`]: file("installer", [
      "UpgradeBehavior: install",
      "Protocols:",
      "- hubget",
      "- unibox",
      `ReleaseDate: ${r.date}`,
      "Installers:",
      "- Architecture: x64",
      "  InstallerType: nullsoft",
      "  Scope: user",
      `  InstallerUrl: ${r.exe.url}`,
      `  InstallerSha256: ${r.exe.sha256.toUpperCase()}`,
      "  ProductCode: HubGet",
      "- Architecture: x64",
      "  InstallerType: wix",
      "  Scope: machine",
      `  InstallerUrl: ${r.msi.url}`,
      `  InstallerSha256: ${r.msi.sha256.toUpperCase()}`,
      `  ProductCode: '${r.msi.productCode}'`,
      "  AppsAndFeaturesEntries:",
      `  - UpgradeCode: '${UPGRADE_CODE}'`,
    ]),
    [`${WINGET_ID}.locale.en-US.yaml`]: file("defaultLocale", [
      "PackageLocale: en-US",
      "Publisher: HubGet",
      "PublisherUrl: https://hubget.eu/en/",
      `PublisherSupportUrl: ${REPO}/issues`,
      "PrivacyUrl: https://hubget.eu/en/privacy.html",
      "PackageName: HubGet",
      "PackageUrl: https://hubget.eu/en/",
      "License: MIT",
      `LicenseUrl: ${REPO}/blob/main/LICENSE`,
      "Copyright: © 2026 HubGet",
      `ShortDescription: ${SUMMARY}`,
      "Description: |-",
      ...DESCRIPTION.map((line) => `  ${line}`),
      "Moniker: hubget",
      "Tags:",
      ...["app-store", "chocolatey", "package-manager", "scoop", "software-updater", "winget"].map((tag) => `- ${tag}`),
      `ReleaseNotesUrl: ${REPO}/releases/tag/v${r.version}`,
    ]),
  };
}

/**
 * Balíček Chocolatey – z MSI: Chocolatey běží jako správce a EXE by HubGet nainstaloval jen do
 * profilu toho správce. HubGet se aktualizuje sám, takže bývá novější než balíček: instalace ho
 * nevrátí ke starší verzi (MSI by to dovolilo) a odinstalace hledá skutečně nainstalovanou verzi
 * (Chocolatey zná jen ProductCode té, kterou samo nainstalovalo). Štítek „chocolatey“ pravidla
 * repozitáře zakazují. @param {Release} r
 */
export function chocolateyFiles(r) {
  return {
    "hubget.nuspec": `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://schemas.microsoft.com/packaging/2015/06/nuspec.xsd">
  <metadata>
    <id>hubget</id>
    <version>${r.version}</version>
    <packageSourceUrl>${REPO}/tree/main/packaging/chocolatey</packageSourceUrl>
    <owners>matous96</owners>
    <title>HubGet</title>
    <authors>HubGet</authors>
    <projectUrl>https://hubget.eu/en/</projectUrl>
    <iconUrl>https://cdn.jsdelivr.net/gh/matous96/HubGet@v${r.version}/src-tauri/icons/128x128%402x.png</iconUrl>
    <copyright>© 2026 HubGet</copyright>
    <licenseUrl>${REPO}/blob/main/LICENSE</licenseUrl>
    <requireLicenseAcceptance>false</requireLicenseAcceptance>
    <projectSourceUrl>${REPO}</projectSourceUrl>
    <docsUrl>${REPO}#readme</docsUrl>
    <bugTrackerUrl>${REPO}/issues</bugTrackerUrl>
    <tags>hubget app-store package-manager updater winget scoop foss</tags>
    <summary>${SUMMARY}</summary>
    <description>${DESCRIPTION.join("\n\n")}

The package installs HubGet for all users of the computer. HubGet then keeps itself up to date.</description>
    <releaseNotes>${REPO}/releases/tag/v${r.version}</releaseNotes>
  </metadata>
  <files>
    <file src="tools\\**" target="tools" />
  </files>
</package>
`,
    "tools/chocolateyinstall.ps1": `$ErrorActionPreference = 'Stop'

# HubGet keeps itself up to date, so the installed version may be newer than this package.
# The per-user edition (EXE installer) also updates itself; a second copy is not needed.
$installed = Get-UninstallRegistryKey -SoftwareName 'HubGet' |
  Where-Object { $_.WindowsInstaller -ne 1 -or [version]$_.DisplayVersion -ge [version]'${r.version}' } |
  Select-Object -First 1
if ($installed -and -not $env:ChocolateyForce) {
  Write-Host "HubGet $($installed.DisplayVersion) is already installed and updates itself. Use --force to install anyway."
  return
}

$packageArgs = @{
  packageName    = $env:ChocolateyPackageName
  fileType       = 'msi'
  url64bit       = '${r.msi.url}'
  checksum64     = '${r.msi.sha256}'
  checksumType64 = 'sha256'
  softwareName   = 'HubGet'
  silentArgs     = '/qn /norestart'
  validExitCodes = @(0, 1641, 3010)
}

Install-ChocolateyPackage @packageArgs
`,
    "tools/chocolateyuninstall.ps1": `$ErrorActionPreference = 'Stop'

# HubGet keeps itself up to date and every version has its own product code,
# so remove the version that is installed now, not the one this package installed.
# Only machine-wide entries count: anyone can write a fake one to HKCU without admin rights.
Get-UninstallRegistryKey -SoftwareName 'HubGet' | Where-Object {
  $_.WindowsInstaller -eq 1 -and $_.PSPath -like '*HKEY_LOCAL_MACHINE*' -and $_.PSChildName -match '^\\{[0-9A-F-]{36}\\}$'
} | ForEach-Object {
  $packageArgs = @{
    packageName    = $env:ChocolateyPackageName
    fileType       = 'msi'
    silentArgs     = "$($_.PSChildName) /qn /norestart"
    file           = ''
    validExitCodes = @(0, 1605, 1614, 1641, 3010)
  }
  Uninstall-ChocolateyPackage @packageArgs
}
`,
  };
}

/**
 * Manifest Scoopu – program rozbalený z MSI (bez instalace a bez 7-Zipu). Data a nastavení jsou
 * v profilu uživatele, ne ve složce aplikace, proto bez „persist“. Automatické spuštění a odkazy
 * hubget:// si zapisuje HubGet sám, při odinstalaci je uklidí post_uninstall – jen když vedou do
 * složky Scoopu (vedle může být HubGet z instalátoru). @param {Release} r
 */
export function scoopManifest(r) {
  const own = "-like \"*\\apps\\$app\\*\"";
  return {
    version: r.version,
    description: `${SUMMARY}.`,
    homepage: "https://hubget.eu/en/",
    license: "MIT",
    architecture: { "64bit": { url: r.msi.url, hash: r.msi.sha256.toLowerCase() } },
    extract_dir: "PFiles\\HubGet",
    shortcuts: [["unibox.exe", "HubGet"]],
    post_uninstall: [
      "if ($cmd -ne 'uninstall') { return }",
      "$run = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'",
      `if ((Get-ItemProperty $run -ErrorAction SilentlyContinue).HubGet ${own}) { Remove-ItemProperty $run HubGet }`,
      "foreach ($scheme in 'hubget', 'unibox') {",
      "    $key = \"HKCU:\\Software\\Classes\\$scheme\"",
      `    if ((Get-ItemProperty "$key\\shell\\open\\command" -ErrorAction SilentlyContinue).'(default)' ${own}) { Remove-Item $key -Recurse }`,
      "}",
    ],
    checkver: { github: REPO },
    autoupdate: { architecture: { "64bit": { url: `${REPO}/releases/download/v$version/HubGet_$version_x64_en-US.msi` } } },
  };
}

/** @param {string} path @returns {string} ProductCode instalátoru MSI – při každém sestavení jiný, zná ho jen soubor. */
function productCode(path) {
  const script = `
    $installer = New-Object -ComObject WindowsInstaller.Installer
    $call = { param($on, $name, $kind, $with) $on.GetType().InvokeMember($name, $kind, $null, $on, $with) }
    $db = & $call $installer OpenDatabase InvokeMethod @($env:HUBGET_MSI, 0)
    $view = & $call $db OpenView InvokeMethod @("SELECT Value FROM Property WHERE Property = 'ProductCode'")
    [void](& $call $view Execute InvokeMethod $null)
    & $call (& $call $view Fetch InvokeMethod $null) StringData GetProperty 1`;
  const result = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", env: { ...process.env, HUBGET_MSI: path } });
  const code = result.stdout?.trim() ?? "";
  if (!/^\{[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}\}$/.test(code)) throw new Error(`ProductCode nejde přečíst z ${path}: ${result.stderr || result.error || code}`);
  return code;
}

/** Vydání z GitHubu se staženými a ověřenými instalátory. @returns {Promise<Release>} */
async function loadRelease(wanted) {
  const headers = { Accept: "application/vnd.github+json", ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }) };
  const response = await fetch(`https://api.github.com/repos/matous96/HubGet/releases/${wanted ? `tags/v${wanted}` : "latest"}`, { headers });
  if (!response.ok) throw new Error(`Vydání ${wanted ?? ""} na GitHubu nenalezeno (HTTP ${response.status}) – musí být zveřejněné, ne koncept`);
  const release = await response.json();
  const version = release.tag_name.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Neplatná verze vydání: ${release.tag_name}`);

  const dir = mkdtempSync(join(tmpdir(), "hubget-packages-"));
  try {
    const [exe, msi] = await Promise.all(
      [`HubGet_${version}_x64-setup.exe`, `HubGet_${version}_x64_en-US.msi`].map(async (name) => {
        const url = `${REPO}/releases/download/v${version}/${name}`;
        const asset = release.assets.find((a) => a.name === name);
        if (!asset) throw new Error(`Ve vydání ${version} chybí ${name}`);
        const file = await fetch(url);
        if (!file.ok) throw new Error(`${name}: HTTP ${file.status}`);
        const bytes = Buffer.from(await file.arrayBuffer());
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        if (asset.digest !== `sha256:${sha256}`) throw new Error(`${name}: kontrolní součet nesedí s GitHubem`);
        writeFileSync(join(dir, name), bytes);
        return { url, sha256, path: join(dir, name) };
      }),
    );
    return { version, date: release.published_at.slice(0, 10), exe, msi: { ...msi, productCode: productCode(msi.path) } };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const wanted = process.argv[2];
  if (wanted && !/^\d+\.\d+\.\d+$/.test(wanted)) throw new Error(`Neplatná verze: ${wanted} (očekává se např. 0.3.9)`);
  const release = await loadRelease(wanted);
  const write = (folder, files) => {
    for (const [name, content] of Object.entries(files)) {
      const path = join(root, "packaging", folder, name);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  };
  write("winget", wingetFiles(release));
  write("chocolatey", chocolateyFiles(release));
  write("scoop", { "hubget.json": `${JSON.stringify(scoopManifest(release), null, 4)}\n` });
  console.log(`Balíčky HubGetu ${release.version} jsou ve složce packaging/ (winget, chocolatey, scoop).`);
}
