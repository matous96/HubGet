//! Běžící procesy aplikace.
//!
//! Před instalací, aktualizací a odinstalací (a po neúspěchu s chybou „inUse“ –
//! winget 0x8A150101) HubGet najde procesy aplikace a zavře je –
//! jinak instalátor běžící soubory nepřepíše (OBS v oznamovací oblasti u hodin,
//! proces, který v paměti zůstal po zavření okna nebo po odinstalaci).
//!
//! Proces patří aplikaci, když jeho spustitelný soubor leží:
//!  - ve složce instalace ze záznamu „Programy a funkce“ (InstallLocation, jinak
//!    složka ikony / odinstalátoru – bez podsložek typu `bin\64bit`) – jistá shoda,
//!  - ve složce pojmenované jako aplikace („obs-studio“ = OBS Studio), nebo se
//!    jako aplikace jmenuje sám („Discord.exe“) – i bez záznamu v registru
//!    (aplikace už odinstalovaná, proces visí v paměti).
//!
//! U každého procesu backend řekne, jestli má viditelné okno a jestli je to
//! okenní program (ne konzolový) – frontend podle toho rozhodne, jestli ho
//! ukončí sám (proces na pozadí), nebo se zeptá. Složky instalace si backend
//! pamatuje: po odinstalaci záznam z registru zmizí, ale procesy, které ze
//! složky dál běží, se dají dohledat a ukončit.
//!
//! Soubory aplikace může držet i cizí program (winget 0x8A150111, chyba „inUseByOther“):
//! modul virtuální kamery OBS načtený v prohlížeči nebo ve videohovoru. Ty najde
//! `file_users` podle načtených knihoven – nezavírají se samy, rozhodne uživatel.
//!
//! Zavřít jde jen proces z některého z výpisů (`app_processes`, `app_file_users`, `app_blockers`):
//! backend si pamatuje jeho id i čas vzniku a obojí před ukončením znovu ověří – okno aplikace tak
//! neukončí libovolný proces a id, které Windows mezitím daly jinému, se nepoužije.

use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::arp;
use crate::leftovers;
use crate::process::{background, hidden_command, system_tool};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunningProcess {
    pid: u32,
    name: String,
    path: String,
    /// Má viditelné okno (i minimalizované) – uživatel s aplikací pracuje.
    visible: bool,
    /// Okenní program (subsystém GUI) – konzolové programy (python.exe, skripty) se bez dotazu nezavírají.
    gui: bool,
    /// Leží ve složce instalace ze záznamu v registru (ne jen podle názvu).
    certain: bool,
    /// Název programu (FileDescription – „Microsoft Edge“) – jen u cizích programů,
    /// které mají načtené soubory aplikace (`app_file_users`).
    #[serde(skip_serializing_if = "Option::is_none")]
    description: Option<String>,
    /// Čas vzniku procesu (FILETIME) – s id ho jednoznačně určuje.
    #[serde(skip)]
    created: u64,
}

impl RunningProcess {
    fn target(&self) -> Target {
        Target { pid: self.pid, created: self.created }
    }
}

/// Proces určený id a časem vzniku.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Target {
    pid: u32,
    created: u64,
}

/// Procesy z výpisů pro frontend: id → čas vzniku a kdy se naposledy vypsal.
type Offered = HashMap<u32, (u64, Instant)>;
static OFFERED: Mutex<Option<Offered>> = Mutex::new(None);
/// Jak dlouho jde vypsaný proces zavřít – fronta čeká na zavření aplikace až čtvrt hodiny a dialog
/// může zůstat otevřený i déle.
const OFFER_TTL: Duration = Duration::from_secs(4 * 3600);

/// Zapamatuje si procesy z výpisu pro frontend.
fn offer(list: Vec<RunningProcess>) -> Vec<RunningProcess> {
    let mut offered = OFFERED.lock().unwrap_or_else(|e| e.into_inner());
    let offered = offered.get_or_insert_with(HashMap::new);
    let now = Instant::now();
    offered.retain(|_, (_, at)| now.duration_since(*at) < OFFER_TTL);
    offered.extend(list.iter().map(|p| (p.pid, (p.created, now))));
    list
}

/// Rozdělí id z frontendu na procesy z výpisů a ostatní (ty se nezavírají).
fn offered_targets(pids: &[u32]) -> (Vec<Target>, Vec<u32>) {
    let offered = OFFERED.lock().unwrap_or_else(|e| e.into_inner());
    select(offered.as_ref().unwrap_or(&HashMap::new()), pids, Instant::now())
}

fn select(offered: &Offered, pids: &[u32], now: Instant) -> (Vec<Target>, Vec<u32>) {
    let mut targets = Vec::new();
    let mut refused = Vec::new();
    for &pid in pids {
        match offered.get(&pid) {
            Some((created, at)) if now.duration_since(*at) < OFFER_TTL => targets.push(Target { pid, created: *created }),
            _ => refused.push(pid),
        }
    }
    (targets, refused)
}

/// Z procesů, které se nesmějí zavřít, ty, co opravdu běží (pro frontend „běží dál“).
fn still_running(refused: Vec<u32>) -> Vec<u32> {
    if refused.is_empty() {
        return refused;
    }
    let running: HashSet<u32> = processes().iter().map(|p| p.pid).collect();
    refused.into_iter().filter(|pid| running.contains(pid)).collect()
}

/// Otevřený proces – dokud handle žije, Windows jeho id nedají jinému.
struct Held(isize);

impl Drop for Held {
    fn drop(&mut self) {
        // SAFETY: handle z OpenProcess, zavře se právě jednou
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as _) };
    }
}

/// Otevře proces, jen když je to pořád ten z výpisu (čas vzniku sedí).
fn hold(target: Target) -> Option<Held> {
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    // SAFETY: handle převezme Held
    let handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, target.pid) };
    if handle.is_null() {
        return None;
    }
    let held = Held(handle as isize);
    (target.created != 0 && created_at(held.0) == target.created).then_some(held)
}

/// Čas vzniku procesu (FILETIME); 0 = nejde zjistit.
fn created_at(process: isize) -> u64 {
    use windows_sys::Win32::Foundation::FILETIME;
    use windows_sys::Win32::System::Threading::GetProcessTimes;
    let empty = FILETIME { dwLowDateTime: 0, dwHighDateTime: 0 };
    let (mut created, mut exited, mut kernel, mut user) = (empty, empty, empty, empty);
    // SAFETY: platný handle procesu, výsledky do vlastních proměnných
    if unsafe { GetProcessTimes(process as _, &mut created, &mut exited, &mut kernel, &mut user) } == 0 {
        return 0;
    }
    file_time(created)
}

fn file_time(time: windows_sys::Win32::Foundation::FILETIME) -> u64 {
    u64::from(time.dwHighDateTime) << 32 | u64::from(time.dwLowDateTime)
}

/// Podsložky, ze kterých se složka instalace vystoupá výš („obs-studio\bin\64bit“ → „obs-studio“,
/// „GeForceNOW\CEF“ → „GeForceNOW“ – aplikace postavené na Chromium Embedded Framework).
const NESTED: &[&str] = &["bin", "bin64", "bin32", "64bit", "32bit", "x64", "x86", "app", "current", "cef"];

/// Složky instalace z posledních hledání podle id balíčku (malými písmeny, se „\“ na konci).
static KNOWN_DIRS: Mutex<Option<HashMap<String, Vec<String>>>> = Mutex::new(None);

/// Složky, které nikdy nejsou složkou jedné aplikace (celé Program Files apod.).
fn too_broad(dir: &Path) -> bool {
    let depth = dir.components().count();
    let name = dir.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    depth < 3 || ["program files", "program files (x86)", "programs", "appdata", "local", "roaming", "windows", "system32"].contains(&name.as_str())
}

/// Složky instalace k záznamu programu.
pub(crate) fn install_dirs(entry: &arp::ArpEntry) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for path in arp::referenced_paths(entry) {
        let mut dir = if path.extension().is_some() { path.parent().map(Path::to_path_buf) } else { Some(path) };
        while let Some(current) = dir.as_ref() {
            let name = current.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            if !NESTED.contains(&name.as_str()) {
                break;
            }
            dir = current.parent().map(Path::to_path_buf);
        }
        if let Some(dir) = dir.filter(|d| !too_broad(d)) {
            if !dirs.contains(&dir) {
                dirs.push(dir);
            }
        }
    }
    dirs
}

/// Běží proces z dané složky (`dir` malými písmeny se „\“ na konci)?
fn inside(path: &str, dir: &str) -> bool {
    path.to_lowercase().starts_with(dir)
}

/// Jmenuje se proces nebo některá jeho složka jako aplikace (klíče názvu aplikace)?
pub(crate) fn named_like_app(path: &str, apps: &HashSet<String>) -> bool {
    let path = Path::new(path);
    let stem = path.file_stem().map(|s| arp::name_key(&s.to_string_lossy())).unwrap_or_default();
    apps.contains(&stem)
        || path
            .parent()
            .into_iter()
            .flat_map(Path::components)
            .any(|part| apps.contains(&arp::name_key(&part.as_os_str().to_string_lossy())))
}

/// Proces Windows (C:\Windows\…) – nikdy nepatří instalované aplikaci.
fn in_windows(path: &str) -> bool {
    let root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
    inside(path, &format!("{}\\", root.trim_end_matches('\\').to_lowercase()))
}

/// Běžící proces: id, název a cesta ke spustitelnému souboru.
pub(crate) struct Process {
    pid: u32,
    /// Rodičovský proces (kvůli procesům HubGetu – jeho WebView2 se nikdy nezavírá).
    parent: u32,
    name: String,
    pub(crate) path: String,
    /// Čas vzniku (FILETIME; 0 = nejde zjistit).
    created: u64,
}

/// Běžící procesy (id, název, cesta ke spustitelnému souboru).
#[cfg(windows)]
pub(crate) fn processes() -> Vec<Process> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION};

    let mut list = Vec::new();
    // SAFETY: snapshot a handly procesů se zavřou; řetězce se čtou jen v délce, kterou vrátí systém
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return list;
        }
        let mut entry: PROCESSENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok = Process32FirstW(snapshot, &mut entry) != 0;
        while ok {
            let pid = entry.th32ProcessID;
            let parent = entry.th32ParentProcessID;
            let name_len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..name_len]);
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !handle.is_null() {
                let mut buffer = [0u16; 1024];
                let mut size = buffer.len() as u32;
                if QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size) != 0 {
                    list.push(Process { pid, parent, name, path: String::from_utf16_lossy(&buffer[..size as usize]), created: created_at(handle as isize) });
                }
                CloseHandle(handle);
            }
            ok = Process32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
    }
    list
}

#[cfg(not(windows))]
pub(crate) fn processes() -> Vec<Process> {
    Vec::new()
}

/// Viditelné okno nejvyšší úrovně (i minimalizované).
#[derive(Clone, Copy, Debug)]
struct TopWindow {
    hwnd: isize,
    pid: u32,
    /// Hlavní okno aplikace: bez vlastníka a s titulkem (dialogy a panely vlastníka mají).
    main: bool,
    /// Přijímá vstup – modální dialog (třeba „Uložit změny?“) hlavní okno zablokuje.
    enabled: bool,
    /// Reaguje (zamrzlé = Windows u něj píše „Neodpovídá“).
    responsive: bool,
}

#[cfg(windows)]
fn top_windows() -> Vec<TopWindow> {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowThreadProcessId, IsHungAppWindow, IsWindowVisible, GWL_STYLE,
        GW_OWNER, WS_DISABLED,
    };

    // SAFETY: lparam je ukazatel na seznam z volající funkce, který žije po celý
    // výčet; handle okna předává systém během výčtu
    unsafe extern "system" fn collect(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let windows = &mut *(lparam as *mut Vec<TopWindow>);
        if IsWindowVisible(hwnd) != 0 {
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, &mut pid);
            windows.push(TopWindow {
                hwnd: hwnd as isize,
                pid,
                main: GetWindow(hwnd, GW_OWNER).is_null() && GetWindowTextLengthW(hwnd) > 0,
                enabled: GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_DISABLED == 0,
                responsive: IsHungAppWindow(hwnd) == 0,
            });
        }
        1
    }

    let mut windows = Vec::new();
    // SAFETY: zpětné volání dostane jen ukazatel na `windows`, který přežije celé volání
    unsafe { EnumWindows(Some(collect), &mut windows as *mut Vec<TopWindow> as LPARAM) };
    windows
}

#[cfg(not(windows))]
fn top_windows() -> Vec<TopWindow> {
    Vec::new()
}

/// Procesy, které mají viditelné hlavní okno (i minimalizované).
fn visible_window_pids() -> HashSet<u32> {
    top_windows().into_iter().filter(|w| w.main).map(|w| w.pid).collect()
}

/// Běží nějaký program ze složky `dir` (nebo jejích podsložek)?
pub fn any_running_in(dir: &Path) -> bool {
    let prefix = format!("{}\\", arp::folder_key(dir));
    processes().iter().any(|p| inside(&p.path, &prefix))
}

/// Je spustitelný soubor okenní program? Subsystém z hlavičky PE (2 = GUI, 3 = konzole).
pub fn is_gui_program(path: &str) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let read = || -> std::io::Result<u16> {
        let mut file = std::fs::File::open(path)?;
        let mut word = [0u8; 4];
        file.seek(SeekFrom::Start(0x3C))?;
        file.read_exact(&mut word)?;
        let pe = u32::from_le_bytes(word) as u64;
        // Podpis „PE\0\0“ (4 B) + hlavička COFF (20 B) + posun pole Subsystem v nepovinné hlavičce (68 B)
        file.seek(SeekFrom::Start(pe + 4 + 20 + 68))?;
        let mut subsystem = [0u8; 2];
        file.read_exact(&mut subsystem)?;
        Ok(u16::from_le_bytes(subsystem))
    };
    read().is_ok_and(|subsystem| subsystem == 2)
}

/// Složky instalace aplikace (malými písmeny, se „\“ na konci): z registru, u programu
/// rozbaleného na ploše jeho složka, jinak zapamatované z dřívějška (po odinstalaci).
fn app_dirs(package_id: &str, name: &str) -> Vec<String> {
    let registry = arp::Registry::load();
    let mut dirs: Vec<String> = registry
        .matching(package_id, name, "")
        .into_iter()
        .flat_map(install_dirs)
        .map(|d| format!("{}\\", d.to_string_lossy().trim_end_matches('\\').to_lowercase()))
        .collect();
    // Program rozbalený na ploše (Tor Browser) záznam v registru nemá – jeho složka
    if dirs.is_empty() {
        dirs.extend(crate::disk::portable_folder(name).map(|dir| format!("{}\\", arp::folder_key(&dir))));
    }
    let mut known = KNOWN_DIRS.lock().unwrap_or_else(|e| e.into_inner());
    let known = known.get_or_insert_with(HashMap::new);
    if dirs.is_empty() {
        dirs = known.get(package_id).cloned().unwrap_or_default();
    } else {
        known.insert(package_id.to_string(), dirs.clone());
    }
    dirs
}

/// Sdílené složky aplikace mimo složku instalace, ze kterých si cizí programy mohou načíst
/// knihovny: v ProgramData a AppData složka, jejíž název začíná názvem složky instalace –
/// „C:\ProgramData\obs-studio-hook“ k „obs-studio“ (hák OBS pro záznam her se načte do her
/// i do grafických procesů jiných aplikací, třeba ASUS Armoury Crate; instalátor OBS ho
/// kontroluje taky).
fn related_data_dirs(install_dirs: &[String]) -> Vec<String> {
    let keys: Vec<String> = install_dirs
        .iter()
        .filter_map(|dir| Path::new(dir.trim_end_matches('\\')).file_name().map(|n| compact(&n.to_string_lossy())))
        .filter(|key| key.len() >= 4)
        .collect();
    if keys.is_empty() {
        return Vec::new();
    }
    let roots = ["ProgramData", "APPDATA", "LOCALAPPDATA"].into_iter().filter_map(|var| std::env::var_os(var).map(PathBuf::from));
    let mut found = Vec::new();
    for root in roots {
        let Ok(entries) = std::fs::read_dir(&root) else { continue };
        for entry in entries.flatten().filter(|e| e.path().is_dir()) {
            let name = compact(&entry.file_name().to_string_lossy());
            if keys.iter().any(|key| name.starts_with(key.as_str())) {
                found.push(format!("{}\\", arp::folder_key(&entry.path())));
            }
        }
    }
    found
}

/// Název složky jen z písmen a číslic, malými písmeny („obs-studio-hook“ → „obsstudiohook“).
fn compact(name: &str) -> String {
    name.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

/// Cesty knihoven (DLL) načtených v procesu; proces, do kterého nejde nahlédnout
/// (běží s právy správce, chráněný), nemá žádné.
#[cfg(windows)]
fn module_paths(pid: u32) -> Vec<String> {
    use windows_sys::Win32::Foundation::{CloseHandle, GetLastError, ERROR_BAD_LENGTH, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, MODULEENTRY32W, TH32CS_SNAPMODULE, TH32CS_SNAPMODULE32,
    };

    let mut paths = Vec::new();
    // SAFETY: snapshot se zavře; cesta se čte jen do první nuly v poli pevné délky
    unsafe {
        // ERROR_BAD_LENGTH = proces právě načítá knihovny – stačí to zkusit znovu
        let mut snapshot = INVALID_HANDLE_VALUE;
        for _ in 0..3 {
            snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
            if snapshot != INVALID_HANDLE_VALUE || GetLastError() != ERROR_BAD_LENGTH {
                break;
            }
        }
        if snapshot == INVALID_HANDLE_VALUE {
            return paths;
        }
        let mut entry: MODULEENTRY32W = std::mem::zeroed();
        entry.dwSize = std::mem::size_of::<MODULEENTRY32W>() as u32;
        let mut ok = Module32FirstW(snapshot, &mut entry) != 0;
        while ok {
            let len = entry.szExePath.iter().position(|&c| c == 0).unwrap_or(entry.szExePath.len());
            paths.push(String::from_utf16_lossy(&entry.szExePath[..len]));
            ok = Module32NextW(snapshot, &mut entry) != 0;
        }
        CloseHandle(snapshot);
    }
    paths
}

#[cfg(not(windows))]
fn module_paths(_pid: u32) -> Vec<String> {
    Vec::new()
}

/// Cizí programy, které mají načtené soubory aplikace – instalátor je nemůže přepsat
/// (winget 0x8A150111 „používá jiná aplikace“): modul virtuální kamery OBS v prohlížeči,
/// v Discordu nebo ve videohovoru. Programy aplikace samotné (spustitelný soubor v její
/// složce) a procesy Windows sem nepatří.
pub(crate) fn file_users(package_id: &str, name: &str) -> Vec<RunningProcess> {
    let mut dirs = app_dirs(package_id, name);
    if dirs.is_empty() {
        return Vec::new();
    }
    dirs.extend(related_data_dirs(&dirs));
    let all = processes();
    let own = own_tree(std::process::id(), &all);
    let windows = visible_window_pids();
    all.into_iter()
        .filter(|p| !own.contains(&p.pid) && !in_windows(&p.path) && !dirs.iter().any(|dir| inside(&p.path, dir)))
        .filter(|p| module_paths(p.pid).iter().any(|module| dirs.iter().any(|dir| inside(module, dir))))
        .map(|p| {
            let description = crate::version_info::fields(Path::new(&p.path), &["FileDescription"])
                .remove(0)
                .or_else(|| Path::new(&p.path).file_stem().map(|s| s.to_string_lossy().into_owned()));
            RunningProcess {
                visible: windows.contains(&p.pid),
                gui: is_gui_program(&p.path),
                certain: false,
                description,
                created: p.created,
                pid: p.pid,
                name: p.name,
                path: p.path,
            }
        })
        .collect()
}

/// HubGet a všechny jeho podřízené procesy (WebView2, pomocníci) – ty se nikdy nezavírají.
fn own_tree(own: u32, all: &[Process]) -> HashSet<u32> {
    let mut tree = HashSet::from([own]);
    // Rodič má (skoro vždy) nižší pořadí ve výpisu, ale jistota je opakovat, dokud něco přibývá
    loop {
        let before = tree.len();
        for p in all {
            if tree.contains(&p.parent) && p.pid != 0 {
                tree.insert(p.pid);
            }
        }
        if tree.len() == before {
            return tree;
        }
    }
}

/// Knihovny a programy ve složkách aplikace (pro Restart Manager) – nejvýš MAX_RM_FILES.
const MAX_RM_FILES: usize = 3000;

fn binaries_in(dirs: &[String]) -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut stack: Vec<(PathBuf, u32)> = dirs.iter().map(|d| (PathBuf::from(d.trim_end_matches('\\')), 0)).collect();
    while let Some((dir, depth)) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                if depth < 6 {
                    stack.push((path, depth + 1));
                }
            } else if path.extension().is_some_and(|e| e.eq_ignore_ascii_case("dll") || e.eq_ignore_ascii_case("exe")) {
                files.push(path);
                if files.len() >= MAX_RM_FILES {
                    return files;
                }
            }
        }
    }
    files
}

/// Kdo drží soubory podle Restart Manageru (jako instalátory – OBS): vidí i otevřené soubory
/// a služby, nejen načtené knihovny. Vrací (proces, název programu, krátký název služby).
#[cfg(windows)]
fn restart_manager_users(files: &[PathBuf]) -> Vec<(Target, String, Option<String>)> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::System::RestartManager::{
        RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY, RM_PROCESS_INFO,
    };
    if files.is_empty() {
        return Vec::new();
    }
    let wide: Vec<Vec<u16>> = files.iter().map(|f| f.as_os_str().encode_wide().chain([0]).collect()).collect();
    let pointers: Vec<*const u16> = wide.iter().map(|w| w.as_ptr()).collect();
    let text = |buffer: &[u16]| String::from_utf16_lossy(&buffer[..buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len())]);
    let mut found = Vec::new();
    // SAFETY: řetězce i pole žijí po celou relaci; RmGetList dostane pole o velikosti, kterou sám vrátil
    unsafe {
        let mut session = 0u32;
        let mut key = [0u16; CCH_RM_SESSION_KEY as usize + 1];
        if RmStartSession(&mut session, 0, key.as_mut_ptr()) != 0 {
            return found;
        }
        if RmRegisterResources(session, pointers.len() as u32, pointers.as_ptr(), 0, std::ptr::null(), 0, std::ptr::null()) == 0 {
            let (mut needed, mut count, mut reasons) = (0u32, 0u32, 0u32);
            let _ = RmGetList(session, &mut needed, &mut count, std::ptr::null_mut(), &mut reasons);
            if needed > 0 {
                let mut info: Vec<RM_PROCESS_INFO> = vec![std::mem::zeroed(); needed as usize];
                count = needed;
                if RmGetList(session, &mut needed, &mut count, info.as_mut_ptr(), &mut reasons) == 0 {
                    for item in info.iter().take(count as usize) {
                        let service = text(&item.strServiceShortName);
                        let target = Target { pid: item.Process.dwProcessId, created: file_time(item.Process.ProcessStartTime) };
                        found.push((target, text(&item.strAppName), (!service.is_empty()).then_some(service)));
                    }
                }
            }
        }
        RmEndSession(session);
    }
    found
}

#[cfg(not(windows))]
fn restart_manager_users(_files: &[PathBuf]) -> Vec<(Target, String, Option<String>)> {
    Vec::new()
}

/// Co drží soubory aplikace – pro průvodce „Proč aktualizace selhala?“: načtené knihovny
/// (`file_users`) i Restart Manager (otevřené soubory, služby, procesy, do kterých bez práv
/// správce nevidíme). Bez procesů HubGetu; služba má popis „název (služba)“.
#[tauri::command]
pub async fn app_blockers(package_id: String, name: String) -> Result<Vec<RunningProcess>, String> {
    background(move || Ok(offer(blockers(&package_id, &name)))).await
}

fn blockers(package_id: &str, name: &str) -> Vec<RunningProcess> {
    {
        let mut users = file_users(package_id, name);
        let mut dirs = app_dirs(package_id, name);
        if dirs.is_empty() {
            return users;
        }
        dirs.extend(related_data_dirs(&dirs));
        let all = processes();
        let own = own_tree(std::process::id(), &all);
        let windows = visible_window_pids();
        for (Target { pid, created }, app_name, service) in restart_manager_users(&binaries_in(&dirs)) {
            if pid == 0 || own.contains(&pid) || users.iter().any(|u| u.pid == pid) {
                continue;
            }
            let process = all.iter().find(|p| p.pid == pid);
            let path = process.map(|p| p.path.clone()).unwrap_or_default();
            users.push(RunningProcess {
                pid,
                name: process.map(|p| p.name.clone()).unwrap_or_else(|| app_name.clone()),
                visible: windows.contains(&pid),
                gui: !path.is_empty() && is_gui_program(&path),
                certain: false,
                description: Some(match service {
                    Some(service) => format!("{app_name} ({service})"),
                    None => app_name,
                }),
                created,
                path,
            });
        }
        users
    }
}

/// Hlídání během operace (opakování po chybě „inUseByOther“): pomocné procesy bez okna, které
/// mají načtené soubory aplikace, se ukončují znovu a znovu, dokud operace běží. Služba kamery
/// v Edgi a v aplikaci Claude (modul virtuální kamery OBS) se po ukončení do pár sekund spustí
/// znovu – instalátor, který si načtené soubory kontroluje (OBS), by na ni narazil zase. Okna
/// programů se nezavírají (proces s viditelným oknem hlídání vynechá). Konec = drop.
pub(crate) struct HolderWatch {
    stop: std::sync::Arc<std::sync::atomic::AtomicBool>,
}

/// Jak často hlídání hledá znovu spuštěné procesy (výčet modulů trvá ~0,1 s).
const WATCH_EVERY: Duration = Duration::from_millis(300);

impl HolderWatch {
    pub(crate) fn start(package_id: String, name: String) -> Self {
        use std::sync::atomic::{AtomicBool, Ordering};
        let stop = std::sync::Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        std::thread::spawn(move || {
            while !flag.load(Ordering::Relaxed) {
                let helpers: Vec<Target> = file_users(&package_id, &name).iter().filter(|p| !p.visible).map(RunningProcess::target).collect();
                if !helpers.is_empty() {
                    terminate(&helpers, true, Duration::from_secs(2));
                }
                std::thread::sleep(WATCH_EVERY);
            }
        });
        HolderWatch { stop }
    }
}

impl Drop for HolderWatch {
    fn drop(&mut self) {
        self.stop.store(true, std::sync::atomic::Ordering::Relaxed);
    }
}

/// Názvy programů z `file_users` bez opakování („Microsoft Edge, Claude“); None = žádné.
pub(crate) fn file_user_names(users: &[RunningProcess]) -> Option<String> {
    let mut names: Vec<&str> = Vec::new();
    for name in users.iter().filter_map(|p| p.description.as_deref()) {
        if !names.iter().any(|n| n.eq_ignore_ascii_case(name)) {
            names.push(name);
        }
    }
    (!names.is_empty()).then(|| names.join(", "))
}

/// Cizí programy, které mají načtené soubory aplikace (AppInUseDialog po chybě „inUseByOther“).
#[tauri::command]
pub async fn app_file_users(package_id: String, name: String) -> Result<Vec<RunningProcess>, String> {
    background(move || Ok(offer(file_users(&package_id, &name)))).await
}

/// Procesy aplikace: podle složek instalace (registr + zapamatované z dřívějška)
/// a podle názvu aplikace / id balíčku.
#[tauri::command]
pub async fn app_processes(package_id: String, name: String) -> Result<Vec<RunningProcess>, String> {
    background(move || {
        let dirs = app_dirs(&package_id, &name);
        let (apps, _) = leftovers::name_keys(&name, &package_id);
        let own = std::process::id();
        let own_dir = std::env::current_exe().ok().and_then(|exe| exe.parent().map(|d| format!("{}\\", d.to_string_lossy().to_lowercase())));
        let windows = visible_window_pids();
        let found = processes()
            .into_iter()
            .filter(|p| p.pid != own && !in_windows(&p.path) && own_dir.as_deref().map_or(true, |dir| !inside(&p.path, dir)))
            .filter_map(|p| {
                let certain = dirs.iter().any(|dir| inside(&p.path, dir));
                (certain || named_like_app(&p.path, &apps)).then(|| RunningProcess {
                    visible: windows.contains(&p.pid),
                    gui: is_gui_program(&p.path),
                    certain,
                    description: None,
                    created: p.created,
                    pid: p.pid,
                    name: p.name,
                    path: p.path,
                })
            })
            .collect();
        Ok(offer(found))
    })
    .await
}

/// Pošle procesům požadavek na zavření (taskkill; s `force` natvrdo) a počká
/// nejvýš `wait`, než skončí. Vrátí ty, které běží dál. Proces, který mezitím skončil (jeho id může
/// mít jiný), se vynechá.
fn terminate(targets: &[Target], force: bool, wait: Duration) -> Vec<u32> {
    let own = own_tree(std::process::id(), &processes());
    let targets: Vec<Target> = targets.iter().copied().filter(|t| !own.contains(&t.pid)).collect();
    for target in &targets {
        let Some(_held) = hold(*target) else { continue };
        let pid = target.pid;
        let mut command = hidden_command(&system_tool("taskkill.exe").to_string_lossy());
        command.args(["/PID", &pid.to_string(), "/T"]);
        if force {
            command.arg("/F");
        }
        let _ = crate::process::run(command, Duration::from_secs(15));
    }
    let deadline = Instant::now() + wait;
    loop {
        let alive: Vec<u32> = {
            let running: Vec<Target> = processes().iter().map(|p| Target { pid: p.pid, created: p.created }).collect();
            targets.iter().filter(|target| running.contains(target)).map(|target| target.pid).collect()
        };
        if alive.is_empty() || Instant::now() > deadline {
            return alive;
        }
        std::thread::sleep(Duration::from_millis(300));
    }
}

/// Zavře procesy aplikace: nejdřív slušně (zpráva o zavření oknům – aplikace
/// se může zeptat na uložení), s `force` natvrdo. Vrátí procesy, které běží dál.
#[tauri::command]
pub async fn close_processes(pids: Vec<u32>, force: bool) -> Result<Vec<u32>, String> {
    background(move || {
        let (targets, refused) = offered_targets(&pids);
        let mut alive = terminate(&targets, force, Duration::from_secs(if force { 5 } else { 10 }));
        alive.extend(still_running(refused));
        Ok(alive)
    })
    .await
}

/// Výsledek zavírání aplikace (`close_app`) a její stav při čekání (`app_close_state`).
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CloseState {
    /// Procesy, které běží dál.
    alive: Vec<u32>,
    /// Procesy, na které se čeká: aplikace se ptá na uložení práce, nebo s ní uživatel
    /// dál pracuje (má reagující hlavní okno) – natvrdo se neukončují.
    waiting: Vec<u32>,
}

/// Jak dlouho po žádosti o zavření čekat na aplikaci, které nezůstalo žádné reagující
/// okno (schovala se k hodinám, ukládá nastavení, zamrzla), než se ukončí natvrdo.
const HIDDEN_GRACE: Duration = Duration::from_secs(3);
/// Jak dlouho čekat na aplikaci, která po žádosti o zavření nechala okno, jak bylo –
/// žádost ignoruje (ChatGPT), nebo se ještě zavírá – než se ukončí natvrdo.
const IGNORED_WAIT: Duration = Duration::from_secs(5);

/// Okna aplikace po žádosti o zavření.
#[derive(Debug, Default, PartialEq)]
struct AfterRequest {
    /// Procesy, které běží dál.
    alive: Vec<u32>,
    /// Z nich procesy s viditelným, reagujícím hlavním oknem.
    windowed: Vec<u32>,
    /// Aplikace se ptá na uložení práce: ukázala nové okno (dialog „Uložit změny?“),
    /// nebo má hlavní okno zablokované modálním dialogem.
    asking: bool,
}

/// Stav procesů `pids`; `before` = okna aplikace před žádostí o zavření (nová okna po ní
/// jsou dotaz na uložení), `None` = okna se neporovnávají.
fn after_request(pids: &[u32], before: Option<&HashSet<isize>>) -> AfterRequest {
    let running: HashSet<u32> = processes().iter().map(|p| p.pid).collect();
    let alive: Vec<u32> = pids.iter().copied().filter(|p| running.contains(p)).collect();
    let windows: Vec<TopWindow> = top_windows().into_iter().filter(|w| alive.contains(&w.pid)).collect();
    let mut windowed: Vec<u32> = windows.iter().filter(|w| w.main && w.responsive).map(|w| w.pid).collect();
    windowed.sort_unstable();
    windowed.dedup();
    let asking = before.is_some_and(|before| {
        windows.iter().any(|w| w.responsive && (!before.contains(&w.hwnd) || (w.main && !w.enabled)))
    });
    AfterRequest { alive, windowed, asking }
}

/// Další krok po žádosti o zavření.
#[derive(Debug, PartialEq)]
enum NextStep {
    /// Ještě chvíli počkat.
    Wait,
    /// Aplikace se zavřela.
    Closed,
    /// Ptá se na uložení práce – nechat běžet, rozhodne uživatel.
    Ask,
    /// Zavření ignoruje, schovala se k hodinám, nebo zamrzla – zbytek natvrdo.
    Force,
}

fn next_step(state: &AfterRequest, elapsed: Duration) -> NextStep {
    if state.alive.is_empty() {
        NextStep::Closed
    } else if state.asking {
        NextStep::Ask
    } else if (state.windowed.is_empty() && elapsed >= HIDDEN_GRACE) || elapsed >= IGNORED_WAIT {
        NextStep::Force
    } else {
        NextStep::Wait
    }
}

/// Zavře aplikaci bez ztráty rozdělané práce: oknům pošle žádost o zavření (jako
/// křížek) a chvíli počká.
///  - Ukáže-li aplikace dotaz na uložení (nové okno, zablokované hlavní okno), nic
///    neukončí a vrátí procesy, na které se čeká (`waiting`) – zavře je uživatel.
///  - Jinak – zavřela se, schovala se k hodinám, zamrzla, nebo žádost ignoruje
///    a okno nechá, jak bylo (ChatGPT) – zbylé procesy ukončí natvrdo.
#[tauri::command]
pub async fn close_app(pids: Vec<u32>) -> Result<CloseState, String> {
    background(move || {
        let (targets, refused) = offered_targets(&pids);
        let refused = still_running(refused);
        let own = own_tree(std::process::id(), &processes());
        let targets: Vec<Target> = targets.into_iter().filter(|t| !own.contains(&t.pid)).collect();
        let pids: Vec<u32> = targets.iter().map(|t| t.pid).collect();
        // Proces mimo výpisy HubGet nezavírá – pro frontend běží dál
        let with_refused = |mut alive: Vec<u32>| {
            alive.extend(&refused);
            alive
        };
        let before: HashSet<isize> = top_windows().iter().filter(|w| pids.contains(&w.pid)).map(|w| w.hwnd).collect();
        // Jen žádost o zavření, bez čekání
        terminate(&targets, false, Duration::ZERO);
        let start = Instant::now();
        loop {
            let state = after_request(&pids, Some(&before));
            match next_step(&state, start.elapsed()) {
                NextStep::Wait => std::thread::sleep(Duration::from_millis(300)),
                NextStep::Closed => return Ok(CloseState { alive: with_refused(Vec::new()), waiting: Vec::new() }),
                NextStep::Ask => return Ok(CloseState { waiting: if state.windowed.is_empty() { state.alive.clone() } else { state.windowed }, alive: with_refused(state.alive) }),
                NextStep::Force => {
                    let rest: Vec<Target> = targets.iter().copied().filter(|t| state.alive.contains(&t.pid)).collect();
                    return Ok(CloseState { alive: with_refused(terminate(&rest, true, Duration::from_secs(5))), waiting: Vec::new() });
                }
            }
        }
    })
    .await
}

/// Stav aplikace, na jejíž zavření se čeká (ptala se na uložení práce): které procesy
/// běží a které mají viditelné, reagující hlavní okno – dokud ho mají, uživatel s ní
/// pracuje (i když dotaz na uložení zrušil). Nic neukončuje.
#[tauri::command]
pub async fn app_close_state(pids: Vec<u32>) -> Result<CloseState, String> {
    background(move || {
        let state = after_request(&pids, None);
        Ok(CloseState { alive: state.alive, waiting: state.windowed })
    })
    .await
}

/// Ukončí procesy bez dotazu (procesy na pozadí před operací, pozůstatky po
/// odinstalaci): nejdřív slušně s krátkým čekáním, kdo nereaguje, natvrdo.
/// Vrátí procesy, které ukončit nešlo (běží s právy správce).
#[tauri::command]
pub async fn end_processes(pids: Vec<u32>) -> Result<Vec<u32>, String> {
    background(move || {
        let (targets, refused) = offered_targets(&pids);
        let alive = terminate(&targets, false, Duration::from_secs(3));
        let rest: Vec<Target> = targets.into_iter().filter(|t| alive.contains(&t.pid)).collect();
        let mut alive = if rest.is_empty() { Vec::new() } else { terminate(&rest, true, Duration::from_secs(5)) };
        alive.extend(still_running(refused));
        Ok(alive)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nested_install_dirs() {
        let entry = arp::ArpEntry::with_paths(r"", r"C:\Program Files\obs-studio\bin\64bit\obs64.exe");
        assert_eq!(install_dirs(&entry), [PathBuf::from(r"C:\Program Files\obs-studio")]);
        // GeForce NOW: ikona v podsložce CEF, procesy běží z celé složky aplikace
        let gfn = arp::ArpEntry::with_paths("", r"C:\Users\u\AppData\Local\NVIDIA Corporation\GeForceNOW\CEF\GeForceNOW.exe,0");
        assert!(install_dirs(&gfn).contains(&PathBuf::from(r"C:\Users\u\AppData\Local\NVIDIA Corporation\GeForceNOW")));
        let broad = arp::ArpEntry::with_paths(r"C:\Program Files\", "");
        assert!(install_dirs(&broad).is_empty());
    }

    #[test]
    fn processes_named_like_app() {
        let (obs, _) = leftovers::name_keys("OBS Studio", "OBSProject.OBSStudio");
        assert!(named_like_app(r"C:\Program Files\obs-studio\bin\64bit\obs64.exe", &obs));
        assert!(!named_like_app(r"C:\Program Files\Mozilla Firefox\firefox.exe", &obs));
        let (discord, _) = leftovers::name_keys("Discord", r"ARP\User\X64\Discord");
        assert!(named_like_app(r"C:\Users\x\AppData\Local\Discord\app-1.0.9264\Discord.exe", &discord));
        // „NVIDIA App“ bez vydavatele je jen „app“ – obecné slovo nesmí chytit cizí složku „app“
        let (nvidia, _) = leftovers::name_keys("NVIDIA App", "Nvidia.NvidiaApp");
        assert!(named_like_app(r"C:\Program Files\NVIDIA Corporation\NVIDIA App\CEF\NVIDIA Overlay.exe", &nvidia));
        assert!(!named_like_app(r"C:\Users\x\AppData\Local\ChatGPT\app\ChatGPT.exe", &nvidia));
    }

    #[test]
    fn nazvy_cizich_programu() {
        let user = |name: &str, description: Option<&str>| RunningProcess {
            pid: 1,
            name: name.into(),
            path: String::new(),
            visible: false,
            gui: true,
            certain: false,
            description: description.map(str::to_string),
            created: 0,
        };
        let users = [
            user("msedge.exe", Some("Microsoft Edge")),
            user("msedge.exe", Some("Microsoft Edge")),
            user("claude.exe", Some("Claude")),
            user("x.exe", None),
        ];
        assert_eq!(file_user_names(&users).as_deref(), Some("Microsoft Edge, Claude"));
        assert_eq!(file_user_names(&[]), None);
    }

    #[test]
    fn nazev_slozky_bez_znaku() {
        assert_eq!(compact("obs-studio-hook"), "obsstudiohook");
        assert!(compact("obs-studio-hook").starts_with(&compact("obs-studio")));
        assert!(!compact("OBS Settings").starts_with(&compact("obs-studio")));
        // Krátký název složky („App“) by chytil cizí složky – related_data_dirs ho vynechá
        assert!(compact("app").len() < 4);
    }

    #[test]
    fn vlastni_procesy_hubgetu() {
        let p = |pid: u32, parent: u32| Process { pid, parent, name: String::new(), path: String::new(), created: 0 };
        // HubGet 10 → WebView2 11 → jeho podprocesy 12, 13; cizí 20 → 21
        let all = [p(13, 11), p(10, 1), p(11, 10), p(12, 11), p(20, 1), p(21, 20)];
        let tree = own_tree(10, &all);
        assert_eq!(tree, HashSet::from([10, 11, 12, 13]));
    }

    #[test]
    fn zavrit_jde_jen_vypsane_procesy() {
        let now = Instant::now();
        let offered: Offered = HashMap::from([(10, (111, now)), (20, (222, now))]);
        assert_eq!(select(&offered, &[10, 30, 20], now), (vec![Target { pid: 10, created: 111 }, Target { pid: 20, created: 222 }], vec![30]));
        // Starý výpis už neplatí
        assert_eq!(select(&offered, &[10], now + OFFER_TTL), (vec![], vec![10]));
        assert_eq!(select(&Offered::new(), &[10], now), (vec![], vec![10]));
    }

    /// Skutečný proces: id s jiným časem vzniku (Windows ho daly jinému procesu) se neukončí.
    #[test]
    fn pred_ukoncenim_se_overi_cas_vzniku() {
        let mut child = hidden_command(&system_tool("ping.exe").to_string_lossy()).args(["-n", "60", "127.0.0.1"]).spawn().unwrap();
        let pid = child.id();
        let created = processes().iter().find(|p| p.pid == pid).map(|p| p.created).expect("běží");
        assert_ne!(created, 0);
        assert!(hold(Target { pid, created }).is_some());
        assert!(hold(Target { pid, created: created + 1 }).is_none() && hold(Target { pid, created: 0 }).is_none());
        // Vlastní podřízené procesy se nezavírají nikdy, proto přímo kontrola před ukončením a výpis
        let listed = offer(vec![RunningProcess {
            pid,
            name: "ping.exe".into(),
            path: String::new(),
            visible: false,
            gui: false,
            certain: true,
            description: None,
            created,
        }]);
        assert_eq!(offered_targets(&[pid, 4]), (vec![listed[0].target()], vec![4]));
        assert_eq!(still_running(vec![pid, u32::MAX]), [pid]);
        assert!(!serde_json::to_string(&listed).unwrap().contains("created"));
        let _ = child.kill();
        let _ = child.wait();
    }

    /// Co drží soubory OBS včetně Restart Manageru: cargo test --lib running::tests::live_blockers -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_blockers() {
        let start = Instant::now();
        for user in blockers("OBSProject.OBSStudio", "OBS Studio") {
            println!("{} ({}) {:?} okno={}", user.name, user.pid, user.description, user.visible);
        }
        println!("za {:?}", start.elapsed());
    }

    /// Kdo má načtené soubory OBS (virtuální kamera): cargo test --lib running -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_file_users() {
        let start = Instant::now();
        let users = file_users("OBSProject.OBSStudio", "OBS Studio");
        for user in &users {
            println!("{} ({}) {:?} {}", user.name, user.pid, user.description, user.path);
        }
        println!("{:?} → {:?} za {:?}", users.len(), file_user_names(&users), start.elapsed());
    }

    #[test]
    fn gui_subsystem() {
        let windows = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into());
        assert!(is_gui_program(&format!(r"{windows}\explorer.exe")));
        assert!(!is_gui_program(&format!(r"{windows}\System32\cmd.exe")));
        assert!(!is_gui_program(r"C:\Neexistujici HubGet\app.exe"));
    }

    #[test]
    fn rozhodnuti_po_zadosti_o_zavreni() {
        let state = |alive: &[u32], windowed: &[u32], asking: bool| AfterRequest { alive: alive.to_vec(), windowed: windowed.to_vec(), asking };
        let s = Duration::from_secs;
        // Zavřela se – hotovo, nic natvrdo
        assert_eq!(next_step(&state(&[], &[], false), s(0)), NextStep::Closed);
        // Bez okna (schovaná k hodinám, zamrzlá): chvíli počkat, pak natvrdo
        assert_eq!(next_step(&state(&[1, 2], &[], false), s(1)), NextStep::Wait);
        assert_eq!(next_step(&state(&[1, 2], &[], false), HIDDEN_GRACE), NextStep::Force);
        // Okno zůstalo beze změny – žádost ignoruje (ChatGPT): chvíli počkat, pak natvrdo
        assert_eq!(next_step(&state(&[1, 2], &[1], false), s(4)), NextStep::Wait);
        assert_eq!(next_step(&state(&[1, 2], &[1], false), IGNORED_WAIT), NextStep::Force);
        // Dotaz na uložení: hned nechat na uživateli – nikdy natvrdo
        assert_eq!(next_step(&state(&[1, 2], &[1], true), s(0)), NextStep::Ask);
        assert_eq!(next_step(&state(&[1, 2], &[1], true), s(60)), NextStep::Ask);
    }
}
