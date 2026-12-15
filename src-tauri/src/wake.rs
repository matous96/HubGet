//! Aktualizace ze spánku (Nastavení → Aktualizace balíčků): úloha Plánovače úloh Windows každý
//! den ve zvolený čas probudí počítač („Probudit počítač ke spuštění této úlohy“) a spustí
//! `HubGet --cli wake` – stejnou cestou jako příkaz `hubget` (cli.rs): běžící HubGet aktualizace
//! nainstaluje podle pravidel automatických aktualizací a počítač zase uspí. Úloha běží pod
//! přihlášeným uživatelem bez práv správce a na baterii počítač nebudí. Probuzení funguje, jen když
//! Windows povolují časovače probuzení (Možnosti napájení) – `wake_timers` to zjistí.

use serde::Serialize;

/// Přípona názvů úloh se jménem uživatele (úlohy jsou pro celý počítač – dva účty by si je jinak
/// přepisovaly): „ Jan“, jen písmena, číslice, „_“ a „-“, nejvýš 40 znaků; neznámé jméno = „“.
pub(crate) fn user_suffix() -> String {
    let user: String = std::env::var("USERNAME").unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(40).collect();
    if user.is_empty() {
        String::new()
    } else {
        format!(" {user}")
    }
}

/// Název úlohy v Plánovači úloh – v kořeni (složka by po smazání úlohy zůstala prázdná).
fn task_name() -> String {
    format!("HubGet WakeForUpdates{}", user_suffix())
}

/// Čas „HH:MM“ (00:00–23:59).
fn valid_time(time: &str) -> bool {
    let Some((h, m)) = time.split_once(':') else { return false };
    h.len() == 2 && m.len() == 2 && h.parse::<u8>().is_ok_and(|h| h < 24) && m.parse::<u8>().is_ok_and(|m| m < 60)
}

fn xml_escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Definice úlohy: denně v `time`, probudit počítač, ne na baterii, bez časového limitu
/// (spuštěný HubGet běží dál – úloha jen předá příkaz).
fn task_xml(exe: &str, time: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>HubGet: probudí počítač k aktualizacím aplikací a zase ho uspí / wakes the PC to update apps</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T{time}:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay>
        <DaysInterval>1</DaysInterval>
      </ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>true</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe}</Command>
      <Arguments>{flag} wake</Arguments>
    </Exec>
  </Actions>
</Task>
"#,
        exe = xml_escape(exe),
        time = time,
        flag = crate::cli::CLI_FLAG,
    )
}

fn schtasks(args: &[&str]) -> Result<crate::process::Captured, String> {
    let mut command = crate::process::hidden_command(&crate::process::system_tool("schtasks.exe").to_string_lossy());
    command.args(args);
    crate::process::run(command, std::time::Duration::from_secs(30))
}

/// Zapne (vytvoří / přepíše úlohu s aktuální cestou k HubGetu) nebo vypne (smaže) probouzení.
#[tauri::command]
pub async fn set_wake_task(enabled: bool, time: String) -> Result<(), String> {
    if enabled && !valid_time(&time) {
        return Err(format!("Neplatný čas {time}"));
    }
    crate::process::background(move || {
        let name = task_name();
        if !enabled {
            // Úloha nemusí existovat – nevadí; jen když po smazání pořád je, je to chyba
            let _ = schtasks(&["/Delete", "/TN", &name, "/F"]);
            if schtasks(&["/Query", "/TN", &name]).is_ok_and(|q| q.code == 0) {
                return Err("Úlohu v Plánovači úloh se nepodařilo smazat".into());
            }
            return Ok(());
        }
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        let xml = task_xml(&exe.to_string_lossy(), &time);
        // schtasks /XML čte UTF-16 s BOM
        let mut bytes = vec![0xFF, 0xFE];
        bytes.extend(xml.encode_utf16().flat_map(u16::to_le_bytes));
        // Vlastní soubor pro každé volání (rychlé změny času se nepřepíšou navzájem)
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
        let file = std::env::temp_dir().join("HubGet").join(format!("wake-task-{stamp}.xml"));
        std::fs::create_dir_all(file.parent().unwrap_or(std::path::Path::new("."))).map_err(|e| e.to_string())?;
        std::fs::write(&file, bytes).map_err(|e| e.to_string())?;
        let result = schtasks(&["/Create", "/TN", &name, "/XML", &file.to_string_lossy(), "/F"]);
        let _ = std::fs::remove_file(&file);
        let output = result?;
        if output.code != 0 {
            return Err(format!("schtasks {}: {}", output.code, output.stdout.trim()));
        }
        Ok(())
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WakeTimers {
    /// Časovače probuzení v zásuvce: 0 = zakázané, 1 = povolené, 2 = jen důležité (úloha HubGetu
    /// počítač nevzbudí); None = nezjištěno.
    ac: Option<u32>,
}

/// Povolují Windows probouzení časovači (aktivní schéma napájení, Spánek → Povolit časovače probuzení)?
#[tauri::command]
pub fn wake_timers() -> WakeTimers {
    WakeTimers { ac: read_wake_timers() }
}

#[cfg(windows)]
fn read_wake_timers() -> Option<u32> {
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{LocalFree, ERROR_SUCCESS};
    use windows_sys::Win32::System::Power::{PowerGetActiveScheme, PowerReadACValueIndex};
    const SLEEP_SUBGROUP: GUID = GUID::from_u128(0x238c9fa8_0aad_41ed_83f4_97be242c8f20);
    const ALLOW_WAKE_TIMERS: GUID = GUID::from_u128(0xbd3b718a_0680_4d9d_8ab2_e1d2b4ac806d);
    let mut scheme: *mut GUID = std::ptr::null_mut();
    // SAFETY: PowerGetActiveScheme zapíše ukazatel na GUID, který se uvolní LocalFree; hodnota
    // se čte do vlastní proměnné
    unsafe {
        if PowerGetActiveScheme(std::ptr::null_mut(), &mut scheme) != ERROR_SUCCESS || scheme.is_null() {
            return None;
        }
        let mut value = 0u32;
        let read = PowerReadACValueIndex(std::ptr::null_mut(), scheme, &SLEEP_SUBGROUP, &ALLOW_WAKE_TIMERS, &mut value);
        LocalFree(scheme as _);
        (read == ERROR_SUCCESS).then_some(value)
    }
}

#[cfg(not(windows))]
fn read_wake_timers() -> Option<u32> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cas_probuzeni() {
        assert!(valid_time("03:00") && valid_time("23:59") && valid_time("00:00"));
        assert!(!valid_time("24:00") && !valid_time("3:00") && !valid_time("03:60") && !valid_time("03-00") && !valid_time("ab:cd"));
    }

    #[test]
    fn definice_ulohy() {
        let xml = task_xml(r"C:\Program Files\HubGet & co\HubGet.exe", "03:30");
        assert!(xml.contains("<WakeToRun>true</WakeToRun>"));
        assert!(xml.contains("<StartBoundary>2026-01-01T03:30:00</StartBoundary>"));
        assert!(xml.contains(r"<Command>C:\Program Files\HubGet &amp; co\HubGet.exe</Command>"));
        assert!(xml.contains("<Arguments>--cli wake</Arguments>"));
        assert!(xml.contains("<DisallowStartIfOnBatteries>true</DisallowStartIfOnBatteries>"));
    }
}
