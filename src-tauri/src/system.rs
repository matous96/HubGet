//! Údaje o počítači: architektura procesoru a verze Windows.
//! Frontend podle nich ověřuje systémové požadavky aplikací
//! („poběží nativně / v emulaci“, minimální verze Windows).

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemInfo {
    /// Architektura počítače (ne této aplikace): „x64“, „x86“ nebo „arm64“.
    pub arch: String,
    /// Název systému, např. „Windows 11 Pro“.
    pub os_name: String,
    /// Označení verze, např. „24H2“ (u starších Windows chybí).
    pub os_display_version: Option<String>,
    /// Číslo sestavení, např. 26100.
    pub os_build: u32,
    /// Verze HubGetu.
    pub app_version: String,
    /// Název počítače (Moje počítače v Nastavení).
    pub computer_name: Option<String>,
}

/// Velikost textu z Nastavení Windows (Přístupnost → Velikost textu) v procentech, 100–225.
/// WebView2 ji sám neuplatní (řídí se jen měřítkem obrazovky) – frontend podle ní zvětší
/// písmo okna, pokud uživatel v HubGetu nezvolil vlastní velikost (hooks/useAccessibility.ts).
#[tauri::command]
pub async fn text_scale_factor() -> Result<u32, String> {
    crate::process::background(|| Ok(read_text_scale())).await
}

#[cfg(windows)]
fn read_text_scale() -> u32 {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;
    let value: Option<u32> = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Accessibility")
        .and_then(|key| key.get_value("TextScaleFactor"))
        .ok();
    value.filter(|v| (100..=225).contains(v)).unwrap_or(100)
}

#[cfg(not(windows))]
fn read_text_scale() -> u32 {
    100
}

/// Registr se čte mimo vlákno okna (synchronní příkaz by běžel na hlavním vlákně).
#[tauri::command]
pub async fn system_info(app: tauri::AppHandle) -> Result<SystemInfo, String> {
    let app_version = app.package_info().version.to_string();
    crate::process::background(move || {
        let (arch, os_name, os_display_version, os_build) = read_windows_info();
        let computer_name = std::env::var("COMPUTERNAME").ok().filter(|n| !n.is_empty());
        Ok(SystemInfo { arch, os_name, os_display_version, os_build, app_version, computer_name })
    })
    .await
}

/// Převod názvu architektury z Windows / Rustu na názvy používané v katalogu.
fn normalize_arch(value: &str) -> String {
    match value.to_ascii_lowercase().as_str() {
        "amd64" | "x86_64" | "x64" => "x64",
        "arm64" | "aarch64" => "arm64",
        "x86" | "i386" | "i686" => "x86",
        other => return other.to_string(),
    }
    .to_string()
}

#[cfg(windows)]
fn read_windows_info() -> (String, String, Option<String>, u32) {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);

    // Skutečná architektura počítače – na ARM64 může aplikace běžet v emulaci x64,
    // proto se nebere z překladu aplikace, ale z prostředí systému.
    let arch = hklm
        .open_subkey(r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment")
        .and_then(|key| key.get_value::<String, _>("PROCESSOR_ARCHITECTURE"))
        .map(|a| normalize_arch(&a))
        .unwrap_or_else(|_| normalize_arch(std::env::consts::ARCH));

    let version = hklm.open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion").ok();
    let get = |name: &str| version.as_ref().and_then(|key| key.get_value::<String, _>(name).ok());
    let build: u32 = get("CurrentBuildNumber").and_then(|b| b.parse().ok()).unwrap_or(0);
    let mut name = get("ProductName").unwrap_or_else(|| "Windows".to_string());
    // Windows 11 má v registru kvůli kompatibilitě stále „Windows 10 …“
    if build >= 22000 {
        name = name.replace("Windows 10", "Windows 11");
    }
    (arch, name, get("DisplayVersion"), build)
}

#[cfg(not(windows))]
fn read_windows_info() -> (String, String, Option<String>, u32) {
    (normalize_arch(std::env::consts::ARCH), std::env::consts::OS.to_string(), None, 0)
}

/// Podmínky pro automatickou instalaci aktualizací na pozadí.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerNetwork {
    /// Počítač běží z baterie (ne ze zásuvky).
    on_battery: bool,
    /// Připojení je měřené (mobilní data, hotspot, nastavené jako měřené).
    metered: bool,
    /// Zapnutá úspora baterie (Windows: Úspora energie / Battery saver).
    battery_saver: bool,
    /// Běží aplikace přes celou obrazovku (hra, video), prezentace nebo hra Direct3D –
    /// Windows v tu chvíli nepouští oznámení (SHQueryUserNotificationState).
    busy: bool,
    /// Jak dlouho uživatel nesáhl na klávesnici ani myš (s).
    idle_seconds: u64,
}

/// Asynchronně: synchronní příkazy Tauri běží v hlavním vlákně okna a dotaz
/// WinRT na síť by ho mohl zdržet.
#[tauri::command]
pub async fn power_network_status() -> Result<PowerNetwork, String> {
    crate::process::background(|| {
        let (on_battery, battery_saver) = power();
        Ok(PowerNetwork { on_battery, metered: metered(), battery_saver, busy: busy(), idle_seconds: idle_seconds() })
    })
    .await
}

/// Aplikace přes celou obrazovku, hra Direct3D nebo prezentace.
#[cfg(windows)]
fn busy() -> bool {
    use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
    let mut state = 0;
    // SAFETY: zápis do vlastní proměnné
    if unsafe { SHQueryUserNotificationState(&mut state) } != 0 {
        return false;
    }
    matches!(state, QUNS_BUSY | QUNS_RUNNING_D3D_FULL_SCREEN | QUNS_PRESENTATION_MODE)
}

/// Sekundy od posledního vstupu z klávesnice nebo myši.
#[cfg(windows)]
fn idle_seconds() -> u64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    let mut info = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
    // SAFETY: zápis do vlastní struktury se správnou velikostí
    if unsafe { GetLastInputInfo(&mut info) } == 0 {
        return 0;
    }
    // Obě hodnoty jsou 32bitové milisekundy od startu – rozdíl s přetečením
    (unsafe { GetTickCount() }.wrapping_sub(info.dwTime) / 1000) as u64
}

#[cfg(not(windows))]
fn busy() -> bool {
    false
}

#[cfg(not(windows))]
fn idle_seconds() -> u64 {
    0
}

/// Napájení: (běží z baterie, zapnutá úspora baterie).
#[cfg(windows)]
fn power() -> (bool, bool) {
    use windows_sys::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    // SAFETY: zápis do vlastní struktury
    let mut status: SYSTEM_POWER_STATUS = unsafe { std::mem::zeroed() };
    if unsafe { GetSystemPowerStatus(&mut status) } == 0 {
        return (false, false);
    }
    // ACLineStatus 0 = baterie, 1 = zásuvka, 255 = neznámé (stolní počítač bez baterie hlásí 1);
    // SystemStatusFlag 1 = zapnutá úspora baterie
    (status.ACLineStatus == 0, status.SystemStatusFlag == 1)
}

#[cfg(windows)]
fn metered() -> bool {
    use windows::Networking::Connectivity::{NetworkCostType, NetworkInformation};
    let cost = || -> windows::core::Result<bool> {
        let profile = NetworkInformation::GetInternetConnectionProfile()?;
        let cost = profile.GetConnectionCost()?;
        Ok(cost.NetworkCostType()? != NetworkCostType::Unrestricted || cost.Roaming()? || cost.OverDataLimit()?)
    };
    // Bez připojení nebo bez údaje se bere jako neměřené (o instalaci rozhodne síť sama)
    cost().unwrap_or(false)
}

#[cfg(not(windows))]
fn power() -> (bool, bool) {
    (false, false)
}

#[cfg(not(windows))]
fn metered() -> bool {
    false
}

/// Stav Devolutions Agent (broker operací s balíčky) pro Nastavení → Oprávnění správce.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrokerStatus {
    installed: bool,
    running: bool,
    /// Název služby, pod kterou byl agent nalezen.
    service: Option<String>,
}

/// Asynchronně: dotaz na službu spouští sc.exe (až 10 s), v hlavním vlákně by zamrzlo okno.
#[tauri::command]
pub async fn devolutions_agent_status() -> Result<BrokerStatus, String> {
    crate::process::background(|| Ok(broker_status())).await
}

#[cfg(windows)]
fn broker_status() -> BrokerStatus {
    use std::time::Duration;
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    const SERVICES: &[&str] = &["DevolutionsAgent", "Devolutions Agent"];
    let services = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SYSTEM\CurrentControlSet\Services").ok();
    let service = SERVICES.iter().find(|name| services.as_ref().is_some_and(|s| s.open_subkey(name).is_ok()));
    let running = service.is_some_and(|name| {
        let mut command = crate::process::hidden_command(&crate::process::system_tool("sc.exe").to_string_lossy());
        command.args(["query", name]);
        crate::process::run(command, Duration::from_secs(10)).is_ok_and(|o| o.stdout.contains("RUNNING"))
    });
    BrokerStatus { installed: service.is_some(), running, service: service.map(|s| s.to_string()) }
}

#[cfg(not(windows))]
fn broker_status() -> BrokerStatus {
    BrokerStatus { installed: false, running: false, service: None }
}

/// Místo na systémovém disku (sem stahují a rozbalují instalátory i většina programů).
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DiskSpace {
    /// Písmeno disku, např. „C:“.
    pub drive: String,
    /// Volné místo dostupné uživateli (bajty).
    pub free: u64,
    pub total: u64,
}

/// Volné místo na systémovém disku – kontrola před instalací a Přehled počítače.
#[tauri::command]
pub fn disk_space() -> Option<DiskSpace> {
    let drive = std::env::var("SystemDrive").ok().filter(|d| d.len() == 2).unwrap_or_else(|| "C:".into());
    free_space(&format!("{drive}\\")).map(|(free, total)| DiskSpace { drive, free, total })
}

#[cfg(windows)]
fn free_space(root: &str) -> Option<(u64, u64)> {
    use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let wide: Vec<u16> = root.encode_utf16().chain(Some(0)).collect();
    let (mut available, mut total, mut total_free) = (0u64, 0u64, 0u64);
    // SAFETY: řetězec zakončený nulou žije po celé volání, ukazatele na proměnné na zásobníku
    let ok = unsafe { GetDiskFreeSpaceExW(wide.as_ptr(), &mut available, &mut total, &mut total_free) };
    (ok != 0).then_some((available, total))
}

#[cfg(not(windows))]
fn free_space(_root: &str) -> Option<(u64, u64)> {
    None
}

#[cfg(all(test, windows))]
mod disk_tests {
    #[test]
    fn misto_na_systemovem_disku() {
        let space = super::disk_space().expect("systémový disk");
        assert!(space.drive.ends_with(':') && space.total > 0 && space.free <= space.total);
    }
}

/// Stav Windows pro Přehled počítače: čekající restart po aktualizacích, doba od spuštění
/// a zapnutá ochrana systému (body obnovení).
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WindowsHealth {
    /// Windows Update nebo servis součástí čeká na restart.
    pub reboot_pending: bool,
    /// Dní od spuštění počítače.
    pub uptime_days: u32,
    /// Ochrana systému (body obnovení) – None, když to registr neříká.
    pub system_protection: Option<bool>,
}

/// Relace Windows pro „Dokončit při příštím přihlášení“ (store/deferredUpdates.ts): spustil
/// HubGet Windows po přihlášení (`--autostart`) a kdy naposledy nastartoval počítač (s od 1970).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    autostart: bool,
    boot: u64,
}

#[tauri::command]
pub fn session_info() -> SessionInfo {
    #[cfg(windows)]
    // SAFETY: GetTickCount64 nemá parametry ani vedlejší účinky
    let uptime = unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() };
    #[cfg(not(windows))]
    let uptime = 0;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    // Zaokrouhleno na minuty – doba běhu a hodiny se mezi voláními o pár ms rozcházejí
    let boot = now.saturating_sub(uptime) / 60_000 * 60;
    SessionInfo { autostart: std::env::args().any(|arg| arg == "--autostart"), boot }
}

/// Po dokončení aktualizací (Aktualizovat vše → Po dokončení): „sleep“ uspí počítač,
/// „shutdown“ ho vypne. Frontend se předtím zeptá s odpočtem a jde to zrušit.
#[tauri::command]
pub async fn power_action(kind: String) -> Result<(), String> {
    crate::process::background(move || match kind.as_str() {
        "shutdown" => {
            let mut command = crate::process::hidden_command(&crate::process::system_tool("shutdown.exe").to_string_lossy());
            command.args(["/s", "/t", "0"]);
            crate::process::run(command, std::time::Duration::from_secs(15)).map(|_| ())
        }
        #[cfg(windows)]
        "sleep" => {
            // SAFETY: SetSuspendState nemá ukazatele; false = uspat (ne hibernovat), bez vynucení
            let ok = unsafe { windows_sys::Win32::System::Power::SetSuspendState(false, false, false) };
            if ok { Ok(()) } else { Err("Uspání se nepovedlo".into()) }
        }
        other => Err(format!("Neznámá akce: {other}")),
    })
    .await
}

#[tauri::command]
pub async fn windows_health() -> Result<WindowsHealth, String> {
    crate::process::background(|| Ok(read_windows_health())).await
}

#[cfg(windows)]
fn read_windows_health() -> WindowsHealth {
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let exists = |path: &str| hklm.open_subkey_with_flags(path, KEY_READ).is_ok();
    let reboot_pending = exists(r"SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired")
        || exists(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending");
    // RPSessionInterval: 1 = ochrana systému zapnutá aspoň na jednom disku, 0 = vypnutá
    let system_protection = hklm
        .open_subkey_with_flags(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore", KEY_READ)
        .ok()
        .and_then(|key| key.get_value::<u32, _>("RPSessionInterval").ok())
        .map(|value| value != 0);
    // SAFETY: bez parametrů, jen čte čítač systému
    let uptime_ms = unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() };
    WindowsHealth { reboot_pending, uptime_days: (uptime_ms / 86_400_000) as u32, system_protection }
}

#[cfg(not(windows))]
fn read_windows_health() -> WindowsHealth {
    WindowsHealth { reboot_pending: false, uptime_days: 0, system_protection: None }
}

#[cfg(all(test, windows))]
mod health_tests {
    #[test]
    fn stav_windows() {
        let health = super::read_windows_health();
        assert!(health.uptime_days < 10_000);
    }
}

/// Vlákno, které drží počítač vzhůru (naplánované instalace) – jeho odesílač; zahození vlákno ukončí.
/// Kdo počítač drží vzhůru (důvody) a odesílač vlákna, které stav drží.
struct Awake {
    reasons: std::collections::BTreeSet<String>,
    sender: Option<std::sync::mpsc::Sender<()>>,
}

static AWAKE: std::sync::Mutex<Awake> = std::sync::Mutex::new(Awake { reasons: std::collections::BTreeSet::new(), sender: None });

/// Drží počítač vzhůru, dokud to potřebuje aspoň jeden důvod: „scheduled“ – čekají naplánované
/// instalace (Nainstalovat později…), „wake“ – aktualizace po probuzení časovačem (jinak by Windows
/// počítač za pár minut zase uspaly). Uspání ručně nebo zavřením víka zůstává na uživateli.
/// SetThreadExecutionState s ES_CONTINUOUS platí, dokud běží vlákno, které ho nastavilo – proto
/// vlastní vlákno, které čeká na vypnutí.
#[tauri::command]
pub fn keep_awake(reason: String, on: bool) {
    if reason.is_empty() || reason.len() > 32 || !reason.chars().all(|c| c.is_ascii_alphanumeric()) {
        return;
    }
    let mut guard = AWAKE.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if on {
        guard.reasons.insert(reason);
    } else {
        guard.reasons.remove(&reason);
    }
    let wanted = !guard.reasons.is_empty();
    if wanted == guard.sender.is_some() {
        return;
    }
    if !wanted {
        // Zahozený odesílač ukončí čekání vlákna – to stav vrátí
        guard.sender.take();
        return;
    }
    let (sender, receiver) = std::sync::mpsc::channel::<()>();
    std::thread::spawn(move || {
        #[cfg(windows)]
        // SAFETY: SetThreadExecutionState mění jen stav napájení tohoto vlákna, bez ukazatelů
        unsafe {
            use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
            SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED);
        }
        // Čeká, dokud odesílač nezahodí keep_awake(false) (nic se neposílá)
        let _ = receiver.recv();
        #[cfg(windows)]
        // SAFETY: jako výše – návrat k výchozímu stavu
        unsafe {
            use windows_sys::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS};
            SetThreadExecutionState(ES_CONTINUOUS);
        }
    });
    guard.sender = Some(sender);
}
