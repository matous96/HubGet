//! Přenos nastavení aplikací na nový počítač (Nastavení → Záloha a katalog): složky
//! nastavení vybraných aplikací v AppData (stejné hledání jako záloha před aktualizací,
//! settings_backup.rs – bez mezipamětí a logů) se uloží do jednoho souboru
//! `.hubget-settings` zašifrovaného heslem, které zvolí uživatel. V AppData bývají
//! přihlašovací tokeny i hesla, proto soubor bez hesla nejde přečíst:
//!
//! - klíč z hesla PBKDF2-HMAC-SHA256 ([`ITERATIONS`] opakování, náhodná sůl),
//! - šifrování AES-256-GCM (náhodný nonce; hlavička souboru je součástí ověření),
//! - obsah: manifest (aplikace a jejich složky vůči %APPDATA% / %LOCALAPPDATA%)
//!   a soubory, zkomprimované (deflate) před zašifrováním.
//!
//! Obnovení přesune současnou složku aplikace do Koše (jde vrátit) a nahradí ji tou ze
//! souboru. Soubor mohl připravit kdokoli, kdo k němu dal i heslo, proto:
//!
//! - zapisuje se jen do složky, kterou by HubGet pro tutéž aplikaci sám vybral k přenosu, a jen když
//!   skutečná cesta (bez odkazů a krátkých názvů 8.3) je tatáž,
//! - názvy, které by Windows zkrátily na jiné („update.cmd.“), ne,
//! - přenáší se nastavení, ne kód (`transferable`): programy, skripty, makra a soubory, podle kterých
//!   nástroj sám něco stáhne nebo spustí, vynechá export i import,
//! - před zápisem uživatel v systémovém dialogu potvrdí seznam aplikací a složek, které se nahradí –
//!   i obyčejné nastavení může aplikaci přimět něco spustit a to z názvu souboru poznat nejde.
//!
//! Soubor vybírá uživatel v systémovém dialogu; heslo se nikam neukládá.

use ring::aead::{self, Aad, LessSafeKey, Nonce, UnboundKey};
use ring::pbkdf2;
use ring::rand::{SecureRandom, SystemRandom};
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;

use crate::cli::Texts;
use crate::leftovers;
use crate::process::background;
use crate::settings_backup;

const MAGIC: &[u8; 8] = b"HUBGETS1";
const ITERATIONS: u32 = 600_000;
/// Celý přenos najednou (šifruje se v paměti).
const TOTAL_LIMIT: u64 = 256 * 1024 * 1024;
const BASES: [&str; 2] = ["APPDATA", "LOCALAPPDATA"];

#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TransferApp {
    app_id: String,
    name: String,
    package_id: String,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ScannedApp {
    app_id: String,
    bytes: u64,
    /// Nastavení je větší než limit zálohy jedné aplikace.
    too_large: bool,
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Folder {
    /// APPDATA / LOCALAPPDATA
    base: String,
    /// Cesta vůči základní složce, oddělená „/“ (VideoLAN/vlc).
    relative: String,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct ManifestApp {
    app_id: String,
    name: String,
    /// Id balíčku – podle něj a názvu se ověřují složky (soubory ze starší verze HubGetu ho nemají).
    #[serde(default)]
    package_id: String,
    folders: Vec<Folder>,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    version: u32,
    created: String,
    apps: Vec<ManifestApp>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    path: String,
    apps: usize,
    bytes: u64,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    /// Názvy aplikací, jejichž nastavení se obnovilo.
    restored: Vec<String>,
    /// Názvy aplikací, u kterých to nešlo – jejich současné nastavení zůstalo (třeba běží).
    failed: Vec<String>,
}

fn base_dir(base: &str) -> Option<PathBuf> {
    BASES.contains(&base).then(|| std::env::var_os(base).map(PathBuf::from)).flatten()
}

/// Složka vůči %APPDATA% / %LOCALAPPDATA%.
fn folder_spec(dir: &Path) -> Option<Folder> {
    BASES.iter().find_map(|base| {
        let root = base_dir(base)?;
        let relative = dir.strip_prefix(&root).ok()?;
        let parts: Vec<String> = relative.components().map(|c| c.as_os_str().to_string_lossy().into_owned()).collect();
        (!parts.is_empty()).then(|| Folder { base: (*base).into(), relative: parts.join("/") })
    })
}

/// Název souboru či složky, který Windows vezmou doslova: žádné „.“, „..“, tečka či mezera na konci
/// (Windows je zahodí – „update.cmd.“ by byl „update.cmd“), zakázané a řídicí znaky, datové proudy
/// („:“), názvy zařízení (CON, NUL, COM1 – i s příponou) ani krátké názvy 8.3 („MICROS~1“ je složka
/// Microsoft).
fn safe_component(name: &str) -> bool {
    let stem = name.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let numbered = |prefix: &str| stem.strip_prefix(prefix).is_some_and(|n| matches!(n, "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"));
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c))
        && !name.as_bytes().windows(2).any(|pair| pair[0] == b'~' && pair[1].is_ascii_digit())
        && !matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        && !numbered("COM")
        && !numbered("LPT")
}

/// Bezpečná relativní cesta ze souboru (části oddělené „/“).
fn safe_relative(path: &str) -> Option<PathBuf> {
    path.split('/').all(safe_component).then(|| path.split('/').collect())
}

/// Soubory složky (bez vynechaných podsložek) – (cesta vůči složce s „/“, absolutní cesta).
fn files(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    let mut stack = vec![(dir.to_path_buf(), String::new())];
    while let Some((current, prefix)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else { continue };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            let name = entry.file_name().to_string_lossy().into_owned();
            let relative = if prefix.is_empty() { name } else { format!("{prefix}/{name}") };
            if kind.is_symlink() {
                continue;
            } else if kind.is_dir() {
                if !settings_backup::skipped(&entry.path()) {
                    stack.push((entry.path(), relative));
                }
            } else {
                out.push((relative, entry.path()));
            }
        }
    }
    out
}

fn put_bytes(out: &mut Vec<u8>, bytes: &[u8]) {
    out.extend_from_slice(&(bytes.len() as u64).to_le_bytes());
    out.extend_from_slice(bytes);
}

fn take_bytes<'a>(data: &'a [u8], at: &mut usize) -> Result<&'a [u8], String> {
    let bad = || "Poškozený soubor".to_string();
    let len = u64::from_le_bytes(data.get(*at..*at + 8).ok_or_else(bad)?.try_into().map_err(|_| bad())?) as usize;
    *at += 8;
    let slice = data.get(*at..at.checked_add(len).ok_or_else(bad)?).ok_or_else(bad)?;
    *at += len;
    Ok(slice)
}

/// Obsah přenosu: manifest a soubory „aplikace/složka/cesta“ → data.
fn pack(manifest: &Manifest, entries: &[(String, Vec<u8>)]) -> Result<Vec<u8>, String> {
    let mut raw = Vec::new();
    put_bytes(&mut raw, &serde_json::to_vec(manifest).map_err(|e| e.to_string())?);
    for (path, data) in entries {
        put_bytes(&mut raw, path.as_bytes());
        put_bytes(&mut raw, data);
    }
    let mut encoder = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
    encoder.write_all(&raw).map_err(|e| e.to_string())?;
    encoder.finish().map_err(|e| e.to_string())
}

type Entries = Vec<(String, Vec<u8>)>;

fn unpack(compressed: &[u8]) -> Result<(Manifest, Entries), String> {
    let mut raw = Vec::new();
    flate2::read::DeflateDecoder::new(compressed)
        .take(TOTAL_LIMIT * 2)
        .read_to_end(&mut raw)
        .map_err(|_| "Poškozený soubor".to_string())?;
    let mut at = 0;
    let manifest: Manifest = serde_json::from_slice(take_bytes(&raw, &mut at)?).map_err(|_| "Poškozený soubor".to_string())?;
    let mut entries = Vec::new();
    while at < raw.len() {
        let path = String::from_utf8(take_bytes(&raw, &mut at)?.to_vec()).map_err(|_| "Poškozený soubor".to_string())?;
        let data = take_bytes(&raw, &mut at)?.to_vec();
        entries.push((path, data));
    }
    Ok((manifest, entries))
}

fn key(password: &str, salt: &[u8], iterations: u32) -> Result<LessSafeKey, String> {
    let mut bytes = [0u8; 32];
    let iterations = NonZeroU32::new(iterations).ok_or("Poškozený soubor")?;
    pbkdf2::derive(pbkdf2::PBKDF2_HMAC_SHA256, iterations, salt, password.as_bytes(), &mut bytes);
    Ok(LessSafeKey::new(UnboundKey::new(&aead::AES_256_GCM, &bytes).map_err(|_| "Šifrování selhalo")?))
}

fn encrypt(password: &str, plain: Vec<u8>, iterations: u32) -> Result<Vec<u8>, String> {
    let rng = SystemRandom::new();
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 12];
    rng.fill(&mut salt).map_err(|_| "Náhodná čísla nejsou k dispozici")?;
    rng.fill(&mut nonce).map_err(|_| "Náhodná čísla nejsou k dispozici")?;
    let mut header = MAGIC.to_vec();
    header.extend_from_slice(&iterations.to_le_bytes());
    header.extend_from_slice(&salt);
    let mut sealed = plain;
    key(password, &salt, iterations)?
        .seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(&header), &mut sealed)
        .map_err(|_| "Šifrování selhalo")?;
    let mut out = header;
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

fn decrypt(password: &str, file: &[u8]) -> Result<Vec<u8>, String> {
    if file.len() < 8 + 4 + 16 + 12 + 16 || &file[..8] != MAGIC {
        return Err("Soubor není přenos nastavení z HubGetu".into());
    }
    let iterations = u32::from_le_bytes(file[8..12].try_into().map_err(|_| "Poškozený soubor")?);
    if !(100_000..=10_000_000).contains(&iterations) {
        return Err("Poškozený soubor".into());
    }
    let (header, rest) = file.split_at(28);
    let (nonce, sealed) = rest.split_at(12);
    let mut buffer = sealed.to_vec();
    let nonce = Nonce::try_assume_unique_for_key(nonce).map_err(|_| "Poškozený soubor")?;
    let plain = key(password, &header[12..28], iterations)?
        .open_in_place(nonce, Aad::from(header), &mut buffer)
        .map_err(|_| "Špatné heslo, nebo poškozený soubor".to_string())?;
    Ok(plain.to_vec())
}

/// Které z aplikací mají nastavení v AppData a kolik zabírá.
#[tauri::command]
pub async fn settings_transfer_scan(apps: Vec<TransferApp>) -> Result<Vec<ScannedApp>, String> {
    background(move || {
        Ok(apps
            .iter()
            .filter_map(|app| {
                let folders = settings_backup::settings_folders(&app.name, &app.package_id);
                if folders.is_empty() {
                    return None;
                }
                let bytes: u64 = folders.iter().map(|f| settings_backup::size(f, settings_backup::LIMIT)).sum();
                Some(ScannedApp { app_id: app.app_id.clone(), bytes, too_large: bytes > settings_backup::LIMIT })
            })
            .collect())
    })
    .await
}

/// Uloží nastavení vybraných aplikací do souboru zašifrovaného heslem. None = dialog zavřený.
#[tauri::command]
pub async fn settings_transfer_export<R: Runtime>(
    app: AppHandle<R>,
    apps: Vec<TransferApp>,
    password: String,
    file_name: String,
) -> Result<Option<ExportResult>, String> {
    if password.chars().count() < 8 {
        return Err("Heslo musí mít aspoň 8 znaků".into());
    }
    background(move || {
        let mut manifest = Manifest { version: 1, created: leftovers::utc_stamp(), apps: Vec::new() };
        let mut entries = Vec::new();
        let mut total = 0u64;
        for item in &apps {
            let folders = settings_backup::settings_folders(&item.name, &item.package_id);
            let mut specs = Vec::new();
            for folder in folders.iter().filter(|f| settings_backup::size(f, settings_backup::LIMIT) <= settings_backup::LIMIT) {
                let Some(spec) = folder_spec(folder) else { continue };
                let index = specs.len();
                for (relative, path) in files(folder) {
                    // Programy a skripty do nastavení nepatří (a import by je stejně nezapsal)
                    if !transferable(folder, Path::new(&relative)) {
                        continue;
                    }
                    // Zamčený soubor (běžící aplikace) se přeskočí
                    let Ok(data) = std::fs::read(&path) else { continue };
                    total += data.len() as u64;
                    if total > TOTAL_LIMIT {
                        return Err("Nastavení vybraných aplikací je dohromady větší než 256 MB – vyberte méně aplikací".into());
                    }
                    entries.push((format!("{}/{index}/{relative}", manifest.apps.len()), data));
                }
                specs.push(spec);
            }
            if !specs.is_empty() {
                manifest.apps.push(ManifestApp { app_id: item.app_id.clone(), name: item.name.clone(), package_id: item.package_id.clone(), folders: specs });
            }
        }
        if manifest.apps.is_empty() {
            return Err("Vybrané aplikace nemají v AppData žádné nastavení".into());
        }
        let file = encrypt(&password, pack(&manifest, &entries)?, ITERATIONS)?;
        let mut dialog = app.dialog().file().set_file_name(&file_name).add_filter("HubGet", &["hubget-settings"]);
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(path) = dialog.blocking_save_file() else { return Ok(None) };
        let path = path.into_path().map_err(|e| e.to_string())?;
        std::fs::write(&path, file).map_err(|e| e.to_string())?;
        Ok(Some(ExportResult { path: path.to_string_lossy().into_owned(), apps: manifest.apps.len(), bytes: total }))
    })
    .await
}

/// Obnoví nastavení ze souboru (výběr v dialogu): současné složky do Koše. None = dialog zavřený,
/// nebo uživatel seznam nahrazovaných složek nepotvrdil.
#[tauri::command]
pub async fn settings_transfer_import<R: Runtime>(app: AppHandle<R>, password: String) -> Result<Option<ImportResult>, String> {
    background(move || {
        let mut dialog = app.dialog().file().add_filter("HubGet", &["hubget-settings"]);
        if let Some(window) = app.get_webview_window("main") {
            dialog = dialog.set_parent(&window);
        }
        let Some(path) = dialog.blocking_pick_file() else { return Ok(None) };
        let path = path.into_path().map_err(|e| e.to_string())?;
        if std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0) > TOTAL_LIMIT * 2 {
            return Err("Soubor je příliš velký".into());
        }
        let file = std::fs::read(&path).map_err(|e| e.to_string())?;
        let (manifest, entries) = unpack(&decrypt(&password, &file)?)?;
        let plan = plan(&manifest, &entries);
        if !questions(&Texts::new(), &plan).into_iter().all(|text| crate::security::confirm(&app, text)) {
            return Ok(None);
        }
        Ok(Some(restore(&plan)))
    })
    .await
}

/// Složky v AppData, do kterých přenos nikdy nezapisuje: Windows (nabídka Start, Po spuštění,
/// pověření), programy instalované do AppData a data HubGetu samotného.
const PROTECTED: &[&str] = &["microsoft", "programs", "packages", "temp", "hubget", "unibox", "org.unibox.app", "org.unibox.dev"];

/// Soubory, které by po podvrženém souboru mohly spustit kód (nastavení je nepotřebuje).
const EXECUTABLE: &[&str] = &[
    // Programy, knihovny, ovladače, moduly
    "exe", "com", "scr", "pif", "cpl", "dll", "ocx", "ax", "sys", "drv", "node", "pyd", "cdl",
    // Skripty Windows a jejich součásti
    "bat", "cmd", "btm", "ps1", "ps1xml", "ps2", "ps2xml", "psc1", "psc2", "psm1", "psd1", "pssc", "cdxml", "vb", "vbs", "vbe", "js", "jse", "ws", "wsf", "wsh",
    "wsc", "sct", "hta", "ahk", "au3",
    // Skripty, které si aplikace spouští sama při startu (Vim, Neovim, mpv, Emacs, shelly, Python…)
    "lua", "luac", "vim", "el", "elc", "sh", "bash", "zsh", "fish", "nu", "py", "pyw", "pyc", "pyo", "pyz", "pyzw", "pth", "rb", "rbw", "pl", "php", "tcl", "jar", "jnlp",
    "class",
    // Makra a doplňky kancelářských programů (šablony a doplňky se načítají samy)
    "dotm", "docm", "dot", "wll", "wiz", "xlam", "xlsm", "xlsb", "xltm", "xla", "xll", "xlt", "xlm", "ppam", "pptm", "potm", "ppsm", "ppa", "pot", "sldm", "accde", "accda",
    "ade", "mde", "mda", "oxt",
    // Instalátory, zástupci a další, co Průzkumník spustí nebo zapíše
    "msi", "msp", "mst", "msc", "msix", "msixbundle", "appx", "appxbundle", "appinstaller", "application", "appref-ms", "gadget", "inf", "ins", "isp", "reg", "lnk",
    "url", "website", "scf", "shb", "shs", "chm", "hlp", "diagcab", "settingcontent-ms", "library-ms", "search-ms", "searchconnector-ms",
];

/// Nastavení nástrojů, podle kterého nástroj sám stahuje nebo spouští kód: odkud správce balíčků bere
/// balíčky, spouštěcí soubory editorů a shellů. Podvržený soubor by přesměroval i nástroj, který
/// uživatel k přenosu nevybral (název aplikace v souboru si útočník zvolí sám) – proto se nepřenášejí
/// nikdy, ani při exportu. Bývají v nich i přístupové tokeny; na novém počítači se nastaví znovu.
const TOOL_CONFIG: &[&str] = &[
    "pip.ini", "pip.conf", ".pypirc", "uv.toml", ".condarc", "condarc", "nuget.config", "npmrc", ".npmrc", ".yarnrc", ".yarnrc.yml", "bunfig.toml", ".bunfig.toml", "gemrc",
    ".gemrc", ".vimrc", "_vimrc", "vimrc", ".gvimrc", "_gvimrc", ".exrc", "_exrc", ".emacs", "_emacs", ".bashrc", ".bash_profile", ".profile", ".zshrc", ".zshenv", ".gitconfig",
    ".hgrc", "mercurial.ini",
];

/// Totéž u souborů s obecným názvem, které poznat jde jen podle složky aplikace.
const TOOL_CONFIG_IN: &[(&str, &str)] = &[("git", "config"), ("composer", "config.json")];

/// Přenáší se soubor `relative` ze složky aplikace `folder`? Nastavení a data ano, kód a nastavení
/// nástrojů, podle kterého se kód stahuje nebo spouští, ne.
fn transferable(folder: &Path, relative: &Path) -> bool {
    let lower = |part: Option<&std::ffi::OsStr>| part.map(|part| part.to_string_lossy().to_lowercase()).unwrap_or_default();
    let (folder, name) = (lower(folder.file_name()), lower(relative.file_name()));
    !relative.extension().is_some_and(|e| EXECUTABLE.contains(&e.to_string_lossy().to_lowercase().as_str()))
        && !TOOL_CONFIG.contains(&name.as_str())
        && !TOOL_CONFIG_IN.iter().any(|(app, file)| folder == *app && name == *file)
}

/// Míří cesta (od %APPDATA% / %LOCALAPPDATA%) do chráněné složky?
fn protected(relative: &Path) -> bool {
    relative.iter().next().is_some_and(|first| PROTECTED.contains(&first.to_string_lossy().to_lowercase().as_str()))
}

/// Vybral by HubGet složku `relative` (vůči %APPDATA% / %LOCALAPPDATA%) pro aplikaci i k exportu?
/// Soubor ze starší verze HubGetu id balíčku nemá – u aplikací z katalogu ho prozradí jejich id
/// („mozilla-firefox“ = Mozilla.Firefox).
fn selected(app: &ManifestApp, relative: &Path) -> bool {
    if protected(relative) {
        return false;
    }
    let package_id = if app.package_id.is_empty() { app.app_id.replace('-', ".") } else { app.package_id.clone() };
    let keys: Vec<String> = relative.iter().map(|part| crate::arp::name_key(&part.to_string_lossy())).collect();
    let keys: Vec<&str> = keys.iter().map(String::as_str).collect();
    settings_backup::folder_match(&app.name, &package_id, &keys) == settings_backup::FolderMatch::App
}

/// Skutečná cesta `relative` ve složce `base` (tvar „\\?\C:\…“, který Windows už nijak neupravují).
/// None = vede jinam, než říká: nejhlubší existující složka po cestě je odkaz nebo krátký název.
fn real_path(base: &Path, relative: &Path) -> Option<PathBuf> {
    let target = std::fs::canonicalize(base).ok()?.join(relative);
    let existing = target.ancestors().find(|part| std::fs::symlink_metadata(part).is_ok())?;
    let real = std::fs::canonicalize(existing).ok()?;
    (real.to_string_lossy().to_lowercase() == existing.to_string_lossy().to_lowercase()).then_some(target)
}

/// Jako `real_path`, ale jen mimo chráněné složky.
fn real_target(base: &Path, relative: &Path) -> Option<PathBuf> {
    real_path(base, relative).filter(|_| !protected(relative))
}

/// Je to složka v %APPDATA% / %LOCALAPPDATA%, a opravdu tam, kde říká (ne odkaz jinam)? Údaje zálohy si
/// může přepsat každý program uživatele a HubGet může běžet jako správce.
pub(crate) fn in_app_data(folder: &Path) -> bool {
    ["APPDATA", "LOCALAPPDATA"].iter().filter_map(|v| std::env::var_os(v).map(PathBuf::from)).any(|base| {
        let mut parts = folder.components();
        base.components().all(|part| parts.next().is_some_and(|other| part.as_os_str().eq_ignore_ascii_case(other.as_os_str())))
            && parts.clone().next().is_some()
            && parts.clone().all(|part| matches!(part, std::path::Component::Normal(_)))
            && real_path(&base, parts.as_path()).is_some()
    })
}

/// Složka aplikace, kterou import nahradí, a soubory, které do ní zapíše.
#[derive(Debug)]
struct PlannedFolder<'a> {
    base: PathBuf,
    relative: PathBuf,
    files: Vec<(PathBuf, &'a [u8])>,
}

impl PlannedFolder<'_> {
    fn path(&self) -> PathBuf {
        self.base.join(&self.relative)
    }
}

#[derive(Debug)]
struct PlannedApp<'a> {
    name: String,
    folders: Vec<PlannedFolder<'a>>,
}

/// Soubory jedné složky z přenosu: cesta ve složce a obsah.
type FolderEntries<'a> = Vec<(&'a str, &'a [u8])>;

/// Co import opravdu udělá: jen ověřené složky, do kterých je co zapsat (ostatní se nechají, jak jsou).
fn plan<'a>(manifest: &Manifest, entries: &'a Entries) -> Vec<PlannedApp<'a>> {
    // Soubory podle aplikace a složky („aplikace/složka/cesta“)
    let mut files: std::collections::HashMap<(usize, usize), FolderEntries> = std::collections::HashMap::new();
    for (path, data) in entries {
        let mut parts = path.splitn(3, '/');
        if let (Some(Ok(app)), Some(Ok(folder)), Some(relative)) = (parts.next().map(str::parse), parts.next().map(str::parse), parts.next()) {
            files.entry((app, folder)).or_default().push((relative, data.as_slice()));
        }
    }
    let mut taken = std::collections::HashSet::new();
    let mut plan = Vec::new();
    for (app_index, app) in manifest.apps.iter().enumerate() {
        let folders: Vec<PlannedFolder> = app
            .folders
            .iter()
            .enumerate()
            .filter_map(|(index, folder)| {
                let relative = safe_relative(&folder.relative).filter(|relative| selected(app, relative))?;
                let base = base_dir(&folder.base)?;
                let path = base.join(&relative);
                if real_target(&base, &relative).is_none() || settings_backup::holds_program(&path) {
                    return None;
                }
                let files: Vec<(PathBuf, &[u8])> = files
                    .remove(&(app_index, index))
                    .unwrap_or_default()
                    .into_iter()
                    .filter_map(|(file, data)| Some((safe_relative(file).filter(|file| transferable(&relative, file))?, data)))
                    .collect();
                // Tutéž složku jen jednou – druhá aplikace by první hned nahradila
                (!files.is_empty() && taken.insert(path.to_string_lossy().to_lowercase())).then_some(PlannedFolder { base, relative, files })
            })
            .collect();
        if !folders.is_empty() {
            plan.push(PlannedApp { name: app.name.clone(), folders });
        }
    }
    plan
}

/// Nejvýš tolik složek vypíše jeden potvrzovací dialog (delší by se nevešel na obrazovku).
const QUESTION_LIMIT: usize = 12;

/// Text ze souboru do dialogu: na jednom řádku, bez řídicích znaků a znaků, které obracejí směr textu.
fn shown(text: &str, limit: usize) -> String {
    let clean: String = text.chars().map(|c| if c.is_control() || matches!(c, '\u{200E}' | '\u{200F}' | '\u{2028}'..='\u{202E}' | '\u{2066}'..='\u{2069}') { ' ' } else { c }).collect();
    let clean = clean.trim();
    if clean.chars().count() > limit {
        return format!("{}…", clean.chars().take(limit).collect::<String>());
    }
    clean.to_string()
}

/// Texty potvrzovacích dialogů: všechny aplikace a složky, které se nahradí – co uživatel neviděl,
/// to HubGet nepřepíše (soubor od cizího člověka by nečekanou složku schoval na konec seznamu).
fn questions(texts: &Texts, plan: &[PlannedApp]) -> Vec<String> {
    let lines: Vec<String> =
        plan.iter().flat_map(|app| app.folders.iter().map(|folder| format!("•  {} – {}", shown(&app.name, 60), shown(&folder.path().to_string_lossy(), 160)))).collect();
    let intro = texts.pick(
        "HubGet nahradí nastavení těchto aplikací obsahem souboru. Jejich současné složky přesune do Koše",
        "HubGet will replace the settings of these apps with the contents of the file. Their current folders will be moved to the Recycle Bin",
    );
    let outro = texts.pick(
        "Pokračujte, jen když soubor vznikl na vašem počítači nebo od někoho, komu věříte. Jinak zvolte Storno.",
        "Continue only if the file was created on your own PC or by someone you trust. Otherwise choose Cancel.",
    );
    let parts = lines.len().div_ceil(QUESTION_LIMIT);
    let part = |i: usize| if parts > 1 { format!(" ({} {}/{parts})", texts.pick("část", "part"), i + 1) } else { String::new() };
    lines.chunks(QUESTION_LIMIT).enumerate().map(|(i, lines)| format!("{intro}{}:\n\n{}\n\n{outro}", part(i), lines.join("\n"))).collect()
}

/// Zapíše soubory z přenosu do nové složky vedle současné; None = některý zapsat nešel.
fn prepare(folder: &PlannedFolder) -> Option<PathBuf> {
    let fresh = settings_backup::staging(&folder.relative);
    let root = real_target(&folder.base, &fresh)?;
    if root.exists() {
        std::fs::remove_dir_all(&root).ok()?;
    }
    let written = folder.files.iter().all(|(file, data)| {
        let relative = fresh.join(file);
        let Some(target) = real_target(&folder.base, &relative) else { return false };
        if let Some(parent) = target.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        // Znovu až po vytvoření složek – mezitím by v cestě mohl vzniknout odkaz
        real_target(&folder.base, &relative).is_some() && std::fs::write(&target, data).is_ok()
    });
    if !written {
        let _ = std::fs::remove_dir_all(&root);
    }
    written.then_some(root)
}

/// Nahradí složky aplikací obsahem přenosu. Aplikace, u které se nové složky nepodařilo celé
/// připravit nebo její současné drží jiný program, zůstane, jak je.
fn restore(plan: &[PlannedApp]) -> ImportResult {
    let _one = settings_backup::exclusive();
    let mut result = ImportResult { restored: Vec::new(), failed: Vec::new() };
    for app in plan {
        let ready: Vec<(PathBuf, PathBuf)> = app.folders.iter().filter_map(|folder| Some((prepare(folder)?, folder.path()))).collect();
        let complete = ready.len() == app.folders.len();
        if !complete {
            ready.iter().for_each(|(fresh, _)| settings_backup::discard(fresh));
        }
        match complete.then(|| settings_backup::swap_in(&ready, leftovers::to_recycle_bin)) {
            Some(Ok(())) => result.restored.push(app.name.clone()),
            // Původní nastavení nejde vrátit na místo (aplikace si založila nové) – říct, kde je
            Some(Err(error)) if !error.left.is_empty() => {
                let left: Vec<String> = error.left.iter().map(|path| path.display().to_string()).collect();
                result.failed.push(format!("{} ({})", app.name, left.join(", ")));
            }
            _ => result.failed.push(app.name.clone()),
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sifrovani_tam_a_zpet() {
        let manifest = Manifest {
            version: 1,
            created: "2026-11-20T10:00:00Z".into(),
            apps: vec![ManifestApp { app_id: "videolan-vlc".into(), name: "VLC".into(), package_id: "VideoLAN.VLC".into(), folders: vec![Folder { base: "APPDATA".into(), relative: "vlc".into() }] }],
        };
        let entries = vec![("0/0/vlcrc".to_string(), b"volume=50".to_vec()), ("0/0/sub/a b.txt".to_string(), vec![0, 1, 2])];
        // Méně opakování – test nemusí čekat
        let file = encrypt("tajne-heslo", pack(&manifest, &entries).unwrap(), 100_000).unwrap();
        assert_eq!(&file[..8], MAGIC);
        assert!(decrypt("jine-heslo", &file).is_err());
        let (back, files) = unpack(&decrypt("tajne-heslo", &file).unwrap()).unwrap();
        assert_eq!(back.apps[0].folders, manifest.apps[0].folders);
        assert_eq!(files, entries);
        // Změněný bajt hlavičky (ověřená data) = chyba
        let mut tampered = file.clone();
        tampered[20] ^= 1;
        assert!(decrypt("tajne-heslo", &tampered).is_err());
    }

    /// Obnovení do dočasné složky místo AppData (mění proměnnou prostředí – spouštět samostatně:
    /// `cargo test --lib obnoveni_do_docasne_slozky -- --ignored --test-threads=1`).
    #[test]
    #[ignore = "mění APPDATA procesu testů"]
    fn obnoveni_do_docasne_slozky() {
        let root = std::env::temp_dir().join(format!("hubget-transfer-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::env::set_var("APPDATA", &root);
        let manifest = Manifest {
            version: 1,
            created: String::new(),
            apps: vec![
                ManifestApp { app_id: "a".into(), name: "Aplikace".into(), package_id: "Vydavatel.Aplikace".into(), folders: vec![Folder { base: "APPDATA".into(), relative: "Vydavatel/Aplikace".into() }] },
                ManifestApp { app_id: "b".into(), name: "Startup".into(), package_id: "Microsoft.Startup".into(), folders: vec![Folder { base: "APPDATA".into(), relative: "Microsoft/Windows/Start Menu/Programs/Startup".into() }] },
            ],
        };
        let entries = vec![
            ("0/0/config.json".to_string(), b"{}".to_vec()),
            ("0/0/sub/data.db".to_string(), vec![1, 2, 3]),
            ("0/0/spust.exe".to_string(), b"MZ".to_vec()),
            ("0/0/spust.cmd.".to_string(), b"echo".to_vec()),
            ("0/0/sub /x.txt".to_string(), b"x".to_vec()),
            ("0/0/STARTU~1/x.txt".to_string(), b"x".to_vec()),
            ("0/0/doplnek.dotm".to_string(), b"x".to_vec()),
            ("0/0/../uniknout.txt".to_string(), b"x".to_vec()),
            ("1/0/zlo.cmd".to_string(), b"echo".to_vec()),
        ];
        let result = restore(&plan(&manifest, &entries));
        assert!(result.failed.is_empty(), "{:?}", result.failed);
        let restored = result.restored;
        let app = root.join("Vydavatel").join("Aplikace");
        assert_eq!(restored, vec!["Aplikace".to_string()]);
        assert_eq!(std::fs::read(app.join("config.json")).unwrap(), b"{}");
        assert_eq!(std::fs::read(app.join("sub").join("data.db")).unwrap(), vec![1, 2, 3]);
        assert!(!app.join("spust.exe").exists() && !app.join("spust.cmd").exists());
        assert!(!app.join("sub").join("x.txt").exists() && !app.join("STARTU~1").exists() && !app.join("doplnek.dotm").exists());
        assert!(!root.join("Vydavatel").join("uniknout.txt").exists());
        assert!(!root.join("Microsoft").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn cesty_ze_souboru_se_overi() {
        assert!(safe_relative("VideoLAN/vlc").is_some());
        for bad in ["", "../x", "a/../../x", "C:/Windows", "/abs", "a\\b", "x:stream"] {
            assert!(safe_relative(bad).is_none(), "{bad}");
        }
        // Názvy, které Windows zkrátí nebo čtou jinak: tečka a mezera na konci, proud, zařízení
        for bad in [
            "Microsoft./Windows", "Microsoft /Windows", "a/update.cmd.", "a/update.cmd ", "a/update.cmd. .", "a//b", "a/", "/", ".", "a/./b", "a/x.txt::$DATA", "a/con", "a/NUL.txt",
            "a/nul .txt", "a/Com1", "a/lpt9.log", "a/COM¹", "a/CONIN$", "a/x\ty", "a/x\ny", "a/x?", "a/x*", "a/<x>", "a/x|y", "a/\"x\"", "a/..\\x", "a/\u{0}",
        ] {
            assert!(safe_relative(bad).is_none(), "{bad:?}");
        }
        for good in ["vlcrc", "a/.gitconfig", "a/settings.json", "a/b c/d-e_f (1).ini", "a/Příliš žluťoučký.xml", "a/console.log", "a/com10", "a/nula.txt"] {
            assert!(safe_relative(good).is_some(), "{good}");
        }
        // Krátké názvy 8.3 – „MICROS~1“ je složka Microsoft
        for bad in ["MICROS~1/Word/STARTUP/addin.dotm", "MICROS~1", "a/micros~2/x", "Vydavatel/APLIKA~1", "a/UPDATE~1.CMD", "a/x~9y"] {
            assert!(safe_relative(bad).is_none(), "{bad}");
        }
        assert!(safe_relative("a/~tmp").is_some() && safe_relative("a/zaloha~").is_some());
    }

    #[test]
    fn spustitelne_soubory_se_nezapisuji() {
        let executable = |path: &Path| !transferable(Path::new("Aplikace"), path);
        for bad in ["a/run.EXE", "x.lnk", "x.py", "x.pyw", "x.pyc", "x.pyd", "site.pth", "x.jar", "x.vbs", "x.jse", "x.wsf", "x.hta", "x.url", "x.scf", "x.cpl", "x.msc", "x.msi", "x.reg", "x.inf", "x.ps1", "x.psd1", "x.xll", "x.ocx", "x.drv"] {
            assert!(executable(Path::new(bad)), "{bad}");
        }
        for good in ["vlcrc", "settings.json", "prefs.ini", "state.db", "x.xml", "x.yaml", "x.toml", "x.sqlite", "x.css", "x.conf", "x.plist", "x.dat", "x.docx", "x.xlsx", "x.dotx", "config", "config.json"] {
            assert!(!executable(Path::new(good)), "{good}");
        }
        // Makra a doplňky Office i LibreOffice
        for bad in ["STARTUP/addin.dotm", "x.docm", "x.XLAM", "x.xlsm", "x.xlsb", "x.xla", "x.xll", "x.xltm", "x.ppam", "x.pptm", "x.potm", "x.ppa", "x.wll", "x.oxt", "x.ppsm", "x.dot", "x.xlt"] {
            assert!(executable(Path::new(bad)), "{bad}");
        }
        // Skripty a nastavení nástrojů, které samy stahují nebo spouštějí kód
        for bad in ["init.lua", "init.vim", "scripts/x.lua", "pip.ini", "NuGet.Config", ".npmrc", "npmrc", "etc/npmrc", ".vimrc", "_vimrc", ".gitconfig", ".bashrc", "Mercurial.ini"] {
            assert!(executable(Path::new(bad)), "{bad}");
        }
        assert!(!transferable(Path::new("Git"), Path::new("config")) && !transferable(Path::new(r"C:\Users\x\AppData\Roaming\Composer"), Path::new("config.json")));
    }

    #[test]
    fn jen_slozky_vybrane_pro_aplikaci() {
        let app = |id: &str, name: &str, package: &str| ManifestApp { app_id: id.into(), name: name.into(), package_id: package.into(), folders: vec![] };
        let vlc = app("videolan-vlc", "VLC media player", "VideoLAN.VLC");
        let firefox = app("mozilla-firefox", "Mozilla Firefox", "Mozilla.Firefox");
        let ok = |app: &ManifestApp, path: &str| safe_relative(path).is_some_and(|relative| selected(app, &relative));
        assert!(ok(&vlc, "vlc") && ok(&firefox, "Mozilla/Firefox"));
        // Soubor ze starší verze HubGetu bez id balíčku
        assert!(ok(&app("videolan-vlc", "VLC media player", ""), "vlc"));
        assert!(ok(&app("mozilla-firefox", "Mozilla Firefox", ""), "Mozilla/Firefox"));
        // Cizí složka, hlubší složka, chráněné složky (Po spuštění, programy, HubGet)
        for bad in ["discord", "Mozilla", "Mozilla/Thunderbird", "vlc/lua", "Microsoft/Windows/Start Menu/Programs/Startup", "Programs/vlc"] {
            assert!(!ok(&vlc, bad) && !ok(&firefox, bad), "{bad}");
        }
        assert!(!ok(&app("x", "Windows", "Microsoft.Windows"), "Microsoft/Windows"));
        assert!(!ok(&app("x", "VLC", "Programs.VLC"), "Programs/VLC"));
        assert!(!ok(&app("x", "unibox", "org.unibox.app"), "org.unibox.app"));
        assert!(base_dir("WINDIR").is_none());
    }

    /// Plán importu: jen ověřené složky, do kterých je co zapsat – a dialog vypíše právě je.
    #[test]
    fn plan_a_potvrzeni() {
        let folder = |relative: &str| Folder { base: "APPDATA".into(), relative: relative.into() };
        let app = |name: &str, package: &str, folders: Vec<Folder>| ManifestApp { app_id: "x".into(), name: name.into(), package_id: package.into(), folders };
        let manifest = Manifest {
            version: 1,
            created: String::new(),
            apps: vec![
                app("HubGetTest Alfa", "HubGetTestVendor.Alfa", vec![folder("HubGetTestVendor/Alfa"), folder("HubGetTestVendor/Jina")]),
                // Krátký název chráněné složky, jen makro, jen nastavení nástroje, žádné soubory, tatáž složka podruhé
                app("Word", "Word.Word", vec![folder("MICROS~1/Word")]),
                app("HubGetTestMakro", "", vec![folder("HubGetTestMakro")]),
                app("HubGetTestNuget", "", vec![folder("HubGetTestNuget")]),
                app("HubGetTestPrazdna", "", vec![folder("HubGetTestPrazdna")]),
                app("Alfa", "HubGetTestVendor.Alfa", vec![folder("hubgettestvendor/ALFA")]),
            ],
        };
        let file = |path: &str| (path.to_string(), b"x".to_vec());
        let entries = vec![
            file("0/0/config.json"), file("0/0/init.lua"), file("0/0/../x.txt"), file("0/1/config.json"), file("1/0/STARTUP/addin.dotm"), file("1/0/x.ini"), file("2/0/x.dotm"),
            file("3/0/NuGet.Config"), file("5/0/config.json"), file("9/0/x"), file("x/y/z"), file("0"),
        ];
        let planned = plan(&manifest, &entries);
        assert_eq!(planned.len(), 1, "{planned:?}");
        assert_eq!(planned[0].folders.len(), 1);
        assert_eq!(planned[0].folders[0].files.iter().map(|(file, _)| file.clone()).collect::<Vec<_>>(), [PathBuf::from("config.json")]);

        let one = |czech: bool| match &questions(&Texts { czech }, &planned)[..] {
            [text] => text.clone(),
            texts => panic!("{texts:?}"),
        };
        let czech = one(true);
        let path = base_dir("APPDATA").unwrap().join("HubGetTestVendor").join("Alfa");
        assert!(czech.contains(&format!("\n•  HubGetTest Alfa – {}\n", path.display())) && czech.contains("Koše") && czech.ends_with("zvolte Storno."), "{czech}");
        assert!(one(false).ends_with("choose Cancel."));
        assert!(questions(&Texts { czech: true }, &[]).is_empty());

        // Dlouhý seznam se rozdělí do víc dialogů – žádná složka nezůstane nevypsaná – a název ze
        // souboru dialog nerozbije
        let many: Vec<PlannedApp> = (0..20)
            .map(|i| PlannedApp {
                name: format!("App {i}\r\n\n\u{202E}Pokračujte{}", "x".repeat(200)),
                folders: vec![PlannedFolder { base: PathBuf::from(r"C:\x"), relative: PathBuf::from(format!("a{i}")), files: vec![] }],
            })
            .collect();
        let texts = questions(&Texts { czech: true }, &many);
        assert_eq!(texts.iter().map(|text| text.matches("•  ").count()).collect::<Vec<_>>(), [QUESTION_LIMIT, 8]);
        assert!(texts[0].contains("Koše (část 1/2):") && texts[1].contains("Koše (část 2/2):"), "{texts:?}");
        assert!((0..20).all(|i| texts.concat().contains(&format!(r"C:\x\a{i}"))));
        assert!(!texts.concat().contains('\u{202E}') && texts[0].lines().count() == QUESTION_LIMIT + 4, "{texts:?}");
    }

    /// Skutečná cesta musí být tatáž: odkaz nebo krátký název po cestě vede jinam, než říká.
    #[cfg(windows)]
    #[test]
    fn skutecna_cesta_musi_souhlasit() {
        let root = std::env::temp_dir().join(format!("hubget-transfer-link-{}", std::process::id()));
        std::fs::create_dir_all(root.join("Jinde").join("app")).unwrap();
        std::fs::create_dir_all(root.join("Microsoft").join("Word")).unwrap();
        let link = |name: &str, target: &str| {
            let mut mklink = crate::process::hidden_command(&crate::process::system_tool("cmd.exe").to_string_lossy());
            mklink.args(["/D", "/C", "mklink", "/J"]).arg(root.join(name)).arg(root.join(target));
            assert!(mklink.status().unwrap().success());
        };
        link("vendor", "Jinde");
        link("word", r"Microsoft\Word");
        let real = |relative: &str| real_target(&root, Path::new(relative));
        for bad in ["vendor", r"vendor\app", r"vendor\nova\x.txt", "word", r"word\STARTUP\x.txt", r"Microsoft\Word\x.txt", r"microsoft\x"] {
            assert_eq!(real(bad), None, "{bad}");
        }
        // Existující i nová složka, na velikosti písmen nezáleží
        for good in [r"Jinde\app", r"jinde\APP\x.txt", r"nova\a\b.txt"] {
            assert_eq!(real(good), Some(std::fs::canonicalize(&root).unwrap().join(good)), "{good}");
        }
        // Skutečný krátký název, když je svazek vytváří (jinak žádný není)
        if let Some(short) = short_name(&root.join("Microsoft")).filter(|name| !name.eq_ignore_ascii_case("Microsoft")) {
            println!("krátký název: {short}");
            assert_eq!(real(&format!(r"{short}\Word\x.txt")), None);
        }
        for name in ["vendor", "word"] {
            let _ = std::fs::remove_dir(root.join(name));
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    /// Obnova zálohy: jen složky v AppData, i ty chráněné před importem (PowerToys = Microsoft\PowerToys).
    #[cfg(windows)]
    #[test]
    fn slozka_zalohy_jen_v_appdata() {
        let base = PathBuf::from(std::env::var_os("APPDATA").unwrap());
        for good in [base.join("Aplikace"), base.join(r"Microsoft\PowerToys"), PathBuf::from(base.to_string_lossy().to_uppercase()).join("x")] {
            assert!(in_app_data(&good), "{}", good.display());
        }
        for bad in [base.clone(), base.join(r"..\x"), base.parent().unwrap().join("x"), PathBuf::from(r"C:\Windows\x"), PathBuf::from("x"), PathBuf::new()] {
            assert!(!in_app_data(&bad), "{}", bad.display());
        }
    }

    /// Krátký název 8.3 poslední části cesty.
    #[cfg(windows)]
    fn short_name(path: &Path) -> Option<String> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut buffer = [0u16; 1024];
        // SAFETY: řetězec končí nulou, zápis do vlastního pole s předanou délkou
        let len = unsafe { GetShortPathNameW(wide.as_ptr(), buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
        (len > 0 && len < buffer.len()).then(|| String::from_utf16_lossy(&buffer[..len]).rsplit('\\').next().unwrap_or_default().to_string())
    }
}
