//! winget.
//!
//! - Stav, nainstalované balíčky, hledání a verze: PowerShell modul
//!   Microsoft.WinGet.Client – strukturovaná data nezávislá na jazyce Windows.
//! - Instalace, aktualizace, odinstalace a stažení: winget CLI – průběh
//!   stahování z výstupu a výsledek z návratového kódu (HRESULT).

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use crate::operations::{
    self, InstallOptions, Kind, OpEvent, OperationRequest, OperationResult, Prefetch, Spec, Verdict,
};
use crate::apps;
use crate::arp;
use crate::disk;
use crate::powershell::{self, ps_string};
use crate::process::{self, background, hidden_command};

const MODULE: &str = "Microsoft.WinGet.Client";
/// Výpis nainstalovaných a hledání (první volání otevírá zdroj winget).
const QUERY_TIMEOUT: Duration = Duration::from_secs(90);
/// Instalace modulu z PowerShell Gallery.
const SETUP_TIMEOUT: Duration = Duration::from_secs(600);
/// Nejvýš tolik výsledků hledání.
const SEARCH_LIMIT: u32 = 60;

/// winget.exe – vlastní cesta z Nastavení (je-li povolena), alias aplikace
/// „App Installer“ ve WindowsApps, jinak z PATH.
pub(crate) fn winget_exe() -> String {
    if let Some(custom) = crate::security::manager_path("winget", &["winget.exe"]) {
        return custom.to_string_lossy().into_owned();
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        let alias = Path::new(&local).join(r"Microsoft\WindowsApps\winget.exe");
        if alias.exists() {
            return alias.to_string_lossy().into_owned();
        }
    }
    "winget".into()
}

/// Verze winget CLI („v1.29.380“ → „1.29.380“), None = winget chybí.
fn cli_version() -> Option<String> {
    let mut command = hidden_command(&winget_exe());
    command.arg("--version");
    let output = process::run(command, Duration::from_secs(20)).ok()?;
    let version = output.stdout.trim().trim_start_matches('v').to_string();
    (output.code == 0 && !version.is_empty()).then_some(version)
}

/// Pole řetězců z odpovědi PowerShellu (prázdné hodnoty vynechá).
fn strings(value: serde_json::Value) -> Vec<String> {
    serde_json::from_value::<Vec<Option<String>>>(value)
        .unwrap_or_default()
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .collect()
}

// ── Stav a instalace modulu ──────────────────────────────────────────────

#[derive(Serialize)]
pub struct Status {
    available: bool,
    version: Option<String>,
}

/// winget je použitelný, pokud je nainstalované CLI i PowerShell modul.
#[tauri::command]
pub async fn winget_status() -> Result<Status, String> {
    background(|| {
        let version = cli_version();
        let module = powershell::call(
            &format!("[string](Get-Module -ListAvailable {MODULE} | Sort-Object Version -Descending | Select-Object -First 1).Version"),
            QUERY_TIMEOUT,
        )
        .map(strings)
        .unwrap_or_default();
        Ok(Status { available: version.is_some() && !module.is_empty(), version })
    })
    .await
}

/// Nainstaluje modul Microsoft.WinGet.Client pro aktuálního uživatele
/// a případně opraví / doinstaluje samotný winget.
const SETUP_SCRIPT: &str = r#"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
if (-not (Get-Module -ListAvailable Microsoft.WinGet.Client)) {
  if (-not (Get-PackageProvider -ListAvailable -Name NuGet -ErrorAction SilentlyContinue)) {
    Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Scope CurrentUser -Force | Out-Null
  }
  Install-Module -Name Microsoft.WinGet.Client -Repository PSGallery -Scope CurrentUser -Force -AllowClobber
}
Import-Module Microsoft.WinGet.Client
if (-not (Get-Command winget.exe -ErrorAction SilentlyContinue)) { Repair-WinGetPackageManager -Latest | Out-Null }
"#;

#[tauri::command]
pub async fn winget_setup() -> Result<(), String> {
    // Firemní zásady: povolené zdroje (org_policy.rs)
    crate::org_policy::check_setup("winget")?;
    background(|| powershell::call(SETUP_SCRIPT, SETUP_TIMEOUT).map(|_| ())).await
}

/// Načte modul hned po startu aplikace, ať první výpis nečeká na start PowerShellu.
pub fn warm_up() {
    std::thread::spawn(|| {
        let _ = powershell::call(&format!("Import-Module {MODULE}"), QUERY_TIMEOUT);
    });
}

// ── Nainstalované, hledání, verze ────────────────────────────────────────

#[derive(Deserialize)]
struct PsInstalled {
    id: String,
    name: String,
    version: String,
    source: String,
    update: String,
}

/// Nainstalovaný balíček; `winget_source` je „winget“, „msstore“, nebo None
/// u programů nainstalovaných mimo winget (původ určí frontend).
/// `disk_location` má program nalezený jen podle složky na disku (id „DISK\<složka>“),
/// `game_store` herní obchod u hry mimo Steam (ea, gog, ubisoft, battlenet, epic – frontend ji ukáže jako hru z něj).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    package_id: String,
    name: String,
    installed_version: String,
    available_version: Option<String>,
    winget_source: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    disk_location: Option<String>,
    /// Program rozbalený na ploše (Tor Browser): verze z jeho souborů, aktualizace
    /// instalací nové verze přes winget, odinstalace = složka do Koše.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    portable: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    game_store: Option<&'static str>,
    /// Kdy byl program nainstalován (ms od 1. 1. 1970) – řazení Nově nainstalované.
    #[serde(skip_serializing_if = "Option::is_none")]
    installed_at: Option<i64>,
}

/// Nainstalované programy; `registry_only` = výpis wingetu selhal a jsou jen podle registru.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledList {
    packages: Vec<Installed>,
    registry_only: bool,
}

impl Installed {
    fn from_winget(p: PsInstalled) -> Self {
        // Verzi, kterou winget nezjistil, hlásí jako „Unknown“. Taková aplikace
        // vypadá vždy zastarale a ani po aktualizaci verzi nezíská – aktualizace
        // se proto nenabízí (stejně jako `winget upgrade` bez --include-unknown).
        let unknown = p.version.eq_ignore_ascii_case("unknown");
        Installed {
            installed_version: if unknown { String::new() } else { p.version },
            available_version: (!unknown && !p.update.is_empty()).then_some(p.update),
            winget_source: (!p.source.is_empty()).then_some(p.source),
            package_id: p.id,
            name: p.name,
            disk_location: None,
            portable: false,
            game_store: None,
            installed_at: None,
        }
    }

    /// Program ze záznamu v registru – se stejným id, jaké by vypsal winget.
    fn from_arp(entry: &arp::ArpEntry) -> Self {
        Installed {
            package_id: entry.winget_id(),
            name: entry.name.clone(),
            installed_version: entry.version.clone(),
            available_version: None,
            winget_source: None,
            disk_location: None,
            portable: false,
            game_store: entry.game_store(),
            installed_at: entry.installed_at,
        }
    }

    fn from_disk(app: disk::DiskApp) -> Self {
        let location = app.folder.to_string_lossy().into_owned();
        Installed {
            package_id: format!(r"DISK\{location}"),
            name: app.name,
            // Verzi zná jen program rozbalený na ploše (frontend podle ní nabídne aktualizaci)
            installed_version: if app.desktop { disk::portable_version(&app.folder) } else { String::new() },
            available_version: None,
            winget_source: None,
            disk_location: Some(location),
            portable: app.desktop,
            game_store: None,
            // Program bez záznamu v registru: kdy vznikla jeho složka
            installed_at: std::fs::metadata(&app.folder)
                .and_then(|meta| meta.created())
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|age| age.as_millis() as i64),
        }
    }

    /// Hra z Epic Games (v registru není – games.rs). Aktualizuje ji Epic sám.
    fn from_epic(game: &crate::games::EpicGame) -> Self {
        Installed {
            package_id: game.package_id(),
            name: game.name.clone(),
            installed_version: game.version.clone(),
            available_version: None,
            winget_source: None,
            disk_location: None,
            portable: false,
            game_store: Some("epic"),
            installed_at: game.installed_at,
        }
    }
}

/// Výpis Get-WinGetPackage. Smyčka foreach je proti ForEach-Object zhruba dvakrát
/// rychlejší. IsUpdateAvailable stojí ~1,6 ms na balíček – ptát se jen balíčků se
/// zdrojem (winget, msstore); programy mimo winget (2/3 seznamu) aktualizaci mít
/// nemůžou. Celkem ~0,9 s místo ~1,4 s. Chyba jednoho zdroje (msstore bez souhlasu
/// s podmínkami, výpadek sítě) ani jednoho balíčku nesmí shodit celý výpis.
fn winget_list() -> Result<Vec<PsInstalled>, String> {
    let script = format!(
        "Import-Module {MODULE}; foreach ($p in Get-WinGetPackage -ErrorAction SilentlyContinue) {{ $source = [string]$p.Source; \
         [pscustomobject]@{{ id = [string]$p.Id; name = [string]$p.Name; version = [string]$p.InstalledVersion; source = $source; \
         update = $(if ($source) {{ try {{ if ($p.IsUpdateAvailable) {{ [string]@($p.AvailableVersions)[0] }} else {{ '' }} }} catch {{ '' }} }} else {{ '' }}) }} }}"
    );
    let items: Vec<PsInstalled> =
        serde_json::from_value(powershell::call(&script, QUERY_TIMEOUT)?).map_err(|e| e.to_string())?;
    // Prázdný výpis znamená, že winget nic nenačetl (v registru je vždy aspoň něco)
    if items.is_empty() {
        return Err("Get-WinGetPackage nevrátil žádné balíčky".into());
    }
    Ok(refresh_changed(items))
}

/// Aktualizace MSIX, které winget jen připravil: balíček používá běžící proces (ChatGPT
/// svou službu Windows, která běží od startu počítače), registrace nové verze selže
/// s 0x80073D02 a winget přesto skončí úspěchem („Restart the application to complete the
/// upgrade“). Nová verze se použije až po zavření aplikace nebo restartu počítače – do té
/// doby by HubGet tutéž aktualizaci nabízel pořád dokola. Ukládá se do `pending-updates.json`
/// v datech aplikace i s časem startu počítače: platí i po restartu HubGetu, po restartu
/// počítače se zahodí (vypnutí s rychlým spuštěním Windows služby nezastaví ani čas startu nezmění).
static PENDING: Mutex<Option<Pending>> = Mutex::new(None);

#[derive(Default, Serialize, Deserialize)]
struct Pending {
    /// Start počítače (s od 1970), ke kterému záznamy patří.
    boot: u64,
    /// Id balíčku malými písmeny → připravená verze.
    packages: BTreeMap<String, String>,
}

fn pending_file(app: &AppHandle) -> Option<PathBuf> {
    Some(app.path().app_local_data_dir().ok()?.join("pending-updates.json"))
}

/// Start počítače podle doby běhu Windows (s od 1970).
fn boot_time() -> u64 {
    // SAFETY: GetTickCount64 nemá parametry ani vedlejší účinky
    let uptime = unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    now.saturating_sub(uptime) / 1000
}

/// Připravené aktualizace z tohoto startu počítače (ze souboru se načtou při prvním použití).
fn with_pending<T>(app: &AppHandle, f: impl FnOnce(&mut Pending) -> T) -> T {
    with_pending_in(pending_file(app).as_deref(), f)
}

fn with_pending_in<T>(file: Option<&Path>, f: impl FnOnce(&mut Pending) -> T) -> T {
    let mut guard = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    let pending = guard.get_or_insert_with(|| {
        file.and_then(|file| std::fs::read(file).ok()).and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    });
    // Hodiny se při synchronizaci času posunou o pár sekund – jiný start je jiný o víc
    let boot = boot_time();
    if pending.boot.abs_diff(boot) > 120 {
        *pending = Pending { boot, packages: BTreeMap::new() };
    }
    f(pending)
}

fn remember_pending(app: &AppHandle, package_id: &str, version: String) {
    remember_pending_in(pending_file(app).as_deref(), package_id, version);
}

fn remember_pending_in(file: Option<&Path>, package_id: &str, version: String) {
    let json = with_pending_in(file, |pending| {
        pending.packages.insert(package_id.to_lowercase(), version);
        serde_json::to_vec(pending)
    });
    if let (Some(file), Ok(json)) = (file, json) {
        let _ = file.parent().map(std::fs::create_dir_all);
        let _ = std::fs::write(file, json);
    }
}

/// Aktualizaci, kterou winget jen připravil (Pending), znovu nenabízet.
fn hide_pending(mut items: Vec<PsInstalled>, pending: &BTreeMap<String, String>) -> Vec<PsInstalled> {
    if !pending.is_empty() {
        for item in &mut items {
            if pending.get(&item.id.to_lowercase()).is_some_and(|version| *version == item.update) {
                item.update.clear();
            }
        }
    }
    items
}

/// Balíčky, které od spuštění HubGetu změnila jeho operace (nebo se po chybě „není
/// co aktualizovat“ ukázaly jako aktuální). Modul čte přes server wingetu
/// (WindowsPackageManagerServer), který běží s HubGetem a u aplikací MSIX drží
/// nainstalovanou verzi z doby svého spuštění: Affinity aktualizovaná na 3.3.3
/// v něm zůstala na 3.3.1 s nabízenou aktualizací a další pokus winget odmítl
/// (0x8A15002B). Stav těchto balíčků se proto ověřuje přes winget CLI.
static CHANGED: Mutex<BTreeSet<String>> = Mutex::new(BTreeSet::new());

fn mark_changed(package_id: &str) {
    CHANGED.lock().unwrap_or_else(|e| e.into_inner()).insert(package_id.to_string());
}

/// Balíček podle winget CLI: název, nainstalovaná a nabízená verze, zdroj.
#[derive(Debug, PartialEq)]
struct Listed {
    name: String,
    version: String,
    available: Option<String>,
    source: Option<String>,
}

/// winget 0x8A150014 – žádný nainstalovaný balíček neodpovídá (APPINSTALLER_CLI_ERROR_NO_APPLICATIONS_FOUND).
const NO_APPLICATIONS_FOUND: u32 = 0x8A15_0014;

/// Stav balíčku podle `winget list --id … --exact` – CLI čte nainstalované aplikace
/// pokaždé znovu (~1 s). Some(None) = není nainstalovaný, None = nepodařilo se zjistit.
fn cli_listed(package_id: &str) -> Option<Option<Listed>> {
    if !safe_show_arg(package_id) {
        return None;
    }
    let mut command = hidden_command(&winget_exe());
    command.args(["list", "--id", package_id, "--exact", "--accept-source-agreements", "--disable-interactivity"]);
    let output = process::run(command, Duration::from_secs(60)).ok()?;
    match output.code as u32 {
        0 => parse_list(&output.stdout, package_id).map(Some),
        NO_APPLICATIONS_FOUND => Some(None),
        _ => None,
    }
}

/// Řádek balíčku z tabulky `winget list`: „Název  Id  Verze  [Dostupná]  [Zdroj]“.
/// Záhlaví je v jazyce wingetu, řádky s daty ne. Zkrácené id nebo verzi („…“)
/// ani rozsah verzí („< 2.0“) za nainstalovanou verzi brát nejde.
fn parse_list(stdout: &str, package_id: &str) -> Option<Listed> {
    // Před tabulkou bývá animace průběhu oddělená \r
    stdout.lines().filter_map(|line| line.rsplit('\r').next()).find_map(|line| {
        let tokens: Vec<&str> = line.split_whitespace().collect();
        let at = tokens.iter().position(|token| token.eq_ignore_ascii_case(package_id))?;
        let version = *tokens.get(at + 1)?;
        if version.starts_with(['<', '>']) || version.ends_with('…') {
            return None;
        }
        let (available, source) = match &tokens[at + 2..] {
            [available, source] => (Some(*available), Some(*source)),
            [single] if single.starts_with(|c: char| c.is_ascii_digit()) => (Some(*single), None),
            [source] => (None, Some(*source)),
            _ => (None, None),
        };
        Some(Listed {
            name: tokens[..at].join(" "),
            version: version.to_string(),
            available: available.map(str::to_string),
            source: source.map(str::to_string),
        })
    })
}

/// Výpis ze serveru wingetu opraví podle winget CLI u balíčků z CHANGED (ověření
/// běží souběžně). Balíček, u kterého se výpis s CLI shoduje, se dál neověřuje –
/// server změnu zachytil (programy z registru) nebo se mezitím spustil znovu.
fn refresh_changed(items: Vec<PsInstalled>) -> Vec<PsInstalled> {
    let ids: Vec<String> = CHANGED.lock().unwrap_or_else(|e| e.into_inner()).iter().cloned().collect();
    if ids.is_empty() {
        return items;
    }
    let fresh: Vec<(String, Option<Option<Listed>>)> = std::thread::scope(|scope| {
        let checks: Vec<_> = ids.iter().map(|id| (id, scope.spawn(move || cli_listed(id)))).collect();
        checks.into_iter().map(|(id, check)| (id.clone(), check.join().ok().flatten())).collect()
    });
    let (items, settled) = apply_fresh(items, fresh);
    let mut changed = CHANGED.lock().unwrap_or_else(|e| e.into_inner());
    for id in &settled {
        changed.remove(id);
    }
    items
}

/// Opraví výpis podle čerstvého stavu z CLI; vrátí i balíčky, u kterých se výpis s CLI shoduje.
fn apply_fresh(mut items: Vec<PsInstalled>, fresh: Vec<(String, Option<Option<Listed>>)>) -> (Vec<PsInstalled>, Vec<String>) {
    let mut settled = Vec::new();
    for (id, state) in fresh {
        // Nezjištěno – výpis zůstane, jak je
        let Some(state) = state else { continue };
        let at = items.iter().position(|p| p.id.eq_ignore_ascii_case(&id));
        match (at, state) {
            (None, None) => settled.push(id),
            // Odinstalovaná aplikace MSIX, kterou server pořád vypisuje
            (Some(i), None) => {
                items.remove(i);
            }
            (Some(i), Some(listed)) => {
                let item = &mut items[i];
                let update = listed.available.unwrap_or_default();
                if item.version == listed.version && item.update == update {
                    settled.push(id);
                } else {
                    item.version = listed.version;
                    item.update = update;
                }
            }
            // Server ji vypisuje pod jiným id (aplikace ze Storu bez spárování) – nepřidávat podruhé
            (None, Some(listed)) if items.iter().any(|p| p.name.eq_ignore_ascii_case(&listed.name)) => settled.push(id),
            // Nově nainstalovaná aplikace MSIX, kterou server ještě nevidí
            (None, Some(listed)) => items.push(PsInstalled {
                name: if listed.name.is_empty() || listed.name.ends_with('…') { id.clone() } else { listed.name },
                id,
                version: listed.version,
                source: listed.source.unwrap_or_default(),
                update: listed.available.unwrap_or_default(),
            }),
        }
    }
    (items, settled)
}

/// Je balíček z wingetu v systému opravdu? Aplikace ze Storu (MSIX v Programech
/// a funkcích nejsou) a balíčky bez záznamu v registru ověřit nejde a zůstanou;
/// jinak musí mít aspoň jeden záznam, jehož spustitelný soubor na disku existuje
/// (pozůstatky po odinstalaci se nepočítají).
fn verified(p: &PsInstalled, registry: &arp::Registry) -> bool {
    if p.source == "msstore" {
        return true;
    }
    let version = if p.version.eq_ignore_ascii_case("unknown") { "" } else { &p.version };
    let entries = registry.matching(&p.id, &p.name, version);
    entries.is_empty() || entries.iter().any(|entry| !arp::is_leftover(entry))
}

/// Kdy byl balíček nainstalován – nejnovější z jeho záznamů v registru (balíčky ze Storu záznam nemají).
fn installed_at(p: &PsInstalled, registry: &arp::Registry) -> Option<i64> {
    let version = if p.version.eq_ignore_ascii_case("unknown") { "" } else { &p.version };
    registry.matching(&p.id, &p.name, version).iter().filter_map(|entry| entry.installed_at).max()
}

/// Hra z herního obchodu (EA app, GOG, Ubisoft Connect, Battle.net)? Jen programy mimo winget
/// (id „ARP\…“), podle jejich záznamu v registru.
fn game_store_of(p: &PsInstalled, registry: &arp::Registry) -> Option<&'static str> {
    if !p.source.is_empty() {
        return None;
    }
    let version = if p.version.eq_ignore_ascii_case("unknown") { "" } else { &p.version };
    registry.matching(&p.id, &p.name, version).iter().find_map(|entry| entry.game_store())
}

/// Nainstalované programy ve třech úrovních:
///  1. winget (Get-WinGetPackage) – balíčky wingetu a Storu i programy z registru,
///     každý ověřený v registru a na disku,
///  2. když výpis wingetu selže (chybí modul, rozbitý zdroj, jiná verze wingetu),
///     přímo registr (HKLM i HKCU) – programy, jejichž spustitelný soubor existuje,
///  3. hry z Epic Games podle manifestů Epicu (games.rs – do registru se nezapisují),
///  4. programy, které nezná winget ani registr, podle složek na disku (disk.rs) –
///     jen se zástupcem v nabídce Start, který odliší instalaci od složky
///     ponechané odinstalátorem.
#[tauri::command]
pub async fn winget_installed(app: AppHandle) -> Result<InstalledList, String> {
    background(move || {
        let mut registry_only = false;
        let pending = with_pending(&app, |pending| pending.packages.clone());
        let registry = arp::Registry::load();
        let mut items: Vec<Installed> = match winget_list() {
            Ok(items) => hide_pending(items, &pending)
                .into_iter()
                .filter(|p| verified(p, &registry))
                .map(|p| {
                    let game_store = game_store_of(&p, &registry);
                    let installed_at = installed_at(&p, &registry);
                    Installed { game_store, installed_at, ..Installed::from_winget(p) }
                })
                .collect(),
            Err(error) => {
                eprintln!("Výpis wingetu selhal, nainstalované podle registru: {error}");
                registry_only = true;
                registry.installed().into_iter().map(Installed::from_arp).collect()
            }
        };
        let mut known: HashSet<String> = items.iter().map(|item| arp::name_key(&item.name)).collect();
        // Hry z Epicu: jen ty, které registr nezná (některé vydavatelé zapíší i tam), a jejich složky
        // hledání na disku přeskočí – hra by jinak byla podruhé jako program na disku
        let mut folders = registry.folders();
        for game in crate::games::epic_games() {
            folders.push(arp::folder_key(&game.folder));
            if known.insert(arp::name_key(&game.name)) {
                items.push(Installed::from_epic(&game));
            }
        }
        let found = disk::scan(&folders, &known);
        if !found.is_empty() {
            let targets = apps::launch_targets(Duration::from_secs(60)).unwrap_or_default();
            items.extend(disk::with_shortcut(found, &targets).into_iter().map(Installed::from_disk));
        }
        Ok(InstalledList { packages: items, registry_only })
    })
    .await
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    #[serde(alias = "id")]
    package_id: String,
    name: String,
    version: String,
}

/// Pořadí posledního hledání – starší hledání, které ještě čeká, se přeskočí.
static SEARCH_SEQ: AtomicU64 = AtomicU64::new(0);

/// Hledání vrací jen id a název. Vlastnost Version by u každého výsledku stáhla
/// údaje o verzích z CDN wingetu (zdroj stahuje verze až na vyžádání): 60 výsledků
/// = 15–30 s, po kterou by sdílený PowerShell blokoval i výpis nainstalovaných.
/// Samotné hledání v místním indexu trvá ~0,1 s; verze známých balíčků má katalog
/// a konkrétní verze nabídne až detail (winget_versions).
#[tauri::command]
pub async fn winget_search(query: String) -> Result<Vec<Found>, String> {
    let seq = SEARCH_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    background(move || {
        let script = format!(
            "Import-Module {MODULE}; Find-WinGetPackage -Query {} -Source winget -Count {SEARCH_LIMIT} | ForEach-Object {{ \
             [pscustomobject]@{{ id = [string]$_.Id; name = [string]$_.Name; version = '' }} }}",
            ps_string(query.trim())
        );
        let value = powershell::call_unless(&script, QUERY_TIMEOUT, || SEARCH_SEQ.load(Ordering::SeqCst) != seq)?;
        serde_json::from_value(value).map_err(|e| e.to_string())
    })
    .await
}

/// Dostupné verze balíčku od nejnovější.
#[tauri::command]
pub async fn winget_versions(package_id: String) -> Result<Vec<String>, String> {
    background(move || {
        let script = format!(
            "Import-Module {MODULE}; @((Find-WinGetPackage -Id {} -MatchOption EqualsCaseInsensitive -Source winget | \
             Select-Object -First 1).AvailableVersions) | ForEach-Object {{ [string]$_ }}",
            ps_string(&package_id)
        );
        Ok(strings(powershell::call(&script, QUERY_TIMEOUT)?))
    })
    .await
}

// ── Mezipaměť ────────────────────────────────────────────────────────────

/// winget si stahuje instalátory a manifesty do %TEMP%\WinGet.
fn cache_dir() -> PathBuf {
    std::env::temp_dir().join("WinGet")
}

fn dir_size(path: &Path) -> u64 {
    std::fs::read_dir(path)
        .map(|entries| {
            entries
                .flatten()
                .map(|entry| match entry.file_type() {
                    Ok(t) if t.is_dir() => dir_size(&entry.path()),
                    Ok(_) => entry.metadata().map(|m| m.len()).unwrap_or(0),
                    Err(_) => 0,
                })
                .sum()
        })
        .unwrap_or(0)
}

#[derive(Serialize)]
pub struct CacheInfo {
    size: u64,
}

#[tauri::command]
pub async fn winget_cache() -> Result<Option<CacheInfo>, String> {
    background(|| Ok(Some(CacheInfo { size: dir_size(&cache_dir()) }))).await
}

/// Smaže obsah mezipaměti; právě používané soubory přeskočí.
#[tauri::command]
pub async fn winget_clear_cache() -> Result<(), String> {
    background(|| {
        if let Ok(entries) = std::fs::read_dir(cache_dir()) {
            for entry in entries.flatten() {
                let path = entry.path();
                let _ = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
            }
        }
        Ok(())
    })
    .await
}

// ── Operace ──────────────────────────────────────────────────────────────

/// Aplikace z Microsoft Storu mají id produktu bez tečky („9NKSQGP7F2NH“,
/// „XP89DCGQ3K6VLD“); balíčky z repozitáře wingetu mají vždy tvar
/// Vydavatel.Balíček. Podle toho se volí zdroj (import ze `winget export`).
pub fn is_store_id(id: &str) -> bool {
    !id.contains('.') && (12..=14).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric())
}

/// Argumenty winget CLI pro operaci – stejné volby jako příkaz, který si
/// uživatel může zkopírovat (sourceCommand ve frontendu).
fn operation_args(request: &OperationRequest, downloads: &Path) -> Vec<String> {
    let default_options = InstallOptions::default();
    let options = request.options.as_ref().unwrap_or(&default_options);
    let id = request.package_id.as_str();
    let source = if is_store_id(id) { "msstore" } else { "winget" };
    let downloads = downloads.to_string_lossy();
    let mut args: Vec<String> = Vec::new();
    let mut push = |items: &[&str]| args.extend(items.iter().map(|s| s.to_string()));

    match request.kind {
        Kind::Install => {
            push(&["install", "--id", id, "--exact", "--source", source]);
            push(&[if options.interactive { "--interactive" } else { "--silent" }]);
        }
        // --include-unknown: i balíčky, u kterých winget nezná nainstalovanou verzi
        Kind::Update => {
            push(&["upgrade", "--id", id, "--exact", "--include-unknown"]);
            push(&[if options.interactive { "--interactive" } else { "--silent" }]);
        }
        Kind::Uninstall => push(&["uninstall", "--id", id, "--exact", "--silent"]),
        // MSI a MSIX opraví Windows, instalátor EXE winget spustí s parametry opravy z manifestu
        Kind::Repair => push(&["repair", "--id", id, "--exact", "--silent"]),
        Kind::Download => {
            push(&["download", "--id", id, "--exact", "--source", source]);
            push(&["--download-directory", downloads.as_ref()]);
        }
    }

    // Volby instalace (a u stažení výběr instalátoru); uložené volby aplikace platí i pro aktualizace
    if matches!(request.kind, Kind::Install | Kind::Download) {
        if let Some(version) = request.version.as_deref().filter(|v| !v.is_empty()) {
            push(&["--version", version]);
        }
    }
    if matches!(request.kind, Kind::Install | Kind::Update | Kind::Download) {
        if let Some(arch) = options.architecture.as_deref().filter(|a| matches!(*a, "x64" | "x86" | "arm64")) {
            push(&["--architecture", arch]);
        }
        if let Some(scope) = options.scope.as_deref().filter(|s| matches!(*s, "user" | "machine")) {
            push(&["--scope", scope]);
        }
    }
    if matches!(request.kind, Kind::Install | Kind::Update) {
        // U aktualizace aplikace ve vlastní složce zůstane tam, kde je
        if let Some(location) = options.location.as_deref().filter(|l| !l.is_empty()) {
            push(&["--location", location]);
        }
        // Vlastní parametry (jen s povolením v Nastavení) a parametry z voleb HubGetu
        if let Some(custom) = options.combined_args() {
            push(&["--custom", custom.as_str()]);
        }
        if options.skip_hash {
            push(&["--ignore-security-hash"]);
        }
    }
    if request.kind == Kind::Update && options.uninstall_previous {
        push(&["--uninstall-previous"]);
    }

    if request.kind != Kind::Uninstall {
        push(&["--accept-package-agreements"]);
    }
    push(&["--accept-source-agreements", "--disable-interactivity"]);
    args
}

/// Průběh stahování z řádku výstupu wingetu:
/// „██████▒▒▒▒  12.0 MB / 40.2 MB“, „████▒▒  45%“ nebo jen pruh.
fn parse_progress(line: &str) -> Option<f64> {
    fn bytes(number: &str, unit: &str) -> Option<f64> {
        let value: f64 = number.replace(',', ".").parse().ok()?;
        let multiplier = match unit.to_ascii_uppercase().as_str() {
            "B" => 1.0,
            "KB" | "KIB" => 1024.0,
            "MB" | "MIB" => 1024.0 * 1024.0,
            "GB" | "GIB" => 1024.0 * 1024.0 * 1024.0,
            _ => return None,
        };
        Some(value * multiplier)
    }

    if let Some((left, right)) = line.rsplit_once(" / ") {
        let left: Vec<&str> = left.split_whitespace().collect();
        let right: Vec<&str> = right.split_whitespace().collect();
        if let ([.., number, unit], [total, total_unit, ..]) = (left.as_slice(), right.as_slice()) {
            if let (Some(done), Some(total)) = (bytes(number, unit), bytes(total, total_unit)) {
                if total > 0.0 {
                    return Some((done / total * 100.0).clamp(0.0, 100.0));
                }
            }
        }
    }
    if let Some(percent) = line.split_whitespace().last().and_then(|w| w.strip_suffix('%')) {
        if let Ok(value) = percent.replace(',', ".").parse::<f64>() {
            if (0.0..=100.0).contains(&value) {
                return Some(value);
            }
        }
    }
    let full = line.chars().filter(|&c| c == '█').count();
    let empty = line.chars().filter(|&c| c == '▒').count();
    (full + empty >= 10).then(|| full as f64 / (full + empty) as f64 * 100.0)
}

/// Výklad návratového kódu wingetu (HRESULT, viz returnCodes.md v winget-cli).
fn interpret(kind: Kind, code: i32) -> Verdict {
    match code as u32 {
        0 => Verdict::success(false),
        // Dokončení vyžaduje restart (winget i instalátory MSI)
        0x8A15_0109 | 0x8A15_010B | 3010 | 1641 => Verdict::success(true),
        // Instalace už nainstalovaného balíčku bez novější verze – cíl je splněn
        0x8A15_0061 | 0x8A15_010D | 0x8A15_002B if kind == Kind::Install => Verdict::success(false),
        // Instalátor zrušil uživatel / odmítnutý dialog UAC instalátoru
        0x8A15_010C | 1223 | 0x8007_04C7 => Verdict::cancelled(),
        // Chyby, které často způsobí chybějící oprávnění: tichá odinstalace MSI
        // nainstalovaného pro všechny uživatele (msiexec 1603), instalátor bez práv
        0x8A15_0019 => Verdict::error("requiresAdmin").retry_elevated(),
        0x8A15_0030 => Verdict::error("uninstallFailed").retry_elevated(),
        // Oprava: instalátor bez opravy (EXE bez parametrů opravy v manifestu, přenosné balíčky)
        0x8A15_0079 | 0x8A15_007A | 0x8A15_007C => Verdict::error("repairUnsupported"),
        0x8A15_007B if kind == Kind::Repair => Verdict::error("repairFailed").retry_elevated(),
        // Oprava aplikace nainstalované jen pro uživatele nesmí běžet jako správce
        0x8A15_007D => Verdict::error("repairUserScope"),
        0x8A15_0006 => Verdict::error("installerFailed").retry_elevated(),
        // Balíček MSIX s vlastní službou Windows (ChatGPT s Codexem) zaregistruje jen správce:
        // „Administrator privileges required to install packaged service“
        0x8007_3D28 => Verdict::error("requiresAdmin").retry_elevated(),
        // Instalace MSI selhala – mj. aplikace pro všechny uživatele bez ALLUSERS=1 (viz winget_operation)
        MSI_INSTALL_FAILED => Verdict::error("installerFailed").retry_elevated(),
        other => Verdict::error(match other {
            // Odkaz na instalátor v manifestu nefunguje (HRESULT 0x8019xxxx = stav HTTP):
            // 403 Forbidden, 404 Not Found, 410 Gone – jiný zdroj instalace ho může mít
            0x8019_0193 | 0x8019_0194 | 0x8019_019A => "linkBroken",
            0x8019_0000..=0x8019_FFFF => "downloadFailed",
            0x8A15_0011 => "hashMismatch",
            0x8A15_0014 | 0x8A15_0017 => "notFound",
            0x8A15_0010 | 0x8A15_0113 => "noInstaller",
            0x8A15_002B => "noUpdate",
            0x8A15_0115 => "installerFailed",
            0x8A15_0008 | 0x8A15_002E => "downloadFailed",
            0x8A15_0107 => "network",
            0x8A15_0041 | 0x8A15_0046 => "agreements",
            0x8A15_002F => "uninstallFailed",
            0x8A15_0101 | 0x8A15_0103 => "inUse",
            // Soubory aplikace drží jiný program (OBS: virtuální kamera v prohlížeči) – viz running::file_users
            0x8A15_0111 => "inUseByOther",
            0x8A15_0102 => "busy",
            0x8A15_0104 | 0x8A15_0110 => "dependencies",
            0x8A15_0105 => "diskFull",
            0x8A15_010A => "restartFirst",
            0x8A15_010E => "downgrade",
            0x8A15_010F | 0x8A15_003A => "policy",
            0x8A15_0016 => "multiple",
            _ => "unknown",
        }),
    }
}

/// Spustí operaci; `id` přidělí frontend (pro zrušení přes cancel_operation).
#[tauri::command]
pub async fn winget_operation(
    app: AppHandle,
    id: String,
    request: OperationRequest,
    on_event: Channel<OpEvent>,
) -> Result<OperationResult, String> {
    // Firemní zásady: povolené zdroje a aplikace (org_policy.rs)
    crate::org_policy::check("winget", &request)?;
    // Začátek operace – odloženou registraci MSIX hledá protokol nasazení od této chvíle
    let started = std::time::Instant::now();
    // Program rozbalený na ploše (Tor Browser) winget po instalaci nevidí: aktualizace
    // = instalace nové verze (instalátor ji rozbalí do stejné složky), odinstalace =
    // jeho složka do Koše (obnovitelná). Složku najde backend sám podle názvu.
    let portable = if matches!(request.kind, Kind::Update | Kind::Uninstall) && !is_store_id(&request.package_id) {
        let (package_id, name) = (request.package_id.clone(), request.name.clone().unwrap_or_default());
        crate::process::background(move || Ok(is_portable(&package_id, &name))).await?
    } else {
        false
    };
    if portable && request.kind == Kind::Uninstall {
        let name = request.name.clone().unwrap_or_default();
        return crate::process::background(move || Ok(OperationResult::done(remove_portable(&name)))).await;
    }
    let request = if portable { OperationRequest { kind: Kind::Install, version: None, ..request } } else { request };
    if portable {
        // Z aktualizace je instalace – ta smí jen schválené aplikace
        crate::org_policy::check("winget", &request)?;
    }
    operations::notice_dropped_args(&request, &on_event);
    let downloads = app.path().download_dir().map_err(|e| e.to_string())?;
    let options = request.options.as_ref();
    // Instalátory se stahují do %TEMP%\WinGet\<id>.<verze>, u stažení případně rovnou do cíle
    let mut download_dirs = vec![cache_dir()];
    if request.kind == Kind::Download {
        download_dirs.push(downloads.clone());
    }
    // Instalátor stáhne předem HubGet (přesný průběh, bez zasekávání Delivery
    // Optimization); winget ho najde ve své pracovní složce – při instalaci,
    // aktualizaci i „Stáhnout instalátor“
    // (aplikace z Microsoft Storu stahuje Store sám – předstažení nemá smysl)
    let prefetch: Option<Box<dyn FnOnce() -> Option<Prefetch> + Send>> = match request.kind {
        Kind::Install | Kind::Update | Kind::Download if !is_store_id(&request.package_id) => {
            let args = show_args(&request);
            Some(Box::new(move || resolve_installer(&args)))
        }
        _ => None,
    };
    let (pre_command, post_command) = operations::custom_commands(&request);
    let args = operation_args(&request, &downloads);
    // Aplikace pro všechny uživatele (rozsah z voleb, jinak podle registru – čte se mimo vlákno
    // asynchronního běhu): aktualizace a odinstalace rovnou jako správce, bez neúspěšného prvního pokusu
    let scope = options.and_then(|o| o.scope.as_deref()).filter(|s| matches!(*s, "user" | "machine"));
    let machine = match (request.kind, scope) {
        (Kind::Update | Kind::Uninstall | Kind::Repair, Some(scope)) => scope == "machine",
        (Kind::Update | Kind::Uninstall | Kind::Repair, None) if !is_store_id(&request.package_id) => {
            let (package_id, name) = (request.package_id.clone(), request.name.clone());
            crate::process::background(move || Ok(machine_only(&package_id, name.as_deref()))).await?
        }
        _ => false,
    };
    // Instalátor MSI bez určeného rozsahu se spustí jen pro aktuálního uživatele a instalaci pro všechny
    // odmítne přepsat („This app is already installed for everyone… pass ALLUSERS=1“, msiexec 1603 →
    // winget 0x8A150049) – po této chybě se aktualizace zopakuje s `--custom ALLUSERS=1`.
    // Jen bez rozsahu zvoleného ve volbách (jinak ho určí winget).
    let retry_args = (request.kind == Kind::Update && machine && scope.is_none()).then(|| (MSI_INSTALL_FAILED as i32, with_custom(&args, "ALLUSERS=1")));
    let spec = Spec {
        program: winget_exe(),
        args,
        retry_args,
        kind: request.kind,
        elevated: options.is_some_and(|o| o.as_admin) || machine,
        background: request.background,
        interactive: options.is_some_and(|o| o.interactive) && matches!(request.kind, Kind::Install | Kind::Update),
        parse_progress,
        download_dirs,
        interpret,
        prefetch,
        pre_command,
        post_command,
        // Podpis staženého instalátoru: u instalace a aktualizace zjistit vydavatele a porovnat
        // s minulým (store/signers.ts); stažení instalátoru do Stažených souborů nic nespouští
        signer_check: matches!(request.kind, Kind::Install | Kind::Update).then(|| operations::SignerCheck {
            expected: options.and_then(|o| o.expected_signer.clone()),
            allow_unverified: options.is_some_and(|o| o.allow_unverified),
        }),
    };
    // Opakování po chybě „soubory aplikace drží jiný program“: po celou operaci ukončovat pomocné
    // procesy, které soubory znovu načtou (služba kamery v Edgi / Claude) – konec s operací
    let watch = options
        .is_some_and(|o| o.close_file_users)
        .then(|| crate::running::HolderWatch::start(request.package_id.clone(), request.name.clone().unwrap_or_default()));
    let mut result = operations::execute(id.clone(), spec, on_event.clone()).await?;
    drop(watch);
    if request.kind == Kind::Download {
        return Ok(result);
    }
    // Soubory aplikace drží jiný program – do chyby jeho název („Microsoft Edge, Claude“)
    if may_be_locked(request.kind, result.error_key()) {
        let (package_id, name) = (request.package_id.clone(), request.name.clone().unwrap_or_default());
        let names = background(move || Ok(crate::running::file_user_names(&crate::running::file_users(&package_id, &name)))).await?;
        if result.error_key() == Some("inUseByOther") {
            result = result.with_detail(names);
        } else if names.is_some() {
            result = result.with_error("inUseByOther", names);
        }
    }
    // „Není co aktualizovat“ (0x8A15002B): buď aplikace už nejnovější verzi má (nabídka vznikla
    // ze zastaralého stavu serveru wingetu, viz CHANGED), nebo nová verze potřebuje jiný typ
    // instalátoru – rozhodne čerstvý stav z CLI
    if request.kind == Kind::Update && result.error_key() == Some("noUpdate") {
        let package_id = request.package_id.clone();
        let current = background(move || Ok(cli_listed(&package_id))).await?;
        if matches!(current, Some(Some(Listed { available: None, .. }))) {
            result = result.into_success();
        }
    } else if request.kind == Kind::Update && result.is_success() {
        // Úspěch, po kterém winget nabízí pořád novou verzi: aplikace MSIX ji jen připravila
        // a použije ji po zavření nebo restartu počítače (viz PENDING)
        let package_id = request.package_id.clone();
        let mut current = background(move || Ok(cli_listed(&package_id))).await?;
        // Windows registraci odložily, protože balíček používá běžící aplikace (ChatGPT – služba
        // Codexu, kterou Windows při nasazení samy spustí): dokončit ji hned s vynuceným zavřením
        // aplikace (package_services.rs). Na pozadí ne – potřebuje práva správce (UAC).
        if let Some(Some(Listed { available: Some(available), .. })) = &current {
            let (available, seconds) = (available.clone(), started.elapsed().as_secs() + 60);
            let staged = if request.background || crate::security::policy().elevation_prohibited {
                Vec::new()
            } else {
                background(move || Ok(crate::package_services::deferred_packages(seconds, &available))).await?
            };
            if !staged.is_empty() && finish_deferred(staged, &on_event).await? {
                let package_id = request.package_id.clone();
                current = background(move || Ok(cli_listed(&package_id))).await?;
            }
        }
        if let Some(Some(Listed { available: Some(version), .. })) = current {
            let (app, package_id) = (app.clone(), request.package_id.clone());
            background(move || {
                remember_pending(&app, &package_id, version);
                Ok(())
            })
            .await?;
            result = result.with_restart_required();
        }
    }
    if result.is_success() {
        mark_changed(&request.package_id);
    }
    Ok(result)
}

/// Mohl operaci zablokovat cizí program, který má načtené soubory aplikace? Winget to pozná
/// jen podle manifestu (návratový kód instalátoru → packageInUseByApplication, 0x8A150111);
/// manifest bez toho převodu (OBS 33.0.3: kód 6 → obecné „instalátor selhal“, 0x8A150006)
/// dá jen obecnou chybu – rozhodne, jestli nějaký cizí program knihovny aplikace opravdu má
/// načtené (running::file_users).
fn may_be_locked(kind: Kind, error_key: Option<&str>) -> bool {
    match error_key {
        Some("inUseByOther") => true,
        Some("installerFailed") => matches!(kind, Kind::Install | Kind::Update | Kind::Uninstall),
        _ => false,
    }
}

/// Dokončí odloženou registraci připravených balíčků MSIX s právy správce a s vynuceným zavřením
/// aplikace (Add-AppxPackage -ForceApplicationShutdown – povýšený pomocník ho přijme jen pro balíček
/// ve WindowsApps, package_services.rs). Jako ostatní povýšení: s „Požádat o práva správce jen
/// jednou“ přes pomocníka relace, jinak dialog UAC. False = nepovedlo se (odmítnutý UAC, chyba).
async fn finish_deferred(staged: Vec<String>, on_event: &Channel<OpEvent>) -> Result<bool, String> {
    let _ = on_event.send(OpEvent::Notice { key: "finishingUpdate", detail: Some(staged.join(", ")) });
    let events = on_event.clone();
    background(move || {
        let cancel = process::CancelToken::default();
        for package in &staged {
            let (program, args) = crate::package_services::register_command(package);
            let on_output = |output: process::Output| {
                if let process::Output::Line(text) = output {
                    let _ = events.send(OpEvent::Line { text: text.to_string() });
                }
            };
            let exit = if crate::security::policy().cache_elevation || crate::elevation::batch_active() {
                crate::elevation::run_elevated_cached(&program, &args, None, &cancel, on_output)
            } else {
                crate::elevation::run_elevated(&program, &args, None, &cancel, on_output)
            };
            if !exit.is_ok_and(|e| !e.cancelled && e.code == 0) {
                return Ok(false);
            }
        }
        Ok(true)
    })
    .await
}

/// Stahování dopředu (fronta úloh a čekající aktualizace – store/jobs.ts): instalátor balíčku se
/// stáhne do pracovní složky wingetu dřív, než na něj ve frontě přijde řada, nebo hned po nalezení
/// aktualizace (Nastavení → Stahovat aktualizace předem). Operace ho pak jen ověří a nainstaluje;
/// když na něj narazí během stahování, počká (operations::prefetch_installer).
static AHEAD: LazyLock<Mutex<HashMap<String, process::CancelToken>>> = LazyLock::new(Default::default);

/// Stáhne instalátor operace předem (jen winget, ne Microsoft Store). True = je připravený.
#[tauri::command]
pub async fn prefetch_ahead(request: OperationRequest) -> Result<bool, String> {
    if is_store_id(&request.package_id) || !matches!(request.kind, Kind::Install | Kind::Update) {
        return Ok(false);
    }
    let key = request.package_id.to_lowercase();
    let token = process::CancelToken::default();
    AHEAD.lock().unwrap_or_else(|e| e.into_inner()).insert(key.clone(), token.clone());
    let done = background(move || Ok(resolve_installer(&show_args(&request)).is_some_and(|job| operations::prefetch_only(&job, &token)))).await;
    AHEAD.lock().unwrap_or_else(|e| e.into_inner()).remove(&key);
    done
}

/// Zruší stahování dopředu (úloha zrušena, připojení se změnilo na měřené).
#[tauri::command]
pub fn cancel_prefetch_ahead(package_id: String) {
    if let Some(token) = AHEAD.lock().unwrap_or_else(|e| e.into_inner()).get(&package_id.to_lowercase()) {
        token.cancel();
    }
}

/// Program rozbalený na ploše, který winget nevidí: v registru k balíčku nic
/// není, na ploše je jeho složka (disk::portable_folder) a ve výpisu wingetu
/// chybí – aplikace ze Storu (MSIX) v registru také nejsou a stejnojmenná složka
/// na ploše nesmí místo nich skončit v Koši.
fn is_portable(package_id: &str, name: &str) -> bool {
    arp::Registry::load().matching(package_id, name, "").is_empty()
        && disk::portable_folder(name).is_some()
        && winget_list().is_ok_and(|items| !items.iter().any(|p| p.id.eq_ignore_ascii_case(package_id)))
}

/// Odinstalace programu rozbaleného na ploše: složka do Koše. Běžící program
/// (zamčené soubory) nejdřív zavře dialog „Aplikace je spuštěná“ ve frontendu.
fn remove_portable(name: &str) -> Result<(), String> {
    let folder = disk::portable_folder(name).ok_or_else(|| format!("Složka programu {name} na ploše není"))?;
    // Běžící program by Koš přesunul jen napůl (zamčené soubory zůstanou)
    if crate::running::any_running_in(&folder) {
        return Err(format!("{name} je spuštěný – zavřete ho a zkuste to znovu"));
    }
    crate::leftovers::to_recycle_bin(&folder)?;
    if folder.exists() {
        return Err(format!("Složku {} se nepodařilo celou odstranit – nejspíš běží", folder.display()));
    }
    Ok(())
}

/// Zná registr aplikaci jen „pro počítač“ (nainstalovanou pro všechny uživatele)?
fn machine_only(package_id: &str, name: Option<&str>) -> bool {
    let registry = arp::Registry::load();
    let entries = registry.matching(package_id, name.unwrap_or_default(), "");
    !entries.is_empty() && entries.iter().all(|entry| !entry.user)
}

/// winget 0x8A150049 – instalace MSI selhala (APPINSTALLER_CLI_ERROR_MSI_INSTALL_FAILED).
const MSI_INSTALL_FAILED: u32 = 0x8A15_0049;

/// Přidá parametr instalátoru do `--custom` (winget přijme jen jeden), pokud tam ještě není.
fn with_custom(args: &[String], extra: &str) -> Vec<String> {
    let mut out = args.to_vec();
    let name = extra.split('=').next().unwrap_or(extra).to_ascii_uppercase();
    match out.iter().position(|arg| arg == "--custom") {
        Some(i) if i + 1 < out.len() => {
            if !out[i + 1].split_whitespace().any(|part| part.to_ascii_uppercase().starts_with(&format!("{name}="))) {
                out[i + 1] = format!("{} {extra}", out[i + 1]);
            }
        }
        _ => out.extend(["--custom".to_string(), extra.to_string()]),
    }
    out
}

/// `winget show` pro instalátor, který winget pro operaci vybere (stejná
/// verze, architektura a rozsah jako u instalace / stažení; aktualizace =
/// nejnovější verze).
fn show_args(request: &OperationRequest) -> Vec<String> {
    let mut args: Vec<String> = ["show", "--id", &request.package_id, "--exact", "--source", "winget"]
        .iter()
        .map(|s| s.to_string())
        .collect();
    if request.kind != Kind::Uninstall {
        let options = request.options.as_ref();
        if let Some(version) = request.version.as_deref().filter(|v| !v.is_empty() && request.kind != Kind::Update) {
            args.extend(["--version".into(), version.into()]);
        }
        if let Some(arch) = options.and_then(|o| o.architecture.as_deref()).filter(|a| matches!(*a, "x64" | "x86" | "arm64")) {
            args.extend(["--architecture".into(), arch.into()]);
        }
        if let Some(scope) = options.and_then(|o| o.scope.as_deref()).filter(|s| matches!(*s, "user" | "machine")) {
            args.extend(["--scope".into(), scope.into()]);
        }
    }
    args.extend(["--accept-source-agreements".into(), "--disable-interactivity".into()]);
    args
}

/// Kam instalátor stáhnout, aby ho winget našel: winget ho hledá v
/// `%TEMP%\WinGet\<id>.<verze>\<sha256>` a před použitím ověří kontrolní součet.
fn resolve_installer(show_args: &[String]) -> Option<Prefetch> {
    let mut command = hidden_command(&winget_exe());
    command.args(show_args);
    let output = process::run(command, Duration::from_secs(60)).ok()?;
    if output.code != 0 {
        return None;
    }
    let found = parse_show(&output.stdout)?;
    Some(Prefetch {
        url: found.url,
        target: cache_dir().join(format!("{}.{}", found.id, found.version)).join(&found.sha256),
        sha256: found.sha256,
    })
}

/// Id nebo verze pro `winget show` – nic, co by winget četl jako přepínač.
pub(crate) fn safe_show_arg(value: &str) -> bool {
    !value.is_empty() && !value.starts_with('-') && value.chars().all(|c| c.is_alphanumeric() || "._-+".contains(c))
}

/// Adresa instalátoru konkrétní verze balíčku (`winget show --version`) – pro
/// varování, když se mezi nainstalovanou a novou verzí změní server, odkud se
/// instalátor stahuje (po vzoru UniGetUI). Verze, kterou repozitář už nemá,
/// nebo aplikace z Microsoft Storu vrátí None.
#[tauri::command]
pub async fn winget_installer_url(package_id: String, version: String) -> Result<Option<String>, String> {
    if !safe_show_arg(&package_id) || !safe_show_arg(&version) || is_store_id(&package_id) {
        return Ok(None);
    }
    background(move || {
        let mut command = hidden_command(&winget_exe());
        command.args(["show", "--id", &package_id, "--exact", "--version", &version, "--source", "winget"]);
        command.args(["--accept-source-agreements", "--disable-interactivity"]);
        let output = process::run(command, Duration::from_secs(60))?;
        Ok(if output.code == 0 { parse_show(&output.stdout).map(|found| found.url) } else { None })
    })
    .await
}

/// Vybraný instalátor z výstupu `winget show`.
#[derive(Debug, PartialEq)]
struct ShowInstaller {
    id: String,
    version: String,
    url: String,
    sha256: String,
}

/// Z výstupu `winget show` vytáhne id, verzi, adresu a SHA-256 instalátoru.
/// Popisky jsou lokalizované, proto se hledá podle tvaru hodnot:
/// „Found VLC media player [VideoLAN.VLC]“, hned pod ním řádek s verzí,
/// v sekci instalátoru 64znakový SHA-256 a nad ním řádek končící adresou.
fn parse_show(output: &str) -> Option<ShowInstaller> {
    let lines: Vec<String> =
        output.split(['\n', '\r']).map(process::clean_line).filter(|l| !l.is_empty()).collect();
    let last_word = |line: &String| line.split_whitespace().last().map(str::to_string);
    // Id a verze tvoří název složky – nic, co by mohlo vést mimo ni
    let safe = |value: &str| {
        !value.is_empty() && !value.contains("..") && value.chars().all(|c| c.is_alphanumeric() || "._-+".contains(c))
    };

    let found = lines.iter().position(|l| l.ends_with(']') && l.contains('['))?;
    let id = lines[found].rsplit_once('[')?.1.trim_end_matches(']').to_string();
    let version = last_word(lines.get(found + 1)?)?;
    let is_sha256 = |word: &str| word.len() == 64 && word.chars().all(|c| c.is_ascii_hexdigit());
    let sha_line = lines.iter().rposition(|l| last_word(l).is_some_and(|w| is_sha256(&w)))?;
    let sha256 = last_word(&lines[sha_line])?.to_ascii_lowercase();
    let url = lines[..sha_line]
        .iter()
        .rev()
        .filter_map(last_word)
        .find(|w| w.starts_with("https://") || w.starts_with("http://"))?;

    (safe(&id) && safe(&version)).then_some(ShowInstaller { id, version, url, sha256 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn progress_from_output() {
        assert_eq!(parse_progress("██████████▒▒▒▒▒▒▒▒▒▒  20.0 MB / 40.0 MB"), Some(50.0));
        assert_eq!(parse_progress("  1,5 KB / 3 KB"), Some(50.0));
        assert_eq!(parse_progress("███████▒▒▒  70%"), Some(70.0));
        assert_eq!(parse_progress("Found VLC media player [VideoLAN.VLC] Version 3.0.21"), None);
        assert_eq!(parse_progress("Downloading https://get.videolan.org/vlc/3.0.21/win64/vlc.exe"), None);
    }

    #[test]
    fn list_row_from_cli() {
        let listed = |name: &str, version: &str, available: Option<&str>, source: Option<&str>| Listed {
            name: name.into(),
            version: version.into(),
            available: available.map(Into::into),
            source: source.map(Into::into),
        };
        // Aktuální aplikace (animace průběhu před tabulkou)
        let current = "\r-\r\\\r \rName     Id             Version    Source\n------------------------------------------\nAffinity Canva.Affinity 3.3.3.5004 winget\n";
        assert_eq!(parse_list(current, "Canva.Affinity"), Some(listed("Affinity", "3.3.3.5004", None, Some("winget"))));
        assert_eq!(parse_list(current, "canva.affinity").map(|l| l.version), Some("3.3.3.5004".into()));
        // S nabízenou aktualizací, název z více slov
        let outdated = "Name                  Id            Version Available Source\n------\nOllama version 0.40.2 Ollama.Ollama 0.40.2  0.40.13   winget\n";
        assert_eq!(parse_list(outdated, "Ollama.Ollama"), Some(listed("Ollama version 0.40.2", "0.40.2", Some("0.40.13"), Some("winget"))));
        // Program mimo zdroje wingetu (bez sloupce Zdroj)
        assert_eq!(parse_list("Tool  ARP\\Machine\\X64\\Tool  1.0\n", "ARP\\Machine\\X64\\Tool"), Some(listed("Tool", "1.0", None, None)));
        // Rozsah verzí, zkrácená verze a jiný balíček se za stav nepočítají
        assert_eq!(parse_list("App  Vendor.App  < 2.0  winget\n", "Vendor.App"), None);
        assert_eq!(parse_list("App  Vendor.App  1.2.3.45…  winget\n", "Vendor.App"), None);
        assert_eq!(parse_list(current, "Canva.Affinity.Beta"), None);
    }

    #[test]
    fn prepared_update_not_offered_again() {
        let ps = |id: &str, version: &str, update: &str| PsInstalled {
            id: id.into(),
            name: id.into(),
            version: version.into(),
            source: "winget".into(),
            update: update.into(),
        };
        let pending = BTreeMap::from([("test.pendingmsix".to_string(), "2.0".to_string())]);
        let items = hide_pending(
            vec![
                // Připravená verze se nenabízí, novější ano; jiné balíčky beze změny
                ps("Test.PendingMsix", "1.0", "2.0"),
                ps("Test.Other", "1.0", "2.0"),
            ],
            &pending,
        );
        assert_eq!(items[0].update, "");
        assert_eq!(items[1].update, "2.0");
        let items = hide_pending(vec![ps("Test.PendingMsix", "1.0", "2.1")], &pending);
        assert_eq!(items[0].update, "2.1");
        // Start počítače z doby běhu: v minulosti a mezi dvěma voláními stejný
        assert!(boot_time() > 1_600_000_000 && boot_time().abs_diff(boot_time()) <= 1);
    }

    #[test]
    fn prepared_update_survives_restart_of_hubget_not_of_pc() {
        let file = std::env::temp_dir().join(format!("hubget-pending-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&file);
        let packages = |file: &Path| with_pending_in(Some(file), |pending| pending.packages.clone());
        remember_pending_in(Some(&file), "OpenAI.ChatGPT", "26.1027.6604.0".into());
        // Nový HubGet (prázdná paměť) načte záznam ze souboru
        *PENDING.lock().unwrap() = None;
        assert_eq!(packages(&file).get("openai.chatgpt").map(String::as_str), Some("26.1027.6604.0"));
        // Záznam z jiného startu počítače se zahodí
        std::fs::write(&file, r#"{"boot":1600000000,"packages":{"openai.chatgpt":"26.1027.6604.0"}}"#).unwrap();
        *PENDING.lock().unwrap() = None;
        assert!(packages(&file).is_empty());
        *PENDING.lock().unwrap() = None;
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn stale_list_fixed_from_cli() {
        let ps = |id: &str, name: &str, version: &str, update: &str| PsInstalled {
            id: id.into(),
            name: name.into(),
            version: version.into(),
            source: "winget".into(),
            update: update.into(),
        };
        let cli = |name: &str, version: &str, available: Option<&str>| {
            Some(Some(Listed { name: name.into(), version: version.into(), available: available.map(Into::into), source: Some("winget".into()) }))
        };
        let items = vec![
            // Server wingetu po aktualizaci MSIX pořád hlásí starou verzi s aktualizací
            ps("Canva.Affinity", "Affinity", "3.3.1.4940", "3.3.3.5004"),
            // Program z registru – server změnu zachytil, výpis souhlasí
            ps("Git.Git", "Git", "2.51.0", ""),
            // Odinstalovaná aplikace MSIX, kterou server ještě vypisuje
            ps("Vendor.Gone", "Gone", "1.0", ""),
            ps("Mozilla.Firefox", "Firefox", "144.0", ""),
            ps("Store.Named", "Store App", "2.0", ""),
        ];
        let fresh = vec![
            ("Canva.Affinity".to_string(), cli("Affinity", "3.3.3.5004", None)),
            ("git.git".to_string(), cli("Git", "2.51.0", None)),
            ("Vendor.Gone".to_string(), Some(None)),
            // Nezjištěno – položka zůstane, jak je
            ("Mozilla.Firefox".to_string(), None),
            // Nová aplikace MSIX, kterou server nevidí
            ("Vendor.New".to_string(), cli("New App", "5.0", None)),
            // Server ji vypisuje pod jiným id – nepřidávat podruhé
            ("9NSTOREAPP01".to_string(), cli("Store App", "2.0", None)),
            // Odinstalovaná a server ji už nevypisuje
            ("Vendor.Old".to_string(), Some(None)),
        ];
        let (items, settled) = apply_fresh(items, fresh);
        let row = |id: &str| items.iter().find(|p| p.id == id).map(|p| (p.version.as_str(), p.update.as_str()));
        assert_eq!(row("Canva.Affinity"), Some(("3.3.3.5004", "")));
        assert_eq!(row("Git.Git"), Some(("2.51.0", "")));
        assert_eq!(row("Vendor.Gone"), None);
        assert_eq!(row("Mozilla.Firefox"), Some(("144.0", "")));
        assert_eq!(row("Vendor.New"), Some(("5.0", "")));
        assert_eq!(row("9NSTOREAPP01"), None);
        assert_eq!(items.len(), 5);
        // Dál se ověřuje jen to, co se s výpisem neshoduje (nebo nešlo zjistit)
        assert_eq!(settled, ["git.git", "9NSTOREAPP01", "Vendor.Old"]);
    }

    #[test]
    fn store_ids_use_msstore_source() {
        assert!(is_store_id("9NKSQGP7F2NH"));
        assert!(is_store_id("XP89DCGQ3K6VLD"));
        assert!(!is_store_id("Mozilla.Firefox"));
        assert!(!is_store_id("ARP\\User\\X64\\Discord"));
        let request = |id: &str| OperationRequest {
            kind: Kind::Install,
            package_id: id.into(),
            version: None,
            options: None,
            name: None,
            background: false,
        };
        let args = operation_args(&request("9NKSQGP7F2NH"), Path::new("C:\\Stažené"));
        assert!(args.windows(2).any(|w| w == ["--source", "msstore"]));
        let args = operation_args(&request("VideoLAN.VLC"), Path::new("C:\\Stažené"));
        assert!(args.windows(2).any(|w| w == ["--source", "winget"]));
    }

    #[test]
    fn update_uses_saved_options() {
        let update = |options: Option<InstallOptions>| OperationRequest {
            kind: Kind::Update,
            package_id: "VideoLAN.VLC".into(),
            version: Some("3.0.0".into()),
            options,
            name: None,
            background: false,
        };
        let plain = operation_args(&update(None), Path::new("C:\\Stažené"));
        assert!(plain.contains(&"--silent".to_string()) && !plain.contains(&"--version".to_string()));
        assert!(!plain.contains(&"--uninstall-previous".to_string()));
        let options = InstallOptions {
            interactive: true,
            architecture: Some("x64".into()),
            location: Some("D:\\Apps\\VLC".into()),
            skip_hash: true,
            uninstall_previous: true,
            ..Default::default()
        };
        let args = operation_args(&update(Some(options)), Path::new("C:\\Stažené"));
        assert!(args.contains(&"--interactive".to_string()) && !args.contains(&"--silent".to_string()));
        assert!(args.windows(2).any(|w| w == ["--architecture", "x64"]));
        assert!(args.windows(2).any(|w| w == ["--location", "D:\\Apps\\VLC"]));
        assert!(args.contains(&"--ignore-security-hash".to_string()));
        assert!(args.contains(&"--uninstall-previous".to_string()));
    }

    #[test]
    fn exit_codes() {
        assert!(interpret(Kind::Install, 0).outcome == operations::Outcome::Success);
        assert!(interpret(Kind::Install, 0x8A15_0109_u32 as i32).restart_required);
        assert_eq!(interpret(Kind::Install, 0x8A15_0011_u32 as i32).error_key, Some("hashMismatch"));
        assert!(interpret(Kind::Install, 0x8A15_002B_u32 as i32).outcome == operations::Outcome::Success);
        assert_eq!(interpret(Kind::Update, 0x8A15_002B_u32 as i32).error_key, Some("noUpdate"));
        // Neplatný odkaz na instalátor (AIMP 5.10: „0x80190194 : Not found (404)“)
        assert_eq!(interpret(Kind::Install, 0x8019_0194_u32 as i32).error_key, Some("linkBroken"));
        assert_eq!(interpret(Kind::Install, 0x8019_01F7_u32 as i32).error_key, Some("downloadFailed"));
        // Tichá odinstalace MSI bez práv správce → zkusit znovu jako správce
        let uninstall = interpret(Kind::Uninstall, 0x8A15_0030_u32 as i32);
        assert_eq!(uninstall.error_key, Some("uninstallFailed"));
        assert!(uninstall.retry_elevated);
        // OBS 33.0.1: instalátor skončil kódem 6 (manifest → packageInUseByApplication) – virtuální
        // kameru OBS má načtenou Edge; práva správce nepomůžou, jde o cizí program
        let other = interpret(Kind::Update, 0x8A15_0111_u32 as i32);
        assert_eq!(other.error_key, Some("inUseByOther"));
        assert!(!other.retry_elevated);
        assert_eq!(interpret(Kind::Update, 0x8A15_0101_u32 as i32).error_key, Some("inUse"));
        // OBS 33.0.3: manifest bez převodu kódu 6 – obecná chyba instalátoru, cizí program se hledá i tak
        assert_eq!(interpret(Kind::Update, 0x8A15_0006_u32 as i32).error_key, Some("installerFailed"));
        assert!(may_be_locked(Kind::Update, Some("installerFailed")));
        assert!(may_be_locked(Kind::Update, Some("inUseByOther")));
        assert!(!may_be_locked(Kind::Download, Some("installerFailed")));
        assert!(!may_be_locked(Kind::Update, Some("hashMismatch")));
        // ChatGPT 26.1117 (MSIX se službou Codex): „Administrator privileges required to install packaged service“
        let packaged_service = interpret(Kind::Update, 0x8007_3D28_u32 as i32);
        assert_eq!(packaged_service.error_key, Some("requiresAdmin"));
        assert!(packaged_service.retry_elevated);
        // Selhaná instalace MSI (EffectCraft 0.18.0 pro všechny uživatele bez ALLUSERS=1) → znovu jako správce
        let msi = interpret(Kind::Update, MSI_INSTALL_FAILED as i32);
        assert_eq!(msi.error_key, Some("installerFailed"));
        assert!(msi.retry_elevated);
    }

    #[test]
    fn custom_installer_argument() {
        let s = |items: &[&str]| items.iter().map(|i| i.to_string()).collect::<Vec<_>>();
        // Bez --custom se přidá
        assert_eq!(with_custom(&s(&["upgrade", "--silent"]), "ALLUSERS=1"), s(&["upgrade", "--silent", "--custom", "ALLUSERS=1"]));
        // Ke stávajícím vlastním parametrům se připojí (winget bere jen jeden --custom)
        assert_eq!(
            with_custom(&s(&["upgrade", "--custom", "ADDDESKTOPICON=0"]), "ALLUSERS=1"),
            s(&["upgrade", "--custom", "ADDDESKTOPICON=0 ALLUSERS=1"])
        );
        // Už zadaný ALLUSERS se nepřepíše
        assert_eq!(with_custom(&s(&["upgrade", "--custom", "allusers=2"]), "ALLUSERS=1"), s(&["upgrade", "--custom", "allusers=2"]));
    }

    #[test]
    fn installer_from_show() {
        let output = "   -\u{8}\\\u{8}\rFound VLC media player [VideoLAN.VLC]\r\nVersion: 3.0.24\r\nPublisher: VideoLAN\r\n\
            Publisher Url: https://www.videolan.org/\r\nInstaller:\r\n  Installer Type: wix\r\n  \
            Installer Url: https://download.videolan.org/vlc-3.0.24-win64.msi\r\n  \
            Installer SHA256: 22172095CE4C2D5F5B600BB4C142D78105DB29A77FA59A931941876F3B20F6D0\r\n  Release Date: 2026-09-21\r\n";
        assert_eq!(
            parse_show(output),
            Some(ShowInstaller {
                id: "VideoLAN.VLC".into(),
                version: "3.0.24".into(),
                url: "https://download.videolan.org/vlc-3.0.24-win64.msi".into(),
                sha256: "22172095ce4c2d5f5b600bb4c142d78105db29a77fa59a931941876f3b20f6d0".into(),
            })
        );
        // Bez kontrolního součtu (Microsoft Store) se nepředstahuje
        assert_eq!(parse_show("Found WhatsApp [9NKSQGP7F2NH]\nVersion: Unknown\n"), None);
        // Id mimo složku se odmítne
        assert_eq!(
            parse_show("Found X [..\\evil]\nVersion: 1\nUrl: https://a/b\nSHA256: 22172095ce4c2d5f5b600bb4c142d78105db29a77fa59a931941876f3b20f6d0"),
            None
        );
    }

    #[test]
    fn show_arguments_are_checked() {
        assert!(safe_show_arg("VideoLAN.VLC") && safe_show_arg("3.0.24") && safe_show_arg("1.0.0+build"));
        assert!(!safe_show_arg("--manifest") && !safe_show_arg("a b") && !safe_show_arg("x;calc") && !safe_show_arg(""));
    }
}
