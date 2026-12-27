# Zkouška hotových instalátorů na čistých Windows, než se vydání podepíše a zveřejní
# (úloha „test“ ve workflow Vydání). Instalátor má vlastní vzhled a stránky – chyba v něm by zastavila
# aktualizace všem, kdo HubGet mají. Zkouší se:
#   1. MSI: aktualizace z předchozího vydání stejně, jako ji spouští HubGet, a odinstalace,
#   2. EXE: totéž se spuštěným HubGetem; nastavení musí zůstat a nová verze se sama otevřít,
#   3. EXE: nová instalace proklikaná oknem instalátoru až po „Otevřít HubGet“, a odinstalace.
#
#   scripts/test-installers.ps1 -Version 0.3.9 -Bundle installers -Previous previous
#     Bundle = složka s nsis/ a msi/, Previous = složka s instalátory předchozího vydání
param(
  [Parameter(Mandatory)][string]$Version,
  [Parameter(Mandatory)][string]$Bundle,
  [Parameter(Mandatory)][string]$Previous
)
$ErrorActionPreference = "Stop"
# Instaluje a odinstaluje HubGet – na vlastním počítači by odebrala ten skutečný
if ($env:GITHUB_ACTIONS -ne "true") { throw "Jen pro GitHub Actions: zkouška instaluje a odinstaluje HubGet v tomto počítači" }

$userApp = "$env:LOCALAPPDATA\HubGet\unibox.exe"
$machineApp = "$env:ProgramFiles\HubGet\unibox.exe"
$settings = "$env:APPDATA\org.unibox.app"
$uninstallKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\HubGet"
$shortcut = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\HubGet.lnk"
$setup = (Get-Item "$Bundle/nsis/HubGet_${Version}_x64-setup.exe").FullName
$msi = (Get-Item "$Bundle/msi/HubGet_${Version}_x64_en-US.msi").FullName
$oldSetup = (Get-Item "$Previous/HubGet_*_x64-setup.exe").FullName
$oldMsi = (Get-Item "$Previous/HubGet_*_x64_en-US.msi").FullName

function Wait-For([string]$what, [int]$seconds, [scriptblock]$test) {
  for ($i = 0; $i -lt $seconds; $i++) {
    if (& $test) { return }
    Start-Sleep 1
  }
  throw "$what – nestalo se do $seconds s"
}

function Invoke-Program([string]$file, [string]$arguments, [int]$seconds = 180) {
  $process = Start-Process $file -ArgumentList $arguments -PassThru
  $null = $process.Handle # bez toho Windows po skončení nevrátí návratový kód
  if (-not $process.WaitForExit($seconds * 1000)) {
    Stop-Process $process -Force
    throw "$file $arguments neskončil do $seconds s"
  }
  if ($process.ExitCode -ne 0) { throw "$file $arguments skončil kódem $($process.ExitCode)" }
}

function Get-HubGet { Get-Process unibox -ErrorAction SilentlyContinue }

function Assert-Version([string]$path, [string]$version) {
  if (-not (Test-Path $path)) { throw "$path po instalaci chybí" }
  $found = (Get-Item $path).VersionInfo.ProductVersion
  if ($found -ne $version) { throw "$path má verzi $found, ne $version" }
  "  verze $found v $path"
}

# HubGet se musí rozběhnout a zůstat spuštěný ze správné složky
function Assert-Running([string]$path) {
  Wait-For "Spuštění $path" 30 { (Get-HubGet).Path -contains $path }
  Start-Sleep 12
  if ((Get-HubGet).Path -notcontains $path) { throw "$path skončil hned po spuštění" }
  "  běží"
}

function Stop-HubGet {
  Get-HubGet | Stop-Process -Force -ErrorAction SilentlyContinue
  Wait-For "Ukončení HubGetu" 15 { -not (Get-HubGet) }
}

# Odinstalátor se spustí z kopie v dočasné složce; -Wait čeká i na ni, takže je po něm opravdu hotovo
function Uninstall-HubGet {
  Start-Process "$(Split-Path $userApp)\uninstall.exe" "/S" -Wait
  if (Test-Path $userApp) { throw "$userApp po odinstalaci zůstal" }
  if (Test-Path $uninstallKey) { throw "Záznam v Nainstalovaných aplikacích po odinstalaci zůstal" }
  if (Test-Path $shortcut) { throw "Zástupce v nabídce Start po odinstalaci zůstal" }
  "  odinstalováno"
}

$previousMsiVersion = [regex]::Match($oldMsi, "HubGet_([\d.]+)_").Groups[1].Value
$previousVersion = [regex]::Match($oldSetup, "HubGet_([\d.]+)_").Groups[1].Value

"── MSI: aktualizace $previousMsiVersion → $Version"
Invoke-Program msiexec "/i `"$oldMsi`" /qn /norestart"
Assert-Version $machineApp $previousMsiVersion
# Stejné parametry jako tauri-plugin-updater (installMode passive)
Invoke-Program msiexec "/i `"$msi`" /passive /promptrestart AUTOLAUNCHAPP=True LAUNCHAPPARGS=`"`""
Assert-Version $machineApp $Version
Assert-Running $machineApp
Stop-HubGet
Invoke-Program msiexec "/x `"$msi`" /qn /norestart"
if (Test-Path $machineApp) { throw "$machineApp po odinstalaci zůstal" }
"  odinstalováno"

"── EXE: aktualizace $previousVersion → $Version se spuštěným HubGetem"
Invoke-Program $oldSetup "/S"
Assert-Version $userApp $previousVersion
Start-Process $userApp
Assert-Running $userApp
New-Item -ItemType Directory -Force $settings | Out-Null
Set-Content "$settings\zkouska.txt" "zůstane"
Invoke-Program $setup "/P /UPDATE /R /ARGS"
Assert-Version $userApp $Version
$listed = (Get-ItemProperty $uninstallKey).DisplayVersion
if ($listed -ne $Version) { throw "Windows po aktualizaci uvádí verzi $listed, ne $Version" }
Assert-Running $userApp
Stop-HubGet
if (-not (Test-Path "$settings\zkouska.txt")) { throw "Aktualizace smazala nastavení" }
if (-not (Test-Path $shortcut)) { throw "Aktualizace smazala zástupce v nabídce Start" }
$link = (Get-ItemProperty "HKCU:\Software\Classes\hubget\shell\open\command")."(default)"
if ($link -notlike "*$userApp*") { throw "Odkazy hubget:// po aktualizaci vedou jinam: $link" }
Uninstall-HubGet
if (-not (Test-Path "$settings\zkouska.txt")) { throw "Odinstalace bez zaškrtnuté volby smazala nastavení" }

"── EXE: nová instalace oknem instalátoru"
Add-Type @'
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class InstallerWindow {
  delegate bool Each(IntPtr window, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr state);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Each each, IntPtr state);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr window, int id);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, uint message, IntPtr w, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  static string Text(IntPtr window) { var s = new StringBuilder(512); GetWindowText(window, s, 512); return s.ToString(); }
  public static IntPtr Find(int process) {
    var found = IntPtr.Zero;
    EnumWindows((w, _) => {
      uint owner; GetWindowThreadProcessId(w, out owner);
      var name = new StringBuilder(64); GetClassName(w, name, 64);
      if (owner != process || !IsWindowVisible(w) || name.ToString() != "#32770") return true;
      found = w; return false;
    }, IntPtr.Zero);
    return found;
  }
  /// Texty, které jsou na stránce vidět
  public static string Page(IntPtr window) {
    var texts = new List<string>();
    EnumChildWindows(window, (c, _) => { if (IsWindowVisible(c) && Text(c) != "") texts.Add(Text(c).Replace("\r\n", " ")); return true; }, IntPtr.Zero);
    return string.Join(" | ", texts);
  }
  /// Hlavní tlačítko (Další / Instalovat / Otevřít HubGet)
  public static bool Next(IntPtr window) {
    var button = GetDlgItem(window, 1);
    if (button == IntPtr.Zero || !IsWindowVisible(button) || !IsWindowEnabled(button)) return false;
    return PostMessage(window, 0x111, (IntPtr)1, button);
  }
}
'@
$process = Start-Process $setup -PassThru
$null = $process.Handle
$pages = [Collections.Generic.List[string]]::new()
for ($i = 0; $i -lt 90 -and -not $process.HasExited; $i++) {
  Start-Sleep 2
  $window = [InstallerWindow]::Find($process.Id)
  if ($window -eq [IntPtr]::Zero) { continue }
  $page = [InstallerWindow]::Page($window)
  if ([InstallerWindow]::Next($window) -and ($pages.Count -eq 0 -or $pages[-1] -ne $page)) {
    $pages.Add($page)
    "  stránka $($pages.Count): $page"
  }
}
if (-not $process.HasExited) { Stop-Process $process -Force; throw "Instalátor nedošel do konce" }
if ($process.ExitCode -ne 0) { throw "Instalátor skončil kódem $($process.ExitCode)" }
if ($pages.Count -ne 3) { throw "Instalátor ukázal $($pages.Count) stránek s tlačítkem, čekají se 3 (úvod, licence, hotovo)" }
Assert-Version $userApp $Version
Assert-Running $userApp # „Otevřít HubGet“ na poslední stránce
Stop-HubGet
Uninstall-HubGet
"Instalátory jsou v pořádku."
