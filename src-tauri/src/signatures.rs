//! Kontrola digitálních podpisů nainstalovaných programů (Přehled počítače):
//! hlavní program aplikace (arp.rs `main_executable`) se ověří stejně jako při
//! spuštění staženého souboru – WinVerifyTrust, bez kontroly odvolání certifikátu
//! po síti (rychlé, offline). Nepodepsaný program nemusí být škodlivý (open source
//! projekty často podpis nemají), ale neplatný podpis znamená, že soubor po podpisu
//! někdo změnil, nebo certifikát není důvěryhodný.

use serde::{Deserialize, Serialize};
use std::path::Path;

use crate::arp;
use crate::process::background;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppRef {
    package_id: String,
    name: String,
}

#[derive(Serialize, Debug, PartialEq, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub enum SignatureStatus {
    Signed,
    Unsigned,
    /// Podpis je, ale neplatí (změněný soubor, nedůvěryhodný nebo odvolaný certifikát).
    Invalid,
    /// Program se nenašel (aplikace ze Storu, bez záznamu v registru).
    Unknown,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppSignature {
    status: SignatureStatus,
    /// Ověřený soubor.
    file: Option<String>,
}

#[cfg(windows)]
fn verify(path: &Path) -> SignatureStatus {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::{INVALID_HANDLE_VALUE, TRUST_E_NOSIGNATURE};
    use windows_sys::Win32::Security::WinTrust::{
        WinVerifyTrust, WINTRUST_ACTION_GENERIC_VERIFY_V2, WINTRUST_DATA, WINTRUST_DATA_0, WINTRUST_FILE_INFO, WTD_CACHE_ONLY_URL_RETRIEVAL,
        WTD_CHOICE_FILE, WTD_REVOKE_NONE, WTD_STATEACTION_CLOSE, WTD_STATEACTION_VERIFY, WTD_UI_NONE,
    };

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: std::mem::size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: wide.as_ptr(),
        hFile: std::ptr::null_mut(),
        pgKnownSubject: std::ptr::null_mut(),
    };
    // SAFETY: vynulovaná struktura; ukazatele (soubor, cesta) žijí do konce funkce
    let mut data: WINTRUST_DATA = unsafe { std::mem::zeroed() };
    data.cbStruct = std::mem::size_of::<WINTRUST_DATA>() as u32;
    data.dwUIChoice = WTD_UI_NONE;
    data.fdwRevocationChecks = WTD_REVOKE_NONE;
    data.dwUnionChoice = WTD_CHOICE_FILE;
    data.Anonymous = WINTRUST_DATA_0 { pFile: &mut file };
    data.dwStateAction = WTD_STATEACTION_VERIFY;
    data.dwProvFlags = WTD_CACHE_ONLY_URL_RETRIEVAL;
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    let window = INVALID_HANDLE_VALUE as _;
    // SAFETY: platné struktury podle dokumentace WinVerifyTrust; stav se po ověření uvolní
    let result = unsafe { WinVerifyTrust(window, &mut action, &mut data as *mut WINTRUST_DATA as *mut _) };
    data.dwStateAction = WTD_STATEACTION_CLOSE;
    unsafe { WinVerifyTrust(window, &mut action, &mut data as *mut WINTRUST_DATA as *mut _) };
    match result {
        0 => SignatureStatus::Signed,
        code if code == TRUST_E_NOSIGNATURE => SignatureStatus::Unsigned,
        _ => SignatureStatus::Invalid,
    }
}

#[cfg(not(windows))]
fn verify(_path: &Path) -> SignatureStatus {
    SignatureStatus::Unknown
}

/// Podpisy hlavních programů aplikací (pořadí jako `apps`).
#[tauri::command]
pub async fn check_signatures(apps: Vec<AppRef>) -> Result<Vec<AppSignature>, String> {
    background(move || {
        let registry = arp::Registry::load();
        Ok(apps
            .iter()
            .map(|app| {
                let file = registry.matching(&app.package_id, &app.name, "").into_iter().find_map(|entry| entry.main_executable());
                match file {
                    Some(file) => AppSignature { status: verify(&file), file: Some(file.to_string_lossy().to_string()) },
                    None => AppSignature { status: SignatureStatus::Unknown, file: None },
                }
            })
            .collect())
    })
    .await
}

// ── Podpis staženého instalátoru (před spuštěním) ───────────────────────

/// Podpis instalátoru: stav podle Get-AuthenticodeSignature („Valid“, „NotSigned“,
/// „HashMismatch“…) a kdo ho podepsal (jméno z certifikátu, prázdné = bez podpisu).
#[derive(Debug, Clone, PartialEq)]
pub struct InstallerSignature {
    pub status: String,
    pub signer: String,
}

impl InstallerSignature {
    /// Kdo instalátor podepsal – jen s platným podpisem. Jméno v certifikátu si může napsat kdokoli
    /// („Mozilla Corporation“ ve vlastním certifikátu), proto je nedůvěryhodný, prošlý či jinak
    /// neplatný podpis totéž co žádný („“).
    pub fn verified_signer(&self) -> &str {
        if self.status.eq_ignore_ascii_case("Valid") {
            &self.signer
        } else {
            ""
        }
    }
}

/// Podpis staženého instalátoru (Authenticode). None = nepodařilo se zjistit (u aplikace se známým
/// vydavatelem se operace zastaví). Dvě minuty – u instalátoru o několika GB se celý čte z disku.
pub fn installer_signature(path: &Path) -> Option<InstallerSignature> {
    let script = format!(
        "$s = Get-AuthenticodeSignature -LiteralPath {}; \
         [pscustomobject]@{{ status = [string]$s.Status; \
           signer = $(if ($s.SignerCertificate) {{ $s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) }} else {{ '' }}) }}",
        crate::powershell::ps_string(&path.to_string_lossy())
    );
    let value = crate::powershell::call(&script, std::time::Duration::from_secs(120)).ok()?;
    let item = value.as_array()?.first()?;
    Some(InstallerSignature {
        status: item.get("status")?.as_str()?.to_string(),
        signer: item.get("signer").and_then(|s| s.as_str()).unwrap_or_default().trim().to_string(),
    })
}

/// Má se instalátor zastavit? Vrátí klíč chyby a podrobnost:
///  - „signatureInvalid“ – podpis neodpovídá obsahu (soubor po podpisu někdo změnil),
///  - „signatureMissing“ – minulý instalátor aplikace podepsaný byl, tento ne (nebo neplatně),
///  - „signerChanged“ – podepsal ho někdo jiný než minule („Původní → Nový“).
///
/// `expected` = vydavatel z minulé instalace (frontend, store/signers.ts); bez něj se jen
/// zapamatuje nový (první instalace, dříve bez podpisu, „Důvěřovat novému vydavateli“).
pub fn signer_verdict(signature: &InstallerSignature, expected: Option<&str>) -> Option<(&'static str, String)> {
    if signature.status.eq_ignore_ascii_case("HashMismatch") {
        return Some(("signatureInvalid", signature.signer.clone()));
    }
    let expected = expected.map(str::trim).filter(|e| !e.is_empty())?;
    let signer = signature.verified_signer();
    if signer.is_empty() {
        return Some(("signatureMissing", expected.to_string()));
    }
    if !signer.eq_ignore_ascii_case(expected) {
        return Some(("signerChanged", format!("{expected} → {signer}")));
    }
    None
}

#[cfg(test)]
mod verdict_tests {
    use super::*;

    fn sig(status: &str, signer: &str) -> InstallerSignature {
        InstallerSignature { status: status.into(), signer: signer.into() }
    }

    #[test]
    fn verdicts() {
        // První instalace / bez minulého vydavatele: nic se nezastaví (jen změněný soubor)
        assert_eq!(signer_verdict(&sig("Valid", "Mozilla Corporation"), None), None);
        assert_eq!(signer_verdict(&sig("NotSigned", ""), None), None);
        assert_eq!(signer_verdict(&sig("HashMismatch", "Evil"), None).map(|v| v.0), Some("signatureInvalid"));
        // Stejný vydavatel (i jinak velkými písmeny)
        assert_eq!(signer_verdict(&sig("Valid", "MOZILLA CORPORATION"), Some("Mozilla Corporation")), None);
        // Jiný vydavatel, chybějící podpis
        assert_eq!(
            signer_verdict(&sig("Valid", "Someone Else Ltd"), Some("Mozilla Corporation")),
            Some(("signerChanged", "Mozilla Corporation → Someone Else Ltd".to_string()))
        );
        assert_eq!(signer_verdict(&sig("NotSigned", ""), Some("Mozilla Corporation")).map(|v| v.0), Some("signatureMissing"));
        // Stejné jméno, ale podpis neplatí (vlastní certifikát, nedůvěryhodný vydavatel) = bez podpisu
        for status in ["UnknownError", "NotTrusted", "NotSupportedFileFormat", "Incompatible", ""] {
            let own = sig(status, "Mozilla Corporation");
            assert_eq!(own.verified_signer(), "", "{status}");
            assert_eq!(signer_verdict(&own, Some("Mozilla Corporation")).map(|v| v.0), Some("signatureMissing"), "{status}");
            assert_eq!(signer_verdict(&own, None), None, "první instalace nic nezastaví, ale ani nezapamatuje");
        }
        assert_eq!(sig("valid", "Mozilla Corporation").verified_signer(), "Mozilla Corporation");
        assert_eq!(sig("HashMismatch", "Mozilla Corporation").verified_signer(), "");
        // Minule bez podpisu („“), teď podepsaný – v pořádku
        assert_eq!(signer_verdict(&sig("Valid", "Mozilla Corporation"), Some("")), None);
    }

    /// Skutečné zjištění vydavatele (sdílený PowerShell):
    /// cargo test signatures::verdict_tests::live -- --ignored --nocapture
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn live() {
        let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let signed = installer_signature(Path::new(&format!(r"{windows}\System32\notepad.exe"))).unwrap();
        println!("{signed:?}");
        assert_eq!(signed.status, "Valid");
        assert!(signed.signer.contains("Microsoft"));
        let plain = std::env::temp_dir().join(format!("hubget-unsigned-live-{}.exe", std::process::id()));
        std::fs::write(&plain, b"MZ not really a program").unwrap();
        let unsigned = installer_signature(&plain).unwrap();
        println!("{unsigned:?}");
        assert!(unsigned.signer.is_empty());
        let _ = std::fs::remove_file(&plain);
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn podpis_systemoveho_programu() {
        // explorer.exe je podepsaný katalogem Windows (bez vloženého podpisu) – ověří se jako
        // podepsaný, nebo bez vloženého podpisu; nikdy ne „neplatný“
        let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        let status = verify(Path::new(&format!(r"{windows}\explorer.exe")));
        assert_ne!(status, SignatureStatus::Invalid);
        // Soubor bez podpisu
        let plain = std::env::temp_dir().join(format!("hubget-unsigned-{}.exe", std::process::id()));
        std::fs::write(&plain, b"MZ not really a program").unwrap();
        assert_ne!(verify(&plain), SignatureStatus::Signed);
        let _ = std::fs::remove_file(&plain);
    }
}
