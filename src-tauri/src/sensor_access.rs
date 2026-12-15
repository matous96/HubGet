//! Kamera, mikrofon a poloha – které aplikace je naposledy použily (jako „Zpráva o soukromí
//! aplikací“ v iPhonu nebo „Panel ochrany soukromí“ v Androidu). Jen čtení, nic se neodesílá.
//!
//! Windows si u každé aplikace pamatuje, kdy naposledy začala a přestala danou schopnost
//! používat: HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\<schopnost>
//!  - podklíče s rodinou balíčku („MSTeams_8wekyb3d8bbwe“) – aplikace z Microsoft Storu,
//!  - NonPackaged\<cesta k exe, „\“ nahrazená „#“> – ostatní programy,
//!
//! hodnoty LastUsedTimeStart a LastUsedTimeStop (FILETIME; Stop = 0 → používá právě teď).
//! Hodnota Value přímo v klíči schopnosti „Deny“ = přístup je vypnutý pro všechny aplikace.

use serde::Serialize;
use std::path::{Path, PathBuf};

use crate::process::background;
use crate::usage::AppRef;
use crate::{arp, running};

/// Schopnosti v odpovědi (frontend) a jejich klíče v ConsentStore.
const CAPABILITIES: [(&str, &str); 3] = [("camera", "webcam"), ("microphone", "microphone"), ("location", "location")];

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SensorUse {
    /// camera / microphone / location
    capability: &'static str,
    /// Název k zobrazení: popis z EXE, název balíčku nebo soubor.
    name: String,
    /// Cesta k EXE nebo rodina balíčku (podle ní Windows záznam vede).
    target: String,
    packaged: bool,
    /// Součást Windows (Průzkumník, Nastavení…) – frontend ji schová pod „Zobrazit i Windows“.
    system: bool,
    /// Začátek posledního použití (ms od 1970).
    last_start: i64,
    /// Konec posledního použití; None = používá právě teď.
    last_stop: Option<i64>,
    /// Index do `apps` z dotazu – nainstalovaná aplikace, které EXE patří.
    app_index: Option<usize>,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SensorReport {
    uses: Vec<SensorUse>,
    /// Schopnosti vypnuté pro všechny aplikace (Nastavení Windows → Ochrana osobních údajů).
    denied: Vec<&'static str>,
}

/// FILETIME (100 ns od 1601) → ms od 1970; 0 a nesmysly = None.
fn filetime_ms(value: u64) -> Option<i64> {
    const EPOCH_DIFF_MS: i64 = 11_644_473_600_000;
    let ms = i64::try_from(value / 10_000).ok()? - EPOCH_DIFF_MS;
    (ms > 0).then_some(ms)
}

/// Konec použití: bez času konce používá aplikace schopnost právě teď – jen když začala až po
/// spuštění Windows. Starší záznam bez konce = aplikaci ukončil pád nebo výpadek proudu; jako
/// konec pak poslouží začátek, jinak by svítila „právě teď“ až do dalšího použití.
fn effective_stop(start: i64, stop: Option<i64>, boot: i64) -> Option<i64> {
    match stop {
        None if start < boot => Some(start),
        other => other,
    }
}

/// Čas spuštění Windows (ms od 1970).
fn boot_time_ms() -> i64 {
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    #[cfg(windows)]
    // SAFETY: GetTickCount64 nemá parametry ani vedlejší účinky
    let uptime = unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() } as i64;
    #[cfg(not(windows))]
    let uptime = 0;
    now - uptime
}

/// Název podklíče v NonPackaged → cesta k EXE („C:#Program Files#…#app.exe“).
fn key_to_path(key: &str) -> String {
    key.replace('#', "\\")
}

/// Rodina balíčku → čitelný název: bez kódu vydavatele a předpony („5319275A.WhatsAppDesktop_cv1g…“ → „WhatsAppDesktop“).
fn package_name(family: &str) -> String {
    let name = family.split('_').next().unwrap_or(family);
    name.rsplit('.').next().filter(|n| !n.is_empty()).unwrap_or(name).to_string()
}

/// Součást Windows: EXE ve složce Windows nebo systémový balíček.
fn is_system(target: &str, packaged: bool) -> bool {
    let lower = target.to_lowercase();
    if packaged {
        return ["microsoft.windows", "microsoftwindows.", "windows.", "microsoft.startexperiencesapp", "microsoft.xboxgamingoverlay"]
            .iter()
            .any(|prefix| lower.starts_with(prefix));
    }
    let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()).to_lowercase();
    lower.starts_with(&format!("{}\\", windows.trim_end_matches('\\')))
}

/// Které aplikaci EXE patří: nejdelší (nejkonkrétnější) složka instalace, ve které leží.
fn owner(exe: &str, dirs: &[(usize, String)]) -> Option<usize> {
    let exe = exe.to_lowercase();
    dirs.iter().filter(|(_, dir)| exe.starts_with(dir.as_str())).max_by_key(|(_, dir)| dir.len()).map(|(index, _)| *index)
}

/// Složky instalace aplikací (malými písmeny se „\“ na konci) s indexem aplikace.
fn app_dirs(apps: &[AppRef]) -> Vec<(usize, String)> {
    let registry = arp::Registry::load();
    let mut dirs = Vec::new();
    for (index, app) in apps.iter().enumerate() {
        for entry in registry.matching(&app.package_id, &app.name, "") {
            for dir in running::install_dirs(entry) {
                dirs.push((index, format!("{}\\", dir.to_string_lossy().trim_end_matches('\\').to_lowercase())));
            }
        }
    }
    dirs
}

/// Název programu: popis z EXE („Microsoft Edge“), jinak název souboru.
fn exe_name(path: &Path) -> String {
    crate::version_info::fields(path, &["FileDescription", "ProductName"])
        .into_iter()
        .flatten()
        .map(|text| text.trim().to_string())
        .find(|text| !text.is_empty())
        .unwrap_or_else(|| path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default())
}

fn read_report(apps: &[AppRef]) -> SensorReport {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let store = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let dirs = app_dirs(apps);
    let mut report = SensorReport::default();
    let boot = boot_time_ms();

    // Časy jednoho záznamu (podklíče)
    let times = |key: &RegKey| -> Option<(i64, Option<i64>)> {
        let start = filetime_ms(key.get_value::<u64, _>("LastUsedTimeStart").ok()?)?;
        let stop = key.get_value::<u64, _>("LastUsedTimeStop").ok().and_then(filetime_ms);
        Some((start, effective_stop(start, stop, boot)))
    };

    for (capability, consent) in CAPABILITIES {
        let path = format!(r"{store}\{consent}");
        let denied = |root: &RegKey| root.open_subkey_with_flags(&path, KEY_READ).ok().and_then(|k| k.get_value::<String, _>("Value").ok()).is_some_and(|v| v == "Deny");
        if denied(&hkcu) || denied(&hklm) {
            report.denied.push(capability);
        }
        let Ok(root) = hkcu.open_subkey_with_flags(&path, KEY_READ) else { continue };
        for family in root.enum_keys().flatten() {
            if family == "NonPackaged" {
                let Ok(desktop) = root.open_subkey_with_flags(&family, KEY_READ) else { continue };
                for name in desktop.enum_keys().flatten() {
                    let Some((last_start, last_stop)) = desktop.open_subkey_with_flags(&name, KEY_READ).ok().as_ref().and_then(times) else { continue };
                    let target = key_to_path(&name);
                    let exe = PathBuf::from(&target);
                    report.uses.push(SensorUse {
                        capability,
                        name: exe_name(&exe),
                        system: is_system(&target, false),
                        app_index: owner(&target, &dirs),
                        target,
                        packaged: false,
                        last_start,
                        last_stop,
                    });
                }
                continue;
            }
            let Some((last_start, last_stop)) = root.open_subkey_with_flags(&family, KEY_READ).ok().as_ref().and_then(times) else { continue };
            report.uses.push(SensorUse {
                capability,
                name: package_name(&family),
                system: is_system(&family, true),
                app_index: None,
                target: family,
                packaged: true,
                last_start,
                last_stop,
            });
        }
    }
    // Nejčerstvější nahoře; právě používané úplně nahoře
    report.uses.sort_by_key(|u| (u.last_stop.is_some(), std::cmp::Reverse(u.last_stop.unwrap_or(u.last_start).max(u.last_start))));
    report
}

/// Které aplikace naposledy použily kameru, mikrofon a polohu. `apps` = nainstalované aplikace
/// (EXE se k nim přiřadí podle složky instalace).
#[tauri::command]
pub async fn sensor_access(apps: Vec<AppRef>) -> Result<SensorReport, String> {
    background(move || Ok(read_report(&apps))).await
}

/// Otevře stránku Nastavení Windows se svolením pro schopnost (jen pevné adresy).
#[tauri::command]
pub async fn open_sensor_settings(capability: String) -> Result<(), String> {
    let uri = match capability.as_str() {
        "camera" => "ms-settings:privacy-webcam",
        "microphone" => "ms-settings:privacy-microphone",
        "location" => "ms-settings:privacy-location",
        _ => return Err("Neznámé oprávnění".into()),
    };
    crate::apps::open_uri(uri)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn casy_a_nazvy() {
        assert_eq!(filetime_ms((1_765_980_000_000 + 11_644_473_600_000) * 10_000), Some(1_765_980_000_000));
        assert_eq!(filetime_ms(0), None);
        assert_eq!(key_to_path(r"C:#Program Files#Mozilla Firefox#firefox.exe"), r"C:\Program Files\Mozilla Firefox\firefox.exe");
        assert_eq!(package_name("5319275A.WhatsAppDesktop_cv1g1gvanyjgm"), "WhatsAppDesktop");
        assert_eq!(package_name("MSTeams_8wekyb3d8bbwe"), "MSTeams");
        assert!(is_system("windows.immersivecontrolpanel_cw5n1h2txyewy", true));
        assert!(!is_system("MSTeams_8wekyb3d8bbwe", true));
        assert!(!is_system(r"C:\Program Files\Zoom\bin\Zoom.exe", false));
    }

    #[test]
    fn prave_ted_jen_od_spusteni() {
        // Bez konce po spuštění Windows = používá právě teď; před spuštěním = skončilo pádem
        assert_eq!(effective_stop(2_000, None, 1_000), None);
        assert_eq!(effective_stop(500, None, 1_000), Some(500));
        assert_eq!(effective_stop(500, Some(700), 1_000), Some(700));
        assert!(boot_time_ms() <= std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64);
    }

    #[test]
    fn exe_patri_aplikaci() {
        let dirs = vec![(0, r"c:\program files\nvidia corporation\".to_string()), (1, r"c:\program files\nvidia corporation\nvidia broadcast\".to_string()), (2, r"c:\program files\zoom\".to_string())];
        // Nejkonkrétnější složka vyhraje
        assert_eq!(owner(r"C:\Program Files\NVIDIA Corporation\NVIDIA Broadcast\NVIDIA Broadcast.exe", &dirs), Some(1));
        assert_eq!(owner(r"C:\Program Files\Zoom\bin\Zoom.exe", &dirs), Some(2));
        // Jen podobný začátek názvu složky nestačí
        assert_eq!(owner(r"C:\Program Files\Zoomer\z.exe", &dirs), None);
        assert_eq!(owner(r"C:\Program Files\Zoom\bin\Zoom.exe", &[]), None);
    }
}
