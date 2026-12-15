//! Ukládání souborů přes systémový dialog „Uložit jako“ (export seznamu
//! aplikací, sady balíčků, skriptu, protokolů).
//!
//! Zapisuje se jen do souboru, který uživatel v dialogu sám vybral –
//! frontend tak nedostane obecný přístup k disku. Průzkumník ukáže jen soubor či složku
//! na místním disku – otevření síťové cesty by jejímu serveru poslalo přihlášení uživatele.

use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

/// Uloží text do souboru vybraného v dialogu. Vrátí cestu, nebo None,
/// když uživatel dialog zavřel.
#[tauri::command]
pub async fn save_text_file<R: Runtime>(
    app: AppHandle<R>,
    file_name: String,
    content: String,
    filter_name: String,
    extensions: Vec<String>,
) -> Result<Option<String>, String> {
    // Dialog čeká na uživatele – ve vlákně pro blokující práci, ne ve vlákně asynchronního běhu
    crate::process::background(move || {
        let extensions: Vec<&str> = extensions.iter().map(String::as_str).collect();
        let mut dialog = app.dialog().file().set_file_name(&file_name);
        if !extensions.is_empty() {
            dialog = dialog.add_filter(&filter_name, &extensions);
        }
        // Dialog patří k oknu HubGetu (modální, nad oknem)
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(path) = dialog.blocking_save_file() else { return Ok(None) };
        let path = path.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&path, content).map_err(|e| e.to_string())?;
        Ok(Some(path.to_string_lossy().into_owned()))
    })
    .await
}

/// Otevře Průzkumníka s vybraným souborem či složkou.
#[tauri::command]
pub async fn reveal_path(path: String) -> Result<(), String> {
    crate::process::background(move || {
        let path = local_item(&path)?;
        tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
    })
    .await
}

/// Existující soubor či složka na místním disku: „X:\…“ bez „..“ – ne síťová cesta, cesta zařízení,
/// připojená síťová jednotka ani odkaz, který na ně vede.
fn local_item(path: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(path.trim());
    if !stays_local(&path, 0)? {
        return Err(r"Otevřít jde jen soubor nebo složku na místním disku (C:\…)".into());
    }
    Ok(path)
}

/// Vede cesta jen po místních discích? Prochází ji od kořene, aby se odkaz na síť poznal dřív, než na
/// něj Windows sáhnou. Err = soubor či složka neexistuje.
fn stays_local(path: &Path, links: u32) -> Result<bool, String> {
    if links > 8 || !drive_path(path) || !crate::security::local_drive(path) {
        return Ok(false);
    }
    let mut parts: Vec<&Path> = path.ancestors().collect();
    parts.reverse();
    for part in parts {
        let meta = std::fs::symlink_metadata(part).map_err(|_| "Soubor ani složka neexistuje")?;
        if meta.file_type().is_symlink() {
            let target = std::fs::read_link(part).map_err(|e| e.to_string())?;
            if !stays_local(&target, links + 1)? {
                return Ok(false);
            }
        }
    }
    Ok(true)
}

/// Tvar „X:\…“ – bez „..“, datových proudů a znaků, které v názvu být nesmí.
fn drive_path(path: &Path) -> bool {
    let text = path.to_string_lossy();
    let Some((drive, rest)) = text.split_once(r":\") else { return false };
    drive.len() == 1
        && drive.chars().all(|c| c.is_ascii_alphabetic())
        && !rest.chars().any(|c| c.is_control() || r#"<>:"/|?*"#.contains(c))
        && path.components().all(|c| matches!(c, Component::Prefix(_) | Component::RootDir | Component::Normal(_)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn jen_mistni_soubory() {
        let root = std::env::temp_dir().join(format!("hubget-reveal-100%-{}", std::process::id()));
        std::fs::create_dir_all(root.join("sada")).unwrap();
        let file = root.join("sada").join("install.cmd");
        std::fs::write(&file, b"").unwrap();
        assert_eq!(local_item(&file.to_string_lossy()), Ok(file.clone()));
        assert_eq!(local_item(&root.to_string_lossy()), Ok(root.clone()));
        assert_eq!(local_item(&root.join("neni.txt").to_string_lossy()), Err("Soubor ani složka neexistuje".into()));

        let inside = file.to_string_lossy().into_owned();
        for bad in [
            r"\\server\share\install.cmd".to_string(),
            r"\\127.0.0.1\c$\Windows".into(),
            r"//server/share/x".into(),
            r"\\?\C:\Windows".into(),
            r"\\.\C:\Windows".into(),
            r"\\?\UNC\server\share".into(),
            r"Windows\System32".into(),
            r"\Windows".into(),
            "C:Windows".into(),
            "C:/Windows".into(),
            format!(r"{}\..\sada", root.join("sada").display()),
            format!("{inside}:proud"),
            format!("{inside}\n"),
            "file:///C:/Windows".into(),
            "shell:startup".into(),
            String::new(),
        ] {
            // Mezery a nový řádek na okrajích se oříznou – pak je to platná cesta
            assert_eq!(local_item(&bad).is_ok(), bad.trim() == inside, "{bad:?}");
        }

        // Odkaz na místní složku ano, odkaz vedoucí na síť se pozná podle cíle
        let link = root.join("odkaz");
        let mut mklink = crate::process::hidden_command(&crate::process::system_tool("cmd.exe").to_string_lossy());
        mklink.args(["/D", "/C", "mklink", "/J"]).arg(&link).arg(root.join("sada"));
        assert!(mklink.status().unwrap().success());
        assert!(local_item(&link.join("install.cmd").to_string_lossy()).is_ok());
        assert_eq!(stays_local(Path::new(r"\\server\share\x"), 1), Ok(false));
        let _ = std::fs::remove_dir(&link);
        let _ = std::fs::remove_dir_all(&root);
    }
}
