//! Aktualizace Windows (Přehled počítače → Aktualizace Windows): co Windows Update nabízí
//! (kumulativní, zabezpečení, .NET, Defender – bez ovladačů, ty má drivers.rs) a instalace
//! vybraných jedním kliknutím. Hledání běží bez práv správce (COM Microsoft.Update.Session);
//! instalace potřebuje správce – povýšit jde jen skript přesně podle `install_script` s ověřenými
//! id aktualizací (`is_install_command`). Restart HubGet nespouští, jen ho ohlásí.

use serde::{Deserialize, Serialize};
use std::time::Duration;

use crate::powershell::ADMIN_PRELUDE;
use crate::process::{background, CancelToken};

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowsUpdate {
    /// UpdateID z Windows Update (GUID) – podle něj se instaluje.
    id: String,
    title: String,
    /// Čísla článků KB („5048685“).
    #[serde(default)]
    kb: String,
    /// Velikost ke stažení (bajty).
    #[serde(default)]
    size: u64,
    /// Závažnost podle Microsoftu: Critical, Important, Moderate, Low nebo prázdné.
    #[serde(default)]
    severity: String,
    /// Po instalaci bude potřeba restart (RebootBehavior ≠ 0).
    #[serde(default)]
    reboot: bool,
}

const SEARCH_SCRIPT: &str = "$ErrorActionPreference = 'Stop'; \
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false; \
    $session = New-Object -ComObject Microsoft.Update.Session; \
    $result = $session.CreateUpdateSearcher().Search(\"IsInstalled=0 and Type='Software' and IsHidden=0\"); \
    $items = @(foreach ($u in $result.Updates) { [pscustomobject]@{ \
      id = [string]$u.Identity.UpdateID; title = [string]$u.Title; kb = (@($u.KBArticleIDs) -join ', '); \
      size = [int64]$u.MaxDownloadSize; severity = [string]$u.MsrcSeverity; \
      reboot = ([int]$u.InstallationBehavior.RebootBehavior -ne 0) } }); \
    ConvertTo-Json -InputObject $items -Compress";

/// Aktualizace Windows, které čekají na instalaci. Hledání se ptá serverů Windows Update – trvá až minuty.
#[tauri::command]
pub async fn windows_updates() -> Result<Vec<WindowsUpdate>, String> {
    background(|| {
        let mut command = crate::process::hidden_command(&crate::powershell::powershell_exe().to_string_lossy());
        command.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SEARCH_SCRIPT]);
        let output = crate::process::run(command, Duration::from_secs(300))?;
        if output.code != 0 {
            return Err("Windows Update se nepodařilo prohledat (služba vypnutá nebo bez připojení)".into());
        }
        let json = output.stdout.lines().map(str::trim).find(|l| l.starts_with('[')).unwrap_or("[]");
        let mut updates: Vec<WindowsUpdate> = serde_json::from_str(json).map_err(|e| e.to_string())?;
        updates.retain(|u| is_guid(&u.id));
        Ok(updates)
    })
    .await
}

/// GUID aktualizace („8a1f…-…“) – nic jiného se do skriptu nedostane.
fn is_guid(id: &str) -> bool {
    let parts: Vec<&str> = id.split('-').collect();
    parts.len() == 5 && parts.iter().zip([8, 4, 4, 4, 12]).all(|(p, len)| p.len() == len && p.chars().all(|c| c.is_ascii_hexdigit()))
}

/// Skript instalace vybraných aktualizací (podmínky licencí přijme, stáhne, nainstaluje). Výsledek
/// na řádku „RESULT kód REBOOT true|false“ (kód 2 = hotovo, 3 = hotovo s chybami, 4 = selhalo).
fn install_script(ids: &[String]) -> String {
    let list = ids.iter().map(|id| format!("'{id}'")).collect::<Vec<_>>().join(",");
    format!(
        "{ADMIN_PRELUDE}$ErrorActionPreference = 'Stop'; $ids = @({list}); \
         $session = New-Object -ComObject Microsoft.Update.Session; \
         $result = $session.CreateUpdateSearcher().Search(\"IsInstalled=0 and IsHidden=0\"); \
         $chosen = New-Object -ComObject Microsoft.Update.UpdateColl; \
         foreach ($u in $result.Updates) {{ if ($ids -contains [string]$u.Identity.UpdateID) {{ if (-not $u.EulaAccepted) {{ $u.AcceptEula() }}; [void]$chosen.Add($u) }} }}; \
         if ($chosen.Count -eq 0) {{ Write-Output 'RESULT 0 REBOOT False'; exit 0 }}; \
         $downloader = $session.CreateUpdateDownloader(); $downloader.Updates = $chosen; [void]$downloader.Download(); \
         $installer = $session.CreateUpdateInstaller(); $installer.Updates = $chosen; $done = $installer.Install(); \
         Write-Output ('RESULT ' + [int]$done.ResultCode + ' REBOOT ' + $done.RebootRequired)"
    )
}

fn powershell() -> std::path::PathBuf {
    crate::process::system_tool(r"WindowsPowerShell\v1.0\powershell.exe")
}

fn install_command(ids: &[String]) -> (String, Vec<String>) {
    let args = ["-NoProfile", "-NonInteractive", "-Command"].iter().map(|s| s.to_string()).chain([install_script(ids)]).collect();
    (powershell().to_string_lossy().into_owned(), args)
}

/// Smí se příkaz spustit jako správce? Jen PowerShell ze System32 se skriptem přesně podle
/// `install_script` pro platná id aktualizací (vyčtená ze skriptu a skript sestavený znovu).
pub(crate) fn is_install_command(program: &str, args: &[String]) -> bool {
    if !program.eq_ignore_ascii_case(&powershell().to_string_lossy()) {
        return false;
    }
    let [no_profile, non_interactive, command, script] = args else { return false };
    if no_profile != "-NoProfile" || non_interactive != "-NonInteractive" || command != "-Command" {
        return false;
    }
    let Some(list) = script.strip_prefix(ADMIN_PRELUDE).and_then(|rest| rest.strip_prefix("$ErrorActionPreference = 'Stop'; $ids = @(")).and_then(|rest| rest.split_once(");")).map(|(list, _)| list) else {
        return false;
    };
    let ids: Vec<String> = list.split(',').map(|id| id.trim_matches('\'').to_string()).collect();
    !ids.is_empty() && ids.len() <= 100 && ids.iter().all(|id| is_guid(id)) && *script == install_script(&ids)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    /// 2 = hotovo, 3 = hotovo s chybami, 4 = selhalo, 5 = přerušeno, 0 = nic k instalaci.
    code: i32,
    reboot: bool,
}

/// Výsledek z výstupu skriptu („RESULT 2 REBOOT True“).
fn parse_result(output: &str) -> Option<InstallResult> {
    let line = output.lines().find_map(|l| l.trim().strip_prefix("RESULT "))?;
    let mut parts = line.split_whitespace();
    let code = parts.next()?.parse().ok()?;
    let reboot = parts.nth(1).is_some_and(|r| r.eq_ignore_ascii_case("true"));
    Some(InstallResult { code, reboot })
}

/// Nainstaluje vybrané aktualizace Windows (dialog UAC). Odmítnutý UAC = chyba „cancelled“.
#[tauri::command]
pub async fn install_windows_updates(ids: Vec<String>) -> Result<InstallResult, String> {
    if ids.is_empty() || ids.len() > 100 || !ids.iter().all(|id| is_guid(id)) {
        return Err("Neplatný výběr aktualizací".into());
    }
    background(move || {
        let (program, args) = install_command(&ids);
        let mut output = String::new();
        let on_output = |event: crate::process::Output| {
            if let crate::process::Output::Line(line) = event {
                output.push_str(line);
                output.push('\n');
            }
        };
        let cancel = CancelToken::default();
        let exit = if crate::security::policy().cache_elevation {
            crate::elevation::run_elevated_cached(&program, &args, None, &cancel, on_output)
        } else {
            crate::elevation::run_elevated(&program, &args, None, &cancel, on_output)
        }?;
        if exit.cancelled {
            return Err("cancelled".into());
        }
        parse_result(&output).ok_or_else(|| format!("Windows Update skončil s kódem {}", exit.code))
    })
    .await
}

/// Otevře Windows Update v Nastavení.
#[tauri::command]
pub async fn open_windows_update() -> Result<(), String> {
    crate::apps::open_uri("ms-settings:windowsupdate")
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "8a3d2f2c-1b2a-4c5d-9e8f-0123456789ab";

    #[test]
    fn id_aktualizace() {
        assert!(is_guid(ID));
        assert!(!is_guid("8a3d2f2c-1b2a-4c5d-9e8f-0123456789a") && !is_guid("'; Remove-Item C:\\ #") && !is_guid(""));
    }

    #[test]
    fn povyseni_jen_pro_skript_instalace() {
        let program = powershell().to_string_lossy().into_owned();
        let ids = vec![ID.to_string(), "00000000-0000-0000-0000-000000000001".to_string()];
        let (_, args) = install_command(&ids);
        assert!(is_install_command(&program, &args));
        assert!(args[3].starts_with("$env:PSModulePath = $PSHOME + "));
        // Bez omezení složek modulů ne
        let bare = args[3].strip_prefix(ADMIN_PRELUDE).unwrap().to_string();
        assert!(!is_install_command(&program, &[args[0].clone(), args[1].clone(), args[2].clone(), bare]));
        let mut tampered = args.clone();
        tampered[3] = tampered[3].replace("[void]$downloader.Download()", "Remove-Item C:\\ -Recurse");
        assert!(!is_install_command(&program, &tampered));
        // Podstrčené „id“ se do skriptu nedostane
        let (_, evil) = install_command(&["x'); Remove-Item C:\\ #".to_string()]);
        assert!(!is_install_command(&program, &evil));
        assert!(!is_install_command(r"C:\Windows\System32\cmd.exe", &args));
    }

    #[test]
    fn vysledek_instalace() {
        let result = parse_result("neco\nRESULT 2 REBOOT True\n").unwrap();
        assert_eq!(result.code, 2);
        assert!(result.reboot);
        assert!(!parse_result("RESULT 3 REBOOT False").unwrap().reboot);
        assert!(parse_result("nic").is_none());
    }
}
