//! Spuštění příkazu s právy správce (UAC).
//!
//! HubGet spustí sám sebe s parametrem [`ELEVATED_FLAG`] přes ShellExecuteEx („runas“) – Windows
//! zobrazí dialog UAC. Povýšený pomocný proces spustí správce balíčků a jeho výstup a návratový
//! kód posílá pojmenovanou rourou (stejné zprávy jako admin_task.rs), takže průběh i protokol
//! fungují stejně jako bez povýšení. Zrušení jde stejnou rourou (běžný proces nemůže povýšený
//! proces ukončit přímo). Žádný soubor ve složce uživatele povýšený pomocník kvůli tomu nezapisuje –
//! jiný program by ho mohl podvrhnout nebo přesměrovat odkazem. Čte jediný: instalátor, který HubGet
//! stáhl předem; zkopíruje ho do chráněné složky a tam ověří jeho kontrolní součet (`take_installer`).
//!
//! Kdo s kým mluví:
//! - pomocník dostane v příkazové řádce (kterou potvrdil dialog UAC) id procesu HubGetu, hned ho
//!   otevře a drží (id tak Windows nedají jinému procesu), ověří, že běží ze stejného souboru jako
//!   on, a v rouře přijme jen klienta s tímto id,
//! - HubGet ověří, že rouru vytvořil právě ten proces, který spustil.
//!
//! „Požádat o práva správce jen jednou“ (nebezpečné nastavení, výchozí vypnuto): první povýšená
//! operace spustí pomocníka s [`ELEVATED_SESSION_FLAG`], který běží do konce HubGetu a další
//! operace bere z roury – bez dalšího dialogu UAC. Přijme jen povolený tvar příkazu (instalace,
//! aktualizace a odinstalace podle id z oficiálního zdroje, známé parametry instalátoru; skripty
//! PowerShellu jen přesně tak, jak je sestaví HubGet); jiný příkaz jde přes běžné povýšení s UAC.
//! Stejného pomocníka používá i dávka „Čeká na potvrzení“ (jeden dialog UAC) – po jejím konci skončí.
//!
//! Pomocník relace skončí i po čtvrt hodině bez práce a po zpřísnění nastavení (rozdělaná operace
//! doběhne); další operace se pak znovu zeptá.
//!
//! Program si pomocník vždy ověří sám: winget najde v chráněné složce WindowsApps (jinak skončí
//! chybou), Chocolatey spustí jen ze složky, kterou smí měnit jen správci, PowerShell ze System32
//! nebo z chráněné složky v Program Files. Programy dostanou čisté prostředí (`clean_env`) – proměnné
//! uživatele může změnit kterýkoli jeho program.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use crate::admin_task::{self, acl, pipe, trusted, Conversation, Message, Reader};
use crate::process::{CancelToken, Exit, Output};

/// Parametr, se kterým se HubGet spouští jako povýšený pomocný proces.
pub const ELEVATED_FLAG: &str = "--unibox-elevated";
/// Parametr povýšeného pomocníka pro celé spuštění HubGetu.
pub const ELEVATED_SESSION_FLAG: &str = "--unibox-elevated-session";

const ERROR_ACCESS_DENIED: i32 = 5;
const ERROR_INVALID_PARAMETER: i32 = 87;
/// Uživatel odmítl dialog UAC.
const ERROR_CANCELLED: i32 = 1223;

/// Začátek názvu roury pomocníka.
const PIPE_PREFIX: &str = "HubGet.Elevated.";
/// Jak dlouho HubGet čeká na rouru spuštěného pomocníka.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Pomocník, ke kterému se HubGet nepřipojí, skončí.
const UNUSED_EXIT: Duration = Duration::from_secs(60);
/// Pomocník relace bez práce skončí – povýšený proces nemá čekat celý den na to, že se možná použije.
const SESSION_IDLE: Duration = Duration::from_secs(15 * 60);
/// Jak dlouho po zrušení čekat, až pomocník program ukončí.
const CANCEL_WAIT: Duration = Duration::from_secs(20);

/// Oficiální instalace Chocolatey (choco.rs) – smí běžet s právy správce jen přesně v této podobě.
pub fn choco_setup_args() -> Vec<String> {
    let script = format!(
        "{}[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.ServicePointManager]::SecurityProtocol -bor 3072; \
         iex ((New-Object System.Net.WebClient).DownloadString('https://community.chocolatey.org/install.ps1'))",
        crate::powershell::ADMIN_PRELUDE
    );
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &script].iter().map(|s| s.to_string()).collect()
}

/// Je to přesně oficiální instalace Chocolatey (systémový powershell.exe se skriptem výše)?
fn is_setup_command(program: &str, args: &[String]) -> bool {
    program.eq_ignore_ascii_case(&crate::powershell::powershell_exe().to_string_lossy()) && args == choco_setup_args()
}

// ── Co smí běžet s právy správce ─────────────────────────────────────────

/// Název programu bez přípony, malými písmeny („C:\…\winget.exe“ → „winget“).
fn stem(program: &str) -> String {
    Path::new(program).file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default()
}

/// Skript PowerShellu, který smí běžet s právy správce i bez dalšího dialogu UAC: operace s moduly
/// v podobě, jakou sestaví HubGet (dev.rs; PowerShell 7 jen z chráněné složky), dokončení odložené
/// registrace připravené aktualizace MSIX (package_services.rs), zásady soukromí (privacy.rs)
/// a instalace aktualizací Windows (windows_update.rs).
fn is_hubget_script(program: &str, args: &[String]) -> bool {
    let module = crate::dev::is_module_command(program, args) && {
        let path = Path::new(program);
        stem(program) == "powershell" || (acl::admin_file(path) && path.parent().is_some_and(acl::trusted_folder))
    };
    module
        || crate::package_services::is_register_command(program, args)
        || crate::privacy::is_policy_command(program, args)
        || crate::windows_update::is_install_command(program, args)
}

/// Winget z chráněné složky nejde najít nebo spustit – nic jiného HubGet s právy správce nespustí.
const WINGET_MISSING: &str = "Winget z chráněné složky WindowsApps se nepodařilo spustit s právy správce. Opravte nebo znovu nainstalujte aplikaci App Installer (winget) z Microsoft Storu.";

/// Jde program správce balíčků spustit s právy správce? winget vždy (povýšený pomocník si najde ten
/// z chráněné složky), Chocolatey jen ze složky, kterou smí měnit jen správci.
pub fn is_allowed(program: &str) -> bool {
    match stem(program).as_str() {
        "winget" => true,
        "choco" => Path::new(program).parent().is_some_and(crate::choco::protected),
        _ => false,
    }
}

/// Smí příkaz běžet s právy správce po potvrzení dialogu UAC?
fn may_elevate(program: &str, args: &[String]) -> bool {
    is_allowed(program) || is_setup_command(program, args) || is_hubget_script(program, args)
}

/// winget bez vlastní cesty: alias ve složce uživatele, nebo jen jméno.
fn standard_winget(program: &str) -> bool {
    program.eq_ignore_ascii_case("winget") || winget_alias(program)
}

/// Alias „App Installeru“ ve složce uživatele.
fn winget_alias(program: &str) -> bool {
    let path = Path::new(program);
    admin_task::local_path(path) && program.to_lowercase().ends_with(r"\appdata\local\microsoft\windowsapps\winget.exe") && std::fs::symlink_metadata(path).is_ok()
}

/// Záznam aplikace nainstalované pro celý počítač („ARP\Machine\X64\{…}“) – ne pro uživatele, jejíž
/// odinstalátor může v registru změnit kterýkoli program.
fn machine_entry(id: &str) -> bool {
    let parts: Vec<&str> = id.split('\\').collect();
    let [arp, scope, arch, key] = parts[..] else { return false };
    arp == "ARP" && scope == "Machine" && matches!(arch, "X64" | "X86" | "Arm64") && !key.is_empty() && !key.chars().any(|c| c.is_control() || c == '"')
}

/// Jen parametry instalátoru, které sestavuje HubGet (operations.rs), a ALLUSERS=1 (winget.rs).
fn known_installer_args(value: &str) -> bool {
    value.split_whitespace().all(|token| crate::operations::known_installer_arg(token) || token == "ALLUSERS=1")
}

/// Parametry wingetu pro pomocníka relace: instalace, aktualizace nebo odinstalace podle přesného id
/// z oficiálního zdroje, jen se známými přepínači ve tvaru, jaký sestaví winget.rs (žádné
/// „--přepínač=hodnota“ ani zkratky). Aktualizace dostane zdroj výslovně. None = nepřijmout
/// (vlastní parametry a složka, vynechaná kontrola hashe, rozsah „user“…).
fn winget_session_args(args: &[String]) -> Option<Vec<String>> {
    let (verb, rest) = args.split_first()?;
    if !matches!(verb.as_str(), "install" | "upgrade" | "uninstall") {
        return None;
    }
    let mut seen: Vec<&str> = Vec::new();
    let mut id = "";
    let mut i = 0;
    while let Some(flag) = rest.get(i).map(String::as_str) {
        if seen.contains(&flag) {
            return None;
        }
        seen.push(flag);
        let value = rest.get(i + 1).map(String::as_str);
        // true = přepínač má hodnotu (přeskočit i ji)
        let takes_value = match (flag, value) {
            ("--id", Some(value)) if admin_task::valid_id(value) || (verb == "uninstall" && machine_entry(value)) => {
                id = value;
                true
            }
            ("--source", Some("winget" | "msstore")) => true,
            ("--version", Some(version)) if admin_task::valid_id(version) => true,
            ("--architecture", Some("x64" | "x86" | "arm64")) => true,
            ("--scope", Some("machine")) => true,
            ("--custom", Some(custom)) if known_installer_args(custom) => true,
            ("--exact" | "--silent" | "--interactive" | "--include-unknown" | "--uninstall-previous", _) => false,
            ("--accept-package-agreements" | "--accept-source-agreements" | "--disable-interactivity", _) => false,
            _ => return None,
        };
        i += if takes_value { 2 } else { 1 };
    }
    if id.is_empty() || !seen.contains(&"--exact") {
        return None;
    }
    let mut args = args.to_vec();
    if verb == "upgrade" && !seen.contains(&"--source") {
        let source = if crate::winget::is_store_id(id) { "msstore" } else { "winget" };
        args.extend(["--source".to_string(), source.to_string()]);
    }
    Some(args)
}

/// Parametry Chocolatey pro pomocníka relace: instalace, aktualizace nebo odinstalace jednoho balíčku
/// z výchozího zdroje ve tvaru, jaký sestaví choco.rs.
fn choco_session_args(args: &[String]) -> bool {
    let [verb, id, rest @ ..] = args else { return false };
    if !matches!(verb.as_str(), "install" | "upgrade" | "uninstall") || !crate::choco::valid_id(id) || id.eq_ignore_ascii_case("all") {
        return false;
    }
    let mut rest = rest.iter().map(String::as_str);
    while let Some(flag) = rest.next() {
        let ok = match flag {
            "--yes" | "--not-silent" => true,
            "--version" => rest.next().is_some_and(crate::choco::valid_id),
            _ => flag.strip_prefix("--install-arguments=").is_some_and(known_installer_args),
        };
        if !ok {
            return false;
        }
    }
    true
}

/// Příkaz, který smí obsloužit pomocník relace bez dalšího dialogu UAC. Vlastní cesta ke správci
/// (Nastavení → Oprávnění správce) ne.
fn session_safe(program: &str, args: &[String]) -> bool {
    match stem(program).as_str() {
        "winget" => standard_winget(program) && winget_session_args(args).is_some() && trusted::winget().is_some(),
        "choco" => choco_session_args(args) && Path::new(program).parent().is_some_and(|root| crate::choco::is_system_root(root) && crate::choco::protected(root)),
        _ => is_hubget_script(program, args),
    }
}

/// Jak se pomocník k povýšení dostal.
#[derive(Clone, Copy, PartialEq)]
enum Route {
    /// Dialog UAC právě pro tuhle operaci.
    Prompt,
    /// Pomocník relace – bez dalšího dialogu.
    Session,
}

/// Co program potřebuje místo složek uživatele (`Workspace`).
#[derive(Clone, Copy, PartialEq)]
enum Scratch {
    /// Nic navíc – společnou chráněnou dočasnou složku (`manager_temp`) má každý program. Winget
    /// a Chocolatey do ní stahují instalátory; ve složce uživatele by je mezi kontrolou součtu
    /// a spuštěním mohl jiný program vyměnit.
    Shared,
    /// Chráněná dočasná složka: instalátor Chocolatey do ní stáhne a rozbalí skripty, které pak spustí.
    Temp,
    /// Celý chráněný profil: PowerShellGet čte z profilu seznam repozitářů a načítá z něj knihovny.
    Profile,
}

/// Co se s právy správce opravdu spustí (zjištěné v povýšeném procesu).
struct Launch {
    program: PathBuf,
    args: Vec<String>,
    scratch: Scratch,
}

impl Launch {
    /// Připravený příkaz a jeho chráněná složka (smaže se se zahozením – až program skončí).
    /// `installer` = instalátor, který HubGet stáhl předem do dočasné složky uživatele; `alive` se
    /// volá během jeho kopírování (viz `take_installer`).
    fn prepare(&self, installer: Option<&Path>, alive: &dyn Fn() -> bool) -> Result<(std::process::Command, Option<Workspace>), String> {
        let temp = scratch_temp().ok_or(NO_FOLDER)?;
        let mut command = command_in(&self.program, &temp)?;
        command.args(&self.args);
        // Skripty Chocolatey hledají svou složku v proměnné a nástroje v PATH – jen ta ověřená
        if stem(&self.program.to_string_lossy()) == "choco" {
            if let Some(root) = self.program.parent() {
                command.env("ChocolateyInstall", root);
                let path = command.get_envs().find(|(key, _)| key.eq_ignore_ascii_case("Path")).and_then(|(_, path)| path.map(|p| p.to_string_lossy().into_owned())).unwrap_or_default();
                let bin = root.join("bin").to_string_lossy().into_owned();
                if !path.split(';').any(|dir| dir.eq_ignore_ascii_case(&bin)) {
                    command.env("Path", format!("{path};{bin}"));
                }
            }
        }
        if self.scratch == Scratch::Shared {
            if let Some(installer) = installer {
                // Když kopie nevyjde, správce balíčků si instalátor stáhne sám
                take_installer(installer, &temp, alive);
            }
            return Ok((command, None));
        }
        let workspace = Workspace::create().ok_or(NO_FOLDER)?;
        command.envs(workspace.vars(self.scratch));
        Ok((command, Some(workspace)))
    }
}

const NO_FOLDER: &str = "Chráněnou složku v Program Files se nepodařilo vytvořit";

/// Chráněná složka pro jednu operaci PowerShellu s právy správce – s profilem, který jiný program
/// uživatele nezmění. V Program Files vedle pomocníka z admin_task.rs, po operaci se smaže.
struct Workspace {
    dir: PathBuf,
}

/// Oprávnění chráněné složky: jen systém a správci. Úroveň integrity High k tomu brání zápisu i do
/// podsložek, kterým program nastaví vlastní oprávnění – winget dá ve své složce v TEMP uživateli
/// plný přístup.
const WORKSPACE_SDDL: &str = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)S:(ML;OICI;NW;;;HI)";
const WORKSPACE_PREFIX: &str = "profil-";
/// Po téhle době se zbytky v chráněných složkách smažou.
const SCRATCH_AGE: Duration = Duration::from_secs(24 * 3600);

/// Společná složka pomocníků v Program Files, kam smí zapisovat jen systém a správci.
fn protected_root() -> Option<PathBuf> {
    let root = trusted::helper_root()?;
    (acl::create_dir(&root, admin_task::HELPER_DIR_SDDL) && acl::admin_only(&root)).then_some(root)
}

/// Vznikl i naposledy se změnil dřív než před `age`? Samotný čas změny nestačí: rozbalovací programy
/// ho nastavují podle archivu, takže čerstvý soubor může mít i datum před lety.
fn older_than(path: &Path, age: Duration) -> bool {
    let old = |at: std::io::Result<std::time::SystemTime>| at.is_ok_and(|at| at.elapsed().is_ok_and(|elapsed| elapsed > age));
    std::fs::symlink_metadata(path).is_ok_and(|meta| old(meta.modified()) && old(meta.created()))
}

/// Dočasná složka správců balíčků spuštěných s právy správce. Po operaci zůstává: instalátor může
/// doběhnout až po správci balíčků nebo spustit nainstalovanou aplikaci, a ta by o ni přišla.
fn manager_temp() -> Option<PathBuf> {
    let create = || {
        let temp = protected_root()?.join("temp");
        (acl::create_dir(&temp, WORKSPACE_SDDL) && acl::admin_only(&temp) && acl::high_integrity(&temp)).then_some(temp)
    };
    // Souběžná operace mohla prázdnou společnou složku právě smazat (Workspace) – ještě jednou
    let temp = create().or_else(create)?;
    sweep(&temp, SCRATCH_AGE);
    Some(temp)
}

/// Dočasná složka programu s právy správce. Testy běží i bez nich, a tam chráněná složka vzniknout nemůže.
fn scratch_temp() -> Option<PathBuf> {
    manager_temp().or_else(|| cfg!(test).then(std::env::temp_dir))
}

/// Krátký tvar cesty bez mezer („C:\PROGRA~1\…“), když na disku existuje – starší instalátory
/// a skripty píšou %TEMP% bez uvozovek. Windows ho ze stejného důvodu používá pro účty s mezerou v názvu.
fn without_spaces(path: &Path) -> PathBuf {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
    let long: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 1024];
    // SAFETY: cesta končí nulou; zápis do vlastního pole s předanou délkou
    let len = unsafe { GetShortPathNameW(long.as_ptr(), buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
    let short = PathBuf::from(std::ffi::OsString::from_wide(&buffer[..len.min(buffer.len())]));
    if len == 0 || len >= buffer.len() || short.to_string_lossy().contains(' ') {
        return path.to_path_buf();
    }
    short
}

/// Smaže staré zbytky v dočasné složce; ve složkách správců balíčků po jednotlivých aplikacích.
fn sweep(dir: &Path, age: Duration) {
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let (path, name) = (entry.path(), entry.file_name().to_string_lossy().to_lowercase());
        let is_dir = entry.file_type().is_ok_and(|kind| kind.is_dir());
        if is_dir && matches!(name.as_str(), "winget" | "chocolatey") {
            sweep(&path, age);
        } else if older_than(&path, age) {
            let _ = if is_dir { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
        }
    }
}

/// Úklid dočasné složky po odinstalaci HubGetu: jen staré zbytky, čerstvé může používat operace
/// jiného uživatele. Složku smaže, když v ní nic nezbylo.
pub(crate) fn clear_temp(temp: &Path) {
    sweep(temp, SCRATCH_AGE);
    for manager in ["winget", "chocolatey"] {
        let _ = std::fs::remove_dir(temp.join(manager));
    }
    let _ = std::fs::remove_dir(temp);
}

/// Zkopíruje instalátor `<cokoli>\<id>.<verze>\<sha256>` stažený předem (winget.rs) tam, kde ho winget
/// najde v chráněné složce `temp`. Zdroj může změnit kterýkoli program uživatele, proto platí jen kopie,
/// jejíž kontrolní součet je stejný jako název; winget ho pak ještě porovná se svým repozitářem.
/// `alive` se volá po každém kusu – u velkého instalátoru na pomalém disku kopie trvá minuty; false =
/// dál nekopírovat (zrušeno).
fn take_installer(source: &Path, temp: &Path, alive: &dyn Fn() -> bool) -> bool {
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT, FILE_SHARE_READ};

    let text = |part: Option<&std::ffi::OsStr>| part.and_then(|part| part.to_str()).map(str::to_string);
    let (Some(name), Some(package)) = (text(source.file_name()), text(source.parent().and_then(Path::file_name))) else { return false };
    let named = name.len() == 64 && name.bytes().all(|b| b.is_ascii_hexdigit());
    let safe = !package.contains("..") && package.chars().all(|c| c.is_alphanumeric() || "._-+".contains(c));
    if !named || !safe || !admin_task::local_path(source) {
        return false;
    }
    let folder = temp.join("WinGet").join(&package);
    let (target, part) = (folder.join(&name), folder.join(format!("{name}.kopie")));
    let copy = || -> std::io::Result<bool> {
        let mut from = std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT).open(source)?;
        if !from.metadata()?.is_file() {
            return Ok(false);
        }
        std::fs::create_dir_all(&folder)?;
        let _ = std::fs::remove_file(&part);
        let mut to = std::fs::OpenOptions::new().write(true).create_new(true).open(&part)?;
        let (mut hasher, mut buffer) = (Sha256::new(), vec![0u8; 1 << 20]);
        loop {
            let read = from.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            if !alive() {
                return Ok(false);
            }
            hasher.update(&buffer[..read]);
            to.write_all(&buffer[..read])?;
        }
        drop(to);
        let sum: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
        if !sum.eq_ignore_ascii_case(&name) {
            return Ok(false);
        }
        std::fs::rename(&part, &target)?;
        Ok(true)
    };
    let copied = copy().unwrap_or(false);
    if !copied {
        let _ = std::fs::remove_file(&part);
    }
    copied
}

/// Přenosné aplikace winget z dočasné složky jen přejmenuje do složky uživatele a soubory si úroveň
/// integrity High nesou s sebou: aplikace by si vedle sebe neuložila nastavení a uživatel by ji bez
/// práv správce neaktualizoval. Vrátí jim běžnou úroveň.
fn release_portable(packages: &Path) {
    for package in children(packages).iter().filter(|package| !older_than(package, SCRATCH_AGE)) {
        release(package);
    }
}

/// Běžná úroveň integrity pro složku aplikace a všechno v ní, co má úroveň High.
fn release(folder: &Path) {
    fn walk(path: &Path) {
        if acl::high_integrity(path) && acl::reset_integrity(path) && path.is_dir() {
            children(path).iter().for_each(|child| walk(child));
        }
    }
    children(folder).iter().for_each(|item| walk(item));
    walk(folder);
}

fn children(dir: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dir).into_iter().flatten().flatten().map(|entry| entry.path()).collect()
}

/// Vlastní složka aplikace z voleb instalace (`--location`), kam smí zapisovat i uživatel. Systémové
/// složky ne: tam úroveň High nevadí a pomocníka HubGetu a jeho dočasnou složku právě ona chrání.
fn own_location(args: &[String]) -> Option<PathBuf> {
    let at = args.iter().position(|arg| arg == "--location")?;
    let folder = PathBuf::from(args.get(at + 1)?.trim_end_matches('\\'));
    let system = [trusted::program_files()?, trusted::current_version("ProgramW6432Dir")?, trusted::current_version("ProgramFilesDir (x86)")?, trusted::windows_dir()?];
    let allowed = admin_task::local_path(&folder) && !system.iter().any(|root| admin_task::same_path(&folder, root) || admin_task::inside(&folder, root));
    allowed.then_some(folder)
}

/// Složka, kam winget dává přenosné aplikace jednoho uživatele.
fn portable_packages() -> Option<PathBuf> {
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    admin_task::local_path(&local).then(|| local.join(r"Microsoft\WinGet\Packages"))
}

impl Workspace {
    fn create() -> Option<Self> {
        // Souběžná operace mohla společnou složku právě smazat (Drop) – ještě jednou
        Self::try_create().or_else(Self::try_create)
    }

    fn try_create() -> Option<Self> {
        let root = protected_root()?;
        // Zbytek po pomocníkovi, kterého něco ukončilo uprostřed operace
        for entry in std::fs::read_dir(&root).into_iter().flatten().flatten() {
            if older_than(&entry.path(), SCRATCH_AGE) && entry.file_name().to_string_lossy().starts_with(WORKSPACE_PREFIX) {
                let _ = std::fs::remove_dir_all(entry.path());
            }
        }
        Self::create_in(&root, WORKSPACE_SDDL).filter(|workspace| acl::admin_only(&workspace.dir))
    }

    fn create_in(root: &Path, sddl: &str) -> Option<Self> {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
        let dir = root.join(format!("{WORKSPACE_PREFIX}{}-{stamp}", std::process::id()));
        if dir.exists() || !acl::create_dir(&dir, sddl) {
            return None;
        }
        let workspace = Workspace { dir };
        // Windows vrátí složku profilu, jen když existuje
        [r"AppData\Local", r"AppData\Roaming", "Documents", "Temp"].iter().all(|sub| std::fs::create_dir_all(workspace.dir.join(sub)).is_ok()).then_some(workspace)
    }

    /// Proměnné prostředí, které nahradí složky uživatele. Složku místních dat podle nich najdou
    /// i knihovny .NET (Windows ji odvozují od USERPROFILE).
    fn vars(&self, scratch: Scratch) -> Vec<(&'static str, String)> {
        let path = |sub: &str| self.dir.join(sub).to_string_lossy().into_owned();
        let mut vars = vec![("TEMP", path("Temp")), ("TMP", path("Temp"))];
        if scratch == Scratch::Profile {
            let home = self.dir.to_string_lossy().into_owned();
            vars.extend([("APPDATA", path(r"AppData\Roaming")), ("LOCALAPPDATA", path(r"AppData\Local"))]);
            vars.extend(home_vars(&home));
        }
        vars
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
        // Společná složka, když v ní nic dalšího není
        if let Some(root) = self.dir.parent() {
            let _ = std::fs::remove_dir(root);
        }
    }
}

/// USERPROFILE a z něj HOMEDRIVE a HOMEPATH.
fn home_vars(profile: &str) -> Vec<(&'static str, String)> {
    let (drive, path) = profile.split_at(2);
    vec![("USERPROFILE", profile.to_string()), ("HOMEDRIVE", drive.to_string()), ("HOMEPATH", path.to_string())]
}

/// Proměnná celého počítače z registru.
struct MachineVar {
    name: String,
    value: String,
    /// REG_EXPAND_SZ – „%NAZEV%“ v hodnotě se doplní.
    expand: bool,
}

/// Proměnné celého počítače, které program s právy správce dostane navíc k systémovým.
#[derive(Debug, Default, PartialEq)]
struct MachineEnv {
    vars: Vec<(String, String)>,
    /// Složky z PATH počítače, do kterých běžný program nezapíše.
    path: Vec<String>,
}

/// Proměnné přihlášeného uživatele – z nastavení počítače (bývá tam USERNAME účtu Systém) se neberou
/// ani do jiných hodnot nedoplňují.
const USER_VARS: &[&str] = &["USERPROFILE", "HOMEDRIVE", "HOMEPATH", "APPDATA", "LOCALAPPDATA", "USERNAME", "USERDOMAIN", "COMPUTERNAME"];

/// Proměnná, kterou program s právy správce nedostane ani z nastavení počítače: PATH a PATHEXT se
/// skládají zvlášť, ostatní by měnily načítání knihoven, shell, správce balíčků nebo proxy, a profil
/// je uživatele.
fn skipped_machine_var(name: &str) -> bool {
    const NAMES: &[&str] = &[
        "PATH", "PATHEXT", "PSMODULEPATH", "COMSPEC", "TEMP", "TMP", "__COMPAT_LAYER", "OPENSSL_CONF",
    ];
    const PREFIXES: &[&str] = &["CHOCOLATEY", "DOTNET_", "COR_", "CORECLR_", "COMPLUS_", "NUGET_", "PIP_", "NODE_", "NPM_", "GIT_"];
    let name = name.to_ascii_uppercase();
    name.is_empty() || name.contains('=') || name.chars().any(char::is_control) || NAMES.contains(&name.as_str()) || USER_VARS.contains(&name.as_str()) || PREFIXES.iter().any(|prefix| name.starts_with(prefix)) || name.ends_with("_PROXY")
}

/// Vybere proměnné celého počítače (JAVA_HOME, proměnné výrobců), které instalátory potřebují.
/// Odkazy „%NAZEV%“ doplní jen ze systémových proměnných `system` a z ostatních proměnných počítače –
/// co doplnit nejde (třeba %USERPROFILE%), vynechá. Z PATH počítače zůstanou jen místní složky, které
/// projdou `trusted_dir` (existují a smí je měnit jen správci); složky z PATH systému se neopakují.
fn machine_env(system: &[(String, String)], machine: &[MachineVar], trusted_dir: impl Fn(&Path) -> bool) -> MachineEnv {
    // Dočasná složka v `system` patří uživateli – do hodnot počítače se nedoplňuje
    let mut known: Vec<(String, String)> = system.iter().filter(|(name, _)| !matches!(name.as_str(), "TEMP" | "TMP")).cloned().collect();
    let has = |vars: &[(String, String)], name: &str| vars.iter().any(|(key, _)| key.eq_ignore_ascii_case(name));
    let mut waiting: Vec<&MachineVar> = machine.iter().filter(|var| !has(system, &var.name) && !USER_VARS.contains(&var.name.to_ascii_uppercase().as_str())).collect();
    // Proměnná může odkazovat na jinou – opakovat, dokud se daří doplňovat
    loop {
        let before = waiting.len();
        waiting.retain(|var| {
            let value = if var.expand { admin_task::expand_vars(&var.value, &known) } else { Some(var.value.clone()) };
            let Some(value) = value else { return true };
            if !has(&known, &var.name) {
                known.push((var.name.clone(), value));
            }
            false
        });
        if waiting.len() == before {
            break;
        }
    }
    let vars = known.iter().filter(|(name, value)| !has(system, name) && !skipped_machine_var(name) && !value.chars().any(char::is_control)).cloned().collect();

    let trim = |dir: &str| dir.trim().trim_matches('"').trim_end_matches('\\').to_string();
    let fixed: Vec<String> = system.iter().filter(|(name, _)| name.eq_ignore_ascii_case("Path")).flat_map(|(_, path)| path.split(';').map(trim).collect::<Vec<_>>()).collect();
    let mut path: Vec<String> = Vec::new();
    for var in machine.iter().filter(|var| var.name.eq_ignore_ascii_case("Path")) {
        for entry in var.value.split(';') {
            let Some(dir) = (if var.expand { admin_task::expand_vars(entry, &known) } else { Some(entry.to_string()) }).map(|dir| trim(&dir)) else { continue };
            let repeated = fixed.iter().chain(&path).any(|known| known.eq_ignore_ascii_case(&dir));
            if !repeated && admin_task::local_path(Path::new(&dir)) && trusted_dir(Path::new(&dir)) {
                path.push(dir);
            }
        }
    }
    MachineEnv { vars, path }
}

/// Proměnné celého počítače z HKLM (ne z prostředí tohoto procesu, ve kterém je mohl přebít uživatel).
/// Zjistí se jednou za běh pomocníka – kontrola oprávnění složek z PATH chvíli trvá.
fn machine_env_of_pc() -> &'static MachineEnv {
    static MACHINE: LazyLock<MachineEnv> = LazyLock::new(|| {
        use winreg::{enums::{HKEY_LOCAL_MACHINE, REG_EXPAND_SZ, REG_SZ}, RegKey};
        let Ok(key) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment") else { return MachineEnv::default() };
        let Some(system) = trusted::windows_dir().and_then(|windows| trusted::system_env(&windows.join("Temp"))).filter(|_| acl::admin_key(&key, false)) else {
            return MachineEnv::default();
        };
        let vars: Vec<MachineVar> = key
            .enum_values()
            .flatten()
            .filter(|(_, raw)| matches!(raw.vtype, REG_SZ | REG_EXPAND_SZ))
            .filter_map(|(name, raw)| Some(MachineVar { value: key.get_value(&name).ok()?, name, expand: raw.vtype == REG_EXPAND_SZ }))
            .collect();
        machine_env(&system, &vars, acl::trusted_folder)
    });
    &MACHINE
}

/// Prostředí programu spuštěného s právy správce, sestavené od nuly: systémové proměnné z jádra
/// a HKLM (`trusted::system_env`), proměnné celého počítače (`machine_env`) a jen to, co správci
/// balíčků potřebují vědět o uživateli – složky profilu (jen místní „X:\…“), jméno a procesor.
/// Nic dalšího z proměnných uživatele, které může změnit kterýkoli jeho program: přes COR_*,
/// CORECLR_*, DOTNET_* a COMPlus_* by si .NET načetl cizí knihovnu, přes PSModulePath PowerShell cizí
/// modul, chocolatey* by přesměrovaly Chocolatey, HTTP(S)_PROXY stahování (winget i Chocolatey
/// používají proxy z nastavení Windows).
/// `temp` = dočasná složka.
fn clean_env(read: impl Fn(&str) -> Option<String>, machine: &MachineEnv, temp: &Path) -> Option<Vec<(String, String)>> {
    let folder = |name: &str| read(name).filter(|path| admin_task::local_path(Path::new(path)));
    let text = |name: &str| read(name).filter(|value| !value.is_empty() && !value.chars().any(char::is_control));
    let mut env = trusted::system_env(temp)?;
    if let Some((_, path)) = env.iter_mut().find(|(name, _)| name == "Path") {
        for dir in &machine.path {
            path.push(';');
            path.push_str(dir);
        }
    }
    env.extend(machine.vars.iter().cloned());
    env.extend(["APPDATA", "LOCALAPPDATA"].iter().filter_map(|name| Some((name.to_string(), folder(name)?))));
    env.extend(folder("USERPROFILE").iter().flat_map(|profile| home_vars(profile)).map(|(name, value)| (name.to_string(), value)));
    let names = [
        "USERNAME", "USERDOMAIN", "COMPUTERNAME", "OS", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE", "PROCESSOR_IDENTIFIER", "PROCESSOR_LEVEL", "PROCESSOR_REVISION",
    ];
    // Údaje o procesoru a systému přednostně z nastavení počítače (už v `machine`)
    let missing: Vec<(String, String)> =
        names.iter().filter(|name| !env.iter().any(|(key, _)| key.eq_ignore_ascii_case(name))).filter_map(|name| Some((name.to_string(), text(name)?))).collect();
    env.extend(missing);
    let modules = [crate::process::program_files().join(r"WindowsPowerShell\Modules"), crate::process::system_tool(r"WindowsPowerShell\v1.0\Modules")];
    env.push(("PSModulePath".into(), modules.map(|dir| dir.to_string_lossy().into_owned()).join(";")));
    Some(env)
}

/// Příkaz spouštěný povýšeným procesem: čisté prostředí (`clean_env`), chráněná dočasná složka
/// (i pro pouhý výpis – winget v ní nastavuje oprávnění a přes odkaz ve složce uživatele by je
/// nastavil jinde) a pracovní složka System32.
pub(crate) fn elevated_command(program: &Path) -> Result<std::process::Command, String> {
    command_in(program, &scratch_temp().ok_or(NO_FOLDER)?)
}

fn command_in(program: &Path, temp: &Path) -> Result<std::process::Command, String> {
    let env = clean_env(|name| std::env::var(name).ok(), machine_env_of_pc(), &without_spaces(temp)).ok_or("Prostředí pro program s právy správce se nepodařilo připravit")?;
    let mut command = crate::process::hidden_command(&program.to_string_lossy());
    command.env_clear().envs(env).current_dir(crate::process::system_tool(""));
    Ok(command)
}

/// Najde winget, který se smí spustit s právy správce: z balíčku App Installer ve WindowsApps, po
/// dialogu UAC pro jednu operaci i vlastní ze složky, kterou smí měnit jen správci. Alias ve složce
/// uživatele nikdy – ukazovat může kamkoli.
fn winget_candidate(sent: &str, route: Route) -> Option<PathBuf> {
    let path = Path::new(sent);
    if !standard_winget(sent) {
        if route == Route::Session {
            return None;
        }
        if acl::admin_file(path) && path.parent().is_some_and(acl::trusted_folder) {
            return Some(path.to_path_buf());
        }
    }
    trusted::winget()
}

/// Opravdu winget z té cesty běží? (Ověřená cesta se pamatuje; po aktualizaci wingetu je jiná.)
fn winget_works(exe: &Path) -> bool {
    static PROBED: Mutex<Option<PathBuf>> = Mutex::new(None);
    let mut probed = PROBED.lock().unwrap_or_else(|e| e.into_inner());
    if probed.as_deref() == Some(exe) {
        return true;
    }
    let works = elevated_command(exe).is_ok_and(|mut probe| {
        probe.arg("--version");
        crate::process::run(probe, Duration::from_secs(60)).is_ok_and(|output| output.code == 0)
    });
    if works {
        *probed = Some(exe.to_path_buf());
    }
    works
}

/// Nespustí se při operaci wingetu s aplikací `id` odinstalátor, který může změnit kterýkoli program
/// uživatele? Podle výpisu `winget list --details`: všechny nainstalované záznamy musí být pro celý
/// počítač (HKLM), nebo balíček MSIX (žádný příkaz z registru nemá). Záznam z HKCU, nečitelný výpis
/// nebo nesouhlasící počet = ne. Instalace smí i nenainstalovanou aplikaci – už nainstalovanou winget
/// aktualizuje, a přitom může předchozí verzi odinstalovat.
fn machine_install(verb: &str, id: &str, code: i32, stdout: &str) -> bool {
    if code == admin_task::WINGET_NOT_FOUND {
        return verb == "install";
    }
    let listing = admin_task::parse_listing(stdout, id);
    let complete = if machine_entry(id) {
        // Výpis podle záznamu v registru má v záhlaví id balíčku – platí jen přesně tenhle záznam
        !listing.ids.is_empty() && listing.ids.iter().all(|found| found.eq_ignore_ascii_case(id))
    } else {
        listing.entries > 0 && listing.ids.len() == listing.entries
    };
    code == 0 && complete && listing.ids.iter().all(|found| machine_entry(found) || found.starts_with(r"MSIX\"))
}

/// Zeptá se wingetu, jak je aplikace z příkazu nainstalovaná (`machine_install`).
/// Vrátí příkaz ke spuštění: odinstalace dostane `--scope machine`, aby nevzala záznam uživatele, který
/// by mezi kontrolou a spuštěním přibyl (u aktualizace by volba vybírala instalátor, tam ne).
fn installed_for_machine(winget: &Path, mut args: Vec<String>) -> Option<Vec<String>> {
    let verb = args.first()?.clone();
    let id = args.get(args.iter().position(|a| a == "--id")? + 1)?.clone();
    let mut list = elevated_command(winget).ok()?;
    list.args(["list", "--id", &id, "--exact", "--details", "--accept-source-agreements", "--disable-interactivity"]);
    let output = crate::process::run(list, Duration::from_secs(120)).ok()?;
    if !machine_install(&verb, &id, output.code, &output.stdout) {
        return None;
    }
    if uninstall_for_machine(&verb, &id, &output.stdout) && !args.iter().any(|a| a == "--scope") {
        args.extend(["--scope".to_string(), "machine".to_string()]);
    }
    Some(args)
}

/// Odinstalace aplikace, jejíž všechny záznamy jsou v registru počítače (MSIX rozsah nerozlišuje)?
fn uninstall_for_machine(verb: &str, id: &str, stdout: &str) -> bool {
    let ids = admin_task::parse_listing(stdout, id).ids;
    verb == "uninstall" && !ids.is_empty() && ids.iter().all(|found| machine_entry(found))
}

/// Najde program a ověří příkaz (v povýšeném pomocníkovi). Err = zpráva pro HubGet, proč ho nespustí.
fn resolve(program: &str, args: &[String], route: Route) -> Result<Launch, Message> {
    if route == Route::Session && !session_safe(program, args) {
        return Err(Message::Denied);
    }
    if stem(program) == "winget" {
        let exe = winget_candidate(program, route).filter(|exe| winget_works(exe)).ok_or_else(|| Message::Failed { error: WINGET_MISSING.into() })?;
        if route == Route::Prompt {
            return Ok(Launch { program: exe, args: args.to_vec(), scratch: Scratch::Shared });
        }
        let args = winget_session_args(args).and_then(|args| installed_for_machine(&exe, args)).ok_or(Message::Denied)?;
        return Ok(Launch { program: exe, args, scratch: Scratch::Shared });
    }
    if !may_elevate(program, args) {
        return Err(Message::Denied);
    }
    let scratch = if is_setup_command(program, args) {
        Scratch::Temp
    } else if crate::dev::is_module_command(program, args) {
        Scratch::Profile
    } else {
        Scratch::Shared
    };
    Ok(Launch { program: PathBuf::from(program), args: args.to_vec(), scratch })
}

// ── Spojení pomocníka s HubGetem ─────────────────────────────────────────

/// Jak se pomocník spojí s HubGetem, který ho spustil (v příkazové řádce, ne v souboru – tu potvrdil
/// uživatel v dialogu UAC a jiný proces ji nezmění).
#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct Link {
    /// Proces HubGetu – jediný, komu pomocník odpoví; pomocník relace skončí spolu s ním.
    parent: u32,
    /// Účet HubGetu (dialog UAC může potvrdit jiný účet správce).
    sid: String,
    /// Název roury bez „\\.\pipe\“.
    pipe: String,
}

impl Link {
    fn new() -> Result<Self, String> {
        use windows_sys::Win32::Security::Cryptography::{BCryptGenRandom, BCRYPT_USE_SYSTEM_PREFERRED_RNG};
        let sid = crate::startup::current_user_sid().ok_or("SID uživatele se nepodařilo zjistit")?;
        let mut random = [0u8; 16];
        // SAFETY: zápis do vlastního pole se správnou délkou
        let status = unsafe { BCryptGenRandom(std::ptr::null_mut(), random.as_mut_ptr(), random.len() as u32, BCRYPT_USE_SYSTEM_PREFERRED_RNG) };
        if status != 0 {
            return Err("Nepodařilo se vytvořit název roury".into());
        }
        let unique: String = random.iter().map(|b| format!("{b:02x}")).collect();
        Ok(Link { parent: std::process::id(), sid, pipe: format!("{PIPE_PREFIX}{}.{unique}", std::process::id()) })
    }

    fn pipe_name(&self) -> String {
        format!(r"\\.\pipe\{}", self.pipe)
    }

    fn valid(&self) -> bool {
        admin_task::valid_sid(&self.sid)
            && self.pipe.strip_prefix(PIPE_PREFIX).is_some_and(|rest| !rest.is_empty() && rest.len() <= 64 && rest.chars().all(|c| c.is_ascii_alphanumeric() || c == '.'))
    }
}

/// Vlastník roury povýšeného pomocníka: správci – uživatel by jako vlastník mohl změnit oprávnění.
const ADMIN_OWNER: &str = "O:BA";

/// HubGet, který pomocníka spustil – jediný, s kým pomocník mluví. Handle jeho procesu drží po celou
/// dobu, takže jeho id nemůže mezitím dostat jiný proces.
struct Owner {
    process: isize,
    pid: u32,
    pipe: String,
    sddl: String,
}

impl Drop for Owner {
    fn drop(&mut self) {
        // SAFETY: handle z OpenProcess, zavře se právě jednou
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.process as _) };
    }
}

impl Owner {
    /// Otevře proces HubGetu a ověří, že běží ze stejného souboru jako tento pomocník. `owner` =
    /// vlastník roury ([`ADMIN_OWNER`]; v testech bez práv správce prázdný).
    fn open(link: &Link, owner: &str) -> Option<Self> {
        if !link.valid() {
            return None;
        }
        // Handle převezme Owner (zavře ho právě jednou)
        let process = open_process(link.parent)?;
        // Systém a správci vše, HubGet jen číst a zapisovat data (ne vytvořit další instanci roury);
        // úroveň integrity Medium – běžný HubGet do roury smí zapisovat
        let sddl = format!("{owner}D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;0x{:x};;;{})S:(ML;;NWNR;;;ME)", pipe::CLIENT_ACCESS, link.sid);
        let owner = Owner { process, pid: link.parent, pipe: link.pipe_name(), sddl };
        same_image(owner.process).then_some(owner)
    }

    /// Počká na konec HubGetu (nejdéle `timeout`, None = bez omezení); true = skončil.
    fn exited(&self, timeout: Option<Duration>) -> bool {
        use windows_sys::Win32::Foundation::WAIT_OBJECT_0;
        use windows_sys::Win32::System::Threading::{WaitForSingleObject, INFINITE};
        // SAFETY: platný handle procesu po celou dobu života
        unsafe { WaitForSingleObject(self.process as _, timeout.map_or(INFINITE, |t| t.as_millis() as u32)) == WAIT_OBJECT_0 }
    }

    /// Počká na připojení HubGetu; Ok(None) = připojil se někdo jiný (spojení se zavřelo). `first` =
    /// roura ještě nesmí existovat.
    fn accept(&self, first: bool) -> Result<Option<File>, String> {
        let pipe = pipe::create(&self.pipe, &self.sddl, first)?;
        Ok((pipe::accept(&pipe) && pipe::client_pid(&pipe) == Some(self.pid)).then_some(pipe))
    }

    /// Jediné spojení (jedna operace): počká na HubGet, jiné klienty odmítne.
    fn accept_one(&self) -> Option<File> {
        let mut first = true;
        loop {
            match self.accept(first) {
                Ok(Some(pipe)) => return Some(pipe),
                Ok(None) => first = false,
                Err(_) => return None,
            }
        }
    }
}

/// Otevře proces (čekání na konec a název souboru). Proces jiného účtu – HubGet běžného uživatele, dialog
/// UAC potvrdil správce – jde otevřít jen s oprávněním pro ladění; zapne se jen na tu chvíli, ať ho
/// programy spuštěné pomocníkem nezdědí.
fn open_process(pid: u32) -> Option<isize> {
    use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE};
    // SAFETY: žádné ukazatele; handle převezme volající
    let open = || unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE, 0, pid) };
    let mut process = open();
    if process.is_null() {
        set_debug_privilege(true);
        process = open();
        set_debug_privilege(false);
    }
    (!process.is_null()).then_some(process as isize)
}

/// Zapne nebo vypne oprávnění pro ladění (mají ho jen správci; bez něj se nic nestane).
fn set_debug_privilege(enabled: bool) {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LUID};
    use windows_sys::Win32::Security::{
        AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY,
    };
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    let name: Vec<u16> = "SeDebugPrivilege\0".encode_utf16().collect();
    // SAFETY: handle tokenu se zavře; struktury i řetězec žijí po dobu volání
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut token) == 0 {
            return;
        }
        let mut luid: LUID = std::mem::zeroed();
        if LookupPrivilegeValueW(std::ptr::null(), name.as_ptr(), &mut luid) != 0 {
            let privileges = TOKEN_PRIVILEGES {
                PrivilegeCount: 1,
                Privileges: [LUID_AND_ATTRIBUTES { Luid: luid, Attributes: if enabled { SE_PRIVILEGE_ENABLED } else { 0 } }],
            };
            AdjustTokenPrivileges(token, 0, &privileges, 0, std::ptr::null_mut(), std::ptr::null_mut());
        }
        CloseHandle(token);
    }
}

/// Běží proces ze stejného souboru jako tento? (Podle svazku a čísla souboru, ne podle cesty.)
fn same_image(process: isize) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
    use windows_sys::Win32::System::Threading::{QueryFullProcessImageNameW, PROCESS_NAME_NATIVE};
    let mut buffer = vec![0u16; 1024];
    let mut len = buffer.len() as u32;
    // SAFETY: platný handle procesu; zápis do vlastního pole s předanou délkou
    if unsafe { QueryFullProcessImageNameW(process as _, PROCESS_NAME_NATIVE, buffer.as_mut_ptr(), &mut len) } == 0 {
        return false;
    }
    let device = String::from_utf16_lossy(&buffer[..len as usize]);
    let image = std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .open(format!(r"\\?\GLOBALROOT{device}"));
    let (Ok(image), Some(own)) = (image, admin_task::running_image()) else { return false };
    matches!((admin_task::file_id(&image), admin_task::file_id(&own)), (Some(a), Some(b)) if a == b)
}

fn decode<T: serde::de::DeserializeOwned>(payload: &str) -> Option<T> {
    serde_json::from_slice(&URL_SAFE_NO_PAD.decode(payload).ok()?).ok()
}

fn encode<T: Serialize>(value: &T) -> Result<String, String> {
    Ok(URL_SAFE_NO_PAD.encode(serde_json::to_vec(value).map_err(|e| e.to_string())?))
}

// ── Povýšený pomocník ────────────────────────────────────────────────────

/// Zadání pro povýšený proces (předává se v příkazové řádce, ne souborem,
/// aby ho jiný proces nemohl po potvrzení UAC podvrhnout).
#[derive(Serialize, Deserialize)]
struct Job {
    program: String,
    args: Vec<String>,
    /// Instalátor stažený předem do dočasné složky uživatele (`take_installer`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    installer: Option<PathBuf>,
    link: Link,
}

/// Pozdraví HubGet a vrátí spojení pro zápis z víc vláken.
fn greet(pipe: File) -> Arc<Mutex<File>> {
    let writer = Arc::new(Mutex::new(pipe));
    admin_task::send(&writer, &Message::Hello { v: admin_task::PROTOCOL });
    writer
}

fn reply(writer: &Mutex<File>, message: &Message) {
    admin_task::send(writer, message);
    pipe::flush(&writer.lock().unwrap_or_else(|e| e.into_inner()));
}

/// Spustí ověřený příkaz a průběh posílá HubGetu; Err = zpráva, proč ho nespustí. Program doběhne,
/// i když HubGet mezitím skončí (instalace se nepřeruší uprostřed) – ukončí ho jen zrušení.
/// Vrací návratový kód.
fn run_launch(writer: &Arc<Mutex<File>>, launch: Result<Launch, Message>, installer: Option<&Path>) -> i32 {
    // Během kopírování instalátoru dávat o sobě vědět; cokoli od HubGetu je zrušení (vyřídí ho `stream`)
    let last = std::cell::Cell::new(Instant::now());
    let alive = || {
        if last.get().elapsed() < Duration::from_secs(1) {
            return true;
        }
        last.set(Instant::now());
        admin_task::send(writer, &Message::Ping) && pipe::available(&writer.lock().unwrap_or_else(|e| e.into_inner())) == Some(0)
    };
    let winget = launch.as_ref().is_ok_and(|launch| stem(&launch.program.to_string_lossy()) == "winget");
    let location = launch.as_ref().ok().filter(|_| winget).and_then(|launch| own_location(&launch.args));
    match launch.and_then(|launch| launch.prepare(installer, &alive).map_err(|error| Message::Failed { error })) {
        // Chráněná složka se smaže, až program skončí
        Ok((command, _workspace)) => {
            let code = admin_task::stream(writer, command, true);
            if let Some(packages) = portable_packages().filter(|_| winget) {
                release_portable(&packages);
            }
            if let Some(folder) = location {
                release(&folder);
            }
            code
        }
        Err(message) => {
            reply(writer, &message);
            ERROR_ACCESS_DENIED
        }
    }
}

/// Spojení pro pomocníka jedné operace: HubGet, který pomocníka spustil, nebo None (nejde ověřit).
/// Když HubGet mezitím skončí nebo se nepřipojí, pomocník skončí.
fn owner_connection(link: &Link) -> Option<File> {
    let owner = Arc::new(Owner::open(link, ADMIN_OWNER)?);
    let connected = Arc::new(AtomicBool::new(false));
    {
        let (owner, connected) = (Arc::clone(&owner), Arc::clone(&connected));
        std::thread::spawn(move || {
            owner.exited(Some(UNUSED_EXIT));
            if !connected.load(Ordering::SeqCst) {
                std::process::exit(ERROR_ACCESS_DENIED);
            }
        });
    }
    let pipe = owner.accept_one();
    connected.store(true, Ordering::SeqCst);
    pipe
}

/// Vstupní bod povýšeného pomocného procesu (`unibox.exe --unibox-elevated …`).
/// Vrací návratový kód spuštěného programu.
pub fn helper_main(payload: &str) -> i32 {
    let Some(job) = decode::<Job>(payload) else { return ERROR_INVALID_PARAMETER };
    let Some(pipe) = owner_connection(&job.link) else { return ERROR_ACCESS_DENIED };
    run_launch(&greet(pipe), resolve(&job.program, &job.args, Route::Prompt), job.installer.as_deref())
}

/// Pošle HubGetu text z povýšeného pomocníka (výsledek čtení, na které jsou potřeba práva správce).
pub(crate) fn send_text(link: &Link, text: String) -> Result<(), String> {
    let pipe = owner_connection(link).ok_or("HubGet nejde ověřit")?;
    reply(&greet(pipe), &Message::Line { text });
    Ok(())
}

/// Žádost HubGetu pomocníkovi relace (jeden řádek JSON): operace, nebo konec dávky.
#[derive(Serialize, Deserialize)]
struct SessionRequest {
    program: String,
    args: Vec<String>,
    /// Instalátor stažený předem do dočasné složky uživatele (`take_installer`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    installer: Option<PathBuf>,
    #[serde(default)]
    stop: bool,
}

/// Práce pomocníka relace.
struct Activity {
    /// Právě běžící operace.
    running: usize,
    /// Odkdy nemá co dělat.
    since: Instant,
    /// Končí – další operace už nepřijme (HubGet se pak zeptá znovu).
    leaving: bool,
}

static ACTIVITY: LazyLock<Mutex<Activity>> = LazyLock::new(|| Mutex::new(Activity::new(Instant::now())));

impl Activity {
    fn new(now: Instant) -> Self {
        Activity { running: 0, since: now, leaving: false }
    }

    fn accepts(&self) -> bool {
        !self.leaving && self.running < admin_task::MAX_CLIENTS
    }

    /// Začátek operace; false = pomocník právě končí.
    fn begin(&mut self) -> bool {
        let accepted = self.accepts();
        self.running += usize::from(accepted);
        accepted
    }

    fn end(&mut self, now: Instant) {
        self.running -= 1;
        self.since = now;
    }

    /// Má pomocník skončit, protože dlouho nic nedělal? Běžící operace ho drží, i kdyby trvala déle.
    fn leaves_idle(&mut self, now: Instant) -> bool {
        self.leaving |= self.running == 0 && now.duration_since(self.since) >= SESSION_IDLE;
        self.leaving && self.running == 0
    }
}

fn activity() -> std::sync::MutexGuard<'static, Activity> {
    ACTIVITY.lock().unwrap_or_else(|e| e.into_inner())
}

/// Skončí, až doběhnou běžící operace.
fn leave() -> ! {
    while activity().running > 0 {
        std::thread::sleep(Duration::from_millis(200));
    }
    std::process::exit(0)
}

/// Vstupní bod povýšeného pomocníka relace: obsluhuje operace z roury, dokud běží HubGet, který ho
/// spustil (u dávky s jediným dialogem UAC do jejího konce).
pub fn session_main(payload: &str) -> i32 {
    let Some(link) = decode::<Link>(payload) else { return ERROR_INVALID_PARAMETER };
    let Some(owner) = Owner::open(&link, ADMIN_OWNER) else { return ERROR_ACCESS_DENIED };
    let owner = Arc::new(owner);
    {
        let owner = Arc::clone(&owner);
        std::thread::spawn(move || {
            owner.exited(None);
            leave();
        });
    }
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(5));
        if activity().leaves_idle(Instant::now()) {
            std::process::exit(0);
        }
    });
    if serve_session(&owner, |program, args| resolve(program, args, Route::Session)) {
        leave();
    }
    ERROR_ACCESS_DENIED
}

/// Obsluhuje operace HubGetu, každou ve vlastním vlákně. True = konec dávky, false = rouru se
/// nepodařilo vytvořit (název už má někdo jiný).
fn serve_session(owner: &Owner, resolve: fn(&str, &[String]) -> Result<Launch, Message>) -> bool {
    let mut first = true;
    loop {
        let pipe = match owner.accept(first) {
            Ok(pipe) => pipe,
            Err(_) if first => return false,
            Err(_) => {
                std::thread::sleep(Duration::from_secs(1));
                continue;
            }
        };
        first = false;
        // Jiný proces než HubGet, nebo příliš mnoho operací najednou – spojení zavřít
        let Some(pipe) = pipe.filter(|_| activity().accepts()) else { continue };
        let writer = greet(pipe);
        let line = pipe::read_line(&writer.lock().unwrap_or_else(|e| e.into_inner()), admin_task::MAX_REQUEST, admin_task::REQUEST_TIMEOUT);
        let Some(request) = line.and_then(|line| serde_json::from_slice::<SessionRequest>(line.trim_ascii_end()).ok()) else { continue };
        if request.stop {
            return true;
        }
        if !activity().begin() {
            continue;
        }
        std::thread::spawn(move || {
            run_launch(&writer, resolve(&request.program, &request.args), request.installer.as_deref());
            activity().end(Instant::now());
        });
    }
}

// ── HubGet: spuštění pomocníka ───────────────────────────────────────────

/// Spuštěný povýšený proces (handle se zavře se zahozením).
struct Process(isize);

impl Drop for Process {
    fn drop(&mut self) {
        // SAFETY: handle z ShellExecuteEx (SEE_MASK_NOCLOSEPROCESS), zavře se právě jednou
        unsafe { windows_sys::Win32::Foundation::CloseHandle(self.0 as _) };
    }
}

impl Process {
    /// Počká na konec (nejdéle `ms` milisekund); true = skončil.
    fn exited(&self, ms: u32) -> bool {
        use windows_sys::Win32::Foundation::WAIT_OBJECT_0;
        use windows_sys::Win32::System::Threading::WaitForSingleObject;
        // SAFETY: platný handle procesu po celou dobu života
        unsafe { WaitForSingleObject(self.0 as _, ms) == WAIT_OBJECT_0 }
    }

    /// Počká na konec a vrátí návratový kód.
    fn exit_code(&self) -> u32 {
        use windows_sys::Win32::System::Threading::{GetExitCodeProcess, INFINITE};
        let mut code = 0u32;
        self.exited(INFINITE);
        // SAFETY: platný handle procesu, výsledek do vlastní proměnné
        unsafe { GetExitCodeProcess(self.0 as _, &mut code) };
        code
    }

    fn id(&self) -> u32 {
        // SAFETY: platný handle procesu
        unsafe { windows_sys::Win32::System::Threading::GetProcessId(self.0 as _) }
    }
}

/// Soubor, ze kterého HubGet běží, a jeho skutečná cesta. Dokud je otevřený, nejde přejmenovat ani
/// vyměnit – ani žádná složka na cestě k němu.
fn own_program() -> Result<(File, String), String> {
    let mut image = admin_task::own_image();
    // Antivirus může mít soubor chvíli otevřený jen pro sebe
    for _ in 0..4 {
        if image.is_ok() {
            break;
        }
        std::thread::sleep(Duration::from_millis(100));
        image = admin_task::own_image();
    }
    let image = image?;
    // Cesta z otevřeného souboru: odkaz na složku (Scoop: „current“) by šlo mezitím přesměrovat jinam
    let path = crate::leftovers::final_path(&image).ok_or("Soubor HubGetu se nepodařilo ověřit")?;
    Ok((image, path))
}

/// Spustí HubGet s právy správce v pomocném režimu `flag` (dialog UAC). None = dialog odmítnut.
/// HubGet nainstalovaný jen pro uživatele leží ve složce, kam smí zapisovat každý jeho program – ten
/// by na místo běžícího souboru podstrčil svůj a dialog UAC by potvrdil jemu.
fn launch(flag: &str, payload: &str) -> Result<Option<Process>, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_HIDE;

    // Držet až do konce funkce – dialog UAC je pak vyřízený a proces běží
    let (_image, exe) = own_program()?;
    let wide = |text: &std::ffi::OsStr| text.encode_wide().chain(Some(0)).collect::<Vec<u16>>();
    let file = wide(exe.as_ref());
    let verb = wide("runas".as_ref());
    let params = wide(format!("{flag} {payload}").as_ref());
    // SAFETY: vynulovaná struktura s ukazateli na řetězce, které žijí do konce funkce; volání se
    // vrátí, až uživatel dialog UAC potvrdí nebo odmítne
    let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
    info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
    info.fMask = SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI;
    info.lpVerb = verb.as_ptr();
    info.lpFile = file.as_ptr();
    info.lpParameters = params.as_ptr();
    info.nShow = SW_HIDE;
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        let error = unsafe { GetLastError() };
        return if error as i32 == ERROR_CANCELLED { Ok(None) } else { Err(format!("Spuštění s právy správce selhalo (chyba {error})")) };
    }
    if info.hProcess.is_null() {
        return Err("Spuštění s právy správce selhalo".into());
    }
    Ok(Some(Process(info.hProcess as isize)))
}

/// Připojí se k rouře pomocníka `pid` (čeká, než ji vytvoří, nejdéle [`CONNECT_TIMEOUT`] a dokud
/// `alive`). Rouru, kterou vytvořil jiný proces, nepoužije.
fn connect(link: &Link, pid: u32, alive: impl Fn() -> bool) -> Option<(File, Reader)> {
    let name = link.pipe_name();
    let deadline = Instant::now() + CONNECT_TIMEOUT;
    while Instant::now() < deadline {
        if let Ok(pipe) = pipe::open(&name) {
            if pipe::server_pid(&pipe) == Some(pid) {
                let mut reader = Reader::default();
                if let Ok(Some(Message::Hello { v: admin_task::PROTOCOL })) = reader.next(&pipe, None, Duration::from_secs(10)) {
                    return Some((pipe, reader));
                }
            }
        }
        if !alive() {
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    None
}

/// Průběh operace u pomocníka. Zrušení mu pošle rourou a počká, až program opravdu ukončí.
fn talk(mut pipe: &File, reader: &mut Reader, cancel: &CancelToken, on_output: &mut dyn FnMut(Output)) -> Conversation {
    use std::io::Write;
    let outcome = admin_task::converse(pipe, reader, cancel, on_output);
    if !matches!(outcome, Conversation::Cancelled) {
        return outcome;
    }
    let deadline = Instant::now() + CANCEL_WAIT;
    while Instant::now() < deadline {
        // Opakovaně – první zpráva mohla přijít ještě spolu se žádostí
        if pipe.write_all(b"cancel\n").is_err() {
            break;
        }
        match reader.next(pipe, None, Duration::from_secs(1)) {
            Ok(Some(Message::Exit { code, .. })) => return Conversation::Done(Exit { code, cancelled: true }),
            Ok(Some(Message::Line { text })) => on_output(Output::Line(&text)),
            Ok(Some(Message::Denied | Message::Failed { .. })) | Err(()) => break,
            _ => {}
        }
    }
    Conversation::Done(Exit { code: 0, cancelled: true })
}

/// Výsledek podle návratového kódu pomocníka, se kterým se přerušilo spojení (třeba počítač uspaný během
/// kopírování instalátoru). Program, který se vůbec nespustil, není úspěch.
fn broken_exit(code: i32, started: bool, cancelled: bool) -> Result<Exit, String> {
    if !started && !cancelled && code == admin_task::NOT_STARTED {
        return Err("Povýšený pomocník HubGetu operaci nespustil – zkuste to znovu".into());
    }
    Ok(Exit { code, cancelled })
}

/// Dialogy UAC jeden po druhém – souběžné operace ve frontě by jinak vyvolaly víc dialogů naráz.
/// Drží se jen do potvrzení nebo odmítnutí dialogu, ne po celou dobu povýšeného programu.
static ELEVATED_TURN: Mutex<()> = Mutex::new(());

/// Spustí program s právy správce a průběžně předává jeho výstup.
/// Odmítnutí dialogu UAC se hlásí jako zrušení. `installer` = instalátor stažený předem (jen winget).
pub fn run_elevated(program: &str, args: &[String], installer: Option<&Path>, cancel: &CancelToken, mut on_output: impl FnMut(Output)) -> Result<Exit, String> {
    elevation_permitted()?;
    let refused = || format!("{program} nelze spustit jako správce");
    if !may_elevate(program, args) {
        return Err(refused());
    }
    // Bez wingetu v chráněné složce by dialog UAC byl zbytečný
    if stem(program) == "winget" && winget_candidate(program, Route::Prompt).is_none() {
        return Err(WINGET_MISSING.into());
    }
    let turn = ELEVATED_TURN.lock().unwrap_or_else(|e| e.into_inner());
    // Zrušeno, zatímco čekala na svůj dialog UAC – nic nespouštět
    if cancel.is_cancelled() {
        return Ok(Exit { code: 0, cancelled: true });
    }
    let link = Link::new()?;
    let started = launch(ELEVATED_FLAG, &encode(&Job { program: program.into(), args: args.to_vec(), installer: installer.map(Path::to_path_buf), link: link.clone() })?);
    // Dialog UAC je vyřízený – další operace smí ukázat svůj
    drop(turn);
    let Some(process) = started? else {
        return Ok(Exit { code: ERROR_CANCELLED, cancelled: true });
    };
    let Some((pipe, mut reader)) = connect(&link, process.id(), || !process.exited(0)) else {
        return Err(format!("Povýšený pomocník HubGetu se neozval (kód {})", process.exit_code()));
    };
    let outcome = talk(&pipe, &mut reader, cancel, &mut on_output);
    // Pomocník před koncem čeká, až HubGet zprávy přečte – bez zavřené roury by čekali oba navždy
    drop(pipe);
    match outcome {
        Conversation::Done(exit) => Ok(exit),
        Conversation::Denied => Err(refused()),
        Conversation::Failed { error, .. } => Err(error),
        // Spojení se přerušilo, program ale doběhne – jeho návratový kód je i kód pomocníka
        Conversation::Broken { started } => broken_exit(process.exit_code() as i32, started, cancel.is_cancelled()),
        Conversation::Cancelled => Ok(Exit { code: process.exit_code() as i32, cancelled: true }),
    }
}

/// Spustí HubGet s právy správce v pomocném režimu `flag` (např. úklid zbytků
/// po odinstalaci) a počká na něj. Vrátí jeho návratový kód, None = dialog UAC
/// odmítnut. Zadání `payload` si pomocník sám znovu ověří.
pub fn run_self_elevated(flag: &str, payload: &str) -> Result<Option<u32>, String> {
    elevation_permitted()?;
    run_self_elevated_unchecked(flag, payload)
}

/// Zákaz povýšení v Nastavení – platí pro každé spuštění s právy správce (i soukromí aplikací,
/// aktualizace Windows…), proto ho hlídají přímo funkce, které povyšují.
fn elevation_permitted() -> Result<(), String> {
    if crate::security::policy().elevation_prohibited {
        return Err("Povýšení na správce je v Nastavení zakázané".into());
    }
    Ok(())
}

/// Jako `run_self_elevated`, ale i se zákazem povýšení v Nastavení – jen k odstranění součástí
/// s právy správce (vypnutí „Aktualizovat s právy správce bez ptaní“ musí jít vždy).
pub fn run_self_elevated_unchecked(flag: &str, payload: &str) -> Result<Option<u32>, String> {
    Ok(launch(flag, payload)?.map(|process| process.exit_code()))
}

/// Spustí HubGet s právy správce v pomocném režimu `flag` a vrátí text, který pošle ([`send_text`]);
/// Some(None) = pomocník skončil bez textu, None = dialog UAC odmítnut.
pub(crate) fn read_elevated(flag: &str, payload: impl FnOnce(Link) -> Result<String, String>) -> Result<Option<Option<String>>, String> {
    elevation_permitted()?;
    let link = Link::new()?;
    let payload = payload(link.clone())?;
    let Some(process) = launch(flag, &payload)? else { return Ok(None) };
    let Some((pipe, mut reader)) = connect(&link, process.id(), || !process.exited(0)) else { return Ok(Some(None)) };
    Ok(Some(match reader.next(&pipe, None, Duration::from_secs(60)) {
        Ok(Some(Message::Line { text })) => Some(text),
        _ => None,
    }))
}

// ── Povýšení jen jednou za spuštění ─────────────────────────────────────

/// Běžící povýšený pomocník relace.
#[derive(Clone)]
struct Session {
    process: Arc<Process>,
    link: Link,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

/// Dávka s jediným dialogem UAC („Čeká na potvrzení“ → Aktualizovat jako správce): do jejího
/// konce povýšené operace obsluhuje pomocník relace, i když volba „pouze jednou“ vypnutá.
static BATCH: AtomicBool = AtomicBool::new(false);
/// Dialog UAC dávky odmítnut – další operace dávky se už neptají (skončí jako zrušené).
static BATCH_DECLINED: AtomicBool = AtomicBool::new(false);

/// Běží dávka s jediným dialogem UAC?
pub fn batch_active() -> bool {
    BATCH.load(Ordering::SeqCst)
}

pub fn begin_batch() {
    BATCH_DECLINED.store(false, Ordering::SeqCst);
    BATCH.store(true, Ordering::SeqCst);
}

/// Konec dávky: pomocník relace skončí, ledaže má běžet do konce HubGetu („pouze jednou“).
/// Volá se mezi operacemi – žádná ho zrovna nepoužívá.
pub fn end_batch() {
    BATCH.store(false, Ordering::SeqCst);
    BATCH_DECLINED.store(false, Ordering::SeqCst);
    if !crate::security::policy().cache_elevation {
        stop_session();
    }
}

/// Zpřísněné nastavení (vypnuté „pouze jednou“, zakázané povýšení): pomocník relace skončí, jakmile
/// doběhne rozdělaná operace. Dávka s jediným dialogem UAC ho drží, dokud není povýšení zakázané.
pub fn policy_changed(policy: &crate::security::SecurityPolicy) {
    if policy.elevation_prohibited || (!policy.cache_elevation && !batch_active()) {
        stop_session();
    }
}

fn stop_session() {
    let Some(session) = SESSION.lock().unwrap_or_else(|e| e.into_inner()).take() else {
        return;
    };
    if let Some((pipe, _)) = session.connect() {
        send_request(&pipe, &SessionRequest { program: String::new(), args: Vec::new(), installer: None, stop: true });
        session.process.exited(3000);
    }
}

fn send_request(mut pipe: &File, request: &SessionRequest) -> bool {
    use std::io::Write;
    let Ok(mut line) = serde_json::to_vec(request) else { return false };
    line.push(b'\n');
    pipe.write_all(&line).is_ok()
}

/// Proběhne povýšení bez dialogu UAC? Aktualizaci převezme pomocník z Plánovače úloh
/// („Aktualizovat s právy správce bez ptaní“ – admin_task.rs), nebo s volbou „Požádat … pouze
/// jednou“ už běžící pomocník relace, který příkaz přijme (automatické operace na pozadí).
pub fn elevates_silently(program: &str, args: &[String]) -> bool {
    session_elevates_silently(program, args) || crate::admin_task::available(program, args)
}

/// Obslouží příkaz bez dialogu UAC už běžící pomocník relace („Požádat … pouze jednou“)?
pub fn session_elevates_silently(program: &str, args: &[String]) -> bool {
    let policy = crate::security::policy();
    policy.cache_elevation && !policy.elevation_prohibited && running_session().is_some() && session_safe(program, args)
}

/// Pomocník relace, který právě běží.
fn running_session() -> Option<Session> {
    SESSION.lock().unwrap_or_else(|e| e.into_inner()).clone().filter(|session| !session.process.exited(0))
}

impl Session {
    fn connect(&self) -> Option<(File, Reader)> {
        connect(&self.link, self.process.id(), || !self.process.exited(0))
    }

    /// Spustí program přes pomocníka. None = příkaz nepřijal, nebo právě skončil (nic se nespustilo).
    fn run(&self, program: &str, args: &[String], installer: Option<&Path>, cancel: &CancelToken, on_output: &mut dyn FnMut(Output)) -> Result<Option<Exit>, String> {
        let Some((pipe, mut reader)) = self.connect() else { return Ok(None) };
        if !send_request(&pipe, &SessionRequest { program: program.into(), args: args.to_vec(), installer: installer.map(Path::to_path_buf), stop: false }) {
            return Ok(None);
        }
        match talk(&pipe, &mut reader, cancel, on_output) {
            Conversation::Done(exit) => Ok(Some(exit)),
            Conversation::Denied => Ok(None),
            Conversation::Failed { error, .. } => Err(error),
            Conversation::Broken { started: false } => Ok(None),
            Conversation::Broken { started: true } | Conversation::Cancelled => Err("Povýšený pomocník HubGetu skončil".into()),
        }
    }
}

/// Operace na pozadí přes už běžícího pomocníka relace – dialog UAC nikdy neukáže.
/// None = pomocník neběží nebo příkaz nepřijal (operace počká na potvrzení uživatelem).
pub fn run_in_session(program: &str, args: &[String], installer: Option<&Path>, cancel: &CancelToken, mut on_output: impl FnMut(Output)) -> Result<Option<Exit>, String> {
    elevation_permitted()?;
    match running_session().filter(|_| session_safe(program, args)) {
        Some(session) => session.run(program, args, installer, cancel, &mut on_output),
        None => Ok(None),
    }
}

/// Spustí program s právy správce přes povýšeného pomocníka relace (dialog UAC
/// jen poprvé). Jiný než bezpečný příkaz jde přes běžné povýšení s UAC.
pub fn run_elevated_cached(program: &str, args: &[String], installer: Option<&Path>, cancel: &CancelToken, mut on_output: impl FnMut(Output)) -> Result<Exit, String> {
    elevation_permitted()?;
    // Dialog UAC dávky už jednou odmítnut – zbytek dávky bez dalšího dotazu zrušit
    if batch_active() && BATCH_DECLINED.load(Ordering::SeqCst) {
        return Ok(Exit { code: ERROR_CANCELLED, cancelled: true });
    }
    if session_safe(program, args) {
        let Some(session) = ensure_session()? else {
            // Dialog UAC pro celou dávku odmítnut
            if batch_active() {
                BATCH_DECLINED.store(true, Ordering::SeqCst);
            }
            return Ok(Exit { code: ERROR_CANCELLED, cancelled: true });
        };
        if let Some(exit) = session.run(program, args, installer, cancel, &mut on_output)? {
            return Ok(exit);
        }
    }
    // Aplikace, která se ptá zvlášť: odmítnutí platí jen pro ni, ne pro zbytek dávky
    run_elevated(program, args, installer, cancel, on_output)
}

/// Běžící pomocník relace, nebo ho spustí (dialog UAC). None = UAC odmítnut.
fn ensure_session() -> Result<Option<Session>, String> {
    let mut session = SESSION.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(running) = session.as_ref().filter(|s| !s.process.exited(0)) {
        return Ok(Some(running.clone()));
    }
    let link = Link::new()?;
    let Some(process) = launch(ELEVATED_SESSION_FLAG, &encode(&link)?)? else { return Ok(None) };
    let started = Session { process: Arc::new(process), link };
    *session = Some(started.clone());
    Ok(Some(started))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn winget_bez_dalsiho_dialogu() {
        let base = ["--id", "VideoLAN.VLC", "--exact", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"];
        let with = |verb: &str, extra: &[&str]| {
            let mut args = s(&[verb]);
            args.extend(s(&base));
            args.extend(s(extra));
            args
        };
        // Přesně jak je sestaví winget.rs – i s parametry instalátoru z voleb HubGetu
        for good in [
            with("install", &["--source", "winget"]),
            with("install", &["--source", "msstore", "--version", "3.0.21", "--architecture", "x64", "--scope", "machine"]),
            with("upgrade", &["--include-unknown", "--uninstall-previous"]),
            with("upgrade", &["--custom", r"/NORESTART /MERGETASKS=desktopicon,!runcode ALLUSERS=1"]),
            with("uninstall", &[]),
            s(&["uninstall", "--id", r"ARP\Machine\X64\{074ABF02-D68A-4C41-B1F8-D62F04502864}", "--exact", "--silent"]),
        ] {
            assert!(winget_session_args(&good).is_some(), "{good:?}");
        }
        // Aktualizace dostane oficiální zdroj výslovně
        let pinned = winget_session_args(&with("upgrade", &[])).unwrap();
        assert_eq!(&pinned[pinned.len() - 2..], ["--source", "winget"]);

        for bad in [
            with("install", &["--custom", "/S EVIL=1"]),
            with("install", &["--override", "/S"]),
            with("install", &["--location", r"C:\x"]),
            with("install", &["--ignore-security-hash"]),
            with("install", &["--scope", "user"]),
            with("install", &["--source", "evil"]),
            with("install", &["--source=evil"]),
            with("install", &["-s", "evil"]),
            with("install", &["-s", "winget"]),
            with("install", &["--manifest", r"C:\m.yaml"]),
            with("install", &["-m", r"C:\m.yaml"]),
            with("install", &["--id", "C.D"]),
            with("install", &["--version", "--manifest"]),
            with("repair", &[]),
            s(&["install", "--id=A.B", "--exact"]),
            s(&["install", "--exact", "--silent"]),
            s(&["install", "--id", "A.B"]),
            s(&["install", r"C:\evil.msi", "--id", "A.B", "--exact"]),
            s(&["install", "--id", r"ARP\Machine\X64\App", "--exact"]),
            s(&["uninstall", "--id", r"ARP\User\X64\Discord", "--exact"]),
            s(&["uninstall", "--id", r"ARP\Machine\X64\..\x", "--exact"]),
            s(&["source", "add", "evil", "https://evil"]),
            s(&[]),
        ] {
            assert!(winget_session_args(&bad).is_none(), "{bad:?}");
        }
        // Vlastní cesta ke správci nikdy
        let args = with("install", &["--source", "winget"]);
        assert!(!session_safe(r"C:\Tools\winget.exe", &args));
        assert!(!session_safe(r"D:\choco\choco.exe", &s(&["install", "vlc", "--yes"])));
        assert!(standard_winget("winget") && !standard_winget(r"C:\Tools\winget.exe"));
        assert!(!winget_alias(r"\\server\x\AppData\Local\Microsoft\WindowsApps\winget.exe"));
    }

    #[test]
    fn choco_bez_dalsiho_dialogu() {
        for good in [
            s(&["install", "vlc", "--yes"]),
            s(&["upgrade", "git.install", "--yes", "--not-silent"]),
            s(&["install", "vlc", "--yes", "--version", "3.0.21", "--install-arguments=/NORESTART PrependPath=1"]),
            s(&["uninstall", "vlc", "--yes"]),
        ] {
            assert!(choco_session_args(&good), "{good:?}");
        }
        for bad in [
            s(&["install", "vlc", "--yes", "-s", r"C:\evil"]),
            s(&["install", "vlc", "--yes", "--source", "evil"]),
            s(&["install", "vlc", "--yes", "--source=evil"]),
            s(&["install", "vlc", "--yes", "-s=evil"]),
            s(&["install", "vlc", "evil", "--yes"]),
            s(&["install", "vlc", "--yes", "--install-arguments=/S /D=C:\\x"]),
            s(&["install", "vlc", "--yes", "--ignore-checksums"]),
            s(&["install", "--yes"]),
            s(&["install", r"C:\evil\packages.config", "--yes"]),
            s(&["uninstall", "all", "--yes"]),
            s(&["source", "add", "--yes"]),
            s(&["install"]),
        ] {
            assert!(!choco_session_args(&bad), "{bad:?}");
        }
    }

    #[test]
    fn povysit_jde_jen_duveryhodny_program() {
        let powershell = crate::powershell::powershell_exe().to_string_lossy().into_owned();
        assert!(may_elevate(&powershell, &choco_setup_args()));
        assert!(choco_setup_args()[4].starts_with("$env:PSModulePath = "));
        // Stejný skript jiným programem, jiný skript, instalace Chocolatey bez dialogu
        assert!(!may_elevate(r"C:\Users\Public\powershell.exe", &choco_setup_args()));
        assert!(!may_elevate(&powershell, &s(&["-Command", "calc"])));
        assert!(!session_safe(&powershell, &choco_setup_args()));
        // choco.exe ve složce, kam smí zapisovat uživatel
        let dir = std::env::temp_dir().join(format!("hubget-choco-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("lib")).unwrap();
        std::fs::write(dir.join("choco.exe"), b"MZ").unwrap();
        let choco = dir.join("choco.exe").to_string_lossy().into_owned();
        assert!(!is_allowed(&choco) && !may_elevate(&choco, &s(&["install", "vlc", "--yes"])));
        let _ = std::fs::remove_dir_all(&dir);
        assert!(!is_allowed(r"C:\Windows\System32\cmd.exe"));
        // Místo aliasu „winget“ i cizího winget.exe program z chráněné složky WindowsApps
        let packaged = trusted::winget();
        assert_eq!(winget_candidate("winget", Route::Session), packaged);
        assert_eq!(winget_candidate(r"C:\Users\Public\winget.exe", Route::Session), None);
        assert_eq!(winget_candidate(r"C:\Users\Public\winget.exe", Route::Prompt), packaged);
        // Alias ve složce uživatele se nespustí nikdy
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let alias = format!(r"{local}\Microsoft\WindowsApps\winget.exe");
            assert_eq!(winget_candidate(&alias, Route::Prompt), packaged);
        }
        if let Some(winget) = packaged {
            println!("winget: {} {}", winget.display(), winget_works(&winget));
        }
        // Nefunkční winget = srozumitelná chyba
        assert!(!winget_works(Path::new(r"C:\HubGet neexistuje\winget.exe")));
    }

    /// Z proměnných uživatele projdou jen složky profilu, jméno a procesor.
    #[test]
    fn ciste_prostredi() {
        let hostile = |name: &str| {
            Some(match name {
                "USERPROFILE" => r"C:\Users\Jan".to_string(),
                "APPDATA" => r"\\evil\share".into(),
                "LOCALAPPDATA" => r"C:\Users\Jan\AppData\..\..\Public".into(),
                "USERNAME" => "Jan".into(),
                "PROCESSOR_IDENTIFIER" => "x\ny".into(),
                // Kdyby se funkce zeptala na cokoli dalšího, projde jako „evil“ a test to pozná
                other => format!("evil-{other}"),
            })
        };
        let env = clean_env(hostile, &MachineEnv::default(), Path::new(r"C:\Chranena\temp")).unwrap();
        let get = |name: &str| env.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str());
        assert_eq!((get("USERPROFILE"), get("HOMEDRIVE"), get("HOMEPATH")), (Some(r"C:\Users\Jan"), Some("C:"), Some(r"\Users\Jan")));
        assert_eq!((get("APPDATA"), get("LOCALAPPDATA")), (None, None), "síťová složka a „..“ ne");
        assert_eq!((get("TEMP"), get("TMP")), (Some(r"C:\Chranena\temp"), Some(r"C:\Chranena\temp")), "dočasná složka uživatele ne");
        assert_eq!((get("USERNAME"), get("PROCESSOR_IDENTIFIER")), (Some("Jan"), None));
        let windows = trusted::windows_dir().unwrap();
        let trusted_path = |list: &str| list.split(';').all(|dir| [&crate::process::program_files(), &windows].iter().any(|root| admin_task::inside(Path::new(dir), root) || admin_task::same_path(Path::new(dir), root)));
        assert!(trusted_path(get("PSModulePath").unwrap()) && trusted_path(get("Path").unwrap()), "{env:?}");
        assert!(get("PATHEXT").unwrap().starts_with(".COM;.EXE") && get("SystemRoot").is_some_and(|v| !v.contains("evil")));
        let allowed = [
            "SystemRoot", "windir", "SystemDrive", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "CommonProgramFiles", "CommonProgramFiles(x86)", "CommonProgramW6432", "ProgramData",
            "ALLUSERSPROFILE", "PUBLIC", "Path", "PATHEXT", "ComSpec", "TEMP", "TMP", "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "OS", "NUMBER_OF_PROCESSORS",
            "PROCESSOR_ARCHITECTURE", "PROCESSOR_LEVEL", "PROCESSOR_REVISION", "PSModulePath",
        ];
        for (name, value) in &env {
            assert!(allowed.contains(&name.as_str()), "{name}");
            assert!(!value.contains("evil") || ["USERDOMAIN", "COMPUTERNAME", "OS"].contains(&name.as_str()) || name.starts_with("PROCESSOR") || name == "NUMBER_OF_PROCESSORS", "{name}={value}");
        }
    }

    /// Skutečný proces dostane jen čisté prostředí; Chocolatey k němu svou ověřenou složku.
    #[test]
    fn prostredi_spusteneho_programu() {
        let mut command = elevated_command(&crate::process::system_tool("cmd.exe")).unwrap();
        command.args(["/D", "/C", "set"]);
        let output = crate::process::run(command, Duration::from_secs(30)).unwrap().stdout.to_lowercase();
        assert!(output.contains("userprofile=") && output.contains("systemroot="), "{output}");
        for bad in ["chocolatey", "dotnet_", "cor_", "coreclr_", "complus_", "http_proxy", "https_proxy", "cargo"] {
            assert!(!output.lines().any(|line| line.split('=').next().unwrap_or_default().starts_with(bad)), "{bad}: {output}");
        }
        let choco = Launch { program: PathBuf::from(r"C:\ProgramData\chocolatey\choco.exe"), args: vec![], scratch: Scratch::Shared };
        let (command, workspace) = choco.prepare(None, &|| true).unwrap();
        let env = |name: &str| command.get_envs().find(|(key, _)| key.eq_ignore_ascii_case(name)).and_then(|(_, value)| Some(value?.to_string_lossy().into_owned()));
        assert_eq!(env("ChocolateyInstall").as_deref(), Some(r"C:\ProgramData\chocolatey"));
        let path = env("Path").unwrap().to_lowercase();
        assert_eq!(path.split(';').filter(|dir| *dir == r"c:\programdata\chocolatey\bin").count(), 1, "{path}");
        assert!(path.starts_with(&crate::process::system_tool("").to_string_lossy().trim_end_matches('\\').to_lowercase()) && workspace.is_none());
    }

    /// Proměnné celého počítače: JAVA_HOME a proměnné výrobců ano, ty, které mění načítání kódu, ne;
    /// z PATH jen složky, kam běžný program nezapíše.
    #[test]
    fn promenne_pocitace() {
        let system: Vec<(String, String)> =
            [("SystemRoot", r"C:\Windows"), ("ProgramFiles", r"C:\Program Files"), ("ComSpec", r"C:\Windows\System32\cmd.exe"), ("TEMP", r"C:\Users\Jan\Temp"), ("Path", r"C:\Windows\System32;C:\Windows")]
                .iter()
                .map(|(name, value)| (name.to_string(), value.to_string()))
                .collect();
        let var = |name: &str, value: &str| MachineVar { name: name.into(), value: value.into(), expand: value.contains('%') && name != "LITERAL" };
        let machine = [
            // Odkaz na proměnnou, která je v seznamu až za ní
            var("JAVA_BIN", r"%JAVA_HOME%\bin"),
            var("JAVA_HOME", r"%ProgramFiles%\Java\jdk-21"),
            var("VBOX_MSI_INSTALL_PATH", r"C:\Program Files\Oracle\VirtualBox\"),
            var("LITERAL", "100%"),
            var("PROCESSOR_LEVEL", "25"),
            // Doplnit jen z důvěryhodných hodnot – uživatelovu složku a dočasnou složku ne
            var("USERS_DIR", r"%USERPROFILE%\tools"),
            var("TEMP_DIR", r"%TEMP%\x"),
            var("LOOP_A", "%LOOP_B%"),
            var("LOOP_B", "%LOOP_A%"),
            var("BROKEN", "a\nb"),
            // Systémové proměnné má základ, ostatní mění načítání kódu, shell, správce balíčků a proxy
            var("SystemRoot", r"D:\Evil"),
            var("comspec", r"D:\evil.exe"),
            var("DOTNET_ROOT", r"C:\Program Files\dotnet"),
            var("Path", r"%SystemRoot%\system32;%SystemRoot%;C:\Program Files\Git\cmd\;C:\tools;%JAVA_HOME%\bin;%DOTNET_ROOT%;%USERPROFILE%\bin;\\server\bin;relativni;C:\Program Files\..\tools;;c:\program files\git\CMD;%NEZNAMA%\bin"),
        ];
        let skipped = [
            "PATHEXT", "PSModulePath", "TMP", "ChocolateyInstall", "chocolateyProxyLocation", "ChocolateyToolsLocation", "DOTNET_STARTUP_HOOKS", "COR_PROFILER", "CORECLR_PROFILER_PATH",
            "COMPlus_Version", "NUGET_PACKAGES", "PIP_INDEX_URL", "NODE_OPTIONS", "NPM_CONFIG_REGISTRY", "npm_config_prefix", "GIT_SSH", "__COMPAT_LAYER", "HTTP_PROXY", "https_proxy", "NO_PROXY",
            "OPENSSL_CONF", "USERNAME", "USERPROFILE", "LOCALAPPDATA", "bad=name", "",
        ];
        let all: Vec<MachineVar> = machine.into_iter().chain(skipped.iter().map(|name| var(name, "x"))).collect();
        // Do C:\tools smí zapisovat každý
        let result = machine_env(&system, &all, |dir| !dir.starts_with(r"C:\tools"));
        let mut vars = result.vars.clone();
        vars.sort();
        let expected = [
            ("JAVA_BIN", r"C:\Program Files\Java\jdk-21\bin"),
            ("JAVA_HOME", r"C:\Program Files\Java\jdk-21"),
            ("LITERAL", "100%"),
            ("PROCESSOR_LEVEL", "25"),
            ("VBOX_MSI_INSTALL_PATH", r"C:\Program Files\Oracle\VirtualBox\"),
        ];
        assert_eq!(vars, expected.map(|(name, value)| (name.to_string(), value.to_string())));
        assert_eq!(result.path, [r"C:\Program Files\Git\cmd", r"C:\Program Files\Java\jdk-21\bin", r"C:\Program Files\dotnet"]);
        assert_eq!(machine_env(&system, &all, |_| false).path, Vec::<String>::new());

        // V prostředí programu jsou složky Windows první a každá proměnná jen jednou
        let env = clean_env(|name| (name == "PROCESSOR_LEVEL" || name == "USERNAME").then(|| "uzivatel".to_string()), &result, Path::new(r"C:\Chranena")).unwrap();
        let get = |name: &str| env.iter().filter(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str()).collect::<Vec<_>>();
        assert_eq!((get("JAVA_HOME"), get("PROCESSOR_LEVEL"), get("USERNAME")), (vec![r"C:\Program Files\Java\jdk-21"], vec!["25"], vec!["uzivatel"]));
        let windows = trusted::windows_dir().unwrap();
        let path = get("Path")[0];
        assert!(path.starts_with(&*windows.join("System32").to_string_lossy()) && path.ends_with(&format!(";{}", result.path.join(";"))), "{path}");
        for (name, _) in &env {
            assert_eq!(get(name).len(), 1, "{name}");
        }
    }

    /// Skutečné nastavení tohoto počítače: nic ze složek uživatele, vše v PATH projde kontrolou oprávnění.
    #[test]
    fn promenne_tohoto_pocitace() {
        let started = Instant::now();
        let machine = machine_env_of_pc();
        println!("{machine:#?} ({} ms)", started.elapsed().as_millis());
        assert!(machine.path.iter().all(|dir| acl::trusted_folder(Path::new(dir))));
        assert!(machine.vars.iter().all(|(name, _)| !skipped_machine_var(name)));
        let temp = std::env::temp_dir();
        assert!(!machine.path.iter().any(|dir| temp.starts_with(dir)));
    }

    /// Chráněný profil: PowerShell v něm najde svou složku místních dat i dočasnou složku.
    #[test]
    fn chraneny_profil() {
        let sid = crate::startup::current_user_sid().unwrap();
        // Dlouhý tvar cesty: .NET krátké jméno (C:\Users\RUNNER~1) v GetTempPath rozepíše
        let temp = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        let temp = PathBuf::from(temp.to_string_lossy().trim_start_matches(r"\\?\"));
        let root = temp.join(format!("hubget-profil-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let workspace = Workspace::create_in(&root, &format!("D:P(A;OICI;FA;;;{sid})")).expect("složka");
        let local = workspace.dir.join(r"AppData\Local");
        let mut command = elevated_command(&crate::powershell::powershell_exe()).unwrap();
        command.envs(workspace.vars(Scratch::Profile));
        command.args(["-NoProfile", "-NonInteractive", "-Command", "[Environment]::GetFolderPath('LocalApplicationData'); $env:LOCALAPPDATA; [IO.Path]::GetTempPath()"]);
        let output = crate::process::run(command, Duration::from_secs(60)).unwrap().stdout;
        let lines: Vec<&str> = output.lines().map(str::trim).collect();
        assert_eq!(lines, [local.to_str().unwrap(), local.to_str().unwrap(), &format!("{}\\", workspace.dir.join("Temp").display())]);
        // Instalace Chocolatey jen s dočasnou složkou
        assert!(workspace.vars(Scratch::Temp).iter().all(|(name, _)| matches!(*name, "TEMP" | "TMP")));
        let dir = workspace.dir.clone();
        drop(workspace);
        assert!(!dir.exists() && !root.exists(), "po operaci se smaže i prázdná společná složka");
        assert!(acl::Descriptor::new(WORKSPACE_SDDL).is_some());
    }

    fn sha256(data: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
    }

    /// Instalátor stažený předem: do chráněné složky jen soubor, jehož obsah sedí s názvem.
    #[test]
    fn prevzeti_instalatoru() {
        let root = std::env::temp_dir().join(format!("hubget-prevzeti-{}", std::process::id()));
        let (from, temp) = (root.join(r"uzivatel\WinGet"), root.join("chranena"));
        let place = |package: &str, name: &str, data: &[u8]| {
            let path = from.join(package).join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, data).unwrap();
            path
        };
        let sum = sha256(b"instalator");
        let good = place("VideoLAN.VLC.3.0.21", &sum, b"instalator");
        let take = |source: &Path| take_installer(source, &temp, &|| true);
        assert!(!take_installer(&good, &temp, &|| false), "zrušeno během kopírování");
        assert!(!temp.join(r"WinGet\VideoLAN.VLC.3.0.21").join(format!("{sum}.kopie")).exists());
        assert!(take(&good));
        assert_eq!(std::fs::read(temp.join(r"WinGet\VideoLAN.VLC.3.0.21").join(&sum)).unwrap(), b"instalator");
        // Opakovaná operace kopii nahradí; velká písmena v součtu nevadí
        assert!(take(&good) && take(&place("A.B.1", &sum.to_uppercase(), b"instalator")));
        assert!(good.exists(), "zdroj zůstává – smaže ho až úspěšná operace");
        // Vyměněný obsah, jiný název, název složky mimo povolené znaky, síťová cesta, chybějící soubor
        assert!(!take(&place("C.D.1", &sum, b"podvrh")));
        assert!(!temp.join(r"WinGet\C.D.1").join(&sum).exists() && !temp.join(r"WinGet\C.D.1").join(format!("{sum}.kopie")).exists());
        assert!(!take(&place("E.F.1", "setup.exe", b"instalator")));
        assert!(!take(&place("G H", &sum, b"instalator")));
        assert!(!take(Path::new(&format!(r"\\server\slozka\A.B.1\{sum}"))));
        assert!(!take(&from.join("X.Y.1").join(&sum)));
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// Úklid dočasné složky: staré zbytky pryč, u správců balíčků po jednotlivých aplikacích.
    #[test]
    fn uklid_docasne_slozky() {
        let root = std::env::temp_dir().join(format!("hubget-uklid-{}", std::process::id()));
        for file in [r"WinGet\A.B.1\x", r"chocolatey\vlc\3\y", r"instalator\z", "protokol.log"] {
            std::fs::create_dir_all(root.join(file).parent().unwrap()).unwrap();
            std::fs::write(root.join(file), "x").unwrap();
        }
        // Rozbalený soubor s datem z archivu je čerstvý, i když se „změnil“ před lety
        let packed = std::fs::OpenOptions::new().write(true).open(root.join("protokol.log")).unwrap();
        packed.set_modified(std::time::SystemTime::now() - Duration::from_secs(3 * 365 * 24 * 3600)).unwrap();
        drop(packed);
        sweep(&root, Duration::from_secs(3600));
        assert!(root.join(r"WinGet\A.B.1\x").exists() && root.join("protokol.log").exists() && root.join(r"instalator\z").exists());
        std::thread::sleep(Duration::from_millis(30));
        sweep(&root, Duration::from_millis(10));
        let left = |dir: &Path| std::fs::read_dir(dir).unwrap().count();
        assert!(left(&root) == 2 && left(&root.join("WinGet")) == 0 && left(&root.join("chocolatey")) == 0);
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// Dočasná složka bez mezer v cestě, když to disk umí – pořád tatáž složka.
    #[test]
    fn cesta_bez_mezer() {
        let folder = crate::process::program_files();
        let short = without_spaces(&folder);
        assert!(short == folder || !short.to_string_lossy().contains(' '), "{}", short.display());
        assert_eq!(std::fs::canonicalize(&short).unwrap(), std::fs::canonicalize(&folder).unwrap());
        let missing = folder.join("neexistuje hubget");
        assert_eq!(without_spaces(&missing), missing);
    }

    /// Přenosná aplikace přesunutá z chráněné složky dostane zpět běžnou úroveň integrity; přes odkaz
    /// ani pevný odkaz se nezmění soubor jinde.
    #[test]
    fn prenosna_aplikace_ma_beznou_uroven() {
        let sid = crate::startup::current_user_sid().unwrap();
        let temp = std::fs::canonicalize(std::env::temp_dir()).unwrap();
        let root = PathBuf::from(temp.to_string_lossy().trim_start_matches(r"\\?\")).join(format!("hubget-prenosna-{}", std::process::id()));
        // Bez práv správce jde nastavit nejvýš Medium, proto zkouška s úrovní Low
        assert!(acl::create_dir(&root, &format!("D:P(A;OICI;FA;;;{sid})S:(ML;OICI;NW;;;LW)")));
        let (inner, file) = (root.join("app"), root.join(r"app\program.txt"));
        std::fs::create_dir(&inner).unwrap();
        std::fs::write(&file, "x").unwrap();
        let level = |path: &Path| acl::integrity_label(path).unwrap_or_default();
        assert!(level(&file).contains(";LW)"), "{}", level(&file));
        assert!(acl::reset_integrity(&file) && level(&file).contains(";ME)"), "{}", level(&file));
        assert!(acl::reset_integrity(&inner) && level(&inner).contains(";ME)"), "{}", level(&inner));
        let linked = root.join("odkaz.txt");
        std::fs::hard_link(&file, &linked).unwrap();
        assert!(!acl::reset_integrity(&linked) && !acl::reset_integrity(&root.join(r"app\..\app")) && !acl::reset_integrity(&root.join("neni")));
        // Bez úrovně High se balíčků nedotkne
        let low = root.join("low.txt");
        std::fs::write(&low, "x").unwrap();
        release(&root);
        release_portable(&root);
        assert!(level(&low).contains(";LW)"), "{}", level(&low));
        std::fs::remove_dir_all(&root).unwrap();
    }

    /// Běžnou úroveň dostane jen vlastní složka aplikace, nikdy systémová a chráněná složka pomocníka.
    #[test]
    fn vlastni_slozka_aplikace() {
        let of = |folder: &str| own_location(&["install".into(), "--location".into(), folder.into(), "--silent".into()]);
        assert_eq!(of(r"D:\Apps\VLC\"), Some(PathBuf::from(r"D:\Apps\VLC")));
        assert_eq!(own_location(&["install".into()]), None);
        let helper = trusted::helper_root().unwrap().join(r"temp\WinGet").to_string_lossy().into_owned();
        let windows = trusted::windows_dir().unwrap().to_string_lossy().into_owned();
        for refused in [helper.as_str(), &helper.to_uppercase(), &windows, r"C:\Apps\..\Program Files\HubGet Helper", r"\\server\apps", r"\\?\C:\Apps", "Apps"] {
            assert_eq!(of(refused), None, "{refused}");
        }
    }

    /// Přerušené spojení: program, který se nespustil, není úspěch; doběhnutý má svůj kód.
    #[test]
    fn preruseny_pomocnik() {
        assert!(broken_exit(admin_task::NOT_STARTED, false, false).is_err());
        assert!(broken_exit(admin_task::NOT_STARTED, false, true).is_ok_and(|exit| exit.cancelled));
        assert!(broken_exit(0, true, false).is_ok_and(|exit| exit.code == 0 && !exit.cancelled));
        assert!(broken_exit(5, false, false).is_ok_and(|exit| exit.code == 5));
    }

    /// Úroveň integrity se dědí i do podsložky, které program nastaví vlastní oprávnění (winget dá
    /// v „TEMP\WinGet“ uživateli plný přístup) – na ní zákaz zápisu stojí.
    #[test]
    fn uroven_integrity_se_dedi() {
        let sid = crate::startup::current_user_sid().unwrap();
        let root = std::env::temp_dir().join(format!("hubget-integrita-{}", std::process::id()));
        let own = format!("D:P(A;OICI;FA;;;{sid})");
        assert!(acl::create_dir(&root, &format!("{own}S:(ML;OICI;NW;;;ME)")));
        let inner = root.join("WinGet");
        std::fs::create_dir(&inner).unwrap();
        assert!(acl::protect(&inner, &format!("O:{sid}{own}")));
        std::fs::write(inner.join("instalator"), "x").unwrap();
        for path in [&root, &inner, &inner.join("instalator")] {
            let label = acl::integrity_label(path).unwrap_or_default();
            assert!(label.contains("NW") && label.contains(";ME)"), "{}: {label}", path.display());
            assert!(!acl::high_integrity(path));
        }
        std::fs::remove_dir_all(&root).unwrap();
        // Skutečná složka jde vytvořit jen s právy správce (sestavovací server) – jinak nic
        if let Some(temp) = manager_temp() {
            let inner = temp.join(format!("zkouska-{}", std::process::id()));
            std::fs::create_dir(&inner).unwrap();
            assert!(acl::protect(&inner, &format!("O:BA{own}(A;OICI;FA;;;BA)")) && acl::high_integrity(&temp) && acl::high_integrity(&inner));
            std::fs::remove_dir_all(&inner).unwrap();
        }
    }

    /// Dokud HubGet čeká na dialog UAC, jeho soubor nejde vyměnit.
    #[test]
    fn soubor_hubgetu_nejde_vymenit() {
        let (image, path) = own_program().unwrap();
        assert!(same_file(&path, &std::env::current_exe().unwrap()), "{path}");
        let aside = format!("{path}.vymena");
        let moved = std::fs::rename(&path, &aside).is_ok();
        if moved {
            std::fs::rename(&aside, &path).unwrap();
        }
        assert!(!moved && std::fs::OpenOptions::new().write(true).open(&path).is_err());
        drop(image);
    }

    fn same_file(a: &str, b: &Path) -> bool {
        let id = |path: &Path| admin_task::file_id(&std::fs::File::open(path).unwrap());
        id(Path::new(a)).is_some() && id(Path::new(a)) == id(b)
    }

    #[test]
    fn aplikace_jen_pro_uzivatele_ne() {
        let entry = |name: &str, id: &str, local: &str| format!("{name} [{id}]\r\nVersion: 1.0\r\nPublisher: X\r\nLocal Identifier: {local}\r\nInstalled Scope: Machine\r\n");
        let machine = entry("Git", "Git.Git", r"ARP\Machine\X64\Git_is1");
        let user = entry("Discord", "Discord.Discord", r"ARP\User\X64\Discord");
        for verb in ["install", "upgrade", "uninstall"] {
            assert!(machine_install(verb, "Git.Git", 0, &machine), "{verb}");
            assert!(machine_install(verb, "9NKSQGP7F2NH", 0, &entry("WhatsApp", "9NKSQGP7F2NH", r"MSIX\5319275A.WhatsAppDesktop_2.2647.101.0_x64__cv1g1gvanyjgm")), "{verb}");
            assert!(!machine_install(verb, "Discord.Discord", 0, &user), "{verb}");
            // Jeden ze dvou záznamů je v HKCU
            assert!(!machine_install(verb, "Git.Git", 0, &(machine.clone() + &entry("Git", "Git.Git", r"ARP\User\X64\Git_is1"))), "{verb}");
            // Nesouhlasící počet, neznámý druh, nečitelný výpis, chyba
            assert!(!machine_install(verb, "Git.Git", 0, &(machine.clone() + "Git [Git.Git]\r\nVersion: 2\r\n")), "{verb}");
            assert!(!machine_install(verb, "Git.Git", 0, &entry("Git", "Git.Git", "Portable")), "{verb}");
            assert!(!machine_install(verb, "Git.Git", 0, "") && !machine_install(verb, "Git.Git", 1, &machine), "{verb}");
            // Podvržený vydavatel v záznamu uživatele nepomůže
            assert!(!machine_install(verb, "Discord.Discord", 0, &user.replace("Publisher: X", r"Publisher: ARP\Machine\X64\x")), "{verb}");
        }
        // Nenainstalovanou aplikaci jde jen nainstalovat
        assert!(machine_install("install", "A.B", admin_task::WINGET_NOT_FOUND, "") && !machine_install("uninstall", "A.B", admin_task::WINGET_NOT_FOUND, ""));
        // Odinstalace podle záznamu v registru – záhlaví má id balíčku
        let id = r"ARP\Machine\X64\Git_is1";
        assert!(machine_install("uninstall", id, 0, &machine));
        // Rozsah jen u odinstalace z registru počítače – aktualizaci by omezil výběr instalátoru
        assert!(uninstall_for_machine("uninstall", "Git.Git", &machine) && !uninstall_for_machine("upgrade", "Git.Git", &machine));
        assert!(!uninstall_for_machine("uninstall", "9NKSQGP7F2NH", &entry("WhatsApp", "9NKSQGP7F2NH", r"MSIX\5319275A.WhatsAppDesktop_2.2647.101.0_x64__cv1g1gvanyjgm")));
        assert!(!machine_install("uninstall", r"ARP\Machine\X64\Jine", 0, &machine) && !machine_install("uninstall", id, 0, &(machine.clone() + &user)));
    }

    #[test]
    fn necinnost_pomocnika() {
        let start = Instant::now();
        let mut activity = Activity::new(start);
        assert!(!activity.leaves_idle(start + SESSION_IDLE - Duration::from_secs(1)));
        // Běžící operace pomocníka drží, i když trvá déle; čas běží až od jejího konce
        assert!(activity.begin());
        assert!(!activity.leaves_idle(start + 10 * SESSION_IDLE));
        activity.end(start + 10 * SESSION_IDLE);
        assert!(!activity.leaves_idle(start + 10 * SESSION_IDLE + Duration::from_secs(60)));
        assert!(activity.leaves_idle(start + 11 * SESSION_IDLE));
        // Končící pomocník další operaci nepřijme
        assert!(!activity.begin() && !activity.accepts());
        let mut busy = Activity::new(start);
        assert!((0..admin_task::MAX_CLIENTS).all(|_| busy.begin()) && !busy.begin());
    }

    /// Zakázané povýšení platí přímo ve funkcích, které povyšují (chyba přijde dřív než kontrola
    /// příkazu i dialog UAC).
    #[test]
    fn zakazane_povyseni() {
        let prohibited = crate::security::SecurityPolicy { elevation_prohibited: true, cache_elevation: true, ..Default::default() };
        crate::security::with_policy(prohibited, || {
            let (args, cancel) = (s(&["x"]), CancelToken::default());
            let prohibited = |error: Option<String>| assert!(error.as_deref().is_some_and(|e| e.contains("zakázané")), "{error:?}");
            prohibited(run_elevated("nesmysl.exe", &args, None, &cancel, |_| {}).err());
            prohibited(run_elevated_cached("nesmysl.exe", &args, None, &cancel, |_| {}).err());
            prohibited(run_in_session("nesmysl.exe", &args, None, &cancel, |_| {}).err());
            prohibited(read_elevated("--nesmysl", |_| Err("zadání se nemělo sestavit".into())).err());
            prohibited(elevation_permitted().err());
            assert!(!session_elevates_silently("winget", &args));
        });
        assert!(elevation_permitted().is_ok());
    }

    /// Zpřísněné nastavení běžícího pomocníka relace ukončí, stejné nastavení ne.
    #[test]
    fn zprisneni_ukonci_relaci() {
        let link = Link::new().unwrap();
        let server = {
            let link = link.clone();
            std::thread::spawn(move || serve_session(&Owner::open(&link, "").expect("HubGet"), fake))
        };
        // Místo povýšeného procesu vlastní – roura je v tomto procesu
        let process = Arc::new(Process(open_process(std::process::id()).unwrap()));
        *SESSION.lock().unwrap() = Some(Session { process, link });
        policy_changed(&crate::security::SecurityPolicy { cache_elevation: true, ..Default::default() });
        assert!(running_session().is_some() && !server.is_finished());
        policy_changed(&crate::security::SecurityPolicy::default());
        assert!(running_session().is_none());
        assert!(server.join().unwrap(), "pomocník dostal žádost o konec");
    }

    #[test]
    fn nazev_roury_a_zadani() {
        let link = Link::new().unwrap();
        assert!(link.valid() && link.parent == std::process::id());
        let with = |pipe: &str| Link { pipe: pipe.into(), ..link.clone() };
        for bad in ["", PIPE_PREFIX, "lsass", r"HubGet.Elevated.1\..\x", "HubGet.Elevated.a b"] {
            assert!(!with(bad).valid(), "{bad}");
        }
        assert!(!Link { sid: "S-1-5-18)(A;;GA;;;WD".into(), ..link.clone() }.valid());
        // Zadání projde příkazovou řádkou beze změny
        let back: Link = decode(&encode(&link).unwrap()).unwrap();
        assert_eq!((back.parent, back.sid, back.pipe), (link.parent, link.sid, link.pipe));
        assert!(decode::<Link>("nesmysl").is_none());
    }

    /// Pomocník mluví jen s procesem ze stejného souboru.
    #[test]
    fn jen_hubget_ktery_pomocnika_spustil() {
        let link = Link::new().unwrap();
        assert!(Owner::open(&link, "").is_some());
        // Oprávnění roury povýšeného pomocníka jsou platný popisovač
        assert!(Owner::open(&link, ADMIN_OWNER).is_some_and(|owner| owner.sddl.starts_with("O:BAD:P(") && acl::Descriptor::new(&owner.sddl).is_some()));
        let mut other = crate::process::hidden_command(&crate::process::system_tool("ping.exe").to_string_lossy());
        let mut child = other.args(["-n", "30", "127.0.0.1"]).spawn().unwrap();
        let refused = Owner::open(&Link { parent: child.id(), ..link.clone() }, "").is_none();
        let _ = child.kill();
        let _ = child.wait();
        assert!(refused, "proces z jiného souboru");
        assert!(Owner::open(&Link { parent: 0, ..link }, "").is_none());
    }

    fn tool(name: &str, args: Vec<String>) -> Launch {
        Launch { program: crate::process::system_tool(name), args, scratch: Scratch::Shared }
    }

    /// Místo wingetu where.exe (nebo ping.exe na zrušení) – jen pro příkazy, které by prošly.
    fn fake(program: &str, args: &[String]) -> Result<Launch, Message> {
        if program == "ping" {
            return Ok(tool("ping.exe", args.to_vec()));
        }
        Ok(tool("where.exe", winget_session_args(args).ok_or(Message::Denied)?))
    }

    /// Celá relace přes skutečnou rouru bez práv správce: operace s průběhem a návratovým kódem,
    /// odmítnutý příkaz, zrušení, souběžná operace a konec dávky.
    #[test]
    fn relace_pres_rouru() {
        let link = Link::new().unwrap();
        let server = {
            let link = link.clone();
            std::thread::spawn(move || serve_session(&Owner::open(&link, "").expect("HubGet"), fake))
        };
        let own = std::process::id();
        let talk_to = |program: &str, args: Vec<String>, cancel: &CancelToken| {
            let (pipe, mut reader) = connect(&link, own, || true).expect("spojení");
            assert!(send_request(&pipe, &SessionRequest { program: program.into(), args, installer: None, stop: false }));
            let mut events = Vec::new();
            let outcome = talk(&pipe, &mut reader, cancel, &mut |output| {
                events.push(match output {
                    Output::Started => "started".to_string(),
                    Output::Line(line) => line.to_string(),
                })
            });
            (outcome, events)
        };
        let idle = CancelToken::default();

        // where.exe hledané soubory nenajde – chybová hláška i návratový kód dorazí
        let (outcome, events) = talk_to("winget", s(&["upgrade", "--id", "Neexistuje.Balicek", "--exact"]), &idle);
        assert!(matches!(outcome, Conversation::Done(Exit { cancelled: false, .. })));
        assert_eq!(events.first().map(String::as_str), Some("started"));
        assert!(events.len() > 1, "{events:?}");

        let (outcome, events) = talk_to("winget", s(&["upgrade", "--id", "A.B", "--exact", "--location", r"C:\x"]), &idle);
        assert!(matches!(outcome, Conversation::Denied) && events.is_empty());

        // Rouru vytvořil jiný proces, než jaký HubGet spustil
        assert!(connect(&link, own + 1, || false).is_none());

        // Zrušení běžící operace: program skončí a ohlásí se to; druhá operace mezitím proběhne
        let cancel = CancelToken::default();
        let started = Instant::now();
        std::thread::scope(|scope| {
            let long = scope.spawn(|| talk_to("ping", s(&["-n", "60", "127.0.0.1"]), &cancel));
            std::thread::sleep(Duration::from_millis(700));
            let (outcome, _) = talk_to("winget", s(&["upgrade", "--id", "A.B", "--exact"]), &idle);
            assert!(matches!(outcome, Conversation::Done(Exit { cancelled: false, .. })));
            cancel.cancel();
            let (outcome, events) = long.join().unwrap();
            assert!(matches!(outcome, Conversation::Done(Exit { cancelled: true, .. })));
            assert!(events.len() > 1, "{events:?}");
        });
        assert!(started.elapsed() < Duration::from_secs(20), "{:?}", started.elapsed());

        // Konec dávky
        let (pipe, _) = connect(&link, own, || true).expect("spojení");
        assert!(send_request(&pipe, &SessionRequest { program: String::new(), args: vec![], installer: None, stop: true }));
        assert!(server.join().unwrap());
    }

    /// Jedna operace (bez relace): výstup a návratový kód programu dorazí stejnou rourou.
    #[test]
    fn jedna_operace_pres_rouru() {
        let link = Link::new().unwrap();
        let server = {
            let link = link.clone();
            std::thread::spawn(move || {
                let pipe = Owner::open(&link, "").expect("HubGet").accept_one().expect("klient");
                run_launch(&greet(pipe), Ok(tool("cmd.exe", s(&["/D", "/C", "echo ahoj& exit 7"]))), None)
            })
        };
        let (pipe, mut reader) = connect(&link, std::process::id(), || true).expect("spojení");
        let mut lines = Vec::new();
        let outcome = talk(&pipe, &mut reader, &CancelToken::default(), &mut |output| {
            if let Output::Line(line) = output {
                lines.push(line.to_string());
            }
        });
        assert!(matches!(outcome, Conversation::Done(Exit { code: 7, cancelled: false })));
        assert_eq!(lines, ["ahoj"]);
        assert_eq!(server.join().unwrap(), 7);
    }

    /// Proměnná, podle které podřízený proces testu pozná složku s podvrhy.
    const PLANTED_ROOT: &str = "HUBGET_TEST_PODVRHY";

    /// Jen pro `podstrcene_programy`: běží v kopii testu ze složky uživatele, vedle které leží podvržený
    /// winget.exe, a s proměnnými prostředí, které ukazují na další podvrhy.
    #[test]
    #[ignore = "spouští ho podstrcene_programy"]
    fn podstrcene_programy_proces() {
        let root = PathBuf::from(std::env::var(PLANTED_ROOT).expect("složka s podvrhy"));
        let text = |path: PathBuf| path.to_string_lossy().into_owned();
        let alias = text(root.join(r"AppData\Local\Microsoft\WindowsApps\winget.exe"));
        let run = |mut command: std::process::Command, args: &[&str]| {
            command.args(args);
            crate::process::run(command, Duration::from_secs(60)).map(|output| output.stdout.trim().to_lowercase()).unwrap_or_default()
        };
        let whoami = run(crate::process::hidden_command(&text(crate::process::system_tool("whoami.exe"))), &[]);
        assert!(!whoami.is_empty());
        // Kontrola, že past opravdu funguje: holé jméno spustí podvrh vedle programu
        assert_eq!(run(crate::process::hidden_command("winget"), &[]), whoami);
        // … a HubGet bez práv správce by podvržený alias opravdu použil
        assert!(crate::winget::winget_exe().eq_ignore_ascii_case(&alias) && standard_winget(&alias));

        // winget: vždy balíček App Installer ve WindowsApps, nebo nic
        let apps = crate::process::program_files().join("WindowsApps");
        for sent in ["winget".to_string(), "winget.exe".into(), alias, text(root.join(r"app\winget.exe")), text(root.join(r"path\winget.exe"))] {
            for route in [Route::Prompt, Route::Session] {
                let found = winget_candidate(&sent, route);
                assert!(found.as_ref().map_or(true, |exe| admin_task::inside(exe, &apps)), "{sent}: {found:?}");
            }
            match resolve(&sent, &s(&["--version"]), Route::Prompt) {
                Ok(launch) => {
                    assert!(admin_task::inside(&launch.program, &apps), "{sent}: {}", launch.program.display());
                    assert!(launch.scratch == Scratch::Shared, "{sent}");
                    let version = run(elevated_command(&launch.program).unwrap(), &["--version"]);
                    assert!(version.starts_with('v') && version != whoami, "{sent}: {version}");
                }
                // Bez wingetu (třeba sestavovací server) jen chyba
                Err(error) => assert!(matches!(error, Message::Failed { .. }) && trusted::winget().map_or(true, |exe| !winget_works(&exe)), "{sent}"),
            }
            println!("{sent} → {:?}", winget_candidate(&sent, Route::Prompt));
        }

        // Chocolatey ze složky uživatele, ani když na ni ukazuje ChocolateyInstall
        let choco = text(root.join(r"choco\choco.exe"));
        let install = s(&["install", "vlc", "--yes"]);
        for route in [Route::Prompt, Route::Session] {
            assert!(matches!(resolve(&choco, &install, route), Err(Message::Denied)));
            assert!(matches!(resolve("choco", &install, route), Err(Message::Denied)));
        }
        // Nástroje Windows podle jádra, ne podle SystemRoot; podvržený PowerShell se stejným skriptem ne
        let fake = root.join(r"windows\System32");
        assert!(std::env::var("SystemRoot").is_ok_and(|dir| dir.eq_ignore_ascii_case(&text(root.join("windows")))));
        assert!(fake.join("taskkill.exe").is_file() && !admin_task::inside(&crate::process::system_tool("taskkill.exe"), &root));
        assert!(!admin_task::inside(&crate::powershell::powershell_exe(), &root));
        assert!(matches!(resolve(&text(fake.join(r"WindowsPowerShell\v1.0\powershell.exe")), &choco_setup_args(), Route::Prompt), Err(Message::Denied)));
        // Spuštěný program proměnné s podvrhy nedostane (kromě složek profilu)
        let env = run(elevated_command(&crate::process::system_tool("cmd.exe")).unwrap(), &["/D", "/C", "set"]);
        let planted = text(root.clone()).to_lowercase();
        let leaked: Vec<&str> = env.lines().filter(|line| line.contains(&planted) && !line.starts_with("localappdata=")).collect();
        assert!(leaked.is_empty(), "{leaked:?}");
    }

    /// Podvržený winget.exe ve složce HubGetu, v PATH i místo aliasu, choco.exe ve složce uživatele
    /// a nástroje Windows přes SystemRoot: povýšený pomocník nespustí nic z toho.
    #[test]
    fn podstrcene_programy() {
        let root = std::env::temp_dir().join(format!("hubget-podvrhy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let whoami = crate::process::system_tool("whoami.exe");
        for file in [
            r"app\winget.exe", r"path\winget.exe", r"AppData\Local\Microsoft\WindowsApps\winget.exe", r"choco\choco.exe", r"choco\bin\choco.exe",
            r"windows\System32\taskkill.exe", r"windows\System32\WindowsPowerShell\v1.0\powershell.exe",
        ] {
            let target = root.join(file);
            std::fs::create_dir_all(target.parent().unwrap()).unwrap();
            std::fs::copy(&whoami, target).unwrap();
        }
        let app = root.join(r"app\unibox.exe");
        std::fs::copy(std::env::current_exe().unwrap(), &app).unwrap();
        let mut command = crate::process::hidden_command(&app.to_string_lossy());
        command
            .args(["--exact", "elevation::tests::podstrcene_programy_proces", "--ignored", "--nocapture"])
            .current_dir(root.join("path"))
            .env(PLANTED_ROOT, &root)
            .env("PATH", root.join("path"))
            .env("LOCALAPPDATA", root.join(r"AppData\Local"))
            .env("ChocolateyInstall", root.join("choco"))
            .env("SystemRoot", root.join("windows"))
            .stderr(std::process::Stdio::piped());
        let output = command.output().unwrap();
        let _ = std::fs::remove_dir_all(&root);
        let text = format!("{}\n{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
        println!("{text}");
        assert!(output.status.success() && text.contains("1 passed"), "{text}");
    }
}
