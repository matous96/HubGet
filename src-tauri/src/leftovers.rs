//! Zbytky po odinstalaci.
//!
//! Po úspěšné odinstalaci se hledají složky aplikace v `%APPDATA%`,
//! `%LOCALAPPDATA%` a `%LOCALAPPDATA%\Programs`, které odinstalátor nechal
//! (nastavení, mezipaměti, profily). Pokročilá odinstalace (Nastavení,
//! výchozí vypnuto – styl Revo Uninstaller) hledá navíc:
//!  - složky v Program Files (64 i 32 bit) a ProgramData,
//!  - zástupce v nabídce Start a na ploše (uživatele i všech uživatelů),
//!  - klíče registru `HKCU\Software`, `HKLM\SOFTWARE` (i 32bit `WOW6432Node`)
//!    pojmenované jako aplikace, i pod klíčem vydavatele (`Mozilla\Firefox`),
//!  - záznam „Programy a funkce“, který po odinstalaci zůstal (pozůstatek).
//!
//! Hledá se jen podle názvu aplikace a id balíčku – složka / klíč musí mít
//! název aplikace (`Discord`, `Mozilla Firefox`), nebo být podsložkou
//! vydavatele (`Google\Chrome`). Nikdy se nenabídne:
//!  - složka, na kterou dál odkazuje některý nainstalovaný program (registr
//!    Uninstall – třeba `Programs\Python` s jinou verzí Pythonu), ani složka či
//!    klíč se jménem jiného nainstalovaného programu (i ze Scoopu a z Microsoft Storu,
//!    které záznam v Uninstall nemají; kopii od jiných správců a s jiným názvem pozná
//!    frontend podle katalogu – lib/otherCopy.ts),
//!  - data jiné aplikace stejného vydavatele nebo podobného jména: po Edge Beta
//!    složka běžného Edge, po „MiniMax Code“ složka VS Code ([`deletion_keys`]),
//!  - systémové a sdílené složky a klíče (Microsoft, Classes, Policies, Temp…)
//!    ani složky, které používá víc verzí naráz (dotnet, PowerShell…),
//!  - složka na ploše nebo v nabídce Start, ve které je i něco jiného než zástupci,
//!  - nic jiného než položky z posledního hledání (frontend nemůže nechat
//!    smazat libovolnou cestu).
//!
//! Mazání: soubory a složky jdou do Koše (obnovitelné); klíče registru se
//! nejdřív zálohují (`reg export` do složky aplikace – obnova dvojklikem)
//! a pak smažou. Co vyžaduje práva správce (Program Files, ProgramData, HKLM),
//! smaže povýšený pomocník HubGetu po jednom potvrzení UAC – každou položku
//! si znovu ověří stejnými pravidly a jen ve složkách počítače ([`allowed_elevated`]).
//! Před smazáním se znovu zjistí, jestli aplikace mezitím není zpátky ([`still_unused`]).

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

use crate::admin_task::trusted;
use crate::arp;
use crate::process::{hidden_command, system_tool};

/// Parametr, se kterým se HubGet spouští jako povýšený pomocník úklidu zbytků.
pub const ELEVATED_CLEANUP_FLAG: &str = "--unibox-elevated-cleanup";

/// Druh zbytku.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Folder,
    File,
    Registry,
    /// Hodnota v klíči Run (spuštění po přihlášení) – cesta „HKCU\…\Run|název“.
    /// Najde ji jen záznam instalace (tracker.rs).
    Value,
}

/// Nalezený zbytek: cesta (u registru klíč „HKCU\Software\…“), velikost,
/// počet souborů (u registru hodnot) a jestli smazání vyžaduje práva správce.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Leftover {
    pub path: String,
    pub kind: Kind,
    pub size: u64,
    pub files: u64,
    pub admin: bool,
}

/// Položka pro smazání (i v zadání pro povýšeného pomocníka).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Item {
    pub kind: Kind,
    pub path: String,
}

/// Výsledek mazání.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Removal {
    removed: Vec<String>,
    failed: Vec<String>,
    /// Položky, které vyžadují práva správce a nesmazaly se (povýšení zakázané nebo UAC odmítnut).
    needs_admin: Vec<String>,
    /// Složka se zálohou smazaných klíčů registru.
    backup: Option<String>,
}

/// Co nabídlo poslední hledání po jedné aplikaci.
#[derive(Default)]
struct Offer {
    package_id: String,
    /// Cesta → položka.
    items: HashMap<String, Leftover>,
}

/// Poslední nabídka každé aplikace (podle názvu) – jen položky z ní jde smazat.
static OFFERED: Mutex<Option<HashMap<String, Offer>>> = Mutex::new(None);

fn offer(name: &str, package_id: &str, found: &[Leftover]) {
    let items = found.iter().map(|l| (l.path.clone(), l.clone())).collect();
    let mut offered = OFFERED.lock().unwrap_or_else(|e| e.into_inner());
    offered.get_or_insert_with(HashMap::new).insert(name.to_string(), Offer { package_id: package_id.to_string(), items });
}

/// Vezme nabídku aplikace: id balíčku a položky s těmito cestami (podruhé už smazat nejdou).
fn take_offer(name: &str, paths: &[String]) -> (String, Vec<Leftover>) {
    let mut offered = OFFERED.lock().unwrap_or_else(|e| e.into_inner());
    let Offer { package_id, mut items } = offered.get_or_insert_with(HashMap::new).remove(name).unwrap_or_default();
    let chosen = paths.iter().filter_map(|path| items.remove(path)).collect();
    (package_id, chosen)
}

/// Názvy (klíče názvu) složek a klíčů registru, které se nenabízejí nikdy –
/// sdílené více aplikacemi nebo systémové – a obecná slova, která nejsou
/// názvem aplikace (zbytek po odtržení vydavatele: „NVIDIA App“ → „app“).
const PROTECTED: &[&str] = &[
    "microsoft", "packages", "temp", "programs", "windows", "crashdumps", "connecteddevicesplatform", "comms",
    "d3dscache", "unibox", "orguniboxapp", "orguniboxdev", "common", "cache", "google", "mozilla", "apple",
    "classes", "policies", "clients", "wow6432node", "registeredapplications", "odbc", "intel", "nvidia",
    "nvidiacorporation", "realtek", "amd", "khronos", "commonfiles", "windowsapps", "packagecache", "startmenu",
    "desktop", "documents", "default", "public", "system", "software", "appdata", "programdata", "programfiles",
    // Obecná slova
    "app", "apps", "application", "applications", "client", "launcher", "studio", "player", "helper", "service",
    "services", "tool", "tools", "update", "updater", "setup", "installer", "bin", "data", "files", "plugin",
    "plugins", "user", "users", "local", "locallow", "roaming", "program", "beta", "free", "pro", "lite",
    "portable", "runtime", "driver", "drivers", "sdk", "web", "browser", "editor", "manager", "office", "home",
    "main", "core", "shared", "lib", "resources", "assets", "config", "settings", "logs", "log", "tmp", "current",
    "latest", "stable",
];

pub(crate) fn protected(key: &str) -> bool {
    key.is_empty() || PROTECTED.contains(&key)
}

/// Složky a klíče, které sdílí víc nainstalovaných verzí nebo samotný Windows
/// (`Program Files\dotnet` používají všechny verze .NET, `ProgramData\chocolatey` všechny
/// balíčky z Chocolatey). Nesmažou se ani jejich podsložky – odinstalace jedné verze by
/// rozbila ostatní.
/// Stejně tak globální balíčky v `%APPDATA%\npm`.
const SHARED: &[&str] = &["dotnet", "microsoftnet", "powershell", "windowspowershell", "ssh", "openssh", "nuget", "npm", "directx", "chocolatey"];

fn shared(key: &str) -> bool {
    SHARED.contains(&key)
}

/// Obecná slova, která přímo v AppData nebo v registru neurčují jednu aplikaci
/// („Bitwarden CLI“ → „cli“, „Letta Code“ → „code“ = složka VS Code). Ve složce
/// vydavatele (`Bitwarden\CLI`) platí dál. Složku `Python` mají společnou všechny verze i Python ze Storu
/// a z Condy – jedné verzi patří jen `Python\Python312`.
const AMBIGUOUS: &[&str] = &[
    "agent", "assistant", "cli", "code", "community", "connector", "console", "control", "design", "engine",
    "enterprise", "explorer", "gui", "hub", "install", "launch", "monitor", "notes", "preview", "python", "reader", "runner",
    "security", "server", "suite", "support", "terminal", "toolbox", "toolkit", "utility", "viewer", "vpn", "watch",
];

/// Názvy bez výrobce, které mají ve wingetu aplikace víc výrobců („Yandex Messenger“ a „Adamant
/// Messenger“ → „messenger“, „Snapmaker OrcaSlicer“ → „orcaslicer“) – porovnáno s katalogem
/// v prosinci 2026. Přímo v AppData platí, jen když je to celý název aplikace.
const NAMESAKES: &[&str] = &[
    "air", "apm", "atlas", "audiomonitor", "aurora", "basecamp", "batchimageconverter", "batchimageresizer", "bridge", "capture",
    "chatgpt", "codex", "companion", "connect", "copilot", "coreutils", "datacontrol", "dbt", "delta", "desktopapp",
    "desktopeditors", "devc", "diffutils", "downloader", "duplicatefilefinder", "ffmpeg", "flow", "fly", "fusion", "gateway",
    "gettext", "gperf", "guard", "harbor", "hexedit", "hfs", "hydra", "hyperv", "ignition", "imageassistant", "insync", "less", "make",
    "messenger", "music", "nano", "networkscanner", "nfsserver", "odbcdriver", "odin", "officerecovery", "one", "openssl",
    "optimizer", "orcaslicer", "parallels", "partitionrecovery", "passwordgenerator", "passwordmanager", "pastel", "pdfreader",
    "pencil", "pix", "plus", "printbridge", "prism", "raidrecovery", "recast", "redact", "registrycleaner", "roost",
    "screenrecorder", "seceditctl", "serialportmonitor", "servicetool", "shell", "softwareupdater", "squad", "sync",
    "systemupdate", "talk", "tesseract", "texttomp3converter", "tftpserver", "threema", "timeit", "timetracker", "trace",
    "uneraser", "updatehub", "virtualbox", "webpconverter", "websitewatcher", "which", "windowresizer", "windrop", "works",
    "zen", "zip",
    // Běžná slova, která si uživatel nebo jiný program dá i do názvu vlastní složky („Amazon Games“ →
    // „games“, „Zoho Mail“ → „mail“)
    "archive", "backup", "books", "calculator", "calendar", "camera", "chat", "clock", "cloud", "contact", "contacts", "dev", "disk",
    "drive", "extras", "font", "fonts", "game", "games", "help", "links", "mail", "maps", "meet", "meeting", "movies", "net", "news",
    "online", "options", "order", "phone", "photo", "photos", "pictures", "platform", "privacy", "projects", "recorder", "remote",
    "script", "scripts", "space", "status", "tasks", "team", "todo", "txt", "utilities", "video", "videos", "voice", "weather", "work",
    "workplace", "workspace",
    // … a slova, která jsou v katalogu v názvech aplikací od víc výrobců („Garmin Express“, „draw.io“, „GeoGebra Classic“)
    "advisor", "airport", "arena", "aspire", "astro", "atomic", "authenticator", "avenue", "benchmark", "blocker", "cam", "center",
    "charles", "chime", "chrome", "classic", "cobalt", "compass", "convert", "dashboard", "direct", "donkey", "dragon", "draw", "ebook",
    "edge", "express", "feather", "fleet", "flex", "fork", "fresh", "galaxy", "gzip", "imager", "importer", "iron", "kiwi", "lockbox",
    "logos", "mapper", "menu", "merge", "modeler", "mono", "monitoring", "myapps", "mybox", "next", "nomad", "out", "outlook", "packer",
    "peep", "pinyin", "policy", "press", "presto", "prey", "producer", "profiler", "quick", "ramdisk", "sakura", "schedule", "seaside",
    "silk", "simulator", "solar", "soup", "spark", "sparrow", "squeeze", "star", "streamer", "surge", "swiss", "teams", "tester", "tidy",
    "tree", "trusty", "tui", "turbo", "tweaker", "uninstaller", "unite", "units", "unzip", "uploader", "validator", "vault", "whale",
    "when", "whiteboard", "xtreme", "york",
];

/// Data Windows a Office ve složce nebo klíči `Microsoft`: po odinstalaci nového Outlooku
/// („Microsoft.Outlook“) by se jinak nabídla pošta klasického Outlooku.
const MICROSOFT_DATA: &[&str] = &[
    "access", "addins", "credentials", "crypto", "cryptography", "cryptneturlcache", "enterprisecertificates", "excel", "forms",
    "identitycache", "identitycrl", "inputpersonalization", "internetexplorer", "netframework", "network", "onenote", "outlook",
    "powerpoint", "proof", "protect", "signatures", "stationery", "systemcertificates", "templates", "tokenbroker", "uproof",
    "vault", "windowsnt", "word",
];

fn microsoft_data(vendor: &str, key: &str) -> bool {
    vendor == "microsoft" && MICROSOFT_DATA.contains(&key)
}

/// Zkušební kanály – mají vlastní data vedle běžné verze stejné aplikace.
const CHANNELS: &[&str] = &[
    "alpha", "beta", "canary", "dev", "developeredition", "development", "eap", "experimental", "insider", "insiders", "nightly", "prerelease",
    "preview", "ptb", "rc", "snapshot", "testing", "twilight", "unstable", "weekly",
];

/// Konec id balíčku, který určuje jen druh instalátoru („Zoom.Zoom.EXE“), ne jinou aplikaci.
const INSTALLER_SUFFIXES: &[&str] = &["exe", "msi", "msix", "x64", "x86", "arm64", "machine", "user"];

// ── Kořeny hledání ───────────────────────────────────────────────────────

/// Kořen, ve kterém se zbytky hledají: složka a jestli mazání v ní vyžaduje
/// práva správce; `shortcuts` = jen zástupci a jejich složky (nabídka Start, plocha).
pub(crate) struct Root {
    pub dir: PathBuf,
    pub admin: bool,
    pub shortcuts: bool,
}

fn env_dir(name: &str) -> Option<PathBuf> {
    std::env::var_os(name).map(PathBuf::from)
}

/// Kořeny pro složky a zástupce. Bez `deep` jen AppData (základní hledání).
pub(crate) fn roots(deep: bool) -> Vec<Root> {
    let user = |dir: Option<PathBuf>| dir.map(|dir| Root { dir, admin: false, shortcuts: false });
    let local = env_dir("LOCALAPPDATA");
    let mut roots: Vec<Root> = [user(env_dir("APPDATA")), user(local.clone()), user(local.map(|l| l.join("Programs")))]
        .into_iter()
        .flatten()
        .collect();
    if deep {
        let machine = |dir: Option<PathBuf>, shortcuts: bool| dir.map(|dir| Root { dir, admin: true, shortcuts });
        let start_menu = r"Microsoft\Windows\Start Menu\Programs";
        roots.extend(
            [
                // Složky počítače podle HKLM – povýšený pomocník by podle proměnných prostředí
                // uživatele mohl mazat jinde
                machine(Some(crate::process::program_files()), false),
                machine(trusted::current_version("ProgramFilesDir (x86)"), false),
                machine(Some(crate::process::program_data()), false),
                machine(Some(crate::process::program_data().join(start_menu)), true),
                machine(trusted::profile_list("Public").map(|d| d.join("Desktop")), true),
                env_dir("APPDATA").map(|d| Root { dir: d.join(start_menu), admin: false, shortcuts: true }),
                env_dir("USERPROFILE").map(|d| Root { dir: d.join("Desktop"), admin: false, shortcuts: true }),
            ]
            .into_iter()
            .flatten(),
        );
    }
    roots
}

/// Klíče registru, ve kterých se hledá: kořen jako text a jestli mazání vyžaduje práva správce.
pub(crate) const REGISTRY_ROOTS: &[(&str, bool)] = &[(r"HKCU\Software", false), (r"HKLM\SOFTWARE", true), (r"HKLM\SOFTWARE\WOW6432Node", true)];

/// Klíče Run (spuštění po přihlášení) – jediné, ze kterých jde smazat hodnotu (záznam instalace).
pub(crate) const RUN_KEYS: &[(&str, bool)] = &[
    (r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run", false),
    (r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run", true),
    (r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run", true),
];

/// Klíče se záznamy „Programy a funkce“.
pub(crate) const UNINSTALL_KEYS: &[(&str, bool)] = &[
    (r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall", false),
    (r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", true),
    (r"HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall", true),
];

/// Hodnota v klíči Run: „HKCU\…\Run|Discord“ → (klíč, název hodnoty).
pub(crate) fn split_value(path: &str) -> Option<(&str, &str)> {
    let (key, value) = path.rsplit_once('|')?;
    (!value.is_empty()).then_some((key, value))
}

// ── Hledání ──────────────────────────────────────────────────────────────

/// Výsledek hledání. `still_installed` = aplikace (jiná kopie, verze, nebo
/// odinstalátor ještě nedoběhl a záznam v registru trvá) je pořád nainstalovaná –
/// pak se nenabídne nic a frontend to za chvíli zkusí znovu.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    items: Vec<Leftover>,
    still_installed: bool,
    /// Kolik položek přidal záznam instalace (tracker.rs).
    traced: usize,
}

/// Hledá zbytky aplikace; `trace_key` („zdroj:id balíčku“) přidá i položky ze
/// záznamu instalace, které ještě existují – nezávisle na pokročilé odinstalaci.
#[tauri::command]
pub async fn leftover_scan(app: AppHandle, name: String, package_id: String, deep: bool, trace_key: Option<String>) -> Result<Scan, String> {
    let traces = crate::tracker::traces_dir(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let registry = arp::Registry::load();
        let installed = Installed::load(&registry);
        if installed.has(&arp::name_key(&name)) {
            offer(&name, &package_id, &[]);
            return Scan { items: Vec::new(), still_installed: true, traced: 0 };
        }
        let folders = find_folders(&roots(deep), &name, &package_id);
        // Odinstalátor ještě nedoběhl a Windows vede aplikaci pod jiným názvem než katalog („Fork“)
        let in_use = folders.iter().any(|(path, _)| installed.owns(path));
        let mut found = unowned(folders, &installed);
        if deep {
            found.extend(scan_registry(registry::subkeys, &name, &package_id, &installed));
            found.extend(leftover_entries(&registry, &name, &package_id));
        }
        let mut traced = 0;
        if let (Some(dir), Some(key)) = (traces, trace_key) {
            for item in traced_leftovers(&crate::tracker::remaining_items(&dir, &key), &deletion_keys(&name, &package_id), &registry, &installed) {
                if !found.iter().any(|l| l.path.eq_ignore_ascii_case(&item.path)) {
                    found.push(item);
                    traced += 1;
                }
            }
        }
        offer(&name, &package_id, &found);
        Scan { still_installed: found.is_empty() && in_use, items: found, traced }
    })
    .await
    .map_err(|e| e.to_string())
}

/// Položky záznamu instalace, které jde smazat: existují, projdou pravidly
/// [`allowed`] a nepatří nainstalovanému programu.
fn traced_leftovers(items: &[Item], keys: &DeletionKeys, registry: &arp::Registry, installed: &Installed) -> Vec<Leftover> {
    items
        .iter()
        .filter(|item| allowed(item) && exists(item) && unused(item, keys, registry, installed))
        .map(|item| {
            let admin = item.path.starts_with("HKLM") || roots(true).iter().any(|r| r.admin && starts_with_dir(&item.path, &r.dir));
            let (size, files) = match item.kind {
                Kind::Folder => measure(Path::new(&item.path)),
                Kind::File => (Path::new(&item.path).metadata().map(|m| m.len()).unwrap_or(0), 1),
                Kind::Registry => (0, registry::value_count(&item.path)),
                Kind::Value => (0, 1),
            };
            Leftover { path: item.path.clone(), kind: item.kind, size, files, admin }
        })
        .collect()
}

/// Nepoužívá položku záznamu jiný program? Záznam je rozdíl celého systému před instalací a po ní –
/// zachytí i to, co mezitím zapsal někdo jiný (závislost, souběžná aktualizace prohlížeče).
fn unused(item: &Item, keys: &DeletionKeys, registry: &arp::Registry, installed: &Installed) -> bool {
    !used(item, registry, installed) && belongs(item, keys)
}

fn uninstall_entry(path: &str) -> bool {
    UNINSTALL_KEYS.iter().any(|(key, _)| starts_with_dir(path, Path::new(key)))
}

/// Používá položku nainstalovaný program? Ověřuje se i těsně před smazáním – aplikace mohla být
/// mezi hledáním a potvrzením znovu nainstalovaná.
fn used(item: &Item, registry: &arp::Registry, installed: &Installed) -> bool {
    match item.kind {
        Kind::Folder | Kind::File => installed.owns(Path::new(&item.path)),
        // Záznam „Programy a funkce“ jen jako pozůstatek; klíč bývá GUID, podle názvu ho poznat nejde
        Kind::Registry if uninstall_entry(&item.path) => {
            !registry.entries().iter().any(|e| entry_path(e).eq_ignore_ascii_case(&item.path) && gone(e))
        }
        Kind::Registry => installed.blocks(&last_key(&item.path)),
        Kind::Value => !split_value(&item.path)
            .and_then(|(key, value)| registry::value(key, value))
            .and_then(|command| arp::executable_path(&command))
            .is_some_and(|exe| provably_missing(&exe)),
    }
}

/// Soubor prokazatelně chybí (odpojený disk nebo nedostupná složka nic neříká).
fn provably_missing(path: &Path) -> bool {
    path.is_absolute() && matches!(path.try_exists(), Ok(false)) && connected(path)
}

/// Je disk, na kterém cesta leží, připojený?
fn connected(path: &Path) -> bool {
    path.ancestors().last().is_some_and(Path::exists)
}

/// Je záznam „Programy a funkce“ jen pozůstatek? Program na odpojeném disku ověřit nejde – ten se bere
/// jako nainstalovaný.
fn gone(entry: &arp::ArpEntry) -> bool {
    arp::is_leftover(entry) && arp::referenced_paths(entry).iter().all(|path| connected(path))
}

/// Podsložky, které mívá skoro každá aplikace – neznamenají data jiné.
const COMMON_FOLDERS: &[&str] = &["bin", "cache", "config", "crashdumps", "data", "lib", "log", "logs", "plugins", "resources", "settings", "temp", "tmp"];

/// Patří položka ze záznamu odinstalované aplikaci? Buď má její název, nebo je to složka či klíč jejího
/// vydavatele, kde nic jiného není. Instalace mohla založit celou složku výrobce (`JetBrains`), kam mezitím
/// přidala data jiná jeho aplikace, a během ní mohl svou složku založit i úplně cizí program – ta zůstane,
/// i kdyby v ní bylo něco s názvem aplikace (`WakaTime\PyCharm`).
fn belongs(item: &Item, keys: &DeletionKeys) -> bool {
    let path = Path::new(&item.path);
    let (names, loose): (Vec<String>, bool) = match item.kind {
        // Že jejich program chybí, už ověřilo `used`
        Kind::Value => return true,
        Kind::Registry if uninstall_entry(&item.path) => return true,
        Kind::File => return own_shortcut(path, keys),
        Kind::Folder => {
            // Na ploše a v nabídce Start rozhodují zástupci (stejně jako při hledání), jinde název
            if in_shortcut_root(&item.path) && only_shortcuts(path) {
                if let Some(own) = own_shortcuts(path, keys) {
                    return own;
                }
            }
            (subdirectories(path).iter().map(|dir| exact_folder_key(dir)).collect(), has_files(path))
        }
        Kind::Registry => (registry::subkeys(&item.path).iter().map(|sub| exact_key(sub)).collect(), registry::has_values(&item.path)),
    };
    let ours = |name: &String| keys.in_publisher.contains(name);
    let of_publisher = keys.publisher.is_some() && item.path.rsplit('\\').next().map(exact_key) == keys.publisher;
    exact_name(item, keys)
        || (of_publisher
            && !loose
            && (names.is_empty() || names.iter().any(ours))
            && names.iter().all(|name| ours(name) || COMMON_FOLDERS.contains(&name.as_str())))
}

/// Leží cesta na ploše nebo v nabídce Start?
fn in_shortcut_root(path: &str) -> bool {
    roots(true).iter().any(|root| root.shortcuts && starts_with_dir(path, &root.dir))
}

/// Jmenuje se složka či klíč jako aplikace (přímo, nebo ve složce jejího vydavatele)?
fn exact_name(item: &Item, keys: &DeletionKeys) -> bool {
    let mut parts = item.path.rsplit('\\').map(exact_key);
    let key = parts.next().unwrap_or_default();
    keys.own.contains(&key) || (keys.in_publisher.contains(&key) && keys.publisher.is_some() && parts.next() == keys.publisher)
}

/// Existuje soubor, na který zástupce vede? Program na odpojeném disku se bere jako nainstalovaný, stejně
/// jako v [`gone`]. `None` = nejde zjistit (odkaz na web, zástupce MSI, nástroj Windows – „Odinstalovat“
/// přes msiexec).
fn shortcut_works(path: &Path) -> Option<bool> {
    let (target, _) = crate::startup::shell_link(path)?;
    let target = Path::new(&target);
    if provably_missing(target) {
        return Some(false);
    }
    if target.is_absolute() && !connected(target) {
        return Some(true);
    }
    (target.exists() && !arp::in_windows(target)).then_some(true)
}

/// Zástupce po aplikaci: jeho cíl chybí, nebo má celý její název a cíl nejde zjistit. Funkční zástupce
/// zůstane – vede na jinou kopii nebo jiný program. Na názvu zástupce s chybějícím cílem nezáleží
/// („Nápověda“, „Odinstalovat“): nefunguje, ať byl čí byl, a z Koše ho jde vrátit.
fn own_shortcut(path: &Path, keys: &DeletionKeys) -> bool {
    shortcut_works(path).map_or_else(|| keys.is_full(&file_key(path)), |works| !works)
}

/// Jsou zástupci ve složce („VideoLAN“ v nabídce Start) jen po aplikaci, případně s odkazy na web?
/// Ve složce s celým názvem aplikace stačí, že žádný z nich nefunguje. `None` = žádní v ní nejsou.
fn own_shortcuts(dir: &Path, keys: &DeletionKeys) -> Option<bool> {
    let named = keys.is_full(&exact_folder_key(dir));
    let mut stack = vec![dir.to_path_buf()];
    let mut own = None;
    while let Some(current) = stack.pop() {
        for file in shortcuts(&current) {
            if own_shortcut(&file, keys) || (named && shortcut_works(&file).is_none()) {
                own = Some(true);
            } else if file.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("url")) {
                own = own.or(Some(false));
            } else {
                return Some(false);
            }
        }
        stack.extend(subdirectories(&current));
    }
    own
}

/// Je přímo ve složce nějaký soubor (nečitelná složka = ano)?
fn has_files(dir: &Path) -> bool {
    std::fs::read_dir(dir).map_or(true, |entries| entries.flatten().any(|e| !e.file_type().is_ok_and(|t| t.is_dir())))
}

/// Klíč názvu poslední části cesty v registru.
fn last_key(path: &str) -> String {
    arp::name_key(path.rsplit('\\').next().unwrap_or(""))
}

/// Leží cesta ve složce `dir` (bez ohledu na velikost písmen)?
fn starts_with_dir(path: &str, dir: &Path) -> bool {
    path.to_lowercase().starts_with(&format!("{}\\", dir.to_string_lossy().to_lowercase().trim_end_matches('\\')))
}

/// Jednotlivá slova názvů malými písmeny.
fn words<'a>(names: impl Iterator<Item = &'a str>) -> HashSet<String> {
    names.flat_map(|name| name.split(|c: char| !c.is_alphanumeric())).map(str::to_lowercase).collect()
}

/// Spojení aspoň dvou sousedních slov názvu („Auslogics Disk Defrag“ → „diskdefrag“) – v katalogu bývá
/// aplikace bez výrobce. Jediné slovo by zablokovalo úklid po aplikacích s obecným názvem („Reader“).
fn phrases(name: &str) -> Vec<String> {
    let words: Vec<String> = name.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).map(str::to_lowercase).collect();
    (0..words.len()).flat_map(|from| (from + 2..=words.len()).map(move |to| (from, to))).map(|(from, to)| words[from..to].concat()).collect()
}

/// Co patří nainstalovaným programům: cesty, na které odkazují (malými
/// písmeny), klíče jejich názvů a jednotlivá slova z nich (pozůstatky po
/// odinstalaci se nepočítají).
struct Installed {
    paths: Vec<String>,
    names: HashSet<String>,
    words: HashSet<String>,
    /// Zobrazované názvy aplikací ze Storu – stačí začátek, část uprostřed ne („Windows Web Experience Pack“
    /// není Webex).
    store: HashSet<String>,
    /// Názvy balíčků ze Storu a řady slov z názvů ([`phrases`]) – jen přesná shoda („WindowsNotepad“
    /// nechrání Notepad++).
    packages: HashSet<String>,
}

impl Installed {
    fn load(registry: &arp::Registry) -> Self {
        Self::with_others(registry, &crate::scoop::installed_names(), &crate::startup::store_apps())
    }

    /// Aplikace ze Scoopu a z Microsoft Storu (název, název balíčku) záznam v Uninstall nemají, data ale mohou
    /// mít na stejném místě (`%APPDATA%\Signal`) – po odinstalaci druhé kopie se nesmí nabídnout.
    fn with_others(registry: &arp::Registry, scoop: &[String], store: &[(Option<String>, String)]) -> Self {
        // Jako `Registry::installed`, ale i s programy na odpojeném disku
        let entries: Vec<&arp::ArpEntry> = registry.entries().iter().filter(|e| e.listed() && !gone(e)).collect();
        let paths = entries.iter().flat_map(|e| arp::referenced_paths(e)).map(|p| p.to_string_lossy().to_lowercase()).collect();
        let mut installed = Self::new(paths, entries.iter().map(|e| e.name.as_str()).chain(scoop.iter().map(String::as_str)));
        let names = store.iter().filter_map(|(name, _)| name.as_deref());
        installed.words.extend(words(names.clone()));
        installed.packages = names.clone().flat_map(phrases).collect();
        installed.store = names.map(arp::name_key).filter(|key| !key.is_empty()).collect();
        installed.packages.extend(store.iter().map(|(_, package)| arp::name_key(package)).filter(|key| !key.is_empty()));
        installed
    }

    fn new<'a>(paths: Vec<String>, names: impl Iterator<Item = &'a str> + Clone) -> Self {
        Installed {
            paths,
            names: names.clone().map(arp::name_key).collect(),
            words: words(names),
            store: HashSet::new(),
            packages: HashSet::new(),
        }
    }

    #[cfg(test)]
    fn none() -> Self {
        Self::new(Vec::new(), std::iter::empty())
    }

    /// Je program toho názvu nainstalovaný? Stejný klíč, nebo (u delších
    /// názvů) část názvu nainstalovaného programu – „firefox“ zůstane, dokud je
    /// nainstalovaný Firefox Developer Edition (sdílí s ním profil).
    fn has(&self, key: &str) -> bool {
        let part = key.len() >= 5;
        self.names.contains(key)
            || self.store.contains(key)
            || self.packages.contains(key)
            || (part && (self.names.iter().any(|name| name.contains(key)) || self.store.iter().any(|name| name.starts_with(key))))
    }

    /// Patří název nainstalovanému programu? Krátký název stačí jako celé slovo
    /// („edge“ v „Microsoft Edge“, „code“ v „Microsoft Visual Studio Code“) –
    /// jako pouhá část by „git“ chránil i „digital“.
    fn blocks(&self, key: &str) -> bool {
        self.has(key) || self.words.contains(key)
    }

    /// Patří složka či zástupce nainstalovanému programu (odkazuje na ni nebo do ní, nebo má jeho jméno)?
    fn owns(&self, path: &Path) -> bool {
        let lower = path.to_string_lossy().to_lowercase();
        let prefix = format!("{}\\", lower.trim_end_matches('\\'));
        let key = if is_shortcut(path) { file_key(path) } else { folder_key(path) };
        self.blocks(&key) || self.blocks(&exact_folder_key(path)) || self.paths.iter().any(|p| p.starts_with(&prefix) || p.trim_end_matches('\\') == prefix.trim_end_matches('\\'))
    }
}

/// Klíče názvu aplikace a vydavatele z názvu a id balíčku:
/// „Mozilla Firefox“ + „Mozilla.Firefox“ → aplikace {mozillafirefox, firefox}, vydavatel mozilla;
/// „Discord“ + „ARP\User\X64\Discord“ → aplikace {discord}.
pub(crate) fn name_keys(name: &str, package_id: &str) -> (HashSet<String>, Option<String>) {
    let mut apps = HashSet::new();
    apps.insert(arp::name_key(name));
    let mut publisher = None;

    let parts: Vec<&str> = package_id.split('\\').collect();
    if parts.len() == 4 && parts[0].eq_ignore_ascii_case("ARP") {
        // Záznam z registru – klíč bývá název programu, ale i GUID
        if !parts[3].starts_with('{') {
            apps.insert(arp::name_key(parts[3]));
        }
    } else if package_id.contains('.') && !package_id.contains('\\') {
        // winget: Vydavatel.Aplikace[.Varianta]
        let segments: Vec<&str> = package_id.split('.').collect();
        publisher = Some(arp::name_key(segments[0]));
        apps.insert(arp::name_key(segments[1]));
        apps.insert(arp::name_key(&segments[1..].join(" ")));
    }
    // „Mozilla Firefox“ bez vydavatele na začátku = „Firefox“
    if let Some(p) = &publisher {
        let key = arp::name_key(name);
        if let Some(rest) = key.strip_prefix(p.as_str()) {
            apps.insert(rest.to_string());
        }
    }
    apps.retain(|k| k.len() >= 3 && !protected(k));
    (apps, publisher.filter(|p| p.len() >= 2))
}

/// Klíče názvů, podle kterých se smí mazat. Přísnější než [`name_keys`], který hledá i procesy
/// a zálohy – tam širší shoda nevadí, tady by nabídla data jiné aplikace.
struct DeletionKeys {
    /// Celý název aplikace.
    full: String,
    /// Složky a klíče přímo v kořeni (`%APPDATA%\Discord`).
    own: HashSet<String>,
    /// Ve složce vydavatele (`Google\Chrome`) – tam stačí i název bez vydavatele.
    in_publisher: HashSet<String>,
    publisher: Option<String>,
}

impl DeletionKeys {
    /// Je to celý název aplikace, který ji určuje (ne název běžné verze u zkušební)?
    fn is_full(&self, key: &str) -> bool {
        key == self.full && self.own.contains(key)
    }
}

/// Klíče pro mazání z názvu a id balíčku. Druhá část id platí sama jen tehdy, když je to celý
/// název aplikace: „Mozilla.Thunderbird“ → thunderbird, ale „Microsoft.Edge.Beta“ jen edgebeta
/// (edge je jiná aplikace). Celý konec id platí, když jím začíná název. Co název a id nepotvrzují
/// navzájem („MiniMax Code“ → code), platí jen ve složce vydavatele.
fn deletion_keys(name: &str, package_id: &str) -> DeletionKeys {
    let full = channel_key(name);
    let mut own = HashSet::from([full.clone()]);
    let mut inner = Vec::new();
    let mut publisher = None;

    let parts: Vec<&str> = package_id.split('\\').collect();
    if parts.len() == 4 && parts[0].eq_ignore_ascii_case("ARP") {
        // Klíč záznamu bývá název programu – ale i jen výrobce („Samsung“ u „Samsung Magician“)
        let key = arp::name_key(parts[3]);
        if !parts[3].starts_with('{') && full.ends_with(&key) {
            own.insert(key);
        }
    } else if package_id.contains('.') && !package_id.contains('\\') {
        let mut segments: Vec<&str> = package_id.split('.').collect();
        while segments.len() > 2 && INSTALLER_SUFFIXES.contains(&segments[segments.len() - 1].to_lowercase().as_str()) {
            segments.pop();
        }
        let vendor = arp::name_key(segments[0]);
        let second = arp::name_key(segments[1]);
        let rest = arp::name_key(&segments[1..].join(" "));
        let channel = segments[1..].iter().map(|s| arp::name_key(s)).find(|s| CHANNELS.contains(&s.as_str()));
        if channel.is_some_and(|channel| !full.contains(&channel)) {
            // Zkušební verze se stejným názvem jako běžná – název by určil data běžné verze
            own.clear();
        } else {
            let short = full.strip_prefix(vendor.as_str()).unwrap_or_default().to_string();
            if second == full || second == short {
                own.insert(second);
            }
            if full.starts_with(&rest) || short.starts_with(&rest) {
                own.insert(rest.clone());
            }
            inner.push(short);
        }
        inner.push(rest);
        publisher = Some(vendor).filter(|p| p.len() >= 2);
    }
    let usable = |key: &String| key.len() >= 3 && !protected(key) && !shared(key);
    let vendor = publisher.as_deref().unwrap_or_default();
    let in_publisher = own.iter().cloned().chain(inner).filter(|key| usable(key) && !microsoft_data(vendor, key)).collect();
    // Běžné slovo platí i tehdy, když se tak jmenuje i vydavatel („Fork.Fork“)
    own.retain(|key| usable(key) && !AMBIGUOUS.contains(&key.as_str()) && (*key == full || *key == vendor || !NAMESAKES.contains(&key.as_str())));
    DeletionKeys { full, own, in_publisher, publisher }
}

/// Klíč názvu i s kanálem v závorce („Vivaldi (Snapshot)“) – [`arp::name_key`] závorky vynechává
/// a zkušební verze by splynula s běžnou.
fn channel_key(name: &str) -> String {
    let in_brackets = name.split('(').skip(1).filter_map(|part| part.split(')').next()).flat_map(|part| part.split_whitespace());
    if in_brackets.map(arp::name_key).any(|word| CHANNELS.contains(&word.as_str())) {
        arp::name_key(&name.replace(['(', ')'], " "))
    } else {
        arp::name_key(name)
    }
}

/// Najde složky (a v kořenech se zástupci i soubory .lnk / .url) aplikace – i ty, které používá
/// nainstalovaný program. `true` = smazání vyžaduje práva správce.
fn find_folders(roots: &[Root], name: &str, package_id: &str) -> Vec<(PathBuf, bool)> {
    let keys = deletion_keys(name, package_id);
    let DeletionKeys { own, in_publisher, publisher, .. } = &keys;
    if in_publisher.is_empty() {
        return Vec::new();
    }
    let mut found: Vec<(PathBuf, bool)> = Vec::new();
    for root in roots {
        let mut consider = |path: PathBuf| {
            if !found.iter().any(|(known, _)| known == &path) {
                found.push((path, root.admin));
            }
        };
        // Na ploše a v nabídce Start jen složka se samými zástupci po aplikaci – jinak jsou v ní soubory uživatele
        let removable = |dir: &PathBuf| !root.shortcuts || (only_shortcuts(dir) && own_shortcuts(dir, &keys).unwrap_or(true));
        for dir in subdirectories(&root.dir) {
            let key = exact_folder_key(&dir);
            if own.contains(&key) {
                if removable(&dir) {
                    consider(dir);
                }
            } else if publisher.as_deref() == Some(key.as_str()) {
                // Podsložka vydavatele: Google\Chrome, Mozilla\Firefox
                subdirectories(&dir).into_iter().filter(|sub| in_publisher.contains(&exact_folder_key(sub)) && removable(sub)).for_each(&mut consider);
            }
        }
        if root.shortcuts {
            let ours = |file: &PathBuf| own.contains(&file_key(file)) && own_shortcut(file, &keys);
            shortcuts(&root.dir).into_iter().filter(ours).for_each(&mut consider);
        }
    }
    found
}

/// Nabídne nalezené složky a zástupce kromě těch, které dál používá nainstalovaný program.
fn unowned(found: Vec<(PathBuf, bool)>, installed: &Installed) -> Vec<Leftover> {
    found
        .into_iter()
        .filter(|(path, _)| !installed.owns(path))
        .map(|(path, admin)| {
            let kind = if path.is_dir() { Kind::Folder } else { Kind::File };
            let (size, files) = if kind == Kind::Folder { measure(&path) } else { (path.metadata().map(|m| m.len()).unwrap_or(0), 1) };
            Leftover { path: path.to_string_lossy().into_owned(), kind, size, files, admin }
        })
        .collect()
}

pub(crate) fn folder_key(dir: &Path) -> String {
    dir.file_name().map(|n| arp::name_key(&n.to_string_lossy())).unwrap_or_default()
}

/// Klíč názvu i s textem v závorce: „obs-studio (záloha)“ ani „Foo (Beta)“ nejsou data aplikace.
/// Architekturu a verzi v závorce vynechá [`arp::name_key`] i tak.
fn exact_key(name: &str) -> String {
    arp::name_key(&name.replace(['(', ')'], " "))
}

fn exact_folder_key(dir: &Path) -> String {
    dir.file_name().map(|n| exact_key(&n.to_string_lossy())).unwrap_or_default()
}

/// Klíč názvu souboru bez přípony („OBS Studio (64bit).lnk“ → „obsstudio“).
fn file_key(file: &Path) -> String {
    file.file_stem().map(|n| exact_key(&n.to_string_lossy())).unwrap_or_default()
}

/// Podsložky (bez odkazů – junction / symlink nevedou ke zbytkům aplikace).
pub(crate) fn subdirectories(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir() && !t.is_symlink()))
        .map(|e| e.path())
        .collect()
}

/// Zástupci (.lnk, .url) přímo ve složce.
pub(crate) fn shortcuts(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    entries
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .map(|e| e.path())
        .filter(|p| is_shortcut(p))
        .collect()
}

fn is_shortcut(path: &Path) -> bool {
    // appref-ms = zástupce aplikace ClickOnce
    path.extension().is_some_and(|ext| ["lnk", "url", "appref-ms"].iter().any(|known| ext.eq_ignore_ascii_case(known)))
}

/// Nejvíc položek ve složce se zástupci – víc jich instalátor nevytváří.
const MAX_SHORTCUTS: usize = 1000;

/// Jsou ve složce (i v podsložkách) jen zástupci? Prázdná složka ano; odkaz, nečitelná složka
/// nebo jakýkoli jiný soubor (kromě `desktop.ini` se vzhledem složky) ne.
fn only_shortcuts(dir: &Path) -> bool {
    let mut stack = vec![dir.to_path_buf()];
    let mut seen = 0;
    while let Some(current) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&current) else { return false };
        for entry in entries {
            let Ok(entry) = entry else { return false };
            let Ok(kind) = entry.file_type() else { return false };
            seen += 1;
            if kind.is_symlink() || seen > MAX_SHORTCUTS {
                return false;
            }
            if kind.is_dir() {
                stack.push(entry.path());
            } else if !is_shortcut(&entry.path()) && !entry.file_name().eq_ignore_ascii_case("desktop.ini") {
                return false;
            }
        }
    }
    true
}

/// Velikost a počet souborů (u obřích složek jen odhad – nejvýš 2 s / 200 000 souborů).
fn measure(dir: &Path) -> (u64, u64) {
    let started = Instant::now();
    let (mut size, mut files) = (0u64, 0u64);
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        if started.elapsed() > Duration::from_secs(2) || files > 200_000 {
            break;
        }
        let Ok(entries) = std::fs::read_dir(&current) else { continue };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() {
                continue;
            } else if kind.is_dir() {
                stack.push(entry.path());
            } else {
                files += 1;
                size += entry.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    (size, files)
}

/// Klíče registru aplikace pod `HKCU\Software` a `HKLM\SOFTWARE` (i 32bit); `subkeys` čte podklíče.
fn scan_registry(subkeys: impl Fn(&str) -> Vec<String>, name: &str, package_id: &str, installed: &Installed) -> Vec<Leftover> {
    let DeletionKeys { own, in_publisher, publisher, .. } = deletion_keys(name, package_id);
    if in_publisher.is_empty() {
        return Vec::new();
    }
    let mut found = Vec::new();
    for (root, admin) in REGISTRY_ROOTS {
        for key in subkeys(root) {
            let key_name = exact_key(&key);
            let path = format!(r"{root}\{key}");
            if own.contains(&key_name) {
                found.push((path, *admin, key_name));
            } else if publisher.as_deref() == Some(key_name.as_str()) {
                for sub in subkeys(&path) {
                    let sub_name = exact_key(&sub);
                    if in_publisher.contains(&sub_name) {
                        found.push((format!(r"{path}\{sub}"), *admin, sub_name));
                    }
                }
            }
        }
    }
    found
        .into_iter()
        .filter(|(_, _, key)| !installed.blocks(key))
        .map(|(path, admin, _)| Leftover { files: registry::value_count(&path), path, kind: Kind::Registry, size: 0, admin })
        .collect()
}

/// Záznamy „Programy a funkce“ aplikace, které po odinstalaci zůstaly (spustitelný soubor chybí).
fn leftover_entries(registry: &arp::Registry, name: &str, package_id: &str) -> Vec<Leftover> {
    let own = deletion_keys(name, package_id).own;
    registry
        .entries()
        .iter()
        .filter(|e| own.contains(&channel_key(&e.name)) && gone(e))
        .map(|e| {
            let path = entry_path(e);
            Leftover { files: registry::value_count(&path), path, kind: Kind::Registry, size: 0, admin: !e.user }
        })
        .collect()
}

/// Cesta záznamu „Programy a funkce“ v registru.
fn entry_path(entry: &arp::ArpEntry) -> String {
    let hive = if entry.user { r"HKCU\Software" } else if entry.x86 { r"HKLM\SOFTWARE\WOW6432Node" } else { r"HKLM\SOFTWARE" };
    format!(r"{hive}\Microsoft\Windows\CurrentVersion\Uninstall\{}", entry.key)
}

// ── Pravidla pro mazání ──────────────────────────────────────────────────

/// Smí se položka smazat? Kontrola nezávislá na hledání (povýšený pomocník
/// ji dělá znovu): složka nebo zástupce nejvýš o dvě úrovně pod některým
/// kořenem hledání (vydavatel\aplikace), bez odkazů a „..“; klíč registru
/// `Software\<aplikace>`, `Software\<vydavatel>\<aplikace>` nebo záznam Uninstall.
/// Chráněné názvy, nic uvnitř sdílených složek (`dotnet`) ani složka na ploše s jinými
/// soubory než zástupci nikdy.
pub(crate) fn allowed(item: &Item) -> bool {
    match item.kind {
        Kind::Registry => registry_allowed(&item.path),
        Kind::Folder | Kind::File => path_allowed(item.kind, Path::new(&item.path)),
        // Jen hodnota přímo v jednom z klíčů Run
        Kind::Value => split_value(&item.path).is_some_and(|(key, _)| RUN_KEYS.iter().any(|(run, _)| run.eq_ignore_ascii_case(key))),
    }
}

/// Pravidla pro povýšeného pomocníka: jen složky počítače a HKLM. Kde jsou složky uživatele, určují
/// proměnné prostředí, a ty může změnit kterýkoli jeho program – s právy správce by se mazalo jinde.
fn allowed_elevated(item: &Item) -> bool {
    match item.kind {
        Kind::Registry | Kind::Value => item.path.starts_with(r"HKLM\") && allowed(item),
        Kind::Folder | Kind::File => allowed_under(roots(true).into_iter().filter(|root| root.admin).collect(), item.kind, Path::new(&item.path)),
    }
}

fn path_allowed(kind: Kind, path: &Path) -> bool {
    allowed_under(roots(true), kind, path)
}

fn allowed_under(roots: Vec<Root>, kind: Kind, path: &Path) -> bool {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return false;
    }
    // Odkaz (junction / symlink) by vedl jinam
    if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
        return false;
    }
    let lower = path.to_string_lossy().to_lowercase();
    // Nejdelší kořen, pod kterým položka leží
    let Some(root) = roots
        .into_iter()
        .filter(|root| lower.starts_with(&format!("{}\\", root.dir.to_string_lossy().to_lowercase().trim_end_matches('\\'))))
        .max_by_key(|root| root.dir.as_os_str().len())
    else {
        return false;
    };
    let depth = path.components().count() - root.dir.components().count();
    if root.shortcuts {
        // Složka uživatele na ploše se stejným názvem jako aplikace (projekty v „Blender“)
        if kind != Kind::File && !only_shortcuts(path) {
            return false;
        }
    } else if path.components().rev().take(depth).any(|c| shared(&arp::name_key(&c.as_os_str().to_string_lossy()))) {
        return false;
    }
    let name_ok = match kind {
        Kind::File => root.shortcuts && is_shortcut(path) && !protected(&file_key(path)),
        _ => !protected(&folder_key(path)) && !(depth == 2 && path.parent().is_some_and(|vendor| microsoft_data(&folder_key(vendor), &folder_key(path)))),
    };
    name_ok && (1..=2).contains(&depth)
}

/// Otevře všechny nadřazené složky tak, aby je do zavření nikdo nepřejmenoval ani nenahradil
/// odkazem, a ověří, že žádná odkaz není – povýšený pomocník by jinak mazal jinde, než ověřil.
fn hold_parents(path: &Path) -> Option<Vec<std::fs::File>> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use windows_sys::Win32::Storage::FileSystem::{
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_LIST_DIRECTORY, FILE_READ_ATTRIBUTES, FILE_SHARE_READ,
        FILE_SHARE_WRITE,
    };
    path.ancestors()
        .skip(1)
        .map(|parent| {
            let folder = std::fs::OpenOptions::new()
                .access_mode(FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES)
                .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
                .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
                .open(parent)
                .ok()?;
            (folder.metadata().ok()?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0).then_some(folder)
        })
        .collect()
}

fn registry_allowed(path: &str) -> bool {
    let parts: Vec<&str> = path.split('\\').collect();
    if parts.len() < 3 || !matches!(parts[0], "HKCU" | "HKLM") || !parts[1].eq_ignore_ascii_case("software") {
        return false;
    }
    let mut rest = &parts[2..];
    if parts[0] == "HKLM" && rest.first().is_some_and(|p| p.eq_ignore_ascii_case("wow6432node")) {
        rest = &rest[1..];
    }
    let uninstall = ["microsoft", "windows", "currentversion", "uninstall"];
    if rest.len() == 5 && rest[..4].iter().zip(uninstall).all(|(a, b)| a.eq_ignore_ascii_case(b)) {
        return !rest[4].is_empty();
    }
    if rest.iter().any(|part| shared(&arp::name_key(part))) {
        return false;
    }
    // Software\<aplikace> nebo Software\<vydavatel>\<aplikace>; v systémových klíčích nejsou vydavatelé
    // („Classes\.exe“ = přípona souborů pro celý Windows)
    let keys: Vec<String> = rest.iter().map(|k| arp::name_key(k)).collect();
    match keys.as_slice() {
        [app] => !protected(app),
        [vendor, app] => !protected(app) && !["classes", "clients", "policies", "registeredapplications"].contains(&vendor.as_str()) && !microsoft_data(vendor, app),
        _ => false,
    }
}

/// Existuje položka ještě?
pub(crate) fn exists(item: &Item) -> bool {
    match item.kind {
        Kind::Registry => registry::exists(&item.path),
        Kind::Value => split_value(&item.path).is_some_and(|(key, value)| registry::has_value(key, value)),
        _ => Path::new(&item.path).exists(),
    }
}

/// Smaže jednu položku (soubor / složka do Koše, klíč či hodnota registru natrvalo).
fn delete(item: &Item) -> Result<(), String> {
    if !allowed(item) {
        return Err("položku nejde smazat".into());
    }
    match item.kind {
        Kind::Registry => registry::delete(&item.path),
        Kind::Value => {
            let (key, value) = split_value(&item.path).ok_or("neplatná hodnota")?;
            registry::delete_value(key, value)?;
            // Stav zapnutí (Správce úloh) k hodnotě, která už není
            let approved = key.replace(r"CurrentVersion\Run", r"CurrentVersion\Explorer\StartupApproved\Run");
            let approved = if key.to_ascii_lowercase().contains("wow6432node") {
                approved.replace(r"SOFTWARE\WOW6432Node\", r"SOFTWARE\").replace(r"StartupApproved\Run", r"StartupApproved\Run32")
            } else {
                approved
            };
            let _ = registry::delete_value(&approved, value);
            Ok(())
        }
        _ => to_recycle_bin(Path::new(&item.path)),
    }
}

// ── Mazání ───────────────────────────────────────────────────────────────

/// Smaže vybrané zbytky z posledního hledání: soubory a složky do Koše, klíče
/// registru po záloze. Co vyžaduje práva správce a bez nich nešlo, smaže
/// s `elevate` povýšený pomocník (jedno potvrzení UAC).
#[tauri::command]
pub async fn remove_leftovers(app: AppHandle, paths: Vec<String>, app_name: String, elevate: bool) -> Result<Removal, String> {
    let mut result = Removal::default();
    let (package_id, chosen) = take_offer(&app_name, &paths);
    result.failed.extend(paths.into_iter().filter(|p| !chosen.iter().any(|l| &l.path == p)));
    let backup_root = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("registry-backup");
    tauri::async_runtime::spawn_blocking(move || {
        // Co mezitím zmizelo (odinstalátor NSIS / MSI dokončil úklid sám až po hledání), je hotové
        let (chosen, gone): (Vec<Leftover>, Vec<Leftover>) =
            chosen.into_iter().partition(|l| exists(&Item { kind: l.kind, path: l.path.clone() }));
        result.removed.extend(gone.into_iter().map(|l| l.path));

        let registry = arp::Registry::load();
        let (chosen, kept) = still_unused(chosen, &app_name, &package_id, &registry, &Installed::load(&registry));
        result.failed.extend(kept.into_iter().map(|l| l.path));

        // Záloha klíčů a hodnot registru – bez zálohy se nesmažou
        let keys: Vec<&Leftover> = chosen.iter().filter(|l| matches!(l.kind, Kind::Registry | Kind::Value)).collect();
        let mut unbacked = HashSet::new();
        if !keys.is_empty() {
            let dir = backup_root.join(format!("{} {}", utc_stamp(), safe_file_name(&app_name)));
            match backup(&dir, &keys) {
                Ok(failed) => unbacked.extend(failed),
                Err(_) => unbacked.extend(keys.iter().map(|k| k.path.clone())),
            }
            if dir.exists() {
                result.backup = Some(dir.to_string_lossy().into_owned());
            }
        }

        let mut admin_needed = Vec::new();
        for leftover in &chosen {
            if unbacked.contains(&leftover.path) {
                result.failed.push(leftover.path.clone());
                continue;
            }
            let item = Item { kind: leftover.kind, path: leftover.path.clone() };
            if delete(&item).is_ok() && !exists(&item) {
                result.removed.push(item.path);
            } else if leftover.admin && exists(&item) {
                admin_needed.push(item);
            } else {
                result.failed.push(item.path);
            }
        }

        if !admin_needed.is_empty() {
            let attempted = elevate && elevated_delete(&admin_needed).unwrap_or(false);
            for item in admin_needed {
                if attempted && !exists(&item) {
                    result.removed.push(item.path);
                } else if attempted {
                    result.failed.push(item.path);
                } else {
                    result.needs_admin.push(item.path);
                }
            }
        }
        result
    })
    .await
    .map_err(|e| e.to_string())
}

/// Rozdělí položky na ty, které pořád nikdo nepoužívá, a ostatní: od hledání mohla být aplikace znovu
/// nainstalovaná nebo do složky výrobce přibýt data jiné (dialog čekal v okně schovaném u hodin).
fn still_unused(chosen: Vec<Leftover>, name: &str, package_id: &str, registry: &arp::Registry, installed: &Installed) -> (Vec<Leftover>, Vec<Leftover>) {
    let keys = deletion_keys(name, package_id);
    let back = installed.has(&arp::name_key(name));
    chosen.into_iter().partition(|l| !back && unused(&Item { kind: l.kind, path: l.path.clone() }, &keys, registry, installed))
}

/// Zazálohuje klíče registru (`reg export`, jeden soubor .reg na klíč; u hodnoty
/// celý klíč Run). Vrátí klíče, které zálohovat nešlo.
fn backup(dir: &Path, keys: &[&Leftover]) -> Result<Vec<String>, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut failed = Vec::new();
    for (n, key) in keys.iter().enumerate() {
        let file = dir.join(format!("{}.reg", n + 1));
        let export = if key.kind == Kind::Value { split_value(&key.path).map_or(key.path.as_str(), |(k, _)| k) } else { key.path.as_str() };
        let mut command = hidden_command(&system_tool("reg.exe").to_string_lossy());
        command.args(["export", export]).arg(&file).arg("/y");
        let ok = crate::process::run(command, Duration::from_secs(30)).is_ok_and(|out| out.code == 0) && file.exists();
        if !ok {
            failed.push(key.path.clone());
        }
    }
    Ok(failed)
}

/// Povýšený pomocník smaže položky; false = nespuštěn (UAC odmítnut, povýšení zakázané).
fn elevated_delete(items: &[Item]) -> Result<bool, String> {
    let payload = URL_SAFE_NO_PAD.encode(serde_json::to_vec(items).map_err(|e| e.to_string())?);
    Ok(crate::elevation::run_self_elevated(ELEVATED_CLEANUP_FLAG, &payload)?.is_some())
}

/// Vstupní bod povýšeného pomocníka (`unibox.exe --unibox-elevated-cleanup …`):
/// smaže položky, které projdou kontrolou [`allowed_elevated`]. Vrátí počet nesmazaných.
pub fn elevated_cleanup_main(payload: &str) -> i32 {
    let Some(items) = URL_SAFE_NO_PAD.decode(payload).ok().and_then(|bytes| serde_json::from_slice::<Vec<Item>>(&bytes).ok()) else {
        return -1;
    };
    items.iter().filter(|item| elevated_delete_one(item).is_err()).count() as i32
}

/// Smaže položku s právy správce: u složky či zástupce nesmí cesta vést přes odkaz (ani v některé
/// z nadřazených složek), po dobu mazání ji nejde vyměnit a smaže se právě ten soubor či složka,
/// která se ověřila.
fn elevated_delete_one(item: &Item) -> Result<(), String> {
    if !allowed_elevated(item) {
        return Err("položku nejde smazat".into());
    }
    if matches!(item.kind, Kind::Registry | Kind::Value) {
        return delete(item);
    }
    let path = Path::new(&item.path);
    let _parents = hold_parents(path).ok_or("cesta vede přes odkaz")?;
    let checked = open_checked(path)?;
    if crate::admin_task::acl::irreplaceable(path) {
        // Na tom místě ji nikdo kromě správců nevymění – smazat podle cesty
        drop(checked);
        return to_recycle_bin(path);
    }
    // Položku může vyměnit i běžný program: ověřený objekt (přes otevřený handle) nejdřív přesunout
    // do chráněné složky vedle a do Koše až odtamtud
    let aside = move_aside(checked, path, "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)")?;
    let result = to_recycle_bin(&aside.item);
    if aside.item.exists() {
        // Nesmazaná položka zpátky na své místo
        let _ = std::fs::rename(&aside.item, path);
    }
    drop(aside.held);
    let _ = std::fs::remove_dir(&aside.folder);
    result
}

/// Položka přesunutá do chráněné složky vedle svého původního místa.
struct Aside {
    folder: PathBuf,
    item: PathBuf,
    /// Otevřená chráněná složka a všechny nad ní – do zavření je nikdo nevymění.
    held: Vec<std::fs::File>,
}

/// Otevře soubor či složku tak, aby je do zavření nikdo nepřejmenoval ani nesmazal, a ověří, že to
/// není odkaz a že leží opravdu na té cestě (ne přes krátký název 8.3 nebo připojenou jednotku).
fn open_checked(path: &Path) -> Result<std::fs::File, String> {
    use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
    use windows_sys::Win32::Storage::FileSystem::{
        DELETE, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE,
    };
    let file = std::fs::OpenOptions::new()
        .access_mode(DELETE | FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
        .open(path)
        .map_err(|e| e.to_string())?;
    let link = file.metadata().map_err(|e| e.to_string())?.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0;
    let there = final_path(&file).is_some_and(|real| real.to_lowercase() == path.to_string_lossy().to_lowercase());
    if link || !there {
        return Err("položka leží jinde, než ukazuje její cesta".into());
    }
    Ok(file)
}

/// Skutečná cesta otevřeného souboru či složky („C:\…“, dlouhé názvy).
pub(crate) fn final_path(file: &std::fs::File) -> Option<String> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::GetFinalPathNameByHandleW;
    let mut buffer = vec![0u16; 1024];
    // SAFETY: platný handle; zápis do vlastního pole s předanou délkou
    let len = unsafe { GetFinalPathNameByHandleW(file.as_raw_handle() as _, buffer.as_mut_ptr(), buffer.len() as u32, 0) } as usize;
    let text = (len > 0 && len < buffer.len()).then(|| String::from_utf16_lossy(&buffer[..len]))?;
    if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
        return Some(format!(r"\\{share}"));
    }
    Some(text.strip_prefix(r"\\?\").unwrap_or(&text).to_string())
}

/// Přesune otevřenou položku do nové složky s oprávněními `sddl` vedle ní (tentýž svazek) – přes
/// handle, takže právě tu, která se ověřila.
fn move_aside(item: std::fs::File, path: &Path, sddl: &str) -> Result<Aside, String> {
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{FileRenameInfo, SetFileInformationByHandle, FILE_RENAME_INFO};

    let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else { return Err("neplatná cesta".into()) };
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    let folder = parent.join(format!("HubGet-{}-{stamp}", std::process::id()));
    if folder.exists() || !crate::admin_task::acl::create_dir(&folder, sddl) {
        return Err("chráněnou složku se nepodařilo vytvořit".into());
    }
    let moved = folder.join(name);
    let Some(held) = hold_parents(&moved) else {
        let _ = std::fs::remove_dir(&folder);
        return Err("chráněnou složku se nepodařilo ověřit".into());
    };
    let target: Vec<u16> = moved.as_os_str().encode_wide().collect();
    let size = std::mem::offset_of!(FILE_RENAME_INFO, FileName) + (target.len() + 1) * 2;
    // Pole u64 kvůli zarovnání struktury s proměnnou délkou
    let mut buffer = vec![0u64; size.div_ceil(8)];
    let info = buffer.as_mut_ptr().cast::<FILE_RENAME_INFO>();
    // SAFETY: vynulovaná paměť má místo pro strukturu i celý název s nulou na konci; handle je platný
    let renamed = unsafe {
        (*info).FileNameLength = (target.len() * 2) as u32;
        std::ptr::copy_nonoverlapping(target.as_ptr(), std::ptr::addr_of_mut!((*info).FileName).cast::<u16>(), target.len());
        SetFileInformationByHandle(item.as_raw_handle() as _, FileRenameInfo, info.cast(), size as u32) != 0
    };
    if !renamed {
        let error = std::io::Error::last_os_error();
        drop(held);
        let _ = std::fs::remove_dir(&folder);
        return Err(format!("položku se nepodařilo přesunout: {error}"));
    }
    Ok(Aside { folder, item: moved, held })
}

/// Název souboru bez znaků, které Windows nepovolí.
pub(crate) fn safe_file_name(name: &str) -> String {
    let cleaned: String = name.chars().map(|c| if r#"<>:"/\|?*"#.contains(c) || c.is_control() { '_' } else { c }).collect();
    cleaned.trim().trim_end_matches('.').chars().take(60).collect()
}

/// Čas jako „2026-10-26 11-40-12“ (UTC) pro název složky zálohy.
pub(crate) fn utc_stamp() -> String {
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let (days, rest) = ((secs / 86_400) as i64, secs % 86_400);
    // Občanské datum ze dnů od 1. 1. 1970 (algoritmus H. Hinnanta)
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02} {:02}-{:02}-{:02}", rest / 3600, rest % 3600 / 60, rest % 60)
}

/// Přesun do Koše (SHFileOperation s FOF_ALLOWUNDO) – obnovitelné z Koše.
#[cfg(windows)]
pub(crate) fn to_recycle_bin(path: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE, SHFILEOPSTRUCTW,
    };
    if !path.exists() {
        return Err("soubor ani složka neexistuje".into());
    }
    // Seznam cest zakončený dvěma nulami
    let from: Vec<u16> = path.as_os_str().encode_wide().chain([0, 0]).collect();
    let mut operation = SHFILEOPSTRUCTW {
        hwnd: std::ptr::null_mut(),
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };
    // SAFETY: struktura i řetězec cest žijí po celou dobu volání
    let result = unsafe { SHFileOperationW(&mut operation) };
    if result != 0 || operation.fAnyOperationsAborted != 0 {
        return Err(format!("SHFileOperation: {result}"));
    }
    Ok(())
}

#[cfg(not(windows))]
pub(crate) fn to_recycle_bin(_path: &Path) -> Result<(), String> {
    Err("jen ve Windows".into())
}

/// Registr Windows podle cest „HKCU\Software\…“ / „HKLM\SOFTWARE\…“ (64bit pohled).
#[cfg(windows)]
pub(crate) mod registry {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_SET_VALUE};
    use winreg::RegKey;

    fn split(path: &str) -> Option<(RegKey, &str)> {
        let (hive, rest) = path.split_once('\\')?;
        let root = match hive {
            "HKCU" => RegKey::predef(HKEY_CURRENT_USER),
            "HKLM" => RegKey::predef(HKEY_LOCAL_MACHINE),
            _ => return None,
        };
        Some((root, rest))
    }

    fn open(path: &str) -> Option<RegKey> {
        let (root, rest) = split(path)?;
        root.open_subkey_with_flags(rest, KEY_READ).ok()
    }

    pub fn subkeys(path: &str) -> Vec<String> {
        open(path).map(|key| key.enum_keys().flatten().collect()).unwrap_or_default()
    }

    pub fn exists(path: &str) -> bool {
        open(path).is_some()
    }

    /// Počet hodnot klíče i podklíčů (nejvýš 10 000).
    pub fn value_count(path: &str) -> u64 {
        fn count(key: &RegKey, budget: &mut u64) -> u64 {
            let mut total = key.enum_values().count() as u64;
            for name in key.enum_keys().flatten() {
                if *budget == 0 {
                    break;
                }
                *budget -= 1;
                if let Ok(sub) = key.open_subkey_with_flags(&name, KEY_READ) {
                    total += count(&sub, budget);
                }
            }
            total
        }
        open(path).map(|key| count(&key, &mut 10_000)).unwrap_or(0)
    }

    pub fn delete(path: &str) -> Result<(), String> {
        let (root, rest) = split(path).ok_or("neplatný klíč")?;
        root.delete_subkey_all(rest).map_err(|e| e.to_string())
    }

    /// Má klíč sám (bez podklíčů) nějakou hodnotu?
    pub fn has_values(path: &str) -> bool {
        open(path).is_some_and(|key| key.enum_values().next().is_some())
    }

    /// Názvy hodnot klíče (bez výchozí hodnoty).
    pub fn value_names(path: &str) -> Vec<String> {
        open(path).map(|key| key.enum_values().flatten().map(|(name, _)| name).filter(|n| !n.is_empty()).collect()).unwrap_or_default()
    }

    pub fn has_value(path: &str, name: &str) -> bool {
        open(path).is_some_and(|key| key.get_raw_value(name).is_ok())
    }

    /// Textová hodnota klíče.
    pub fn value(path: &str, name: &str) -> Option<String> {
        open(path)?.get_value(name).ok()
    }

    pub fn delete_value(path: &str, name: &str) -> Result<(), String> {
        let (root, rest) = split(path).ok_or("neplatný klíč")?;
        let key = root.open_subkey_with_flags(rest, KEY_SET_VALUE).map_err(|e| e.to_string())?;
        key.delete_value(name).map_err(|e| e.to_string())
    }
}

#[cfg(not(windows))]
pub(crate) mod registry {
    pub fn subkeys(_path: &str) -> Vec<String> {
        Vec::new()
    }
    pub fn exists(_path: &str) -> bool {
        false
    }
    pub fn value_count(_path: &str) -> u64 {
        0
    }
    pub fn delete(_path: &str) -> Result<(), String> {
        Err("jen ve Windows".into())
    }
    pub fn has_values(_path: &str) -> bool {
        false
    }
    pub fn value_names(_path: &str) -> Vec<String> {
        Vec::new()
    }
    pub fn has_value(_path: &str, _name: &str) -> bool {
        false
    }
    pub fn value(_path: &str, _name: &str) -> Option<String> {
        None
    }
    pub fn delete_value(_path: &str, _name: &str) -> Result<(), String> {
        Err("jen ve Windows".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn user_root(dir: PathBuf) -> Root {
        Root { dir, admin: false, shortcuts: false }
    }

    fn with_names(names: &[&str]) -> Installed {
        Installed::new(Vec::new(), names.iter().copied())
    }

    fn scan_folders(roots: &[Root], name: &str, package_id: &str, installed: &Installed) -> Vec<Leftover> {
        unowned(find_folders(roots, name, package_id), installed)
    }

    /// Dočasná složka s podsložkami a soubory (končí-li cesta příponou); po testu se smaže.
    struct TestTree(PathBuf);

    impl TestTree {
        fn new(name: &str, paths: &[&str]) -> Self {
            let root = std::env::temp_dir().join(format!("hubget-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&root);
            for path in paths {
                let path = root.join(path);
                if path.extension().is_some() {
                    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                    std::fs::write(path, b"x").unwrap();
                } else {
                    std::fs::create_dir_all(path).unwrap();
                }
            }
            TestTree(root)
        }

        /// Nabídnuté položky jako cesty od kořene stromu.
        fn scan(&self, shortcuts: bool, name: &str, package_id: &str, installed: &Installed) -> Vec<String> {
            let roots = [Root { dir: self.0.clone(), admin: false, shortcuts }];
            let mut found: Vec<String> = scan_folders(&roots, name, package_id, installed)
                .into_iter()
                .map(|l| Path::new(&l.path).strip_prefix(&self.0).unwrap().to_string_lossy().into_owned())
                .collect();
            found.sort();
            found
        }
    }

    impl Drop for TestTree {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// Odinstalace jedné aplikace nesmí nabídnout data jiné – ani když se jiná nepodařila najít
    /// mezi nainstalovanými (přenosná, ze Scoopu nebo z Microsoft Storu).
    #[test]
    fn never_offers_data_of_another_app() {
        let tree = TestTree::new(
            "cizi-data",
            &[
                r"Microsoft\Edge\User Data\Login Data.db",
                r"Microsoft\Edge Beta\User Data",
                r"Google\Chrome\User Data",
                r"Google\Chrome Beta",
                r"Code\User\settings.json",
                "MiniMax Code",
                r"MiniMax\Code",
                "discord",
                "discordptb",
                r"Bitwarden\CLI",
                "cli",
                r"Thunderbird\Profiles",
                "vlc",
            ],
        );
        let none = Installed::none();
        assert_eq!(tree.scan(false, "Microsoft Edge Beta", "Microsoft.Edge.Beta", &none), [r"Microsoft\Edge Beta"]);
        assert!(tree.scan(false, "Microsoft Edge Canary", "Microsoft.Edge.Canary", &none).is_empty());
        assert_eq!(tree.scan(false, "Google Chrome Beta", "Google.Chrome.Beta", &none), [r"Google\Chrome Beta"]);
        assert_eq!(tree.scan(false, "MiniMax Code", "MiniMax.MiniMaxCode", &none), ["MiniMax Code", r"MiniMax\Code"]);
        assert!(tree.scan(false, "Letta Code", "Letta.LettaCode", &none).is_empty());
        assert!(tree.scan(false, "Letta Code", "Letta.Code", &none).is_empty());
        assert_eq!(tree.scan(false, "Discord PTB", "Discord.Discord.PTB", &none), ["discordptb"]);
        assert_eq!(tree.scan(false, "Bitwarden CLI", "Bitwarden.CLI", &none), [r"Bitwarden\CLI"]);
        // Vlastní data aplikace se najdou dál
        assert_eq!(tree.scan(false, "Microsoft Edge", "Microsoft.Edge", &none), [r"Microsoft\Edge"]);
        assert_eq!(tree.scan(false, "Discord", "Discord.Discord", &none), ["discord"]);
        assert_eq!(tree.scan(false, "Mozilla Thunderbird (x64 cs)", "Mozilla.Thunderbird.cs", &none), ["Thunderbird"]);
        assert_eq!(tree.scan(false, "VLC media player", "VideoLAN.VLC", &none), ["vlc"]);
        // … kromě dat, která sdílí s nainstalovanou příbuznou aplikací
        assert!(tree.scan(false, "Microsoft Edge", "Microsoft.Edge", &with_names(&["Microsoft Edge Beta"])).is_empty());
    }

    /// Názvy, které má víc výrobců, zkušební kanály a data Windows a Office ve složce Microsoft.
    #[test]
    fn similar_names_do_not_mix() {
        let tree = TestTree::new(
            "jmenovci",
            &[
                "Messenger",
                r"Yandex\Messenger",
                "OrcaSlicer",
                "Vivaldi",
                "Vivaldi Snapshot",
                r"Microsoft\Outlook\posta.ost",
                r"Microsoft\OneDrive",
                "chocolatey",
                "Zoom",
                r"Mozilla\Firefox",
                "Foo",
            ],
        );
        let scan = |name: &str, id: &str| tree.scan(false, name, id, &Installed::none());
        assert_eq!(scan("Yandex Messenger", "Yandex.Messenger"), [r"Yandex\Messenger"]);
        assert!(scan("ADAMANT Messenger", "Adamant.Messenger").is_empty());
        assert!(scan("Snapmaker OrcaSlicer", "Snapmaker.OrcaSlicer").is_empty());
        assert_eq!(scan("OrcaSlicer", "SoftFever.OrcaSlicer"), ["OrcaSlicer"]);
        // Id, které název nepotvrzuje
        assert!(scan("Something Else", "Vendor.Foo").is_empty());
        // Kanál v závorce nebo jen v id
        assert_eq!(scan("Vivaldi (Snapshot)", "Vivaldi.Vivaldi.Snapshot"), ["Vivaldi Snapshot"]);
        assert!(scan("Vivaldi", "Vivaldi.Vivaldi.Beta").is_empty());
        assert!(scan("Vivaldi", "Vivaldi.Vivaldi.Pre-release").is_empty());
        assert!(scan("Mozilla Firefox", "Mozilla.Firefox.Nightly").is_empty());
        assert_eq!(scan("Vivaldi", "Vivaldi.Vivaldi"), ["Vivaldi"]);
        // Nový Outlook nesmí nabídnout poštu klasického, vlastní data jiné aplikace Microsoftu ano
        assert!(scan("Outlook for Windows", "Microsoft.Outlook").is_empty());
        assert_eq!(scan("Microsoft OneDrive", "Microsoft.OneDrive"), [r"Microsoft\OneDrive"]);
        assert!(scan("Boxstarter Chocolatey", "boxstarter.chocolatey").is_empty());
        assert_eq!(scan("Zoom Workplace", "Zoom.Zoom.EXE"), ["Zoom"]);

        let local = env_dir("LOCALAPPDATA").unwrap();
        assert!(!path_allowed(Kind::Folder, &local.join(r"Microsoft\Outlook")));
        assert!(!path_allowed(Kind::Folder, &env_dir("APPDATA").unwrap().join(r"Microsoft\Protect")));
        assert!(!path_allowed(Kind::Folder, &crate::process::program_data().join(r"chocolatey\helpers")));
        assert!(path_allowed(Kind::Folder, &local.join(r"Microsoft\OneDrive")));
    }

    /// Registr se řídí stejnými pravidly jako složky.
    #[test]
    fn registry_scan_keeps_other_apps() {
        let subkeys = |path: &str| -> Vec<String> {
            let names: &[&str] = match path {
                r"HKCU\Software" => &["Microsoft", "Code", "dotnet", "VLC", "Messenger"],
                r"HKCU\Software\Microsoft" => &["Edge", "Edge Beta", "Outlook"],
                _ => &[],
            };
            names.iter().map(|n| n.to_string()).collect()
        };
        let scan = |name: &str, id: &str, installed: &Installed| -> Vec<String> { scan_registry(subkeys, name, id, installed).into_iter().map(|l| l.path).collect() };
        let none = Installed::none();
        assert_eq!(scan("Microsoft Edge Beta", "Microsoft.Edge.Beta", &none), [r"HKCU\Software\Microsoft\Edge Beta"]);
        assert_eq!(scan("VLC media player", "VideoLAN.VLC", &none), [r"HKCU\Software\VLC"]);
        assert!(scan("VLC media player", "VideoLAN.VLC", &with_names(&["VLC Remote"])).is_empty());
        for (name, id) in [
            ("Letta Code", "Letta.Code"),
            ("dotnet", "dotnet"),
            ("Yandex Messenger", "Yandex.Messenger"),
            ("Outlook for Windows", "Microsoft.Outlook"),
        ] {
            assert!(scan(name, id, &none).is_empty(), "{name}");
        }
    }

    fn entry(key: &str, name: &str, icon: &str) -> arp::ArpEntry {
        let mut entry = arp::ArpEntry::with_paths("", icon);
        entry.key = key.into();
        entry.name = name.into();
        entry
    }

    /// Pozůstatek v Programech a funkcích jen od odinstalované aplikace.
    #[test]
    fn leftover_entries_of_the_app_only() {
        let missing = r"C:\Neexistujici HubGet\app.exe";
        let registry = arp::Registry::from_entries(vec![
            entry("Discord", "Discord", missing),
            entry("DiscordPTB", "Discord PTB", missing),
            entry("Vivaldi", "Vivaldi", missing),
            entry("VivaldiSnapshot", "Vivaldi (Snapshot)", missing),
        ]);
        let found = |name: &str, id: &str| -> Vec<String> {
            leftover_entries(&registry, name, id).into_iter().map(|l| l.path.rsplit('\\').next().unwrap().to_string()).collect()
        };
        assert_eq!(found("Discord PTB", "Discord.Discord.PTB"), ["DiscordPTB"]);
        assert_eq!(found("Discord", "Discord.Discord"), ["Discord"]);
        assert_eq!(found("Vivaldi", "Vivaldi.Vivaldi"), ["Vivaldi"]);
        assert_eq!(found("Vivaldi (Snapshot)", "Vivaldi.Vivaldi.Snapshot"), ["VivaldiSnapshot"]);
    }

    /// Kopie ze Scoopu v registru není, ale má stejná data.
    #[test]
    fn scoop_copy_keeps_its_data() {
        let tree = TestTree::new("scoop", &[r"Signal\config.json", r"obs-studio\basic", "Discord"]);
        let registry = arp::Registry::from_entries(Vec::new());
        let installed = Installed::with_others(&registry, &["signal".to_string(), "obs-studio".to_string()], &[]);
        assert!(installed.has(&arp::name_key("Signal")) && installed.has(&arp::name_key("OBS Studio")));
        assert!(tree.scan(false, "Signal", "OpenWhisperSystems.Signal", &installed).is_empty());
        assert!(tree.scan(false, "OBS Studio", "OBSProject.OBSStudio", &installed).is_empty());
        assert_eq!(tree.scan(false, "Discord", "Discord.Discord", &installed), ["Discord"]);
        // Těsně před smazáním se to ověřuje znovu
        let signal = Item { kind: Kind::Folder, path: tree.0.join("Signal").to_string_lossy().into_owned() };
        assert!(used(&signal, &registry, &installed) && !used(&signal, &registry, &Installed::none()));
        let key = Item { kind: Kind::Registry, path: r"HKCU\Software\Signal".into() };
        assert!(used(&key, &registry, &installed) && !used(&key, &registry, &Installed::none()));
    }

    /// Kopie z Microsoft Storu: záznam má jen v registru balíčků.
    #[test]
    fn store_copy_keeps_its_data() {
        let tree = TestTree::new("store", &["Telegram Desktop", "WhatsApp", "Notepad++", "Discord"]);
        let registry = arp::Registry::from_entries(Vec::new());
        let store = [
            (Some("Telegram Desktop".to_string()), "TelegramDesktop".to_string()),
            (None, "WhatsApp".to_string()),
            (None, "WindowsNotepad".to_string()),
            (Some("Windows Web Experience Pack".to_string()), "Client.WebExperience".to_string()),
            (Some("Auslogics Disk Defrag".to_string()), "61234Defrag".to_string()),
        ];
        let installed = Installed::with_others(&registry, &[], &store);
        assert!(installed.has(&arp::name_key("Telegram Desktop")) && installed.has(&arp::name_key("WhatsApp")));
        // Začátek názvu a celé slovo stačí, shoda uprostřed („…s Web Ex…“) ne
        assert!(installed.has("telegram") && !installed.has("desktop") && installed.blocks("desktop"));
        assert!(!installed.has(&arp::name_key("Webex")) && !installed.blocks("webex"));
        assert!(installed.has(&arp::name_key("Disk Defrag")) && !installed.has(&arp::name_key("Defrag")));
        assert!(tree.scan(false, "Telegram Desktop", "Telegram.TelegramDesktop", &installed).is_empty());
        assert!(tree.scan(false, "WhatsApp", "WhatsApp.WhatsApp", &installed).is_empty());
        // Poznámkový blok Windows nesmí navždy zablokovat úklid po Notepad++
        assert!(!installed.has(&arp::name_key("Notepad++")));
        assert_eq!(tree.scan(false, "Notepad++", "Notepad++.Notepad++", &installed), ["Notepad++"]);
        assert_eq!(tree.scan(false, "Discord", "Discord.Discord", &installed), ["Discord"]);
    }

    /// Program na odpojeném disku je pořád nainstalovaný a jeho záznam není pozůstatek.
    #[test]
    fn programs_on_a_disconnected_drive_stay() {
        let missing_drive = ('D'..='Z').map(|c| format!(r"{c}:\")).find(|root| !Path::new(root).exists()).expect("volné písmeno disku");
        let away = entry("Krita", "Krita", &format!(r"{missing_drive}Krita\krita.exe")).with_uninstall(&format!(r#""{missing_drive}Krita\uninstall.exe""#));
        let old = entry("Discord", "Discord", r"C:\Neexistujici HubGet\discord.exe").with_uninstall(r"C:\Neexistujici HubGet\uninstall.exe");
        let registry = arp::Registry::from_entries(vec![away, old]);
        let installed = Installed::with_others(&registry, &[], &[]);
        assert!(installed.has("krita") && !installed.has("discord"));
        assert!(leftover_entries(&registry, "Krita", "KDE.Krita").is_empty());
        assert_eq!(leftover_entries(&registry, "Discord", "Discord.Discord").len(), 1);
        let item = |key: &str| Item { kind: Kind::Registry, path: format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{key}") };
        assert!(used(&item("Krita"), &registry, &installed) && !used(&item("Discord"), &registry, &installed));
    }

    /// Smazat jde jen to, co nabídlo poslední hledání po té aplikaci, a jen dokud to nikdo nepoužívá.
    #[test]
    fn only_the_last_offer_can_be_deleted() {
        let tree = TestTree::new("nabidka", &[r"JetBrains\PyCharm Community", r"JetBrains\logs", "PyCharm"]);
        let leftover = |path: &str| Leftover { path: tree.0.join(path).to_string_lossy().into_owned(), kind: Kind::Folder, size: 0, files: 0, admin: false };
        let (vendor, own) = (leftover("JetBrains"), leftover("PyCharm"));
        let name = "HubGet test nabídky";
        offer(name, "stare", &[leftover("Stare")]);
        offer(name, "JetBrains.PyCharm.Community", &[vendor.clone(), own.clone()]);
        offer("HubGet jiná aplikace", "x", &[leftover("Jina")]);
        let paths: Vec<String> = [&vendor, &own, &leftover("Stare"), &leftover("Jina")].iter().map(|l| l.path.clone()).collect();
        let (id, chosen) = take_offer(name, &paths);
        assert_eq!((id.as_str(), chosen.iter().map(|l| &l.path).collect::<Vec<_>>()), ("JetBrains.PyCharm.Community", vec![&vendor.path, &own.path]));
        assert!(take_offer(name, &paths).1.is_empty());

        let registry = arp::Registry::from_entries(Vec::new());
        let split = |installed: &Installed| -> (usize, Vec<String>) {
            let (free, kept) = still_unused(chosen.clone(), "PyCharm", &id, &registry, installed);
            (free.len(), kept.into_iter().map(|l| l.path).collect())
        };
        assert_eq!(split(&Installed::none()), (2, Vec::new()));
        // Aplikace je zpátky – nesmaže se nic
        assert_eq!(split(&with_names(&["PyCharm Community Edition"])).0, 0);
        // Do složky výrobce mezitím přibyla data jiné aplikace
        std::fs::create_dir(tree.0.join("JetBrains").join("IntelliJIdea2026.1")).unwrap();
        assert_eq!(split(&Installed::none()), (1, vec![vendor.path.clone()]));
    }

    /// Zálohy a jiné verze odlišené závorkou a složky pojmenované běžným slovem.
    #[test]
    fn folders_of_the_user_stay() {
        let tree = TestTree::new(
            "zavorky",
            &[
                "obs-studio", "obs-studio (backup)", "Thunderbird (záloha 2025)", "Foo (Beta)", "Foo (x64)", "Games", "Mail", "Work", r"Amazon\Games", "Drive",
                "Draw", r"draw.io\config.json", "Express", r"Garmin\Express", "npm", "Samsung", r"Fork\app",
            ],
        );
        let scan = |name: &str, id: &str| tree.scan(false, name, id, &Installed::none());
        assert_eq!(scan("OBS Studio", "OBSProject.OBSStudio"), ["obs-studio"]);
        assert!(scan("Mozilla Thunderbird", "Mozilla.Thunderbird").is_empty());
        assert_eq!(scan("Foo", "Vendor.Foo"), ["Foo (x64)"]);
        assert_eq!(scan("Foo (Beta)", "Vendor.Foo.Beta"), ["Foo (Beta)"]);
        assert_eq!(scan("Amazon Games", "Amazon.Games"), [r"Amazon\Games"]);
        assert!(scan("Zoho Mail", "Zoho.Mail").is_empty() && scan("Google Drive", "Google.Drive").is_empty());
        assert_eq!(scan("draw.io", "JGraph.Draw"), ["draw.io"]);
        assert_eq!(scan("Garmin Express", "Garmin.Express"), [r"Garmin\Express"]);
        // Běžné slovo, které je i názvem vydavatele
        assert_eq!(scan("Fork - a fast and friendly git client", "Fork.Fork"), ["Fork"]);
        assert!(scan("Jiny Fork", "Jiny.Fork").is_empty());
        // Globální balíčky z npm a klíč záznamu jen s názvem výrobce
        assert!(scan("npm", "npm").is_empty() && scan("Samsung Magician", r"ARP\Machine\X64\Samsung").is_empty());
        // Nainstalovaná aplikace chrání i složku s poznámkou v závorce
        assert!(with_names(&["Foo"]).owns(&tree.0.join("Foo (Beta)")));

        assert!(with_names(&["FooBeta"]).owns(&tree.0.join("Foo (Beta)")) && !with_names(&["FooBeta"]).owns(&tree.0.join("Foo (x64)")));

        let subkeys = |path: &str| -> Vec<String> {
            if path == r"HKCU\Software" { vec!["Foo (Beta)".into(), "Foo".into(), "Games".into()] } else { Vec::new() }
        };
        let found: Vec<String> = scan_registry(subkeys, "Foo", "Vendor.Foo", &Installed::none()).into_iter().map(|l| l.path).collect();
        assert_eq!(found, [r"HKCU\Software\Foo"]);
        assert!(scan_registry(subkeys, "Amazon Games", "Amazon.Games", &Installed::none()).is_empty());
    }

    /// Záznam instalace zachytí i to, co mezitím zapsaly jiné programy – to se nenabídne.
    #[test]
    fn trace_keeps_items_of_other_programs() {
        let present = std::env::current_exe().unwrap().to_string_lossy().into_owned();
        let registry = arp::Registry::from_entries(vec![entry("{VC}", "Visual C++ Runtime", &present), entry("{OLD}", "Old App", r"C:\Neexistujici HubGet\app.exe")]);
        let keys = deletion_keys("PyCharm", "JetBrains.PyCharm.Community");
        let none = Installed::none();
        let uninstall = |key: &str| Item { kind: Kind::Registry, path: format!(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{key}") };
        assert!(!unused(&uninstall("{VC}"), &keys, &registry, &none));
        assert!(!unused(&uninstall("{NEZNAMY}"), &keys, &registry, &none));
        assert!(unused(&uninstall("{OLD}"), &keys, &registry, &none));

        // Celá složka výrobce jen tehdy, když v ní nic od jiné jeho aplikace není
        let tree = TestTree::new("vyrobce", &[r"sam\JetBrains\PyCharm Community", r"sam\JetBrains\logs", r"dva\JetBrains\PyCharm Community", r"dva\JetBrains\IntelliJIdea2025.3\config", r"BraveSoftware\Brave-Browser-Beta\User Data", r"PyCharm\cokoli"]);
        let folder = |path: &str| Item { kind: Kind::Folder, path: tree.0.join(path).to_string_lossy().into_owned() };
        assert!(unused(&folder(r"sam\JetBrains"), &keys, &registry, &none));
        assert!(!unused(&folder(r"dva\JetBrains"), &keys, &registry, &none));
        // Balíček bez výrobce v id (Chocolatey) i výrobce, který se v id jmenuje jinak
        assert!(!unused(&folder(r"dva\JetBrains"), &deletion_keys("PyCharm", "pycharm"), &registry, &none));
        assert!(!unused(&folder("BraveSoftware"), &deletion_keys("Brave", "Brave.Brave"), &registry, &none));
        // Složka pojmenovaná jako aplikace je její celá
        assert!(unused(&folder("PyCharm"), &keys, &registry, &none));

        // Cizí složka bez podsložek, jen s běžnými podsložkami nebo s volnými soubory
        let tree = TestTree::new(
            "cizi-zaznam",
            &[r"Cizi\nastaveni.json", r"Jina\cache\a.bin", r"Jina\logs", r"JetBrains\PyCharm Community", r"JetBrains\licence.txt", r"PyCharm (zaloha)\a.txt", r"WakaTime\PyCharm", "Prazdna"],
        );
        let folder = |path: &str| Item { kind: Kind::Folder, path: tree.0.join(path).to_string_lossy().into_owned() };
        for foreign in ["Cizi", "Jina", "JetBrains", "PyCharm (zaloha)", "WakaTime", r"WakaTime\Community", "Prazdna"] {
            assert!(!unused(&folder(foreign), &keys, &registry, &none), "{foreign}");
        }
        assert!(unused(&folder(r"JetBrains\PyCharm Community"), &keys, &registry, &none));
        // Složka vydavatele jen s běžnými podsložkami: čí jsou, se poznat nedá
        let tree = TestTree::new("jen-bezne", &[r"JetBrains\logs", r"VideoLAN\VLC\web.url", r"Cizi zastupci\web.url"]);
        let folder = |path: &str| Item { kind: Kind::Folder, path: tree.0.join(path).to_string_lossy().into_owned() };
        assert!(!unused(&folder("JetBrains"), &keys, &registry, &none));
        // Mimo plochu a nabídku Start rozhoduje název, i když ve složce zbyl jen odkaz na web – nabídne ji i hledání
        let vlc = deletion_keys("VLC media player", "VideoLAN.VLC");
        assert_eq!(tree.scan(false, "VLC media player", "VideoLAN.VLC", &none), [r"VideoLAN\VLC"]);
        assert!(unused(&folder(r"VideoLAN\VLC"), &vlc, &registry, &none) && !unused(&folder("Cizi zastupci"), &vlc, &registry, &none));
        // Cizí složka s nefunkčním zástupcem zůstane – po aplikaci je jen na ploše a v nabídce Start
        shortcut(&tree.0.join(r"Cizi zastupci\Cizi.lnk"), Path::new(r"C:\Neexistujici HubGet\cizi.exe"));
        assert_eq!(own_shortcuts(&tree.0.join("Cizi zastupci"), &vlc), Some(true));
        assert!(!unused(&folder("Cizi zastupci"), &vlc, &registry, &none));
        let start_menu = env_dir("APPDATA").unwrap().join(r"Microsoft\Windows\Start Menu\Programs\VideoLAN");
        assert!(in_shortcut_root(&start_menu.to_string_lossy()) && !in_shortcut_root(&folder("VideoLAN").path));
        // Název jen ve složce vydavatele („CLI“) platí jen tam
        let cli = deletion_keys("GitHub CLI", "GitHub.cli");
        let tree = TestTree::new("cli-zaznam", &[r"GitHub\cli", r"Jiny\cli", r"Jiny\logs"]);
        let folder = |path: &str| Item { kind: Kind::Folder, path: tree.0.join(path).to_string_lossy().into_owned() };
        assert!(unused(&folder(r"GitHub\cli"), &cli, &registry, &none) && unused(&folder("GitHub"), &cli, &registry, &none));
        assert!(!unused(&folder(r"Jiny\cli"), &cli, &registry, &none) && !unused(&folder("Jiny"), &cli, &registry, &none));
    }

    /// Dočasný klíč v registru uživatele; po testu se smaže.
    struct TestKey(String);

    impl TestKey {
        /// Klíče a hodnoty („podklíč|název=text“).
        fn new(name: &str, items: &[&str]) -> Self {
            let root = format!(r"Software\HubGet-test-{name}-{}", std::process::id());
            let user = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER);
            for item in items {
                let (path, value) = item.split_once('|').map_or((*item, None), |(path, value)| (path, value.split_once('=')));
                let (key, _) = user.create_subkey(format!(r"{root}\{path}")).unwrap();
                if let Some((name, text)) = value {
                    key.set_value(name, &text).unwrap();
                }
            }
            TestKey(root)
        }

        fn item(&self, kind: Kind, path: &str) -> Item {
            Item { kind, path: format!(r"HKCU\{}\{path}", self.0) }
        }
    }

    impl Drop for TestKey {
        fn drop(&mut self) {
            let _ = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).delete_subkey_all(&self.0);
        }
    }

    /// Klíče registru ze záznamu instalace a spuštění po přihlášení.
    #[test]
    fn trace_keeps_registry_of_other_programs() {
        let present = std::env::current_exe().unwrap().to_string_lossy().into_owned();
        let key = TestKey::new(
            "zaznam",
            &[
                r"sam\JetBrains\PyCharm Community",
                r"dva\JetBrains\PyCharm Community",
                r"dva\JetBrains\IntelliJ IDEA",
                r"hodnota\JetBrains\PyCharm Community",
                r"hodnota\JetBrains|licence=1",
                r"Cizi|nastaveni=1",
                r"Jina\settings",
                r"PyCharm\cokoli|x=1",
                &format!(r#"Run|Bezi="{present}" --tray"#),
                r"Run|Chybi=C:\Neexistujici HubGet\app.exe --tray",
                r"Run|Odpojeny=\\neexistujici-hubget\disk\app.exe",
            ],
        );
        let registry = arp::Registry::from_entries(Vec::new());
        let keys = deletion_keys("PyCharm", "JetBrains.PyCharm.Community");
        let free = |path: &str| unused(&key.item(Kind::Registry, path), &keys, &registry, &Installed::none());
        assert!(free(r"sam\JetBrains") && free("PyCharm") && free(r"dva\JetBrains\PyCharm Community"));
        for foreign in [r"dva\JetBrains", r"hodnota\JetBrains", "Cizi", "Jina"] {
            assert!(!free(foreign), "{foreign}");
        }
        // Spuštění po přihlášení jen s prokazatelně chybějícím programem
        let start = |name: &str| unused(&key.item(Kind::Value, &format!("Run|{name}")), &keys, &registry, &Installed::none());
        assert!(start("Chybi"));
        assert!(!start("Bezi") && !start("Odpojeny") && !start("Neznama"));
    }

    /// Povýšený pomocník maže jen ve složkách počítače a v HKLM.
    #[test]
    fn elevated_helper_stays_in_machine_folders() {
        let item = |kind: Kind, path: PathBuf| Item { kind, path: path.to_string_lossy().into_owned() };
        let appdata = env_dir("APPDATA").unwrap();
        let program_data = crate::process::program_data();
        let start_menu = r"Microsoft\Windows\Start Menu\Programs\OBS Studio.lnk";
        for user in [
            item(Kind::Folder, appdata.join("Discord")),
            item(Kind::Folder, env_dir("LOCALAPPDATA").unwrap().join("Programs").join("Discord")),
            item(Kind::File, appdata.join(start_menu)),
            item(Kind::Registry, r"HKCU\Software\Discord".into()),
            item(Kind::Value, r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run|Discord".into()),
        ] {
            assert!(allowed(&user) && !allowed_elevated(&user), "{}", user.path);
            assert!(elevated_delete_one(&user).is_err());
        }
        for machine in [
            item(Kind::Folder, crate::process::program_files().join("obs-studio")),
            item(Kind::Folder, program_data.join("Discord")),
            item(Kind::File, program_data.join(start_menu)),
            item(Kind::Registry, r"HKLM\SOFTWARE\OBS Studio".into()),
            item(Kind::Value, r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Run|Discord".into()),
        ] {
            assert!(allowed_elevated(&machine), "{}", machine.path);
        }
        assert!(!allowed_elevated(&item(Kind::Folder, program_data.join("dotnet"))));
        assert!(!allowed_elevated(&item(Kind::Registry, r"HKLM\SOFTWARE\Microsoft".into())));
    }

    /// Jedna verze .NET nebo PowerShellu nesmaže složku a klíče společné pro všechny verze.
    #[test]
    fn shared_runtimes_stay() {
        let tree = TestTree::new("sdilene", &[r"dotnet\sdk\9.0.101", r"dotnet\host", r"PowerShell\7", r"Microsoft\PowerShell", "NuGet"]);
        let none = Installed::none();
        for (name, id) in [
            ("Microsoft .NET SDK 8.0.404 (x64)", "Microsoft.DotNet.SDK.8"),
            ("Microsoft .NET Runtime 8.0", "Microsoft.DotNet.Runtime.8"),
            ("dotnet", "dotnet"),
            ("PowerShell", "Microsoft.PowerShell"),
            ("PowerShell 7-x64", "Microsoft.PowerShell.Preview"),
            ("NuGet", "Microsoft.NuGet"),
        ] {
            assert!(tree.scan(false, name, id, &none).is_empty(), "{name}");
        }
        // Ani položky ze záznamu instalace a ze zadání pro povýšeného pomocníka
        let program_files = crate::process::program_files();
        assert!(!path_allowed(Kind::Folder, &program_files.join("dotnet")));
        assert!(!path_allowed(Kind::Folder, &program_files.join("dotnet").join("host")));
        assert!(!path_allowed(Kind::Folder, &program_files.join("PowerShell").join("7")));
        for key in [r"HKLM\SOFTWARE\dotnet", r"HKLM\SOFTWARE\dotnet\Setup", r"HKLM\SOFTWARE\Microsoft\PowerShell", r"HKLM\SOFTWARE\WOW6432Node\dotnet"] {
            assert!(!registry_allowed(key), "{key}");
        }
        // Záznam v Programech a funkcích sdílený není
        assert!(registry_allowed(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\dotnet"));
    }

    /// Složka uživatele na ploše, která se jen jmenuje jako aplikace, se nenabídne ani nesmaže.
    #[test]
    fn user_folders_on_desktop_stay() {
        let tree = TestTree::new(
            "plocha",
            &[
                r"Blender\dum.blend",
                r"Blender\Blender.lnk",
                r"OBS Studio\OBS Studio (64bit).lnk",
                r"OBS Studio\desktop.ini",
                r"OBS Studio\Web\OBS.url",
                r"Mozilla\Firefox\poznamky.txt",
                r"Krita\Obrazky\2026\hory.kra",
            ],
        );
        let none = Installed::none();
        assert!(tree.scan(true, "blender", "BlenderFoundation.Blender", &none).is_empty());
        assert!(tree.scan(true, "Mozilla Firefox (x64 cs)", "Mozilla.Firefox.cs", &none).is_empty());
        assert!(tree.scan(true, "Krita", "KDE.Krita", &none).is_empty());
        assert_eq!(tree.scan(true, "OBS Studio", "OBSProject.OBSStudio", &none), ["OBS Studio"]);
        // Stejná složka mimo plochu jsou data aplikace
        assert_eq!(tree.scan(false, "blender", "BlenderFoundation.Blender", &none), ["Blender"]);

        // Kontrola před smazáním platí i pro položky ze záznamu instalace
        let allowed = |path: &str| allowed_under(vec![Root { dir: tree.0.clone(), admin: false, shortcuts: true }], Kind::Folder, &tree.0.join(path));
        assert!(allowed("OBS Studio"));
        assert!(!allowed("Blender") && !allowed(r"Mozilla\Firefox") && !allowed("Krita"));
        // Uživatel do ní mezi hledáním a smazáním uložil soubor
        std::fs::write(tree.0.join("OBS Studio").join("nahravka.mkv"), b"x").unwrap();
        assert!(!allowed("OBS Studio"));
    }

    /// Zástupce ani složka se zkráceným názvem aplikace se nenabídnou, dokud vedou na existující soubor.
    #[test]
    fn working_shortcuts_with_a_short_name_stay() {
        let tree = TestTree::new("zkratky", &["Firefox.lnk", "Mozilla Firefox.lnk", r"Firefox\Banka.lnk", r"Mozilla\Firefox\Mozilla Firefox.lnk"]);
        let scan = |name: &str| tree.scan(true, name, "Mozilla.Firefox.cs", &Installed::none());
        assert_eq!(scan("Mozilla Firefox (x64 cs)"), [r"Mozilla Firefox.lnk", r"Mozilla\Firefox"]);

        // Cizí zástupce ze záznamu instalace
        let keys = deletion_keys("Mozilla Firefox", "Mozilla.Firefox");
        assert!(own_shortcut(&tree.0.join("Mozilla Firefox.lnk"), &keys) && !own_shortcut(&tree.0.join(r"Firefox\Banka.lnk"), &keys));
        assert_eq!(own_shortcuts(&tree.0.join("Firefox"), &keys), Some(false));
        assert_eq!(own_shortcuts(&tree.0.join("Mozilla"), &keys), Some(true));

        // Skuteční zástupci: chybějící cíl, funkční program a nástroj Windows
        let present = std::env::current_exe().unwrap();
        shortcut(&tree.0.join("Firefox.lnk"), Path::new(r"C:\Neexistujici HubGet\firefox.exe"));
        shortcut(&tree.0.join("Mozilla Firefox.lnk"), &present);
        shortcut(&tree.0.join(r"Mozilla\Firefox\Mozilla Firefox.lnk"), &system_tool("msiexec.exe"));
        assert_eq!(scan("Mozilla Firefox (x64 cs)"), ["Firefox.lnk", r"Mozilla\Firefox"]);
        assert_eq!(shortcut_works(&tree.0.join("Firefox.lnk")), Some(false));
        assert_eq!(shortcut_works(&tree.0.join("Mozilla Firefox.lnk")), Some(true));
        assert_eq!(shortcut_works(&tree.0.join(r"Mozilla\Firefox\Mozilla Firefox.lnk")), None);
        // Program na odpojeném disku
        let missing_drive = ('D'..='Z').map(|c| format!(r"{c}:\")).find(|root| !Path::new(root).exists()).expect("volné písmeno disku");
        let away = tree.0.join("Krita.lnk");
        shortcut(&away, &Path::new(&missing_drive).join("Krita").join("krita.exe"));
        assert_eq!(shortcut_works(&away), Some(true));
        assert!(tree.scan(true, "Krita", "KDE.Krita", &Installed::none()).is_empty());
        // Složka s celým názvem aplikace, ve které je funkční zástupce jiného programu
        std::fs::create_dir(tree.0.join("Mozilla Firefox")).unwrap();
        shortcut(&tree.0.join(r"Mozilla Firefox\Napoveda.lnk"), &system_tool("cmd.exe"));
        assert_eq!(own_shortcuts(&tree.0.join("Mozilla Firefox"), &keys), Some(true));
        shortcut(&tree.0.join(r"Mozilla Firefox\Jiny.lnk"), &present);
        assert_eq!(own_shortcuts(&tree.0.join("Mozilla Firefox"), &keys), Some(false));
        assert!(provably_missing(&tree.0.join("neni.exe")) && !provably_missing(&tree.0.join("Firefox.lnk")));
        assert!(!provably_missing(Path::new(r"\\neexistujici-hubget\disk\a.exe")) && !provably_missing(Path::new("relativni.exe")));
    }

    /// Vytvoří zástupce (.lnk) na soubor.
    fn shortcut(path: &Path, target: &Path) {
        use windows::core::{Interface, HSTRING};
        use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
        use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
        // SAFETY: COM je v tomto vlákně inicializovaný po celou dobu volání
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).unwrap();
            link.SetPath(&HSTRING::from(target.as_os_str())).unwrap();
            link.cast::<IPersistFile>().unwrap().Save(&HSTRING::from(path.as_os_str()), true).unwrap();
        }
    }

    /// Složka s odkazem nebo s příliš mnoha položkami není složka zástupců.
    #[test]
    fn shortcut_folder_limits() {
        let tree = TestTree::new("limity", &[r"odkaz\a.lnk", r"moc\a.lnk", r"cil\soubor.txt"]);
        assert!(only_shortcuts(&tree.0.join("odkaz")) && only_shortcuts(&tree.0.join("moc")));
        let link = tree.0.join("odkaz").join("jinam");
        let mut mklink = hidden_command(&system_tool("cmd.exe").to_string_lossy());
        mklink.args(["/D", "/C", "mklink", "/J"]).arg(&link).arg(tree.0.join("cil"));
        assert!(mklink.status().unwrap().success());
        assert!(!only_shortcuts(&tree.0.join("odkaz")));
        let _ = std::fs::remove_dir(&link);
        for n in 0..MAX_SHORTCUTS {
            std::fs::write(tree.0.join("moc").join(format!("{n}.lnk")), b"").unwrap();
        }
        assert!(!only_shortcuts(&tree.0.join("moc")));
        assert!(!only_shortcuts(&tree.0.join("neni")));
    }

    #[test]
    fn keys_from_name_and_id() {
        let (apps, publisher) = name_keys("Mozilla Firefox (x64 cs)", "Mozilla.Firefox");
        assert!(apps.contains("mozillafirefox") && apps.contains("firefox"));
        assert_eq!(publisher.as_deref(), Some("mozilla"));
        let (apps, publisher) = name_keys("Discord", "ARP\\User\\X64\\Discord");
        assert_eq!(apps, HashSet::from(["discord".to_string()]));
        assert_eq!(publisher, None);
        // Obecné názvy se nehledají
        let (apps, _) = name_keys("Microsoft", "Microsoft.Temp");
        assert!(apps.is_empty());
    }

    #[test]
    fn finds_leftovers_but_keeps_folders_in_use() {
        let root = std::env::temp_dir().join(format!("unibox-leftovers-{}", std::process::id()));
        let roaming = root.join("Roaming");
        let programs = root.join("Programs");
        for dir in [
            roaming.join("discord").join("Cache"),
            roaming.join("Google").join("Chrome").join("Profile"),
            roaming.join("Google").join("Drive"),
            programs.join("Python").join("Python311"),
            roaming.join("Notepad++"),
        ] {
            std::fs::create_dir_all(&dir).unwrap();
        }
        std::fs::write(roaming.join("discord").join("Cache").join("data"), vec![0u8; 1000]).unwrap();
        let roots = [user_root(roaming.clone()), user_root(programs.clone())];

        let found = scan_folders(&roots, "Discord", "ARP\\User\\X64\\Discord", &Installed::none());
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("discord") && found[0].size == 1000 && found[0].files == 1);
        assert_eq!(found[0].kind, Kind::Folder);

        // Podsložka vydavatele – jen Chrome, ne Drive
        let found = scan_folders(&roots, "Google Chrome", "Google.Chrome.EXE", &Installed::none());
        assert_eq!(found.len(), 1);
        assert!(found[0].path.ends_with("Chrome"));

        // Složka, na kterou (nebo do které) odkazuje nainstalovaný program
        for inside in [roaming.join("discord"), roaming.join("discord").join("Cache")] {
            let installed = Installed::new(vec![inside.to_string_lossy().to_lowercase()], std::iter::empty());
            assert!(scan_folders(&roots, "Discord", "Discord.Discord", &installed).is_empty());
        }
        // … a stejně tak podle názvu nainstalovaného programu
        assert!(scan_folders(&roots, "Discord", "Discord.Discord", &with_names(&["Discord"])).is_empty());

        // Python 3.12 odinstalován: společná složka zůstane (Python 3.11 může být i bez záznamu v registru)
        let python = |installed: &Installed| scan_folders(&roots, "Python 3.12.7 (64-bit)", "Python.Python.3.12", installed);
        assert!(python(&Installed::none()).is_empty());
        std::fs::create_dir_all(programs.join("Python").join("Python312")).unwrap();
        let found = python(&Installed::none());
        assert!(found.len() == 1 && found[0].path.ends_with(r"Python\Python312"));

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn still_installed_apps_are_protected() {
        let installed = with_names(&["VLC media player", "Firefox Developer Edition (x64 cs)", "Digital Clock"]);
        assert!(installed.blocks("vlcmediaplayer"));
        // Firefox sdílí profil s nainstalovanou Developer Edition
        assert!(installed.blocks("firefox"));
        // Krátký klíč jen jako celé slovo
        assert!(installed.blocks("vlc"));
        assert!(!installed.blocks("git"));
        // „Pořád nainstalovaná“ = aplikace sama, ne jen podobný název
        assert!(!installed.has("vlc") && installed.has("vlcmediaplayer"));
        assert!(installed.owns(Path::new(r"C:\Users\x\Desktop\VLC media player.lnk")));
    }

    #[test]
    fn finds_shortcuts() {
        let root = std::env::temp_dir().join(format!("unibox-shortcuts-{}", std::process::id()));
        std::fs::create_dir_all(root.join("OBS Studio")).unwrap();
        for file in ["OBS Studio (64bit).lnk", "Firefox.lnk", "OBS Studio.txt"] {
            std::fs::write(root.join(file), b"").unwrap();
        }
        let roots = [Root { dir: root.clone(), admin: false, shortcuts: true }];
        let mut found: Vec<String> = scan_folders(&roots, "OBS Studio", "OBSProject.OBSStudio", &Installed::none())
            .into_iter()
            .map(|l| Path::new(&l.path).file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        found.sort();
        assert_eq!(found, ["OBS Studio", "OBS Studio (64bit).lnk"]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn registry_rules() {
        assert!(registry_allowed(r"HKCU\Software\OBS Studio"));
        assert!(registry_allowed(r"HKCU\Software\Mozilla\Firefox"));
        assert!(registry_allowed(r"HKLM\SOFTWARE\WOW6432Node\VideoLAN\VLC"));
        assert!(registry_allowed(r"HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{44E8}_is1"));
        // Sdílené a systémové klíče ani hlubší cesty nikdy
        assert!(!registry_allowed(r"HKCU\Software\Microsoft"));
        assert!(!registry_allowed(r"HKCU\Software\Classes"));
        assert!(!registry_allowed(r"HKLM\SOFTWARE\Classes\.exe"));
        assert!(!registry_allowed(r"HKLM\SOFTWARE\Microsoft\Windows NT"));
        assert!(!registry_allowed(r"HKCU\Software\Microsoft\Outlook"));
        assert!(!registry_allowed(r"HKLM\SOFTWARE\Microsoft\Windows"));
        assert!(!registry_allowed(r"HKCU\Software\Mozilla"));
        assert!(!registry_allowed(r"HKLM\SYSTEM\CurrentControlSet\Services\X"));
        assert!(!registry_allowed(r"HKCU\Software\A\B\C"));
        assert!(!registry_allowed(r"HKCR\Software\X"));
    }

    #[test]
    fn path_rules() {
        let program_files = crate::process::program_files();
        let appdata = env_dir("APPDATA").unwrap();
        assert!(path_allowed(Kind::Folder, &program_files.join("obs-studio")));
        assert!(path_allowed(Kind::Folder, &appdata.join("Mozilla").join("Firefox")));
        // Kořen, chráněné názvy, příliš hluboko, mimo kořeny, „..“
        assert!(!path_allowed(Kind::Folder, &program_files));
        assert!(!path_allowed(Kind::Folder, &program_files.join("Common Files")));
        assert!(!path_allowed(Kind::Folder, &appdata.join("Microsoft")));
        assert!(!path_allowed(Kind::Folder, &appdata.join("a").join("b").join("c")));
        assert!(!path_allowed(Kind::Folder, Path::new(r"C:\Windows\System32\drivers")));
        assert!(!path_allowed(Kind::Folder, &appdata.join("..").join("Local")));
        // Soubor jen jako zástupce v nabídce Start / na ploše
        assert!(!path_allowed(Kind::File, &appdata.join("OBS.lnk")));
        let start_menu = appdata.join(r"Microsoft\Windows\Start Menu\Programs");
        assert!(path_allowed(Kind::File, &start_menu.join("OBS Studio.lnk")));
        assert!(!path_allowed(Kind::File, &start_menu.join("setup.exe")));
    }

    /// Odkaz kdekoli v cestě (ne jen na konci) povýšené mazání zastaví.
    #[test]
    fn links_in_parent_folders() {
        let root = std::env::temp_dir().join(format!("hubget-links-{}", std::process::id()));
        let real = root.join("real").join("vendor").join("app");
        std::fs::create_dir_all(&real).unwrap();
        let link = root.join("link");
        // Junction jde vytvořit bez práv správce
        let mut mklink = hidden_command(&system_tool("cmd.exe").to_string_lossy());
        mklink.args(["/D", "/C", "mklink", "/J"]).arg(&link).arg(root.join("real"));
        assert!(mklink.status().unwrap().success());
        let through = link.join("vendor").join("app");
        assert!(through.is_dir());
        assert!(hold_parents(&through).is_none());
        assert!(elevated_delete_one(&Item { kind: Kind::Folder, path: through.to_string_lossy().into_owned() }).is_err());
        {
            // Nadřazenou složku po dobu mazání nejde přejmenovat (a nahradit odkazem)
            let held = hold_parents(&real).expect("bez odkazů");
            assert!(held.len() >= 3);
            assert!(std::fs::rename(root.join("real").join("vendor"), root.join("real").join("jinam")).is_err());
            // Položka samotná se odstranit dá
            std::fs::rename(&real, root.join("odstraneno")).unwrap();
            std::fs::rename(root.join("odstraneno"), &real).unwrap();
        }
        std::fs::rename(root.join("real").join("vendor"), root.join("real").join("jinam")).unwrap();
        let _ = std::fs::remove_dir(&link);
        let _ = std::fs::remove_dir_all(&root);
    }

    /// Smaže se právě ověřený objekt: po otevření ho nejde vyměnit, přesouvá se přes handle a cesta,
    /// která vede jinam (odkaz, jiný název), neprojde.
    #[test]
    fn checked_item_is_the_deleted_one() {
        let root = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        let root = PathBuf::from(root.to_string_lossy().trim_start_matches(r"\\?\")).join(format!("hubget-checked-{}", std::process::id()));
        let app = root.join("vendor").join("app");
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("data.txt"), b"moje").unwrap();

        let checked = open_checked(&app).unwrap();
        assert_eq!(final_path(&checked).map(|p| p.to_lowercase()), Some(app.to_string_lossy().to_lowercase()));
        // Jiný program položku mezitím nevymění
        assert!(std::fs::rename(&app, root.join("vendor").join("jinam")).is_err());
        let sid = crate::startup::current_user_sid().unwrap();
        let aside = move_aside(checked, &app, &format!("D:P(A;OICI;FA;;;{sid})")).unwrap();
        // … a co na její místo vznikne potom, se nesmaže
        std::fs::create_dir(&app).unwrap();
        assert!(aside.item.starts_with(&aside.folder) && aside.folder.parent() == app.parent());
        assert_eq!(std::fs::read(aside.item.join("data.txt")).unwrap(), b"moje");
        assert!(app.is_dir() && !app.join("data.txt").exists());
        // Chráněnou složku do konce mazání nikdo nepřejmenuje, položku z ní ale smazat jde
        assert!(std::fs::rename(&aside.folder, root.join("vendor").join("jinam")).is_err());
        std::fs::rename(&aside.item, root.join("kos")).unwrap();
        drop(aside.held);
        std::fs::remove_dir(&aside.folder).unwrap();

        // Odkaz na konci cesty i cesta přes odkaz (skutečná cesta nesouhlasí)
        let link = root.join("odkaz");
        let mut mklink = hidden_command(&system_tool("cmd.exe").to_string_lossy());
        mklink.args(["/D", "/C", "mklink", "/J"]).arg(&link).arg(root.join("vendor"));
        assert!(mklink.status().unwrap().success());
        assert!(open_checked(&link).is_err() && open_checked(&link.join("app")).is_err());
        assert!(open_checked(&root.join("neni")).is_err());
        // Dočasnou složku uživatele může vyměnit i běžný program, složku Windows ne
        assert!(!crate::admin_task::acl::irreplaceable(&app));
        assert!(crate::admin_task::acl::irreplaceable(&system_tool("WindowsPowerShell")));
        let _ = std::fs::remove_dir(&link);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn stamp_format() {
        let stamp = utc_stamp();
        assert_eq!(stamp.len(), 19);
        assert!(stamp.starts_with("20"));
        assert_eq!(safe_file_name("OBS: Studio?"), "OBS_ Studio_");
    }
}
