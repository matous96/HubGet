//! Aktualizace s právy správce bez ptaní (Nastavení → Aktualizace balíčků → Práva správce).
//!
//! HubGet je nainstalovaný pro uživatele (%LOCALAPPDATA%\HubGet) – do jeho složky může zapisovat
//! každý program uživatele, a tak úloha s právy správce nesmí spouštět přímo tento soubor. Po
//! zapnutí (jeden dialog UAC, `--unibox-admin-task install`) se HubGet zkopíruje do chráněné složky
//! v Program Files (vlastní oprávnění: měnit ji smí jen správci a systém) a vytvoří úlohu Plánovače
//! úloh bez spouštěčů, která kopii spustí jako pomocníka (`--unibox-admin-helper <SID> "<HubGet>"`)
//! pod účtem Systém. Spustit ji (ne změnit ani smazat) smí jen tento uživatel.
//!
//! Pod účtem Systém, ne pod povýšeným účtem uživatele: povýšený proces uživatele čte jeho
//! nastavení (HKCU a profil – AutoRun cmd.exe, moduly PowerShellu, proměnné prostředí), které může
//! změnit kterýkoli jeho program, a instalátory by tak spustily cizí kód s právy správce.
//!
//! Aktualizace, která potřebuje práva správce, úlohu spustí (`schtasks /run`, bez dialogu UAC)
//! a pomocníkovi předá příkaz pojmenovanou rourou. Pomocník:
//! - přijme jen aktualizaci podle id z oficiálního zdroje wingetu v pevném tvaru – žádné vlastní
//!   parametry instalátoru, složky, manifesty, jiné zdroje, rozsah „user“, odinstalace předchozí
//!   verze ani vynechání kontroly hashe (Chocolatey ne – skripty balíčků pod účtem Systém pracují
//!   se složkou nástrojů, do které běžně smí zapisovat každý),
//! - aktualizaci spustí, jen když je aplikace nainstalovaná pro všechny uživatele a její složka
//!   i odinstalátor leží tam, kam běžný program nezapíše (podle `winget list --details`
//!   a záznamu v Přidat/odebrat programy) – jinak by si jiný program mohl do složky podstrčit
//!   soubor, který instalátor pod účtem Systém spustí,
//! - winget si najde sám (HKLM, WindowsApps), programy spouští s prostředím ze systému (pevná
//!   PATH jen se složkami Windows) a s dočasnou složkou, do které smí jen správci a systém;
//!   stejné prostředí si nastaví i sám,
//! - rouru vytvoří s vlastníkem Systém a uživateli nedovolí vytvořit další instanci – HubGet tak
//!   pozná rouru podvrženou jiným programem,
//! - spustí se jen pod účtem Systém ze své chráněné složky (ověří i její oprávnění), po dvou
//!   minutách bez práce skončí, po odinstalaci HubGetu odstraní úlohu i sebe.
//!
//! Co pomocník nespustí (aplikace jen pro uživatele, v nechráněné složce, z Microsoft Storu…),
//! HubGet aktualizuje jako dřív – s dialogem UAC, na pozadí počká na potvrzení.
//!
//! Zbývající riziko: jiný program pod účtem uživatele může pomocníka požádat o aktualizaci
//! nainstalované aplikace z oficiálního zdroje wingetu – nic víc.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

use crate::process::{CancelToken, Exit, Output};

/// Režim pomocníka – spouští ho úloha Plánovače úloh pod účtem Systém.
pub const ADMIN_HELPER_FLAG: &str = "--unibox-admin-helper";
/// Povýšená správa úlohy: `install` (kopie do Program Files a úloha) nebo `remove <SID>`.
pub const ADMIN_TASK_FLAG: &str = "--unibox-admin-task";

/// Verze protokolu roury – pomocník z jiné verze HubGetu se pozná a nepoužije.
pub(crate) const PROTOCOL: u32 = 2;
/// Pomocník bez práce skončí.
#[cfg(windows)]
const IDLE_EXIT: Duration = Duration::from_secs(120);
/// Nejdelší žádost (JSON na jednom řádku).
#[cfg(windows)]
pub(crate) const MAX_REQUEST: usize = 64 * 1024;
/// Jak dlouho pomocník čeká na žádost připojeného klienta.
#[cfg(windows)]
pub(crate) const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);
/// Nejvýš tolik klientů najednou (HubGet souběžně spouští nejvýš 4 operace).
#[cfg(windows)]
pub(crate) const MAX_CLIENTS: usize = 8;
/// Pomocník posílá zprávu aspoň každou sekundu – takhle dlouhé ticho = skončil.
#[cfg(windows)]
const SILENCE: Duration = Duration::from_secs(15);
/// Jak dlouho čekat na rouru po spuštění úlohy.
#[cfg(windows)]
const START_TIMEOUT: Duration = Duration::from_secs(20);
/// Po úspěšném spojení se další operace na pozadí pomocníka neptá tak brzy znovu.
#[cfg(windows)]
const AVAILABLE_CACHE: Duration = Duration::from_secs(300);

/// winget: žádný nainstalovaný balíček neodpovídá (0x8A150014) – pod účtem Systém aplikaci
/// nainstalovanou jen pro uživatele nevidí.
pub(crate) const WINGET_NOT_FOUND: i32 = 0x8A15_0014_u32 as i32;
const SYSTEM_SID: &str = "S-1-5-18";
const HELPER_EXE: &str = "hubget-helper.exe";

/// Oprávnění složek pomocníka: měnit jen systém a správci, číst a spouštět uživatelé (HubGet
/// zjišťuje verzi pomocníka); chráněné – nic se nedědí z Program Files.
#[cfg(windows)]
pub(crate) const HELPER_DIR_SDDL: &str = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)";
#[cfg(windows)]
const HELPER_EXE_SDDL: &str = "O:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;0x1200a9;;;BU)";
/// Dočasná složka pomocníka: jen systém a správci (stažené instalátory nikdo nečte ani nezamkne).
#[cfg(windows)]
const HELPER_TEMP_SDDL: &str = "O:SYD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)";

/// Vývojová verze má vlastní úlohu, složku i rouru – nepřepíše pomocníka nainstalovaného HubGetu.
fn flavor() -> &'static str {
    if cfg!(debug_assertions) {
        "HubGet Dev"
    } else {
        "HubGet"
    }
}

/// SID ve tvaru „S-1-5-21-…“ (jen číslice a pomlčky).
pub(crate) fn valid_sid(sid: &str) -> bool {
    sid.len() <= 184
        && sid
            .strip_prefix("S-1-")
            .is_some_and(|rest| !rest.is_empty() && rest.split('-').all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit())))
}

/// Úloha v Plánovači úloh – podle SID uživatele (úlohy jsou pro celý počítač; jméno uživatele
/// by šlo podvrhnout proměnnou prostředí a dvě jména by mohla splynout).
fn task_name(sid: &str) -> String {
    format!("{} AdminUpdates {sid}", flavor())
}

/// Roura pomocníka – podle SID uživatele (roury jsou pro celý počítač).
fn pipe_name(sid: &str) -> String {
    format!(r"\\.\pipe\{}.AdminUpdates.{sid}", flavor().replace(' ', "."))
}

// ── Co pomocník přijme ───────────────────────────────────────────────────

/// Je program winget? („C:\…\winget.exe“)
fn is_winget(program: &str) -> bool {
    Path::new(program).file_stem().is_some_and(|stem| stem.eq_ignore_ascii_case("winget"))
}

/// Id balíčku: písmena, číslice a „._-+“, nezačíná pomlčkou – nic, co by winget četl jako přepínač.
pub(crate) fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && !id.starts_with('-') && id.chars().all(|c| c.is_ascii_alphanumeric() || "._-+".contains(c))
}

/// Id balíčku z příkazu (hodnota za `--id`).
fn package_id(args: &[String]) -> Option<&str> {
    args.iter().position(|a| a == "--id").and_then(|i| args.get(i + 1)).map(String::as_str)
}

/// Přijme pomocník příkaz? Jen aktualizace wingetu podle přesného id v tvaru, jaký sestaví HubGet
/// (winget.rs), z oficiálního zdroje „winget“ a pro celý počítač – bez vlastních parametrů
/// instalátoru, složky, manifestu, jiného zdroje, interaktivního instalátoru, odinstalace
/// předchozí verze (spustila by její odinstalátor) a vynechání kontroly hashe.
fn task_safe(args: &[String]) -> bool {
    let Some((verb, rest)) = args.split_first() else { return false };
    if verb != "upgrade" {
        return false;
    }
    let (mut id, mut exact, mut silent, mut source) = (false, false, false, false);
    let mut i = 0;
    while i < rest.len() {
        let value = rest.get(i + 1).map(String::as_str);
        // true = přepínač má hodnotu (přeskočit i ji)
        let takes_value = match rest[i].as_str() {
            "--id" if !id && value.is_some_and(valid_id) => {
                id = true;
                true
            }
            "--source" if !source && value == Some("winget") => {
                source = true;
                true
            }
            "--architecture" if value.is_some_and(|v| matches!(v, "x64" | "x86" | "arm64")) => true,
            "--scope" if value == Some("machine") => true,
            "--exact" => {
                exact = true;
                false
            }
            "--silent" => {
                silent = true;
                false
            }
            "--accept-package-agreements" | "--accept-source-agreements" | "--disable-interactivity" => false,
            _ => return false,
        };
        i += if takes_value { 2 } else { 1 };
    }
    id && exact && silent && source
}

/// Příkaz pro pomocníka: aktualizace vždy z oficiálního zdroje „winget“ (HubGet ho u aktualizací
/// neuvádí; aplikace z Microsoft Storu pod účtem Systém aktualizovat nejde). None = pomocník
/// příkaz nepřijme.
fn helper_args(args: &[String]) -> Option<Vec<String>> {
    if crate::winget::is_store_id(package_id(args)?) {
        return None;
    }
    // Aplikace s neznámou verzí HubGet k aktualizaci nenabízí – a jiný program by s přepínačem
    // mohl instalátor pod účtem Systém spouštět pořád dokola
    let mut args: Vec<String> = args.iter().filter(|a| *a != "--include-unknown").cloned().collect();
    if !args.iter().any(|a| a == "--source") {
        args.extend(["--source".to_string(), "winget".to_string()]);
    }
    task_safe(&args).then_some(args)
}

/// Smí operaci převzít pomocník? Volba zapnutá, povýšení nezakázané a příkaz, který pomocník přijme.
pub fn serves(program: &str, args: &[String]) -> bool {
    let policy = crate::security::policy();
    policy.admin_task && !policy.elevation_prohibited && is_winget(program) && helper_args(args).is_some()
}

// ── Zprávy roury ─────────────────────────────────────────────────────────

/// Žádost HubGetu (jeden řádek JSON).
#[derive(Serialize, Deserialize)]
struct Request {
    v: u32,
    args: Vec<String>,
}

/// Zpráva pomocníka (každá na jednom řádku JSON).
#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(tag = "t", rename_all = "camelCase")]
pub(crate) enum Message {
    /// Hned po připojení: verze protokolu.
    Hello { v: u32 },
    Started,
    Line { text: String },
    Exit { code: i32, cancelled: bool },
    /// Příkaz pomocník nepřijal.
    Denied,
    Failed { error: String },
    /// Pomocník žije (každou sekundu během operace).
    Ping,
}

// ── Cesty ────────────────────────────────────────────────────────────────

/// Absolutní cesta bez proměnných a „..“.
fn plain_absolute(path: &str) -> Option<PathBuf> {
    let path = PathBuf::from(path.trim().trim_end_matches('\\'));
    let clean = !path.to_string_lossy().contains('%') && !path.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::CurDir));
    (path.is_absolute() && clean).then_some(path)
}

/// Místní cesta „X:\…“ (ne síťová ani zařízení).
pub(crate) fn local_path(path: &Path) -> bool {
    let text = path.to_string_lossy();
    let bytes = text.as_bytes();
    bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' && plain_absolute(&text).is_some()
}

/// Leží cesta uvnitř složky `root`? (bez rozlišení velikosti písmen, bez „..“)
pub(crate) fn inside(path: &Path, root: &Path) -> bool {
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir | std::path::Component::CurDir)) {
        return false;
    }
    let path = path.to_string_lossy().to_lowercase();
    let root = root.to_string_lossy().to_lowercase();
    path.starts_with(&format!("{}\\", root.trim_end_matches('\\')))
}

/// Verze hlavního balíčku App Installer (winget) z plného názvu balíčku
/// („Microsoft.DesktopAppInstaller_1.30.320.0_x64__8wekyb3d8bbwe“ → [1, 30, 320, 0]);
/// doplňky s prostředky („…_neutral_split.scale-100_…“) a sady („…_neutral_~_…“) ne.
fn installer_version(full_name: &str) -> Option<Vec<u64>> {
    let rest = full_name.strip_prefix("Microsoft.DesktopAppInstaller_")?.strip_suffix("__8wekyb3d8bbwe")?;
    let (version, arch) = rest.split_once('_')?;
    if !matches!(arch, "x64" | "x86" | "arm64") {
        return None;
    }
    version.split('.').map(|part| part.parse().ok()).collect()
}

/// Výpis `winget list --details` jedné aplikace.
#[derive(Debug, Default, PartialEq)]
pub(crate) struct Listing {
    /// Počet nainstalovaných záznamů (řádků „Název [id]“).
    pub(crate) entries: usize,
    /// Jejich identifikátory („ARP\Machine\X64\…“, „ARP\User\…“, „MSIX\…“).
    pub(crate) ids: Vec<String>,
    /// Cesty (složka instalace).
    paths: Vec<PathBuf>,
}

/// Rozebere výpis `winget list --details` aplikace `id` (popisky jsou v jazyce Windows, hodnoty ne).
pub(crate) fn parse_listing(stdout: &str, id: &str) -> Listing {
    let header = format!("[{}]", id.to_lowercase());
    let mut listing = Listing::default();
    for line in stdout.lines() {
        if line.trim_end().to_lowercase().ends_with(&header) {
            listing.entries += 1;
            continue;
        }
        if let Some(pos) = [r"ARP\", r"MSIX\"].iter().filter_map(|prefix| line.find(prefix)).min() {
            listing.ids.push(line[pos..].trim().to_string());
            continue;
        }
        // Hodnota s cestou („Umístění instalace: C:\Program Files\App\“) – do konce řádku
        let bytes = line.as_bytes();
        let drive = (0..bytes.len().saturating_sub(2)).find(|&i| bytes[i].is_ascii_alphabetic() && bytes[i + 1] == b':' && bytes[i + 2] == b'\\' && (i == 0 || !bytes[i - 1].is_ascii_alphanumeric()));
        if let Some(path) = drive.and_then(|i| plain_absolute(&line[i..])) {
            listing.paths.push(path);
        }
    }
    listing
}

/// Cesty „X:\…“ v parametrech příkazu (na začátku, za mezerou, uvozovkou, „=“ či „,“): v uvozovkách
/// do konce uvozovek, jinak do mezery, čárky či uvozovky.
fn drive_paths(text: &str) -> Vec<&str> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i + 2 < bytes.len() {
        let before = (i > 0).then(|| bytes[i - 1]);
        let starts = bytes[i].is_ascii_alphabetic() && bytes[i + 1] == b':' && bytes[i + 2] == b'\\' && before.map_or(true, |b| matches!(b, b' ' | b'\t' | b'"' | b'\'' | b'=' | b',' | b':' | b'{' | b'(' | b';' | b'/'));
        if !starts {
            i += 1;
            continue;
        }
        let end = if before == Some(b'"') { text[i..].find('"') } else { text[i..].find(&[' ', '\t', ',', '"'][..]) };
        let end = end.map_or(text.len(), |n| i + n);
        out.push(&text[i..end]);
        i = end.max(i + 1);
    }
    out
}

/// Kód GUID „{8-4-4-4-12}“ (produkt MSI, balíček, součást).
fn is_guid(text: &str) -> bool {
    let bytes = text.as_bytes();
    bytes.len() == 38
        && bytes[0] == b'{'
        && bytes[37] == b'}'
        && bytes[1..37].iter().enumerate().all(|(i, b)| if matches!(i, 8 | 13 | 18 | 23) { *b == b'-' } else { b.is_ascii_hexdigit() })
}

/// Cílový název složky ze sloupce DefaultDir tabulky Directory („cíl:zdroj“, „krátký|dlouhý“);
/// None = „.“ (stejná složka jako nadřazená).
fn msi_dir_name(default_dir: &str) -> Option<String> {
    let target = default_dir.split(':').next().unwrap_or_default();
    let name = target.rsplit('|').next().unwrap_or_default().trim();
    (!name.is_empty() && name != ".").then(|| name.to_string())
}

/// Rozložení složek produktu MSI: kde která složka (klíč tabulky Directory) na disku je.
#[derive(Default)]
struct MsiLayout {
    /// Klíč → (nadřazený klíč, cílový název; None = „.“).
    dirs: std::collections::HashMap<String, (String, Option<String>)>,
    /// Skutečné složky podle součástí, které Instalační služba Windows eviduje (končí „\“).
    anchors: std::collections::HashMap<String, String>,
    /// Systémové složky (ProgramFiles64Folder…) pro instalaci pro celý počítač (končí „\“).
    standard: std::collections::HashMap<String, String>,
    /// Složky, které nastavuje vlastní akce instalátoru.
    redirected: std::collections::HashSet<String>,
    /// Umístění z Přidat/odebrat programy (končí „\“).
    location: Option<String>,
}

impl MsiLayout {
    /// Složka, kterou při instalaci mohl nastavit někdo jiný: veřejná vlastnost (velkými písmeny –
    /// jde zadat v příkazu instalace) nebo cíl vlastní akce.
    fn settable(&self, dir: &str) -> bool {
        self.redirected.contains(dir) || !dir.chars().any(|c| c.is_ascii_lowercase())
    }

    /// Kde je složka `dir` (končí „\“): evidovaná složka, systémová složka, nebo odvozená od
    /// nadřazené. Nastavitelnou složku bez evidence jen když odpovídá umístění z Přidat/odebrat
    /// programy. None = nejde zjistit.
    fn resolve(&self, dir: &str) -> Option<String> {
        self.resolve_depth(dir, 0)
    }

    fn resolve_depth(&self, dir: &str, depth: usize) -> Option<String> {
        if depth > 64 {
            return None;
        }
        if let Some(anchor) = self.anchors.get(dir) {
            return Some(anchor.clone());
        }
        if !self.redirected.contains(dir) {
            if let Some(standard) = self.standard.get(dir) {
                return Some(standard.clone());
            }
        }
        let (parent, name) = self.dirs.get(dir)?;
        if parent.is_empty() || parent == dir {
            return None;
        }
        let base = self.resolve_depth(parent, depth + 1)?;
        let path = match name {
            Some(name) => format!("{base}{name}\\"),
            None => base,
        };
        if self.settable(dir) {
            return self.location.as_ref().filter(|location| location.eq_ignore_ascii_case(&path)).map(|_| path);
        }
        Some(path)
    }
}

/// Složka v mezipaměti instalátorů (WiX Burn, InstallShield) – leží v ní instalátor, ne aplikace.
fn installer_cache(dir: &Path) -> bool {
    dir.components().any(|part| matches!(part.as_os_str().to_string_lossy().to_lowercase().as_str(), "package cache" | "installshield installation information"))
}

/// Programy, které spouštějí skript či knihovnu z parametru – soubor z parametru je pak to,
/// co opravdu běží.
const LAUNCHERS: &[&str] = &["cmd", "powershell", "pwsh", "wscript", "cscript", "mshta", "rundll32", "regsvr32"];

/// Soubory, které příkaz odinstalace spustí či načte: program a všechny absolutní cesty
/// v parametrech (proměnné z `vars`). Program bez cesty jen ze složky Windows: msiexec, nebo
/// spouštěč skriptu s cestou ke skriptu. None = příkaz, jehož soubory nejde ověřit.
fn command_files(command: &str, vars: &[(String, String)]) -> Option<Vec<String>> {
    let command = command.trim();
    if command.is_empty() {
        return Some(Vec::new());
    }
    let expanded = expand_vars(command, vars)?;
    // Síťové cesty a „\\?\“ ne
    if expanded.contains(r"\\") {
        return None;
    }
    let (program, args) = split_command(&expanded)?;
    let mut files: Vec<String> = drive_paths(args).into_iter().map(str::to_string).collect();
    let stem = Path::new(&program).file_stem()?.to_string_lossy().to_lowercase();
    // Spouštěč (i s celou cestou): skript či knihovna z parametru – každá cesta v parametrech
    // zachycená a PowerShell jen se skriptem v souboru (-File), ne s příkazem v parametru
    let launcher = LAUNCHERS.contains(&stem.as_str());
    if launcher {
        let tokens: Vec<&str> = args.split_whitespace().collect();
        let powershell = matches!(stem.as_str(), "powershell" | "pwsh");
        let script_file = tokens.iter().any(|token| file_flag(token)) && !tokens.iter().any(|token| inline_script(token)) && !args.contains(&['\u{2012}', '\u{2013}', '\u{2014}', '\u{2015}'][..]);
        if files.is_empty() || args.matches(":\\").count() != files.len() || (powershell && !script_file) {
            return None;
        }
    }
    if program.contains('\\') {
        files.insert(0, program);
    } else if !(stem == "msiexec" || launcher) || program.contains(&['/', ':'][..]) {
        // Program bez cesty jen ze složky Windows
        return None;
    }
    Some(files)
}

/// Přepínač PowerShellu s příkazem v parametru (-Command a jeho zkratky, -EncodedCommand, -e, -ec).
fn inline_script(arg: &str) -> bool {
    let arg = arg.to_ascii_lowercase();
    let Some(name) = arg.strip_prefix('-').or_else(|| arg.strip_prefix('/')) else { return false };
    !name.is_empty() && ("command".starts_with(name) || matches!(name, "e" | "ec") || (name.len() >= 2 && "encodedcommand".starts_with(name)))
}

/// Přepínač PowerShellu se skriptem v souboru (-File a jeho zkratky).
fn file_flag(arg: &str) -> bool {
    let arg = arg.to_ascii_lowercase();
    arg.strip_prefix('-').or_else(|| arg.strip_prefix('/')).is_some_and(|name| !name.is_empty() && "file".starts_with(name))
}

/// Program a parametry příkazu („"C:\…\uninst.exe" /S“, „C:\Program Files\App\unins000.exe
/// /SILENT“ – i bez uvozovek s mezerami, „MsiExec.exe /X{…}“, „cmd /c …“).
fn split_command(command: &str) -> Option<(String, &str)> {
    let command = command.trim();
    let (program, args) = if let Some(rest) = command.strip_prefix('"') {
        let end = rest.find('"')?;
        (&rest[..end], &rest[end + 1..])
    } else if let Some(end) = command.to_ascii_lowercase().find(".exe") {
        command.split_at(end + 4)
    } else {
        command.split_once(char::is_whitespace).unwrap_or((command, ""))
    };
    (!program.trim().is_empty()).then(|| (program.trim().to_string(), args))
}

/// Soubor z ikony záznamu („"C:\…\app.exe",0“, „C:\…\app.ico“).
fn icon_file(icon: &str) -> Option<String> {
    let icon = icon.trim();
    let icon = match icon.rsplit_once(',') {
        Some((file, index)) if index.trim().parse::<i32>().is_ok() => file,
        _ => icon,
    };
    Some(icon.trim().trim_matches('"').to_string()).filter(|s| !s.is_empty())
}

/// Doplní proměnné „%NAZEV%“ z `vars` (bez rozlišení velikosti písmen); neznámá proměnná = None.
pub(crate) fn expand_vars(text: &str, vars: &[(String, String)]) -> Option<String> {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let end = after.find('%')?;
        let name = &after[..end];
        out.push_str(&vars.iter().find(|(key, _)| !name.is_empty() && key.eq_ignore_ascii_case(name))?.1);
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    Some(out)
}

// ── Oprávnění souborů (Windows) ──────────────────────────────────────────

#[cfg(windows)]
pub(crate) mod acl {
    use std::path::Path;
    use windows_sys::Win32::Security::{GetAce, ACCESS_ALLOWED_ACE, ACE_HEADER, ACL, INHERIT_ONLY_ACE, PSID};

    const TRUSTED_INSTALLER: &str = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464";
    /// Práva, se kterými jde soubor či složku změnit: zápis, připojení (u složky přidání),
    /// atributy, smazání (i obsahu složky), oprávnění, vlastník a GENERIC_WRITE / GENERIC_ALL.
    const WRITE: u32 = 0x2 | 0x4 | 0x10 | 0x40 | 0x100 | 0x1_0000 | 0x4_0000 | 0x8_0000 | 0x1000_0000 | 0x4000_0000;
    /// Práva, se kterými jde složku nahradit jinou: smazání (i obsahu), oprávnění, vlastník.
    const REPLACE: u32 = 0x40 | 0x1_0000 | 0x4_0000 | 0x8_0000 | 0x1000_0000;

    fn wide(path: &Path) -> Vec<u16> {
        use std::os::windows::ffi::OsStrExt;
        path.as_os_str().encode_wide().chain(Some(0)).collect()
    }

    /// SID jako text („S-1-5-18“).
    ///
    /// # Safety
    /// `sid` je platný SID nebo NULL.
    pub unsafe fn sid_text(sid: PSID) -> Option<String> {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
        let mut text: *mut u16 = std::ptr::null_mut();
        if sid.is_null() || ConvertSidToStringSidW(sid, &mut text) == 0 || text.is_null() {
            return None;
        }
        let len = (0..).take_while(|&i| *text.add(i) != 0).count();
        let out = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
        LocalFree(text.cast());
        Some(out)
    }

    /// Systém, Administrators nebo TrustedInstaller.
    unsafe fn trusted(sid: PSID) -> bool {
        sid_text(sid).is_some_and(|s| s == super::SYSTEM_SID || s == "S-1-5-32-544" || s == TRUSTED_INSTALLER)
    }

    /// Tvůrce-vlastník, tvůrce-skupina, práva vlastníka – v povolení, které se jen dědí, znamenají
    /// toho, kdo nový soubor vytvoří (do chráněné složky jen správci a systém).
    unsafe fn creator(sid: PSID) -> bool {
        sid_text(sid).is_some_and(|s| matches!(s.as_str(), "S-1-3-0" | "S-1-3-1" | "S-1-3-4"))
    }

    /// Vlastník je důvěryhodný a nikdo jiný nemá žádné z práv `mask`? Zákaz nevadí, neznámý druh
    /// povolení = ne. U kontroly zápisu (`WRITE`) se počítají i povolení, která se jen dědí – soubory,
    /// které instalátor ve složce vytvoří, by jinak mohl měnit kdokoli.
    fn only_trusted(path: &Path, mask: u32) -> bool {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{GetNamedSecurityInfoW, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};

        let wide = wide(path);
        // SAFETY: GetNamedSecurityInfoW vrátí vlastníka a DACL uvnitř popisovače, který se uvolní
        // přes LocalFree; položky DACL čteme jen přes GetAce a podle jejich hlavičky
        unsafe {
            let mut owner: PSID = std::ptr::null_mut();
            let mut dacl: *mut ACL = std::ptr::null_mut();
            let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            let error = GetNamedSecurityInfoW(
                wide.as_ptr(),
                SE_FILE_OBJECT,
                OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                &mut owner,
                std::ptr::null_mut(),
                &mut dacl,
                std::ptr::null_mut(),
                &mut descriptor,
            );
            if error != 0 {
                return false;
            }
            let ok = trusted(owner) && grants_only_trusted(dacl, mask, mask == WRITE, |_| false);
            LocalFree(descriptor);
            ok
        }
    }

    /// Nikdo kromě důvěryhodných nemá v DACL žádné z práv `mask`? `inherited` = počítat i povolení,
    /// která se jen dědí; `harmless` = účet, který v systému nikdo nemá. Prázdný ukazatel = bez
    /// omezení (ne).
    ///
    /// # Safety
    /// `dacl` je platný seznam z popisovače zabezpečení, nebo nulový.
    unsafe fn grants_only_trusted(dacl: *const ACL, mask: u32, inherited: bool, harmless: impl Fn(&str) -> bool) -> bool {
        !dacl.is_null()
            && (0..u32::from((*dacl).AceCount)).all(|index| {
                let mut ace: *mut std::ffi::c_void = std::ptr::null_mut();
                if GetAce(dacl, index, &mut ace) == 0 || ace.is_null() {
                    return false;
                }
                let header = &*(ace as *const ACE_HEADER);
                let inherit_only = u32::from(header.AceFlags) & INHERIT_ONLY_ACE != 0;
                if inherit_only && !inherited {
                    return true;
                }
                match header.AceType {
                    // povolení a podmíněné povolení (stejná podoba, podmínka je až za SID –
                    // posuzuje se, jako by platila)
                    0 | 9 => {
                        let allowed = &*(ace as *const ACCESS_ALLOWED_ACE);
                        let sid: PSID = std::ptr::addr_of!(allowed.SidStart).cast_mut().cast();
                        allowed.Mask & mask == 0 || trusted(sid) || (inherit_only && creator(sid)) || sid_text(sid).is_some_and(|sid| harmless(&sid))
                    }
                    // zákaz a podmíněný zákaz
                    1 | 10 => true,
                    _ => false,
                }
            })
    }

    /// Skupina „uživatelé terminálového serveru“ má ve výchozích oprávněních Windows zápis do
    /// záznamů aplikací. Programy ji mají, jen když je zapnutý uvolněný režim terminálového serveru.
    const TERMINAL_SERVER_USER: &str = "S-1-5-13";

    fn relaxed_terminal_server() -> bool {
        use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
        winreg::RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey_with_flags(r"SYSTEM\CurrentControlSet\Control\Terminal Server", KEY_READ)
            .map_or(true, |key| match key.get_value::<u32, _>("TSUserEnabled") {
                Ok(value) => value != 0,
                Err(error) => error.kind() != std::io::ErrorKind::NotFound,
            })
    }

    /// Klíč registru smí měnit jen správci a systém: hodnoty, smazání, oprávnění; s `subkeys` i
    /// podklíče a odkazy. (U produktů MSI má Everyone právo „vytvořit odkaz“ – přidá jen podklíč,
    /// hodnoty záznamu nezmění.)
    pub fn admin_key(key: &winreg::RegKey, subkeys: bool) -> bool {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_REGISTRY_KEY};
        use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};

        let mask: u32 = 0x2 | 0x1_0000 | 0x4_0000 | 0x8_0000 | 0x1000_0000 | 0x4000_0000 | if subkeys { 0x4 | 0x20 } else { 0 };
        let relaxed = relaxed_terminal_server();
        // SAFETY: klíč je po dobu volání otevřený; vlastník a DACL leží v popisovači, který se
        // uvolní přes LocalFree až po kontrole
        unsafe {
            let mut owner: PSID = std::ptr::null_mut();
            let mut dacl: *mut ACL = std::ptr::null_mut();
            let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            let error = GetSecurityInfo(
                key.raw_handle() as _,
                SE_REGISTRY_KEY,
                OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION,
                &mut owner,
                std::ptr::null_mut(),
                &mut dacl,
                std::ptr::null_mut(),
                &mut descriptor,
            );
            if error != 0 {
                return false;
            }
            let ok = trusted(owner) && grants_only_trusted(dacl, mask, false, |sid| sid == TERMINAL_SERVER_USER && !relaxed);
            LocalFree(descriptor);
            ok
        }
    }

    /// Smí soubor či složku měnit jen systém, správci a TrustedInstaller?
    pub fn admin_only(path: &Path) -> bool {
        only_trusted(path, WRITE)
    }

    /// Nejvýš tolik souborů a složek prověří kontrola složky aplikace (větší = nepřevzít).
    const TREE_LIMIT: usize = 100_000;

    /// Složka (ne odkaz) se vším uvnitř (bez odkazů), co smí měnit jen systém a správci –
    /// instalátor pod účtem Systém může spustit cokoli z ní.
    pub fn protected_tree(dir: &Path) -> bool {
        fn walk(dir: &Path, budget: &mut usize) -> bool {
            let Ok(mut entries) = std::fs::read_dir(dir) else { return false };
            entries.all(|entry| {
                let Ok(entry) = entry else { return false };
                let Ok(kind) = entry.file_type() else { return false };
                *budget = budget.saturating_sub(1);
                *budget > 0 && !kind.is_symlink() && admin_only(&entry.path()) && (!kind.is_dir() || walk(&entry.path(), budget))
            })
        }
        let real = std::fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink());
        let mut budget = TREE_LIMIT;
        real && admin_only(dir) && walk(dir, &mut budget)
    }

    /// Složka (ne odkaz), do které nejde nic přidat, a soubory přímo v ní, které smí měnit jen
    /// systém a správci – k programu z ní se nepřidá ani nezmění žádná knihovna (podsložky ne:
    /// ve složce Windows bývají i takové, kam smí zapisovat každý, třeba Tasks).
    fn protected_files(dir: &Path) -> bool {
        let real = std::fs::symlink_metadata(dir).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink());
        real && admin_only(dir)
            && std::fs::read_dir(dir).is_ok_and(|mut entries| {
                entries.all(|entry| entry.is_ok_and(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir() || (!kind.is_symlink() && admin_only(&entry.path())))))
            })
    }

    /// Pevný disk s NTFS či ReFS (oprávnění na vyměnitelném médiu nebo FAT nic neznamenají).
    fn fixed_volume(root: &Path) -> bool {
        use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeInformationW};
        const DRIVE_FIXED: u32 = 3;
        let root = wide(root);
        let mut name = [0u16; 32];
        // SAFETY: kořen končí nulou, název systému souborů do vlastního pole s předanou délkou
        let (kind, ok) = unsafe {
            let kind = GetDriveTypeW(root.as_ptr());
            let ok = GetVolumeInformationW(root.as_ptr(), std::ptr::null_mut(), 0, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), name.as_mut_ptr(), name.len() as u32);
            (kind, ok)
        };
        let len = name.iter().position(|c| *c == 0).unwrap_or(name.len());
        let system = String::from_utf16_lossy(&name[..len]);
        kind == DRIVE_FIXED && ok != 0 && (system.eq_ignore_ascii_case("NTFS") || system.eq_ignore_ascii_case("ReFS"))
    }

    /// Místní cesta na pevném disku, ve které nejde žádnou nadřazenou složku nahradit jinou
    /// (smazat, přejmenovat, změnit oprávnění – u kořene disku smazat obsah) a žádná není odkaz.
    fn fixed_ancestors(dir: &Path) -> bool {
        const ROOT: u32 = 0x40 | 0x4_0000 | 0x8_0000 | 0x1000_0000;
        super::local_path(dir)
            && dir.ancestors().all(|ancestor| {
                let real = std::fs::symlink_metadata(ancestor).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink());
                let root = ancestor.parent().is_none();
                real && (!root || fixed_volume(ancestor)) && (ancestor == dir || only_trusted(ancestor, if root { ROOT } else { REPLACE }))
            })
    }

    /// Leží složka tam, kam běžný program nezapíše? Nadřazené složky nejde nahradit a ve složce
    /// smí měnit cokoli jen systém a správci.
    pub fn trusted_location(dir: &Path) -> bool {
        fixed_ancestors(dir) && protected_tree(dir)
    }

    /// Složka, do které nejde nic přidat, jejíž soubory nejde změnit a kterou nejde nahradit
    /// (bez podsložek – pro složku Windows).
    pub fn trusted_folder(dir: &Path) -> bool {
        fixed_ancestors(dir) && protected_files(dir)
    }

    /// Nemůže soubor či složku (ani žádnou nadřazenou složku) nahradit nikdo kromě systému a správců?
    /// Cesta pak vede pořád na tentýž objekt.
    pub fn irreplaceable(path: &Path) -> bool {
        only_trusted(path, REPLACE) && path.parent().is_some_and(|parent| fixed_ancestors(parent) && only_trusted(parent, REPLACE))
    }

    /// Soubor (ne odkaz), který smí měnit jen systém a správci.
    pub fn admin_file(file: &Path) -> bool {
        std::fs::symlink_metadata(file).is_ok_and(|m| m.is_file() && !m.file_type().is_symlink()) && admin_only(file)
    }

    /// Soubor, který smí měnit jen systém a správci, v důvěryhodné složce (viz `trusted_folder`).
    #[cfg(test)]
    pub fn trusted_file(file: &Path) -> bool {
        admin_file(file) && file.parent().is_some_and(trusted_folder)
    }

    /// Popisovač zabezpečení podle SDDL (uvolní se se zahozením).
    pub struct Descriptor(windows_sys::Win32::Security::PSECURITY_DESCRIPTOR);

    impl Descriptor {
        pub fn new(sddl: &str) -> Option<Self> {
            use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
            let sddl: Vec<u16> = sddl.encode_utf16().chain(Some(0)).collect();
            let mut descriptor = std::ptr::null_mut();
            // SAFETY: řetězec žije po dobu volání; popisovač uvolní Drop
            let ok = unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), SDDL_REVISION_1, &mut descriptor, std::ptr::null_mut()) } != 0;
            (ok && !descriptor.is_null()).then_some(Self(descriptor))
        }

        /// Atributy pro vytvoření objektu s tímto popisovačem (platné, dokud žije `self`).
        pub fn attributes(&self) -> windows_sys::Win32::Security::SECURITY_ATTRIBUTES {
            windows_sys::Win32::Security::SECURITY_ATTRIBUTES {
                nLength: std::mem::size_of::<windows_sys::Win32::Security::SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: self.0,
                bInheritHandle: 0,
            }
        }
    }

    impl Drop for Descriptor {
        fn drop(&mut self) {
            // SAFETY: popisovač z ConvertString…, uvolní se právě jednou
            unsafe { windows_sys::Win32::Foundation::LocalFree(self.0) };
        }
    }

    /// Nastaví vlastníka a chráněná oprávnění podle `sddl` (dědí se do obsahu).
    pub fn protect(path: &Path, sddl: &str) -> bool {
        use windows_sys::Win32::Security::Authorization::{SetNamedSecurityInfoW, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{GetSecurityDescriptorDacl, GetSecurityDescriptorOwner, ACL, DACL_SECURITY_INFORMATION, OWNER_SECURITY_INFORMATION, PROTECTED_DACL_SECURITY_INFORMATION};

        let Some(descriptor) = Descriptor::new(sddl) else { return false };
        let path = wide(path);
        // SAFETY: vlastník a DACL ukazují do popisovače, který žije do konce funkce
        unsafe {
            let (mut owner, mut owner_defaulted): (PSID, _) = (std::ptr::null_mut(), 0);
            let (mut present, mut dacl, mut dacl_defaulted): (_, *mut ACL, _) = (0, std::ptr::null_mut(), 0);
            GetSecurityDescriptorOwner(descriptor.0, &mut owner, &mut owner_defaulted) != 0
                && GetSecurityDescriptorDacl(descriptor.0, &mut present, &mut dacl, &mut dacl_defaulted) != 0
                && present != 0
                && SetNamedSecurityInfoW(
                    path.as_ptr(),
                    SE_FILE_OBJECT,
                    OWNER_SECURITY_INFORMATION | DACL_SECURITY_INFORMATION | PROTECTED_DACL_SECURITY_INFORMATION,
                    owner,
                    std::ptr::null_mut(),
                    dacl,
                    std::ptr::null(),
                ) == 0
        }
    }

    /// Má složka úroveň integrity High (běžný program do ní ani do jejího obsahu nezapíše, i kdyby mu to
    /// oprávnění dovolila)?
    pub fn high_integrity(path: &Path) -> bool {
        integrity_label(path).is_some_and(|label| label.contains("(ML;") && label.contains(";HI)"))
    }

    /// Vrátí souboru či složce běžnou úroveň integrity (Medium). Cesta může vést složkou uživatele, proto
    /// přes otevřený objekt a jen, když leží opravdu na té cestě – ne odkaz ani soubor s víc jmény.
    /// Do obsahu složky se nic nedědí.
    pub fn reset_integrity(path: &Path) -> bool {
        use std::os::windows::{fs::{MetadataExt, OpenOptionsExt}, io::AsRawHandle};
        use windows_sys::Win32::Security::{SetKernelObjectSecurity, LABEL_SECURITY_INFORMATION};
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT, FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE,
            FILE_SHARE_READ, FILE_SHARE_WRITE, READ_CONTROL, WRITE_OWNER,
        };
        let object = std::fs::OpenOptions::new()
            .access_mode(READ_CONTROL | WRITE_OWNER | FILE_READ_ATTRIBUTES)
            .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT)
            .open(path);
        let (Ok(object), Some(descriptor)) = (object, Descriptor::new("S:(ML;;NW;;;ME)")) else { return false };
        let Ok(meta) = object.metadata() else { return false };
        let there = crate::leftovers::final_path(&object).is_some_and(|real| super::same_path(Path::new(&real), path));
        // SAFETY: platný handle; výsledek do vynulované struktury, popisovač žije po dobu volání
        unsafe {
            let mut info: BY_HANDLE_FILE_INFORMATION = std::mem::zeroed();
            let single = GetFileInformationByHandle(object.as_raw_handle() as _, &mut info) != 0 && (meta.is_dir() || info.nNumberOfLinks == 1);
            there && single && meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT == 0
                && SetKernelObjectSecurity(object.as_raw_handle() as _, LABEL_SECURITY_INFORMATION, descriptor.0) != 0
        }
    }

    /// Štítek úrovně integrity souboru či složky jako SDDL.
    pub fn integrity_label(path: &Path) -> Option<String> {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{ConvertSecurityDescriptorToStringSecurityDescriptorW, GetNamedSecurityInfoW, SDDL_REVISION_1, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::LABEL_SECURITY_INFORMATION;
        let path = wide(path);
        let mut descriptor = std::ptr::null_mut();
        let mut text: *mut u16 = std::ptr::null_mut();
        // SAFETY: cesta žije po dobu volání; popisovač i text alokuje Windows a uvolní se právě jednou
        unsafe {
            if GetNamedSecurityInfoW(path.as_ptr(), SE_FILE_OBJECT, LABEL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut descriptor) != 0 {
                return None;
            }
            let mut len = 0u32;
            let ok = ConvertSecurityDescriptorToStringSecurityDescriptorW(descriptor, SDDL_REVISION_1, LABEL_SECURITY_INFORMATION, &mut text, &mut len) != 0;
            let label = ok.then(|| String::from_utf16_lossy(std::slice::from_raw_parts(text, len as usize)).trim_end_matches('\0').to_string());
            LocalFree(text.cast());
            LocalFree(descriptor);
            label
        }
    }

    /// Vytvoří složku rovnou s oprávněními `sddl` (žádná chvíle, kdy by patřila někomu jinému –
    /// třeba uživateli s nastavením „vlastník = tvůrce objektu“); existující (ne odkaz) jen
    /// znovu ochrání.
    pub fn create_dir(path: &Path, sddl: &str) -> bool {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
        use windows_sys::Win32::Storage::FileSystem::CreateDirectoryW;
        let Some(descriptor) = Descriptor::new(sddl) else { return false };
        let attributes = descriptor.attributes();
        // SAFETY: cesta i atributy žijí po dobu volání
        if unsafe { CreateDirectoryW(wide(path).as_ptr(), &attributes) } != 0 {
            return true;
        }
        // SAFETY: jen čtení poslední chyby
        let exists = unsafe { GetLastError() } == ERROR_ALREADY_EXISTS;
        exists && std::fs::symlink_metadata(path).is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink()) && protect(path, sddl)
    }

    /// Vytvoří nový soubor (nesmí existovat) rovnou s oprávněními `sddl`, otevřený jen pro nás.
    pub fn create_file(path: &Path, sddl: &str) -> std::io::Result<std::fs::File> {
        use std::os::windows::io::FromRawHandle;
        use windows_sys::Win32::Foundation::{GENERIC_WRITE, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{CreateFileW, CREATE_NEW, FILE_ATTRIBUTE_NORMAL};
        let descriptor = Descriptor::new(sddl).ok_or_else(std::io::Error::last_os_error)?;
        let attributes = descriptor.attributes();
        // SAFETY: cesta i atributy žijí po dobu volání; handle převezme File (zavře ho právě jednou)
        unsafe {
            let handle = CreateFileW(wide(path).as_ptr(), GENERIC_WRITE, 0, &attributes, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, std::ptr::null_mut());
            if handle == INVALID_HANDLE_VALUE {
                return Err(std::io::Error::last_os_error());
            }
            Ok(std::fs::File::from_raw_handle(handle as _))
        }
    }
}

// ── Důvěryhodná umístění (pomocník) ──────────────────────────────────────

#[cfg(windows)]
pub(crate) mod trusted {
    use super::*;
    use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY};
    use winreg::RegKey;

    fn hklm(path: &str) -> Option<RegKey> {
        RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(path, KEY_READ | KEY_WOW64_64KEY).ok()
    }

    /// Složka Windows z jádra (ne z proměnné SystemRoot).
    pub fn windows_dir() -> Option<PathBuf> {
        use windows_sys::Win32::System::SystemInformation::GetSystemWindowsDirectoryW;
        let mut buffer = [0u16; 260];
        // SAFETY: zápis do vlastního pole s předanou délkou
        let len = unsafe { GetSystemWindowsDirectoryW(buffer.as_mut_ptr(), buffer.len() as u32) } as usize;
        (len > 0 && len < buffer.len()).then(|| PathBuf::from(String::from_utf16_lossy(&buffer[..len])))
    }

    /// Hodnota z HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion (ProgramFilesDir…).
    pub fn current_version(name: &str) -> Option<PathBuf> {
        plain_absolute(&hklm(r"SOFTWARE\Microsoft\Windows\CurrentVersion")?.get_value::<String, _>(name).ok()?)
    }

    pub fn program_files() -> Option<PathBuf> {
        current_version("ProgramFilesDir")
    }

    /// Složka z HKLM ProfileList – ProgramData, Public („%SystemDrive%\…“ – jednotka podle
    /// složky Windows).
    pub fn profile_list(name: &str) -> Option<PathBuf> {
        let raw: String = hklm(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList")?.get_value(name).ok()?;
        let windows = windows_dir()?;
        let drive = windows.to_string_lossy().get(..2)?.to_string();
        let value = raw.replace("%SystemDrive%", &drive).replace("%SYSTEMDRIVE%", &drive);
        plain_absolute(&value)
    }

    /// Společná složka pomocníků v Program Files.
    pub fn helper_root() -> Option<PathBuf> {
        Some(program_files()?.join(format!("{} Helper", flavor())))
    }

    /// Složka pomocníka uživatele `sid` (každý uživatel má vlastní – vypnutí u jednoho
    /// nesmaže pomocníka druhého).
    pub fn helper_dir(sid: &str) -> Option<PathBuf> {
        valid_sid(sid).then_some(())?;
        Some(helper_root()?.join(sid))
    }

    /// winget.exe z balíčku App Installer ve WindowsApps (podle HKLM; nejnovější verze) –
    /// ne alias ve složce uživatele, do které může zapisovat kdokoli.
    pub fn winget() -> Option<PathBuf> {
        let apps = program_files()?.join("WindowsApps");
        let root = hklm(r"SOFTWARE\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\PackageRepository\Packages")?;
        let mut best: Option<(Vec<u64>, PathBuf)> = None;
        for name in root.enum_keys().flatten() {
            let Some(version) = installer_version(&name) else { continue };
            let Some(path) = root.open_subkey_with_flags(&name, KEY_READ).ok().and_then(|key| key.get_value::<String, _>("Path").ok()) else {
                continue;
            };
            let Some(exe) = plain_absolute(&path).map(|dir| dir.join("winget.exe")) else { continue };
            if inside(&exe, &apps) && exe.is_file() && best.as_ref().map_or(true, |(v, _)| version > *v) {
                best = Some((version, exe));
            }
        }
        best.map(|(_, exe)| exe)
    }

    /// Záznam aplikace v Přidat/odebrat programy pro celý počítač („X64“ / „X86“ / „Arm64“, klíč).
    pub fn uninstall_entry(arch: &str, key: &str) -> Option<RegKey> {
        if key.is_empty() || key.contains('\\') {
            return None;
        }
        let view = match arch.to_ascii_lowercase().as_str() {
            "x86" => KEY_WOW64_32KEY,
            "x64" | "arm64" => KEY_WOW64_64KEY,
            _ => return None,
        };
        RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey_with_flags(format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\{key}"), KEY_READ | view).ok()
    }

    /// Systémové složky Instalační služby Windows při instalaci pro celý počítač (končí „\“).
    pub fn standard_folders() -> Vec<(&'static str, String)> {
        let folder = |path: PathBuf| format!("{}\\", path.to_string_lossy().trim_end_matches('\\'));
        let mut out = Vec::new();
        if let Some(windows) = windows_dir() {
            let wow = windows.join("SysWOW64");
            out.push(("WindowsFolder", folder(windows.clone())));
            out.push(("System64Folder", folder(windows.join("System32"))));
            out.push(("SystemFolder", folder(if wow.is_dir() { wow } else { windows.join("System32") })));
            out.push(("FontsFolder", folder(windows.join("Fonts"))));
            if let Some(drive) = windows.to_string_lossy().get(..2) {
                out.push(("WindowsVolume", format!("{drive}\\")));
            }
        }
        for (name, path) in [
            ("ProgramFiles64Folder", current_version("ProgramW6432Dir").or_else(program_files)),
            ("ProgramFilesFolder", current_version("ProgramFilesDir (x86)").or_else(program_files)),
            ("CommonFiles64Folder", current_version("CommonW6432Dir").or_else(|| current_version("CommonFilesDir"))),
            ("CommonFilesFolder", current_version("CommonFilesDir (x86)").or_else(|| current_version("CommonFilesDir"))),
            ("CommonAppDataFolder", profile_list("ProgramData")),
        ] {
            if let Some(path) = path {
                out.push((name, folder(path)));
            }
        }
        out
    }

    /// Záznam produktu MSI v Přidat/odebrat programy (64bitový, jinak 32bitový pohled registru).
    pub fn product_entry(product: &str) -> Option<RegKey> {
        uninstall_entry("x64", product).or_else(|| uninstall_entry("x86", product))
    }

    /// Produkty MSI, které nainstaloval balíček `bundle` (WiX Burn): klíče
    /// HKLM\SOFTWARE\Classes\Installer\Dependencies\<poskytovatel>\Dependents\<bundle>, kód
    /// produktu je výchozí hodnota poskytovatele. None = součást balíčku, která není produkt MSI
    /// (její složku nejde zjistit).
    pub fn bundle_products(bundle: &str) -> Option<Vec<String>> {
        let root = hklm(r"SOFTWARE\Classes\Installer\Dependencies")?;
        let mut products = Vec::new();
        for provider in root.enum_keys() {
            let key = root.open_subkey_with_flags(provider.ok()?, KEY_READ).ok()?;
            if key.open_subkey_with_flags(format!(r"Dependents\{bundle}"), KEY_READ).is_err() {
                continue;
            }
            if !super::acl::admin_key(&key, true) {
                return None;
            }
            let product: String = key.get_value("").ok()?;
            // Balíček sám sebe
            if product.eq_ignore_ascii_case(bundle) {
                continue;
            }
            products.push(is_guid(&product).then_some(product)?);
        }
        Some(products)
    }

    /// Prostředí pomocníka a programů, které spouští (pod účtem Systém): `system_env` a profil účtu
    /// Systém; dočasná složka `temp` je chráněná složka pomocníka.
    pub fn child_env(temp: &Path) -> Option<Vec<(String, String)>> {
        let mut env = system_env(temp)?;
        // Profil účtu Systém, pod kterým pomocník běží (winget v něm má svá data)
        for name in ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "USERNAME", "USERDOMAIN", "COMPUTERNAME", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS", "OS"] {
            if let Ok(value) = std::env::var(name) {
                env.push((name.into(), value));
            }
        }
        Some(env)
    }

    /// Systémové proměnné z jádra a HKLM, ne z účtu uživatele; pevná PATH jen se složkami Windows
    /// (ne PATH počítače – mohou v ní být složky, do kterých smí zapisovat každý) a dočasná složka
    /// `temp`. Základ prostředí každého programu spuštěného s právy správce (i elevation.rs).
    pub fn system_env(temp: &Path) -> Option<Vec<(String, String)>> {
        let windows = windows_dir()?;
        let windows_text = windows.to_string_lossy().into_owned();
        let drive = windows_text.get(..2)?.to_string();
        let mut env: Vec<(String, String)> = vec![("SystemRoot".into(), windows_text.clone()), ("windir".into(), windows_text.clone()), ("SystemDrive".into(), drive)];
        for (var, value) in [
            ("ProgramFiles", "ProgramFilesDir"),
            ("ProgramFiles(x86)", "ProgramFilesDir (x86)"),
            ("ProgramW6432", "ProgramW6432Dir"),
            ("CommonProgramFiles", "CommonFilesDir"),
            ("CommonProgramFiles(x86)", "CommonFilesDir (x86)"),
            ("CommonProgramW6432", "CommonW6432Dir"),
        ] {
            if let Some(path) = current_version(value) {
                env.push((var.into(), path.to_string_lossy().into_owned()));
            }
        }
        if let Some(data) = profile_list("ProgramData") {
            let data = data.to_string_lossy().into_owned();
            env.push(("ProgramData".into(), data.clone()));
            env.push(("ALLUSERSPROFILE".into(), data));
        }
        if let Some(public) = profile_list("Public") {
            env.push(("PUBLIC".into(), public.to_string_lossy().into_owned()));
        }
        let path = ["System32", "", r"System32\Wbem", r"System32\WindowsPowerShell\v1.0"]
            .iter()
            .map(|dir| windows.join(dir).to_string_lossy().trim_end_matches('\\').to_string())
            .collect::<Vec<_>>()
            .join(";");
        env.push(("Path".into(), path));
        env.push(("PATHEXT".into(), ".COM;.EXE;.BAT;.CMD;.VBS;.VBE;.JS;.JSE;.WSF;.WSH;.MSC".into()));
        env.push(("ComSpec".into(), windows.join(r"System32\cmd.exe").to_string_lossy().into_owned()));
        let temp = temp.to_string_lossy().into_owned();
        env.push(("TEMP".into(), temp.clone()));
        env.push(("TMP".into(), temp));
        Some(env)
    }
}

// ── Produkty MSI (Windows) ───────────────────────────────────────────────

#[cfg(windows)]
mod msi {
    use std::collections::{HashMap, HashSet};
    use windows_sys::Win32::System::ApplicationInstallationAndServicing::{
        MsiCloseHandle, MsiDatabaseOpenViewW, MsiEnumPatchesExW, MsiGetComponentPathExW, MsiGetProductInfoExW, MsiOpenDatabaseW, MsiRecordGetStringW, MsiViewExecute, MsiViewFetch,
        INSTALLSTATE_ADVERTISED, INSTALLSTATE_MOREDATA, INSTALLSTATE_NOTUSED, INSTALLSTATE_SOURCE, INSTALLSTATE_SOURCEABSENT, INSTALLSTATE_UNKNOWN, MSIDBOPEN_READONLY, MSIHANDLE, MSIINSTALLCONTEXT, MSIINSTALLCONTEXT_MACHINE,
        MSIPATCHSTATE_APPLIED,
    };

    const ERROR_NO_MORE_ITEMS: u32 = 259;
    const ERROR_UNKNOWN_PRODUCT: u32 = 1605;
    const UNREADABLE: &str = "Součásti aplikace (Instalační služba Windows) se nepodařilo přečíst";

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// Řetězec z funkce MSI, která nejdřív řekne délku (ERROR_MORE_DATA) a pak ho vrátí.
    ///
    /// # Safety
    /// `get` zapíše nejvýš tolik znaků, kolik dostane v délce.
    unsafe fn text(mut get: impl FnMut(*mut u16, *mut u32) -> u32) -> Option<String> {
        let mut len: u32 = 0;
        let mut empty = [0u16; 1];
        get(empty.as_mut_ptr(), &mut len);
        let mut buffer = vec![0u16; len as usize + 1];
        let mut size = buffer.len() as u32;
        (get(buffer.as_mut_ptr(), &mut size) == 0).then(|| String::from_utf16_lossy(&buffer[..(size as usize).min(buffer.len())]))
    }

    /// Řádky dotazu (sloupce jako text); None = dotaz selhal.
    ///
    /// # Safety
    /// `db` je otevřená databáze MSI.
    unsafe fn rows(db: MSIHANDLE, query: &str, columns: u32) -> Option<Vec<Vec<String>>> {
        let query = wide(query);
        let mut view: MSIHANDLE = 0;
        if MsiDatabaseOpenViewW(db, query.as_ptr(), &mut view) != 0 {
            return None;
        }
        let mut out = Vec::new();
        let mut ok = MsiViewExecute(view, 0) == 0;
        while ok {
            let mut record: MSIHANDLE = 0;
            match MsiViewFetch(view, &mut record) {
                0 => {}
                ERROR_NO_MORE_ITEMS => break,
                _ => {
                    ok = false;
                    break;
                }
            }
            let row: Option<Vec<String>> = (1..=columns).map(|column| text(|buffer, len| MsiRecordGetStringW(record, column, buffer, len))).collect();
            MsiCloseHandle(record);
            match row {
                Some(row) => out.push(row),
                None => ok = false,
            }
        }
        MsiCloseHandle(view);
        ok.then_some(out)
    }

    /// Klíč registru („02:\SOFTWARE\…“) místo cesty k souboru.
    fn registry_path(path: &str) -> bool {
        path.as_bytes().get(..3).is_some_and(|b| b[0].is_ascii_digit() && b[1].is_ascii_digit() && b[2] == b':')
    }

    /// Registrovaná cesta součásti (soubor, složka „…\“, klíč registru) – i když soubor chybí
    /// (jinak by stačilo soubor přejmenovat a složka by se neprověřila). None = součást na tomto
    /// počítači není. Err = stav nejde zjistit.
    ///
    /// # Safety
    /// `product` končí nulou.
    unsafe fn component_path(product: &[u16], component: &str) -> Result<Option<String>, &'static str> {
        let component = wide(component);
        let mut buffer = vec![0u16; 1024];
        for _ in 0..3 {
            let mut size = buffer.len() as u32;
            let state = MsiGetComponentPathExW(product.as_ptr(), component.as_ptr(), std::ptr::null(), MSIINSTALLCONTEXT_MACHINE, buffer.as_mut_ptr(), &mut size);
            if state == INSTALLSTATE_MOREDATA {
                buffer = vec![0u16; size as usize + 1];
                continue;
            }
            let path = String::from_utf16_lossy(&buffer[..(size as usize).min(buffer.len())]);
            return match state {
                INSTALLSTATE_UNKNOWN => Ok(None),
                // Součást spouštěná ze zdroje instalace – mimo složku aplikace
                INSTALLSTATE_SOURCE | INSTALLSTATE_SOURCEABSENT => Err("Část aplikace se spouští ze zdroje instalace"),
                _ if !path.is_empty() => Ok(Some(path)),
                // Nepoužitá nebo jen ohlášená součást bez cesty – na disku nic nemá
                INSTALLSTATE_NOTUSED | INSTALLSTATE_ADVERTISED => Ok(None),
                _ => Err(UNREADABLE),
            };
        }
        Err(UNREADABLE)
    }

    /// Místa součástí produktu `product` nainstalovaného pro celý počítač – podle tabulky
    /// Component jeho balíčku uloženého ve Windows: soubory a složky (končí „\“); u součástí, jejichž
    /// klíčem je hodnota v registru, a součástí bez id složka jejich souborů podle ostatních
    /// součástí. Err = důvod (produkt jen pro uživatele, opravy MSP, nečitelný balíček, složka
    /// souborů nejde zjistit).
    pub fn component_paths(product: &str, location: Option<&str>, standard: &[(&'static str, String)]) -> Result<Vec<String>, &'static str> {
        let product_w = wide(product);
        let property = wide("LocalPackage");
        // SAFETY: řetězce končí nulou a žijí po dobu volání; popisovače MSI se vždy zavřou;
        // vyrovnávací paměti mají délku, kterou si funkce řekly
        unsafe {
            let info = |buffer: *mut u16, len: *mut u32| MsiGetProductInfoExW(product_w.as_ptr(), std::ptr::null(), MSIINSTALLCONTEXT_MACHINE, property.as_ptr(), buffer, len);
            // Produkt nainstalovaný jen pro uživatele (i když má záznam v HKLM)
            let (mut len, mut empty) = (0u32, [0u16; 1]);
            if info(empty.as_mut_ptr(), &mut len) == ERROR_UNKNOWN_PRODUCT {
                return Err("Aplikace je v Instalační službě Windows evidovaná jen pro uživatele");
            }
            // Opravy (MSP) přidávají součásti, které v uloženém balíčku nejsou
            let (mut patch, mut target, mut context) = ([0u16; 39], [0u16; 39], 0 as MSIINSTALLCONTEXT);
            let patches = MsiEnumPatchesExW(
                product_w.as_ptr(),
                std::ptr::null(),
                MSIINSTALLCONTEXT_MACHINE as u32,
                MSIPATCHSTATE_APPLIED as u32,
                0,
                patch.as_mut_ptr(),
                target.as_mut_ptr(),
                &mut context,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            );
            match patches {
                0 => return Err("Aplikace má nainstalované opravy Instalační služby Windows (MSP)"),
                ERROR_NO_MORE_ITEMS => {}
                _ => return Err(UNREADABLE),
            }
            let package = wide(&text(info).ok_or(UNREADABLE)?);
            let mut db: MSIHANDLE = 0;
            if MsiOpenDatabaseW(package.as_ptr(), MSIDBOPEN_READONLY, &mut db) != 0 {
                return Err(UNREADABLE);
            }
            let result = (|| {
                let components = rows(db, "SELECT `Component`, `ComponentId`, `Directory_` FROM `Component`", 3).ok_or(UNREADABLE)?;
                // Součásti se soubory (balíček bez tabulky File žádné soubory nemá)
                let mut with_files: HashMap<String, Vec<String>> = HashMap::new();
                match rows(db, "SELECT `Component_`, `FileName` FROM `File`", 2) {
                    Some(files) => {
                        for row in files {
                            // „krátký|dlouhý“ název
                            let name = row[1].rsplit('|').next().unwrap_or_default().to_string();
                            with_files.entry(row[0].clone()).or_default().push(name);
                        }
                    }
                    None if rows(db, "SELECT `Name` FROM `_Tables` WHERE `Name` = 'File'", 1).ok_or(UNREADABLE)?.is_empty() => {}
                    None => return Err(UNREADABLE),
                }
                let mut layout = super::MsiLayout {
                    standard: standard.iter().map(|(name, path)| (name.to_string(), path.clone())).collect(),
                    location: location.map(|location| format!("{}\\", location.trim().trim_end_matches('\\'))),
                    ..Default::default()
                };
                for row in rows(db, "SELECT `Directory`, `Directory_Parent`, `DefaultDir` FROM `Directory`", 3).ok_or(UNREADABLE)? {
                    layout.dirs.insert(row[0].clone(), (row[1].clone(), super::msi_dir_name(&row[2])));
                }
                // Vlastní akce, které nastavují složku či vlastnost (typ 35 a 51)
                match rows(db, "SELECT `Type`, `Source` FROM `CustomAction`", 2) {
                    Some(actions) => {
                        for row in actions {
                            if row[0].parse::<u32>().is_ok_and(|kind| matches!(kind & 0x3F, 35 | 51)) {
                                layout.redirected.insert(row[1].clone());
                            }
                        }
                    }
                    None if rows(db, "SELECT `Name` FROM `_Tables` WHERE `Name` = 'CustomAction'", 1).ok_or(UNREADABLE)?.is_empty() => {}
                    None => return Err(UNREADABLE),
                }
                let (mut paths, mut needed) = (Vec::new(), Vec::new());
                for row in &components {
                    let (name, id, directory) = (&row[0], &row[1], &row[2]);
                    let registered = super::is_guid(id);
                    let path = if registered { component_path(&product_w, id)? } else { None };
                    if registered && path.is_none() {
                        continue;
                    }
                    match path.filter(|path| !registry_path(path)) {
                        Some(path) => {
                            let folder = if path.ends_with('\\') { path.clone() } else { path.rsplit_once('\\').map(|(dir, _)| format!("{dir}\\")).ok_or(UNREADABLE)? };
                            layout.anchors.entry(directory.clone()).or_insert(folder);
                            paths.push(path);
                        }
                        // Klíčem je hodnota v registru, nebo součást bez id: soubory leží ve složce Directory_
                        None => needed.extend(with_files.get(name).map(|files| (directory.clone(), files))),
                    }
                }
                // Odvozená složka platí, jen když v ní soubory součásti opravdu jsou – složku mohl
                // přesměrovat i kód instalátoru, který v tabulkách vidět není
                let mut folders = HashSet::new();
                for (directory, files) in needed {
                    let folder = layout.resolve(&directory).ok_or("Složku části aplikace se nepodařilo zjistit")?;
                    if !files.iter().any(|file| std::path::Path::new(&folder).join(file).is_file()) {
                        return Err("Složku části aplikace se nepodařilo zjistit");
                    }
                    if folders.insert(folder.to_lowercase()) {
                        paths.push(folder);
                    }
                }
                Ok(paths)
            })();
            MsiCloseHandle(db);
            result
        }
    }
}

// ── Roura (Windows) ──────────────────────────────────────────────────────

#[cfg(windows)]
pub(crate) mod pipe {
    use std::fs::File;
    use std::os::windows::io::{AsRawHandle, FromRawHandle};

    /// Přístup klienta: čtení a zápis dat – ne FILE_APPEND_DATA, která u roury znamená „vytvořit
    /// další instanci“ (jinak by si uživatel mohl vedle pravého pomocníka otevřít vlastní).
    pub const CLIENT_ACCESS: u32 = 0x0012_008B;

    fn wide(text: &str) -> Vec<u16> {
        text.encode_utf16().chain(Some(0)).collect()
    }

    /// Nová instance roury s popisovačem zabezpečení `sddl`; `first` = jen když roura ještě
    /// neexistuje (jinak ji už vytvořil někdo jiný).
    pub fn create(name: &str, sddl: &str, first: bool) -> Result<File, String> {
        use windows_sys::Win32::Foundation::{GetLastError, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
        use windows_sys::Win32::System::Pipes::{CreateNamedPipeW, PIPE_READMODE_BYTE, PIPE_REJECT_REMOTE_CLIENTS, PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES, PIPE_WAIT};

        let descriptor = super::acl::Descriptor::new(sddl).ok_or("Zabezpečení roury se nepodařilo připravit")?;
        let attributes = descriptor.attributes();
        let mode = PIPE_ACCESS_DUPLEX | if first { FILE_FLAG_FIRST_PIPE_INSTANCE } else { 0 };
        // SAFETY: jméno i atributy žijí po dobu volání; vrácený handle převezme File (zavře ho
        // právě jednou)
        unsafe {
            let handle = CreateNamedPipeW(
                wide(name).as_ptr(),
                mode,
                PIPE_TYPE_BYTE | PIPE_READMODE_BYTE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS,
                PIPE_UNLIMITED_INSTANCES,
                64 * 1024,
                64 * 1024,
                0,
                &attributes,
            );
            if handle == INVALID_HANDLE_VALUE {
                return Err(format!("Rouru se nepodařilo vytvořit (chyba {})", GetLastError()));
            }
            Ok(File::from_raw_handle(handle as _))
        }
    }

    /// Počká na klienta (blokuje).
    pub fn accept(pipe: &File) -> bool {
        use windows_sys::Win32::Foundation::{GetLastError, ERROR_PIPE_CONNECTED};
        use windows_sys::Win32::System::Pipes::ConnectNamedPipe;
        // SAFETY: platný handle roury, synchronní volání bez OVERLAPPED
        unsafe { ConnectNamedPipe(pipe.as_raw_handle() as _, std::ptr::null_mut()) != 0 || GetLastError() == ERROR_PIPE_CONNECTED }
    }

    /// Klient: otevře rouru jen pro čtení a zápis dat a jen pro identifikaci (pomocník se za
    /// HubGet nevydává).
    pub fn open(name: &str) -> std::io::Result<File> {
        use std::os::windows::fs::OpenOptionsExt;
        // SECURITY_SQOS_PRESENT doplní std; SecurityIdentification << 16
        const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;
        std::fs::OpenOptions::new().access_mode(CLIENT_ACCESS).security_qos_flags(SECURITY_IDENTIFICATION).open(name)
    }

    /// Počká, až bude volná instance roury.
    pub fn wait(name: &str, ms: u32) {
        use windows_sys::Win32::System::Pipes::WaitNamedPipeW;
        // SAFETY: řetězec žije po dobu volání
        unsafe { WaitNamedPipeW(wide(name).as_ptr(), ms) };
    }

    /// Kolik bajtů čeká ke čtení; None = roura je přerušená.
    pub fn available(pipe: &File) -> Option<usize> {
        use windows_sys::Win32::System::Pipes::PeekNamedPipe;
        let mut available = 0u32;
        // SAFETY: platný handle roury, žádná vyrovnávací paměť (jen počet bajtů)
        let ok = unsafe { PeekNamedPipe(pipe.as_raw_handle() as _, std::ptr::null_mut(), 0, std::ptr::null_mut(), &mut available, std::ptr::null_mut()) } != 0;
        ok.then_some(available as usize)
    }

    /// Jeden řádek (bez „\n“), nejvýš `max` bajtů a nejdéle `timeout`; None = ticho, přerušená
    /// roura nebo příliš dlouhý řádek.
    pub fn read_line(pipe: &File, max: usize, timeout: std::time::Duration) -> Option<Vec<u8>> {
        use std::io::Read;
        let deadline = std::time::Instant::now() + timeout;
        let mut line = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let available = available(pipe)?;
            if available > 0 {
                let len = available.min(chunk.len());
                let n = (&*pipe).read(&mut chunk[..len]).ok()?;
                if n == 0 {
                    return None;
                }
                line.extend_from_slice(&chunk[..n]);
                if let Some(pos) = line.iter().position(|b| *b == b'\n') {
                    line.truncate(pos);
                    return Some(line);
                }
                if line.len() > max {
                    return None;
                }
                continue;
            }
            if std::time::Instant::now() > deadline {
                return None;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
    }

    /// Počká, až klient přečte vše odeslané (před zavřením roury).
    pub fn flush(pipe: &File) {
        use windows_sys::Win32::Storage::FileSystem::FlushFileBuffers;
        // SAFETY: platný handle roury
        unsafe { FlushFileBuffers(pipe.as_raw_handle() as _) };
    }

    /// Proces klienta připojeného k naší instanci roury.
    pub fn client_pid(pipe: &File) -> Option<u32> {
        use windows_sys::Win32::System::Pipes::GetNamedPipeClientProcessId;
        let mut pid = 0u32;
        // SAFETY: platný handle roury, výsledek do vlastní proměnné
        (unsafe { GetNamedPipeClientProcessId(pipe.as_raw_handle() as _, &mut pid) } != 0).then_some(pid)
    }

    /// Proces, který vytvořil instanci roury, ke které jsme připojení.
    pub fn server_pid(pipe: &File) -> Option<u32> {
        use windows_sys::Win32::System::Pipes::GetNamedPipeServerProcessId;
        let mut pid = 0u32;
        // SAFETY: platný handle roury, výsledek do vlastní proměnné
        (unsafe { GetNamedPipeServerProcessId(pipe.as_raw_handle() as _, &mut pid) } != 0).then_some(pid)
    }

    /// Vlastní rouru účet Systém? Vytvořil ji pomocník z úlohy – běžný program uživatele
    /// takového vlastníka nastavit nemůže a další instanci pravé roury vytvořit nesmí.
    pub fn owned_by_system(pipe: &File) -> bool {
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT};
        use windows_sys::Win32::Security::{OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID};
        // SAFETY: GetSecurityInfo vrátí ukazatel na vlastníka uvnitř popisovače, který se uvolní přes LocalFree
        unsafe {
            let mut owner: PSID = std::ptr::null_mut();
            let mut descriptor: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            let error = GetSecurityInfo(
                pipe.as_raw_handle() as _,
                SE_KERNEL_OBJECT,
                OWNER_SECURITY_INFORMATION,
                &mut owner,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &mut descriptor,
            );
            if error != 0 {
                return false;
            }
            let system = super::acl::sid_text(owner).as_deref() == Some(super::SYSTEM_SID);
            LocalFree(descriptor);
            system
        }
    }
}

// ── Pomocník (pod účtem Systém, spouští ho úloha) ────────────────────────

/// Co pomocník potřebuje: winget (zjistí se při první žádosti – roura je pak k dispozici hned)
/// a prostředí pro programy (v testech None = zděděné prostředí a bez kontroly umístění aplikace).
#[cfg(windows)]
struct Helper {
    winget: std::sync::OnceLock<Option<PathBuf>>,
    env: Option<Environment>,
}

#[cfg(windows)]
impl Helper {
    /// winget z WindowsApps, který pod účtem Systém opravdu běží (`winget --version`).
    fn winget(&self) -> Option<&Path> {
        self.winget
            .get_or_init(|| {
                trusted::winget().filter(|exe| {
                    let mut probe = command(exe, self.env.as_ref());
                    probe.arg("--version");
                    crate::process::run(probe, Duration::from_secs(60)).is_ok_and(|output| output.code == 0)
                })
            })
            .as_deref()
    }
}

#[cfg(windows)]
#[derive(Clone)]
struct Environment {
    vars: Vec<(String, String)>,
    /// Pracovní složka (System32).
    dir: PathBuf,
}

/// Příkaz pro program spuštěný pomocníkem (s prostředím ze systému).
#[cfg(windows)]
fn command(program: &Path, env: Option<&Environment>) -> std::process::Command {
    let mut command = crate::process::hidden_command(&program.to_string_lossy());
    if let Some(env) = env {
        command.env_clear().envs(env.vars.iter().map(|(key, value)| (key, value))).current_dir(&env.dir);
    }
    command
}

/// Smí pomocník aplikaci aktualizovat? Jen nainstalovanou pro všechny uživatele, jejíž složka
/// je známá a vše, co instalátor pod účtem Systém může spustit, leží tam, kam běžný program
/// nezapíše – podle `winget list --details` (pod účtem Systém), záznamu v Přidat/odebrat programy
/// a u Windows Installeru podle míst všech součástí produktu. Err = důvod (HubGet pak aktualizuje
/// s dialogem UAC).
#[cfg(windows)]
fn installed_safely(winget: &Path, id: &str, env: Option<&Environment>) -> Result<(), String> {
    let mut list = command(winget, env);
    list.args(["list", "--id", id, "--exact", "--source", "winget", "--details", "--accept-source-agreements", "--disable-interactivity"]);
    let output = crate::process::run(list, Duration::from_secs(120))?;
    let listing = parse_listing(&output.stdout, id);
    // Každý nainstalovaný záznam musí mít identifikátor, který HubGet zná
    if output.code != 0 || listing.entries == 0 || listing.ids.len() != listing.entries {
        return Err("Aplikaci se pro všechny uživatele nepodařilo najít".into());
    }
    let unsafe_place = |path: &str| format!("Aplikace leží ve složce, do které mohou zapisovat i jiné programy ({path})");
    // Proměnné v cestách jen z prostředí pomocníka (ze systému)
    let vars: &[(String, String)] = env.map_or(&[], |env| &env.vars);
    let absolute = |value: &str| expand_vars(value, vars).and_then(|value| plain_absolute(&value)).ok_or_else(|| unsafe_place(value));
    let windows = trusted::windows_dir().ok_or("Složka Windows nenalezena")?;

    // Složky instalace a soubory či složky, které záznamy aplikace uvádějí: odinstalátor (program
    // i soubory z parametrů – skript, knihovna, balíček), ikona (obvykle hlavní program)
    let winget_dirs = listing.paths.clone();
    let (mut dirs, mut targets, mut products): (Vec<PathBuf>, Vec<(PathBuf, bool)>, Vec<String>) = (listing.paths, Vec::new(), Vec::new());
    let in_windows = |dir: &Path| inside(dir, &windows) || same_path(dir, &windows);
    for local in &listing.ids {
        let Some((arch, key)) = local.strip_prefix(r"ARP\Machine\").and_then(|rest| rest.split_once('\\')) else {
            return Err("Aplikace je nainstalovaná jen pro uživatele".into());
        };
        let entry = trusted::uninstall_entry(arch, key).ok_or("Záznam aplikace v Přidat/odebrat programy chybí")?;
        if !acl::admin_key(&entry, false) {
            return Err("Záznam aplikace v Přidat/odebrat programy mohou měnit i jiné programy".into());
        }
        let (known_dirs, known_targets, known_products) = (dirs.len(), targets.len(), products.len());
        let value = |name: &str| entry.get_value::<String, _>(name).unwrap_or_default();
        let location = value("InstallLocation");
        let location = location.trim().trim_matches('"');
        if !location.is_empty() {
            dirs.push(absolute(location)?);
        }
        for name in ["UninstallString", "QuietUninstallString"] {
            let command = value(name);
            for file in command_files(&command, vars).ok_or_else(|| unsafe_place(command.trim()))? {
                targets.push((absolute(&file)?, false));
            }
        }
        // Ikona jen jménem souboru – ze složky Windows
        if let Some(icon) = icon_file(&value("DisplayIcon")).filter(|icon| icon.contains('\\') || icon.contains('%')) {
            targets.push((absolute(&icon)?, false));
        }
        // Windows Installer: produkt sám, nebo produkty, které nainstaloval balíček (WiX Burn)
        if is_guid(key) && entry.get_value::<u32, _>("WindowsInstaller").is_ok_and(|v| v == 1) {
            products.push(key.to_string());
        }
        if !value("BundleUpgradeCode").is_empty() || !value("BundleProviderKey").is_empty() {
            products.extend(trusted::bundle_products(key).ok_or("Balíček aplikace obsahuje části, jejichž složku nejde ověřit")?);
        }
        // Složka aplikace musí být známá u každého záznamu: místa součástí produktů MSI (každý nějaké
        // ukáže níž), nebo složka mimo Windows a mimo mezipaměti instalátorů (tam leží jen
        // instalátor, ne aplikace)
        let own_dir = |dir: &Path| !in_windows(dir) && !installer_cache(dir);
        let shown = dirs[known_dirs..].iter().any(|dir| own_dir(dir))
            || targets[known_targets..].iter().any(|(target, _)| target.parent().is_some_and(own_dir))
            || (listing.entries == 1 && winget_dirs.iter().any(|dir| own_dir(dir)));
        if products.len() == known_products && !shown {
            return Err("Složku aplikace se nepodařilo ověřit".into());
        }
    }
    products.sort_by_key(|product| product.to_ascii_uppercase());
    products.dedup_by(|a, b| a.eq_ignore_ascii_case(b));
    let standard = trusted::standard_folders();
    for product in &products {
        let entry = trusted::product_entry(product);
        if entry.as_ref().is_some_and(|entry| !acl::admin_key(entry, false)) {
            return Err("Záznam aplikace v Přidat/odebrat programy mohou měnit i jiné programy".into());
        }
        let location: String = entry.and_then(|entry| entry.get_value("InstallLocation").ok()).unwrap_or_default();
        let location = location.trim().trim_matches('"');
        let location = (!location.is_empty()).then(|| absolute(location)).transpose()?;
        dirs.extend(location.clone());
        // Každý produkt musí ukázat, kde leží (bez míst součástí by nebylo co prověřit)
        let paths = msi::component_paths(product, location.as_deref().and_then(Path::to_str), &standard)?;
        if paths.is_empty() {
            return Err("Složku aplikace se nepodařilo ověřit".into());
        }
        for path in paths {
            targets.push((plain_absolute(&path).ok_or_else(|| unsafe_place(&path))?, path.ends_with('\\')));
        }
    }

    // Soubor smí měnit jen správci a systém a prověří se celá jeho složka; chybějící soubor či
    // složka = prověřit složku, ve které by byly (tu pak musí jít ověřit – do chráněné nikdo
    // nic nepodstrčí)
    for (target, folder) in targets {
        match std::fs::symlink_metadata(&target) {
            Ok(meta) if meta.is_dir() => dirs.push(target),
            Ok(_) if folder || !acl::admin_file(&target) => return Err(unsafe_place(&target.to_string_lossy())),
            Ok(_) => dirs.extend(target.parent().map(Path::to_path_buf)),
            // Chybějící složka – nejde prověřit (nadřazená může být velká, třeba Program Files)
            Err(e) if e.kind() == std::io::ErrorKind::NotFound && !folder => {
                dirs.push(target.parent().map(Path::to_path_buf).ok_or_else(|| unsafe_place(&target.to_string_lossy()))?)
            }
            Err(_) => return Err(unsafe_place(&target.to_string_lossy())),
        }
    }
    // Ve složce Windows jen složka a soubory přímo v ní (podsložky Windows někdy smí měnit
    // každý, třeba Tasks), jinde celá složka
    let (mut shallow, mut deep): (Vec<PathBuf>, Vec<PathBuf>) = dirs.into_iter().partition(|dir| in_windows(dir));

    shallow.sort_by_key(|dir| dir.to_string_lossy().to_lowercase());
    shallow.dedup_by(|a, b| same_path(a, b));
    for dir in &shallow {
        if !acl::trusted_folder(dir) {
            return Err(unsafe_place(&dir.to_string_lossy()));
        }
    }
    // Každou složku jednou (složka uvnitř už prověřené se prověřila s ní)
    deep.sort_by_key(|dir| dir.as_os_str().len());
    let mut checked: Vec<PathBuf> = Vec::new();
    for dir in deep {
        if checked.iter().any(|done| same_path(done, &dir) || inside(&dir, done)) {
            continue;
        }
        if !acl::trusted_location(&dir) {
            return Err(unsafe_place(&dir.to_string_lossy()));
        }
        checked.push(dir);
    }
    Ok(())
}

#[cfg(windows)]
pub(crate) fn send(writer: &std::sync::Mutex<std::fs::File>, message: &Message) -> bool {
    use std::io::Write;
    let Ok(mut line) = serde_json::to_vec(message) else { return false };
    line.push(b'\n');
    writer.lock().unwrap_or_else(|e| e.into_inner()).write_all(&line).is_ok()
}

/// Obslouží jednoho klienta: pozdrav, žádost, kontrola, spuštění, průběžný výstup, výsledek.
#[cfg(windows)]
fn serve(pipe: std::fs::File, helper: &Helper) {
    use std::sync::{Arc, Mutex};

    let writer = Arc::new(Mutex::new(pipe));
    if !send(&writer, &Message::Hello { v: PROTOCOL }) {
        return;
    }
    // Žádost do deseti sekund (klient, který jen drží spojení, pomocníka neudrží naživu)
    let line = pipe::read_line(&writer.lock().unwrap_or_else(|e| e.into_inner()), MAX_REQUEST, REQUEST_TIMEOUT);
    let Some(line) = line else { return };
    let finish = |writer: &Mutex<std::fs::File>| pipe::flush(&writer.lock().unwrap_or_else(|e| e.into_inner()));
    let fail = |writer: &Mutex<std::fs::File>, error: String| {
        send(writer, &Message::Line { text: error.clone() });
        send(writer, &Message::Failed { error });
        finish(writer);
    };
    let request = serde_json::from_slice::<Request>(line.trim_ascii_end()).ok().filter(|r| r.v == PROTOCOL && task_safe(&r.args));
    let Some(request) = request else {
        send(&writer, &Message::Denied);
        return finish(&writer);
    };
    let Some(winget) = helper.winget() else {
        return fail(&writer, "winget se pod účtem Systém nepodařilo spustit".into());
    };
    // Kontrolu vynechá jen test (bez prostředí ze systému)
    if cfg!(not(test)) || helper.env.is_some() {
        if let Err(reason) = installed_safely(winget, package_id(&request.args).unwrap_or_default(), helper.env.as_ref()) {
            return fail(&writer, reason);
        }
    }
    // HubGet mezitím odešel (zrušení) – nic nespouštět
    if !send(&writer, &Message::Ping) {
        return;
    }

    let mut upgrade = command(winget, helper.env.as_ref());
    upgrade.args(&request.args);
    // Odpojený HubGet (zrušení, konec) = ukončit i spuštěný program
    stream(&writer, upgrade, false);
}

/// Návratový kód, když se program vůbec nespustil (zrušeno předtím; stejný jako odmítnuté UAC).
#[cfg(windows)]
pub(crate) const NOT_STARTED: i32 = 1223;

/// Spustí program a klientovi posílá jeho průběh a výsledek (aspoň jednou za sekundu zprávu).
/// Klient po žádosti už nic neposílá – cokoli dalšího je zrušení a program se ukončí. Odpojeného
/// klienta pozná kontrola roury; s `detached` program doběhne i bez něj (HubGet skončil uprostřed
/// instalace), jinak se ukončí. Vrací návratový kód programu.
#[cfg(windows)]
pub(crate) fn stream(writer: &std::sync::Arc<std::sync::Mutex<std::fs::File>>, program: std::process::Command, detached: bool) -> i32 {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Arc;

    let pending = |writer: &std::sync::Mutex<std::fs::File>| pipe::available(&writer.lock().unwrap_or_else(|e| e.into_inner()));
    let finish = |message: &Message| {
        send(writer, message);
        pipe::flush(&writer.lock().unwrap_or_else(|e| e.into_inner()));
    };
    // Zrušeno ještě před spuštěním, nebo HubGet mezitím odešel – nic nespouštět
    if pending(writer) != Some(0) {
        finish(&Message::Exit { code: 0, cancelled: true });
        // Kód pomocníka, když si zprávu nikdo nepřečte – nic neproběhlo, tak to nesmí vypadat jako úspěch
        return NOT_STARTED;
    }
    let token = CancelToken::default();
    let done = Arc::new(AtomicBool::new(false));
    let watcher = {
        let (writer, token, done) = (Arc::clone(writer), token.clone(), Arc::clone(&done));
        std::thread::spawn(move || {
            let mut ticks = 0u32;
            while !done.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(200));
                ticks += 1;
                let connected = match pending(&writer) {
                    Some(bytes) => {
                        if bytes > 0 {
                            token.cancel();
                        }
                        done.load(Ordering::SeqCst) || ticks % 5 != 0 || send(&writer, &Message::Ping)
                    }
                    None => false,
                };
                if !connected {
                    if !detached {
                        token.cancel();
                    }
                    break;
                }
            }
        })
    };
    let result = crate::process::run_streaming(program, &token, |output| {
        let sent = match output {
            Output::Started => send(writer, &Message::Started),
            Output::Line(text) => send(writer, &Message::Line { text: text.into() }),
        };
        if !sent && !detached {
            token.cancel();
        }
    });
    done.store(true, Ordering::SeqCst);
    let _ = watcher.join();
    let (code, message) = match result {
        Ok(exit) => (exit.code, Message::Exit { code: exit.code, cancelled: exit.cancelled }),
        Err(error) => (1, Message::Failed { error }),
    };
    finish(&message);
    code
}

/// Počet obsluhovaných klientů a čas poslední práce (pomocník bez práce skončí).
#[cfg(windows)]
static ACTIVE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
#[cfg(windows)]
static LAST_WORK: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

#[cfg(windows)]
fn touch() {
    *LAST_WORK.lock().unwrap_or_else(|e| e.into_inner()) = Some(std::time::Instant::now());
}

/// Stejná cesta? (bez rozlišení velikosti písmen)
#[cfg(windows)]
pub(crate) fn same_path(a: &Path, b: &Path) -> bool {
    a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
}

/// Existuje HubGet uživatele? Cestu projde bez odkazů (pod účtem Systém nesledovat odkazy, které
/// mohl uživatel vytvořit – mohly by vést třeba na síť); odkaz po cestě, neobvyklá cesta nebo
/// chyba přístupu = ber jako existující (pomocník se kvůli nim neodstraní).
#[cfg(windows)]
fn app_present(path: &Path) -> bool {
    if !local_path(path) {
        return true;
    }
    let mut chain: Vec<&Path> = path.ancestors().collect();
    chain.reverse();
    for step in chain {
        match std::fs::symlink_metadata(step) {
            Ok(meta) if meta.file_type().is_symlink() => return true,
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return false,
            Err(_) => return true,
        }
    }
    true
}

/// Vstupní bod pomocníka (`hubget-helper.exe --unibox-admin-helper <SID> "<HubGet>"`, spouští ho
/// úloha pod účtem Systém): roura pro uživatele `sid`, `app` = jeho HubGet (po odinstalaci
/// pomocník odstraní úlohu i sebe).
pub fn helper_main(sid: &str, app: &str) -> i32 {
    #[cfg(windows)]
    {
        use std::sync::atomic::Ordering;
        use std::sync::Arc;
        use windows_sys::Win32::System::LibraryLoader::{SetDefaultDllDirectories, LOAD_LIBRARY_SEARCH_SYSTEM32};
        // Knihovny jen ze System32
        // SAFETY: jen nastavení hledání knihoven pro tento proces
        unsafe { SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32) };

        // Jen pod účtem Systém (úloha z Plánovače úloh), jen ze své složky a jen když ji (i společnou
        // složku pomocníků) smí měnit jen správci a systém
        if !valid_sid(sid) || crate::startup::current_user_sid().as_deref() != Some(SYSTEM_SID) {
            return 5;
        }
        let (Some(root), Some(dir)) = (trusted::helper_root(), trusted::helper_dir(sid)) else { return 1 };
        if !std::env::current_exe().is_ok_and(|exe| same_path(&exe, &dir.join(HELPER_EXE))) || !acl::admin_only(&root) || !acl::trusted_location(&dir) {
            return 5;
        }
        // HubGet je odinstalovaný – úlohu i pomocníka odstranit (při aktualizaci HubGetu soubor
        // chvíli chybět může, proto druhý pohled)
        let app = PathBuf::from(app);
        if !app_present(&app) {
            std::thread::sleep(Duration::from_secs(10));
            if !app_present(&app) {
                return i32::from(remove_for(sid, true).is_err());
            }
        }
        // Starší kopie, které při obnově či vypnutí pomocníka běžely (smazat šly až teď)
        if let Ok(entries) = std::fs::read_dir(&dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().starts_with("hubget-helper.old-") {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
        }
        let temp = dir.join("temp");
        if !acl::create_dir(&temp, HELPER_TEMP_SDDL) {
            return 1;
        }
        let (Some(vars), Some(windows)) = (trusted::child_env(&temp), trusted::windows_dir()) else { return 1 };
        // Vlastní prostředí také jen ze systému (ještě před dalšími vlákny)
        for (key, _) in std::env::vars_os().collect::<Vec<_>>() {
            std::env::remove_var(key);
        }
        for (key, value) in &vars {
            std::env::set_var(key, value);
        }
        let env = Environment { vars, dir: windows.join("System32") };
        let helper = Arc::new(Helper { winget: std::sync::OnceLock::new(), env: Some(env) });

        // Vlastník Systém (podle něj HubGet pozná pravého pomocníka); uživatel smí jen číst
        // a zapisovat data (ne vytvořit další instanci); úroveň integrity Medium – běžný HubGet
        // do roury smí zapisovat
        let name = pipe_name(sid);
        let sddl = format!("O:SYD:(A;;GA;;;SY)(A;;0x{:x};;;{sid})S:(ML;;NWNR;;;ME)", pipe::CLIENT_ACCESS);
        touch();
        std::thread::spawn(|| loop {
            std::thread::sleep(Duration::from_secs(5));
            let idle = LAST_WORK.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() > IDLE_EXIT);
            if ACTIVE.load(Ordering::SeqCst) == 0 && idle {
                std::process::exit(0);
            }
        });
        let mut first = true;
        loop {
            let pipe = match pipe::create(&name, &sddl, first) {
                Ok(pipe) => pipe,
                // Rouru už má někdo jiný (druhý pomocník, nebo podvržená) – skončit
                Err(_) if first => return 1,
                Err(_) => {
                    std::thread::sleep(Duration::from_secs(1));
                    continue;
                }
            };
            first = false;
            if !pipe::accept(&pipe) {
                continue;
            }
            // Příliš mnoho klientů najednou – spojení zavřít
            if ACTIVE.fetch_add(1, Ordering::SeqCst) >= MAX_CLIENTS {
                ACTIVE.fetch_sub(1, Ordering::SeqCst);
                continue;
            }
            touch();
            let helper = Arc::clone(&helper);
            std::thread::spawn(move || {
                serve(pipe, &helper);
                touch();
                ACTIVE.fetch_sub(1, Ordering::SeqCst);
            });
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (sid, app);
        1
    }
}

// ── HubGet (klient) ──────────────────────────────────────────────────────

/// Jak dopadl rozhovor s pomocníkem; `started` = program už běžel.
#[cfg(windows)]
pub(crate) enum Conversation {
    Done(Exit),
    Cancelled,
    Denied,
    Failed { error: String, started: bool },
    /// Roura se přerušila.
    Broken { started: bool },
}

/// Další zpráva pomocníka (čeká nejvýš `timeout`); None = ticho nebo přerušená roura.
#[cfg(windows)]
#[derive(Default)]
pub(crate) struct Reader {
    buffer: Vec<u8>,
}

#[cfg(windows)]
impl Reader {
    pub(crate) fn next(&mut self, pipe: &std::fs::File, cancel: Option<&CancelToken>, timeout: Duration) -> Result<Option<Message>, ()> {
        use std::io::Read;
        let deadline = std::time::Instant::now() + timeout;
        let mut chunk = [0u8; 16 * 1024];
        loop {
            if let Some(pos) = self.buffer.iter().position(|b| *b == b'\n') {
                let line: Vec<u8> = self.buffer.drain(..=pos).collect();
                if let Ok(message) = serde_json::from_slice::<Message>(line.trim_ascii_end()) {
                    return Ok(Some(message));
                }
                continue;
            }
            if cancel.is_some_and(CancelToken::is_cancelled) {
                return Ok(None);
            }
            let available = pipe::available(pipe).ok_or(())?;
            if available > 0 {
                let len = available.min(chunk.len());
                let n = (&*pipe).read(&mut chunk[..len]).map_err(|_| ())?;
                if n == 0 {
                    return Err(());
                }
                self.buffer.extend_from_slice(&chunk[..n]);
                continue;
            }
            if std::time::Instant::now() > deadline {
                return Ok(None);
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
}

/// Průběh operace u pomocníka až do výsledku. Kontrola umístění aplikace (winget list) může
/// trvat – ticho se počítá jen od spuštění programu (pomocník pak posílá zprávu každou sekundu).
#[cfg(windows)]
pub(crate) fn converse(pipe: &std::fs::File, reader: &mut Reader, cancel: &CancelToken, on_output: &mut dyn FnMut(Output)) -> Conversation {
    let mut started = false;
    loop {
        let wait = if started { SILENCE } else { Duration::from_secs(180) };
        match reader.next(pipe, Some(cancel), wait) {
            Err(()) => return Conversation::Broken { started },
            Ok(None) if cancel.is_cancelled() => return Conversation::Cancelled,
            Ok(None) => return Conversation::Broken { started },
            Ok(Some(Message::Started)) => {
                started = true;
                on_output(Output::Started);
            }
            Ok(Some(Message::Line { text })) => on_output(Output::Line(&text)),
            Ok(Some(Message::Exit { code, cancelled })) => return Conversation::Done(Exit { code, cancelled }),
            Ok(Some(Message::Denied)) => return Conversation::Denied,
            Ok(Some(Message::Failed { error })) => return Conversation::Failed { error, started },
            Ok(Some(Message::Hello { .. } | Message::Ping)) => {}
        }
    }
}

#[cfg(windows)]
fn schtasks(args: &[&str]) -> Result<crate::process::Captured, String> {
    let windows = trusted::windows_dir().ok_or("Složka Windows nenalezena")?;
    let mut command = crate::process::hidden_command(&windows.join(r"System32\schtasks.exe").to_string_lossy());
    command.args(args);
    crate::process::run(command, Duration::from_secs(30))
}

/// Úloha uživatele `sid` existuje a uživatel ji vidí.
#[cfg(windows)]
fn task_visible(sid: &str) -> bool {
    schtasks(&["/Query", "/TN", &task_name(sid)]).is_ok_and(|output| output.code == 0)
}

/// Spojení s pomocníkem (podle potřeby ho spustí, bez dialogu UAC). None = není k dispozici
/// (úloha chybí nebo nejde spustit, roura je podvržená, pomocník je z jiné verze HubGetu).
#[cfg(windows)]
fn connect(sid: &str) -> Option<(std::fs::File, Reader)> {
    let name = pipe_name(sid);
    let deadline = std::time::Instant::now() + START_TIMEOUT;
    let mut launched: Option<std::time::Instant> = None;
    loop {
        match pipe::open(&name) {
            Ok(pipe) => {
                if !pipe::owned_by_system(&pipe) {
                    return None;
                }
                let mut reader = Reader::default();
                match reader.next(&pipe, None, Duration::from_secs(5)) {
                    Ok(Some(Message::Hello { v })) if v == PROTOCOL => return Some((pipe, reader)),
                    Ok(Some(Message::Hello { .. })) => return None,
                    // Pomocník právě končil (dvě minuty bez práce) – za chvíli znovu
                    _ => {}
                }
            }
            // ERROR_PIPE_BUSY – všechny instance obsazené, za chvíli bude nová
            Err(e) if e.raw_os_error() == Some(231) => pipe::wait(&name, 2000),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                // Spustit úlohu; když se pomocník do pěti sekund neozve (předchozí právě končil), ještě jednou
                if launched.map_or(true, |at| at.elapsed() > Duration::from_secs(5)) {
                    let again = launched.is_some();
                    if !schtasks(&["/Run", "/TN", &task_name(sid)]).is_ok_and(|output| output.code == 0) && !again {
                        return None;
                    }
                    launched = Some(std::time::Instant::now());
                }
            }
            Err(_) => return None,
        }
        if std::time::Instant::now() > deadline {
            return None;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
}

#[cfg(windows)]
static LAST_OK: std::sync::Mutex<Option<std::time::Instant>> = std::sync::Mutex::new(None);

#[cfg(windows)]
fn mark_ok(ok: bool) {
    *LAST_OK.lock().unwrap_or_else(|e| e.into_inner()) = ok.then(std::time::Instant::now);
}

/// Převezme operaci pomocník bez dialogu UAC? (Operace na pozadí – jinak čeká na potvrzení.)
/// Ověří spojení (pomocníka případně spustí); úspěch si na pár minut pamatuje.
pub fn available(program: &str, args: &[String]) -> bool {
    if !serves(program, args) {
        return false;
    }
    #[cfg(windows)]
    {
        if LAST_OK.lock().unwrap_or_else(|e| e.into_inner()).is_some_and(|at| at.elapsed() < AVAILABLE_CACHE) {
            return true;
        }
        let ok = crate::startup::current_user_sid().is_some_and(|sid| connect(&sid).is_some());
        mark_ok(ok);
        ok
    }
    #[cfg(not(windows))]
    {
        false
    }
}

/// Spustí operaci přes pomocníka. None = pomocník ji nespustil (není k dispozici, příkaz nepřijal,
/// aplikace není pro všechny uživatele nebo leží v nechráněné složce) – HubGet pak použije
/// běžné povýšení s dialogem UAC (na pozadí operace počká na potvrzení). Err = program běžel
/// a jeho průběh se přerušil.
pub fn run(program: &str, args: &[String], cancel: &CancelToken, on_output: &mut dyn FnMut(Output)) -> Result<Option<Exit>, String> {
    #[cfg(windows)]
    {
        use std::io::Write;
        if !is_winget(program) {
            return Ok(None);
        }
        let Some(args) = helper_args(args) else { return Ok(None) };
        let Some(sid) = crate::startup::current_user_sid() else { return Ok(None) };
        for attempt in 0..2 {
            let Some((pipe, mut reader)) = connect(&sid) else {
                mark_ok(false);
                return Ok(None);
            };
            let Ok(mut request) = serde_json::to_vec(&Request { v: PROTOCOL, args: args.clone() }) else { return Ok(None) };
            request.push(b'\n');
            if (&pipe).write_all(&request).is_err() {
                continue;
            }
            match converse(&pipe, &mut reader, cancel, on_output) {
                Conversation::Done(exit) => {
                    mark_ok(true);
                    // Aplikace nainstalovaná jen pro uživatele – pod účtem Systém ji winget nevidí
                    if exit.code == WINGET_NOT_FOUND && !exit.cancelled {
                        return Ok(None);
                    }
                    return Ok(Some(exit));
                }
                // Zavřením roury pomocník program ukončí (pozná to při nejbližším zápisu)
                Conversation::Cancelled => return Ok(Some(Exit { code: 0, cancelled: true })),
                Conversation::Denied => return Ok(None),
                Conversation::Failed { started: false, .. } => return Ok(None),
                Conversation::Failed { error, started: true } => return Err(error),
                // Pomocník právě končil (dvě minuty bez práce) – spustit ho znovu
                Conversation::Broken { started: false } if attempt == 0 => continue,
                Conversation::Broken { started: false } => return Ok(None),
                Conversation::Broken { started: true } => return Err("Pomocník pro aktualizace s právy správce nečekaně skončil".into()),
            }
        }
        Ok(None)
    }
    #[cfg(not(windows))]
    {
        let _ = (program, args, cancel, on_output);
        Ok(None)
    }
}

// ── Zapnutí a vypnutí ────────────────────────────────────────────────────

/// Definice úlohy: pod účtem Systém, bez spouštěčů (jen na vyžádání HubGetu), spustit ji smí
/// jen uživatel `sid` (číst a spustit – ne změnit ani smazat), i na baterii, bez časového limitu
/// (pomocník končí sám); další spuštění během končícího pomocníka se neztratí (Parallel – druhý
/// pomocník rouru nedostane a hned skončí).
fn task_xml(exe: &str, sid: &str, app: &str) -> String {
    let escape = |text: &str| text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>HubGet: aktualizace aplikací, které potřebují práva správce, bez ptaní (spouští ji jen HubGet) / updates apps that need administrator rights</Description>
    <SecurityDescriptor>D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;{sid})</SecurityDescriptor>
  </RegistrationInfo>
  <Principals>
    <Principal id="Author">
      <UserId>{system}</UserId>
      <RunLevel>HighestAvailable</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <WakeToRun>false</WakeToRun>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe}</Command>
      <Arguments>{flag} {sid} {app}</Arguments>
      <WorkingDirectory>{dir}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
"#,
        exe = escape(exe),
        sid = escape(sid),
        system = SYSTEM_SID,
        flag = ADMIN_HELPER_FLAG,
        app = escape(&format!("\"{app}\"")),
        dir = escape(&Path::new(exe).parent().map(|dir| dir.to_string_lossy().into_owned()).unwrap_or_default()),
    )
}

/// Identita souboru (svazek a číslo souboru).
#[cfg(windows)]
pub(crate) fn file_id(file: &std::fs::File) -> Option<(u32, u32, u32)> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION};
    // SAFETY: platný handle souboru, výsledek do vynulované struktury
    unsafe {
        let mut info: BY_HANDLE_FILE_INFORMATION = std::mem::zeroed();
        (GetFileInformationByHandle(file.as_raw_handle() as _, &mut info) != 0).then_some((info.dwVolumeSerialNumber, info.nFileIndexHigh, info.nFileIndexLow))
    }
}

/// Soubor, ze kterého tento proces opravdu běží (podle namapovaného obrazu, ne podle cesty).
#[cfg(windows)]
pub(crate) fn running_image() -> Option<std::fs::File> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::{FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::ProcessStatus::K32GetMappedFileNameW;
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    let mut buffer = vec![0u16; 1024];
    // SAFETY: adresa vlastního modulu; zápis do vlastního pole s předanou délkou
    let len = unsafe {
        let base = GetModuleHandleW(std::ptr::null());
        if base.is_null() {
            return None;
        }
        K32GetMappedFileNameW(GetCurrentProcess(), base as *const std::ffi::c_void, buffer.as_mut_ptr(), buffer.len() as u32) as usize
    };
    if len == 0 || len >= buffer.len() {
        return None;
    }
    let device = String::from_utf16_lossy(&buffer[..len]);
    std::fs::OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .open(format!(r"\\?\GLOBALROOT{device}"))
        .ok()
}

/// HubGet otevřený ke kopii tak, aby ho do zavření nikdo nepřejmenoval ani nezměnil – a ověřený
/// proti souboru, ze kterého tento proces běží (jiný program mohl po dialogu UAC běžící soubor
/// přejmenovat a na jeho místo podstrčit jiný).
#[cfg(windows)]
pub(crate) fn own_image() -> Result<std::fs::File, String> {
    use std::os::windows::fs::OpenOptionsExt;
    use windows_sys::Win32::Storage::FileSystem::FILE_SHARE_READ;
    let path = std::env::current_exe().map_err(|e| e.to_string())?;
    let file = std::fs::OpenOptions::new().read(true).share_mode(FILE_SHARE_READ).open(&path).map_err(|e| e.to_string())?;
    let image = running_image().ok_or("Soubor HubGetu se nepodařilo ověřit")?;
    match (file_id(&file), file_id(&image)) {
        (Some(a), Some(b)) if a == b => Ok(file),
        _ => Err("Soubor HubGetu se mezitím změnil – spusťte HubGet znovu".into()),
    }
}

/// Zkopíruje HubGet do chráněné složky a vytvoří úlohu (běží s právy správce).
#[cfg(windows)]
fn install() -> Result<(), String> {
    let sid = crate::startup::current_user_sid().ok_or("SID uživatele se nepodařilo zjistit")?;
    let mut image = own_image()?;
    let app = std::env::current_exe().map_err(|e| e.to_string())?;
    // Plánovač úloh v parametrech doplňuje proměnné („%…%“, „$(…)“) – cestu s nimi nepřijmout
    let app_text = app.to_string_lossy();
    if app_text.contains('%') || app_text.contains("$(") || app_text.contains('"') {
        return Err("Neobvyklá cesta k HubGetu".into());
    }
    let (root, dir) = trusted::helper_root().zip(trusted::helper_dir(&sid)).ok_or("Složka Program Files nenalezena")?;
    let name = task_name(&sid);
    // Běžící pomocník (třeba ze starší verze) skončí – nový pak rouru dostane hned
    let _ = schtasks(&["/End", "/TN", &name]);

    // Složky a soubory vznikají rovnou s vlastními oprávněními (měnit jen správci a systém) – ani
    // na chvíli nepatří uživateli (nastavení „vlastník = tvůrce objektu“), který by si jinak mohl
    // otevřít handle a soubor později přepsat
    if !acl::create_dir(&root, HELPER_DIR_SDDL) || !acl::create_dir(&dir, HELPER_DIR_SDDL) {
        return Err("Složku pomocníka se nepodařilo vytvořit".into());
    }
    let exe = dir.join(HELPER_EXE);
    // Běžící starší pomocník svůj soubor drží – přejmenovat ho jde, smaže se při příštím startu
    if exe.exists() && std::fs::remove_file(&exe).is_err() {
        std::fs::rename(&exe, dir.join(old_name())).map_err(|e| e.to_string())?;
    }
    let mut copy = acl::create_file(&exe, HELPER_EXE_SDDL).map_err(|e| e.to_string())?;
    std::io::copy(&mut image, &mut copy).map_err(|e| e.to_string())?;
    drop(copy);
    if !acl::admin_only(&root) || !acl::trusted_location(&dir) {
        return Err("Oprávnění pomocníka se nepodařilo nastavit".into());
    }

    // Definice úlohy v chráněné složce (v dočasné složce uživatele by ji šlo vyměnit)
    let xml = dir.join("task.xml");
    let _ = std::fs::remove_file(&xml);
    let mut bytes = vec![0xFF, 0xFE];
    bytes.extend(task_xml(&exe.to_string_lossy(), &sid, &app.to_string_lossy()).encode_utf16().flat_map(u16::to_le_bytes));
    let mut file = acl::create_file(&xml, HELPER_EXE_SDDL).map_err(|e| e.to_string())?;
    std::io::Write::write_all(&mut file, &bytes).map_err(|e| e.to_string())?;
    drop(file);
    let result = schtasks(&["/Create", "/TN", &name, "/XML", &xml.to_string_lossy(), "/F"]);
    let _ = std::fs::remove_file(&xml);
    let output = result?;
    if output.code != 0 {
        return Err(format!("schtasks {}: {}", output.code, output.stdout.trim()));
    }
    Ok(())
}

/// Název pro odsunutou kopii pomocníka, kterou drží běžící proces.
#[cfg(windows)]
fn old_name() -> String {
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_nanos();
    format!("hubget-helper.old-{stamp}.exe")
}

/// Smaže úlohu a složku pomocníka uživatele `sid` (s právy správce, nebo pomocník sám po
/// odinstalaci HubGetu – `from_helper`: úlohu neukončovat, ukončila by i jeho).
#[cfg(windows)]
fn remove_for(sid: &str, from_helper: bool) -> Result<(), String> {
    let name = task_name(sid);
    if !from_helper {
        let _ = schtasks(&["/End", "/TN", &name]);
    }
    let _ = schtasks(&["/Delete", "/TN", &name, "/F"]);
    if schtasks(&["/Query", "/TN", &name]).is_ok_and(|q| q.code == 0) {
        return Err("Úlohu se nepodařilo smazat".into());
    }
    if let Some(dir) = trusted::helper_dir(sid) {
        remove_dir(&dir);
    }
    // Společná složka, když už v ní nic není; po odinstalaci HubGetu i s dočasnou složkou (elevation.rs)
    if let Some(root) = trusted::helper_root() {
        if from_helper {
            crate::elevation::clear_temp(&root.join("temp"));
        }
        let _ = std::fs::remove_dir(root);
    }
    Ok(())
}

/// Smaže složku pomocníka. Běžící pomocník svůj soubor drží: ten se odsune stranou (nová kopie
/// po opětovném zapnutí tak nebude smazána) a zbytek se smaže při restartu Windows.
#[cfg(windows)]
fn remove_dir(dir: &Path) {
    if !dir.exists() || std::fs::remove_dir_all(dir).is_ok() {
        return;
    }
    let exe = dir.join(HELPER_EXE);
    if exe.exists() {
        let _ = std::fs::rename(&exe, dir.join(old_name()));
    }
    if std::fs::remove_dir_all(dir).is_ok() || !dir.exists() {
        return;
    }
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_DELAY_UNTIL_REBOOT};
    let later = |path: &Path| {
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: řetězec žije po dobu volání; cíl NULL = smazat
        unsafe { MoveFileExW(wide.as_ptr(), std::ptr::null(), MOVEFILE_DELAY_UNTIL_REBOOT) };
    };
    let mut entries: Vec<PathBuf> = walk(dir);
    // Nejdřív soubory a hlubší složky, nakonec složka pomocníka
    entries.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for path in entries {
        later(&path);
    }
    later(dir);
}

/// Všechny soubory a složky uvnitř `dir` (bez odkazů).
#[cfg(windows)]
fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if entry.file_type().is_ok_and(|t| t.is_dir() && !t.is_symlink()) {
                out.extend(walk(&path));
            }
            out.push(path);
        }
    }
    out
}

/// Vstupní bod povýšené správy (`unibox.exe --unibox-admin-task install` / `remove <SID>`;
/// SID od HubGetu – správce, který dialog UAC potvrdil, může být jiný účet).
pub fn manage_main(action: &str, sid: Option<&str>) -> i32 {
    #[cfg(windows)]
    {
        let result = match (action, sid) {
            ("install", None) => install(),
            ("remove", Some(sid)) if valid_sid(sid) => remove_for(sid, false),
            _ => return 87,
        };
        i32::from(result.is_err())
    }
    #[cfg(not(windows))]
    {
        let _ = (action, sid);
        1
    }
}

/// Je účet ve Windows správce? (Limited = správce s UAC, Full = HubGet už běží jako správce;
/// běžný uživatel by úlohu vytvořil pod účtem správce, který zadal do dialogu UAC.)
#[cfg(windows)]
fn admin_account() -> bool {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::Security::{GetTokenInformation, TokenElevationType, TOKEN_QUERY};
    use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    // SAFETY: handle tokenu se zavře; výsledek je i32 (TOKEN_ELEVATION_TYPE) s předanou velikostí
    unsafe {
        let mut token: HANDLE = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let mut kind: i32 = 0;
        let mut size = 0u32;
        let ok = GetTokenInformation(token, TokenElevationType, (&mut kind as *mut i32).cast(), std::mem::size_of::<i32>() as u32, &mut size) != 0;
        CloseHandle(token);
        ok && matches!(kind, 2 | 3)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminUpdatesStatus {
    /// Účet je správce (s UAC) – jen tak má volba smysl.
    supported: bool,
    /// Pomocník je v Program Files a uživatel jeho úlohu vidí.
    installed: bool,
    /// Verze HubGetu, ze které je pomocník (jiná = nabídnout obnovu).
    helper_version: Option<String>,
    app_version: String,
}

#[tauri::command]
pub async fn admin_updates_status() -> Result<AdminUpdatesStatus, String> {
    crate::process::background(|| {
        #[cfg(windows)]
        {
            let sid = crate::startup::current_user_sid();
            let exe = sid.as_deref().and_then(trusted::helper_dir).map(|dir| dir.join(HELPER_EXE)).filter(|exe| exe.is_file());
            let helper_version = exe.as_ref().and_then(|exe| crate::version_info::fields(exe, &["ProductVersion"]).pop().flatten());
            let installed = exe.is_some() && sid.as_deref().is_some_and(task_visible);
            Ok(AdminUpdatesStatus { supported: admin_account(), installed, helper_version, app_version: env!("CARGO_PKG_VERSION").into() })
        }
        #[cfg(not(windows))]
        {
            Ok(AdminUpdatesStatus { supported: false, installed: false, helper_version: None, app_version: env!("CARGO_PKG_VERSION").into() })
        }
    })
    .await
}

/// Zapne (zkopíruje pomocníka a vytvoří úlohu – i obnova po aktualizaci HubGetu) nebo vypne
/// (smaže obojí – i se zákazem povýšení v Nastavení). Obojí jedním dialogem UAC; false = dialog
/// odmítnut. Po zapnutí pomocníka hned zkusí spustit – ověří tak celou cestu.
#[tauri::command]
pub async fn set_admin_updates(enabled: bool) -> Result<bool, String> {
    crate::process::background(move || {
        #[cfg(windows)]
        {
            let sid = crate::startup::current_user_sid().ok_or("SID uživatele se nepodařilo zjistit")?;
            if enabled && !admin_account() {
                return Err("Účet ve Windows není správce".into());
            }
            mark_ok(false);
            let code = if enabled {
                crate::elevation::run_self_elevated(ADMIN_TASK_FLAG, "install")?
            } else {
                crate::elevation::run_self_elevated_unchecked(ADMIN_TASK_FLAG, &format!("remove {sid}"))?
            };
            match code {
                None => Ok(false),
                Some(0) if enabled => {
                    if connect(&sid).is_some() {
                        mark_ok(true);
                        Ok(true)
                    } else {
                        Err("Úloha vznikla, ale pomocník se z vašeho účtu nespustil".into())
                    }
                }
                Some(0) => Ok(true),
                Some(_) if enabled => Err("Úlohu s právy správce se nepodařilo vytvořit".into()),
                Some(_) => Err("Úlohu s právy správce se nepodařilo smazat".into()),
            }
        }
        #[cfg(not(windows))]
        {
            let _ = enabled;
            Err("Jen ve Windows".into())
        }
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(items: &[&str]) -> Vec<String> {
        items.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn prijme_jen_aktualizace() {
        // Přesně jak je sestaví winget.rs (pomocník doplní zdroj)
        let winget = s(&["upgrade", "--id", "Microsoft.PowerToys", "--exact", "--include-unknown", "--silent", "--accept-package-agreements", "--accept-source-agreements", "--disable-interactivity"]);
        assert!(!task_safe(&winget), "bez zdroje ne");
        let with_source = helper_args(&winget).expect("doplní zdroj winget");
        assert_eq!(&with_source[with_source.len() - 2..], ["--source", "winget"]);
        assert!(!with_source.iter().any(|a| a == "--include-unknown"), "aplikace s neznámou verzí ne");
        assert!(task_safe(&with_source));
        let mut options = with_source.clone();
        options.extend(s(&["--architecture", "x64", "--scope", "machine"]));
        assert!(task_safe(&options));
        assert!(task_safe(&s(&["upgrade", "--id", "Notepad++.Notepad++", "--exact", "--silent", "--source", "winget"])));
        // Microsoft Store pod účtem Systém ne; jiný zdroj se nepřepíše
        assert!(helper_args(&s(&["upgrade", "--id", "9NBLGGH4NNS1", "--exact", "--silent"])).is_none());
        assert!(helper_args(&s(&["upgrade", "--id", "A.B", "--exact", "--silent", "--source", "msstore"])).is_none());
        assert!(helper_args(&s(&["upgrade", "--exact", "--silent"])).is_none());

        // Instalace, odinstalace, vlastní parametry, složka, manifest, zdroj, rozsah, odinstalace
        // předchozí verze, hash, interaktivně
        let with = |extra: &[&str]| {
            let mut args = s(&["upgrade", "--id", "A.B", "--exact", "--silent", "--source", "winget"]);
            args.extend(s(extra));
            args
        };
        for bad in [
            s(&["install", "--id", "A.B", "--exact", "--silent", "--source", "winget"]),
            s(&["uninstall", "--id", "A.B", "--exact", "--silent", "--source", "winget"]),
            with(&["--custom", "/S"]),
            with(&["--override", "/S"]),
            with(&["--location", r"C:\x"]),
            with(&["--ignore-security-hash"]),
            with(&["--uninstall-previous"]),
            with(&["--include-unknown"]),
            with(&["--scope", "user"]),
            with(&["--source", "winget"]),
            with(&["--architecture"]),
            with(&["--id", "C.D"]),
            s(&["upgrade", "--manifest", r"C:\m.yaml", "--silent", "--source", "winget"]),
            s(&["upgrade", "--id", "A.B", "--exact", "--silent", "--source", "evil"]),
            s(&["upgrade", "--id", "A.B", "--exact", "--silent", "--source", "msstore"]),
            s(&["upgrade", "--id", "A.B", "--exact", "--interactive", "--source", "winget"]),
            s(&["upgrade", "--id", "A.B", "--silent", "--source", "winget"]),
            s(&["upgrade", "--id", "--silent", "--exact", "--source", "winget"]),
            s(&["upgrade", "--all", "--silent", "--exact", "--source", "winget"]),
            s(&["upgrade", "--id=A.B", "--exact", "--silent", "--source", "winget"]),
        ] {
            assert!(!task_safe(&bad), "{bad:?}");
        }
        assert!(is_winget(r"C:\Users\x\AppData\Local\Microsoft\WindowsApps\winget.exe"));
        assert!(!is_winget("choco"));
        assert!(!is_winget("powershell.exe"));
    }

    #[test]
    fn cesty_a_promenne() {
        assert_eq!(installer_version("Microsoft.DesktopAppInstaller_1.30.320.0_x64__8wekyb3d8bbwe"), Some(vec![1, 30, 320, 0]));
        assert_eq!(installer_version("Microsoft.DesktopAppInstaller_1.30.320.0_neutral_split.scale-100_8wekyb3d8bbwe"), None);
        assert_eq!(installer_version("Microsoft.DesktopAppInstaller_2026.1205.334.0_neutral_~_8wekyb3d8bbwe"), None);
        assert_eq!(installer_version("Evil.DesktopAppInstaller_1.0.0.0_x64__8wekyb3d8bbwe"), None);

        let root = Path::new(r"C:\Program Files\WindowsApps");
        assert!(inside(Path::new(r"c:\program files\windowsapps\Microsoft.DesktopAppInstaller_1_x64__8wekyb3d8bbwe\winget.exe"), root));
        assert!(!inside(Path::new(r"C:\Program Files\WindowsApps\..\Evil\winget.exe"), root));
        assert!(!inside(Path::new(r"C:\Program Files\WindowsAppsEvil\winget.exe"), root));
        assert!(plain_absolute(r"%USERPROFILE%\choco").is_none());
        assert!(plain_absolute(r"relative\path").is_none());
        assert_eq!(plain_absolute(r"C:\ProgramData\chocolatey\"), Some(PathBuf::from(r"C:\ProgramData\chocolatey")));
        assert!(local_path(Path::new(r"C:\Program Files\Git")));
        assert!(!local_path(Path::new(r"\\server\share\app")));
        assert!(!local_path(Path::new(r"\\?\GLOBALROOT\Device\x")));

        assert!(valid_sid("S-1-5-21-3623811015-3361044348-30300820-1013"));
        assert!(valid_sid(SYSTEM_SID));
        for bad in ["", "S-1-", "S-1-5-", "S-1-5--1", "S-1-5-21 x", "S-1-5-21\" /F", r"S-1-5-21\..\x", "s-1-5-18"] {
            assert!(!valid_sid(bad), "{bad}");
        }
    }

    #[test]
    fn vypis_wingetu() {
        // Anglicky, česky a s plnou dvojtečkou – hodnoty se poznají bez popisků
        let listing = "Git [Git.Git]\nVersion: 2.56.1.2\nLocal Identifier: ARP\\Machine\\X64\\Git_is1\nProduct Code: git_is1\nInstalled Scope: Machine\nInstalled Location: C:\\Program Files\\Git\\\nOrigin Source: winget\n";
        let parsed = parse_listing(listing, "git.git");
        assert_eq!(parsed, Listing { entries: 1, ids: vec![r"ARP\Machine\X64\Git_is1".into()], paths: vec![PathBuf::from(r"C:\Program Files\Git")] });
        let parsed = parse_listing("Aplikace [Vyrobce.App]\nMístní identifikátor：ARP\\User\\X64\\App\nUmístění instalace: D:\\Aplikace\\App\n", "Vyrobce.App");
        assert_eq!(parsed, Listing { entries: 1, ids: vec![r"ARP\User\X64\App".into()], paths: vec![PathBuf::from(r"D:\Aplikace\App")] });
        let parsed = parse_listing("PowerToys [Microsoft.PowerToys]\nLocal Identifier: MSIX\\Microsoft.X_1.0_x64__abc\nPublisher: Microsoft Corporation\n", "Microsoft.PowerToys");
        assert_eq!((parsed.entries, parsed.ids, parsed.paths.len()), (1, vec![r"MSIX\Microsoft.X_1.0_x64__abc".to_string()], 0));
        // Dva záznamy, u druhého neznámý druh identifikátoru – počty nesedí (pomocník odmítne)
        let parsed = parse_listing("App [A.B]\nLocal Identifier: ARP\\Machine\\X64\\App\nApp [A.B]\nLocal Identifier: Jiny\\App\n", "A.B");
        assert_eq!((parsed.entries, parsed.ids.len()), (2, 1));

        // Odinstalátor: program a soubory z parametrů
        let none: Vec<(String, String)> = Vec::new();
        let files = |command: &str| command_files(command, &none);
        assert_eq!(files(r#""C:\Program Files\App\uninst.exe" /S"#), Some(vec![r"C:\Program Files\App\uninst.exe".to_string()]));
        assert_eq!(files(r"C:\Program Files\Git\unins000.exe /SILENT"), Some(vec![r"C:\Program Files\Git\unins000.exe".to_string()]));
        assert_eq!(files("MsiExec.exe /X{074ABF02-D68A-4C41-B1F8-D62F04502864}"), Some(vec![]));
        assert_eq!(files(""), Some(vec![]));
        assert_eq!(files(r#"powershell.exe -File "D:\Apps\Foo\uninstall.ps1""#), Some(vec![r"D:\Apps\Foo\uninstall.ps1".to_string()]));
        assert_eq!(files(r"rundll32.exe D:\Apps\Foo\x.dll,Uninstall"), Some(vec![r"D:\Apps\Foo\x.dll".to_string()]));
        assert_eq!(files(r#"MsiExec.exe /X "D:\Apps\Foo\foo.msi""#), Some(vec![r"D:\Apps\Foo\foo.msi".to_string()]));
        assert_eq!(files(r#""C:\App\u.exe" /D=C:\App\data /LOG="C:\App\log.txt""#), Some(vec![r"C:\App\u.exe".to_string(), r"C:\App\data".to_string(), r"C:\App\log.txt".to_string()]));
        assert_eq!(files(r"cmd /c D:\x\u.cmd"), Some(vec![r"D:\x\u.cmd".to_string()]));
        // Spouštěč bez cesty ke skriptu, jiný program bez cesty, síťová cesta, neznámá proměnná
        assert_eq!(files("powershell.exe -Command Remove-Item x"), None);
        // Spouštěč i s celou cestou podle stejných pravidel; PowerShell jen s -File
        assert_eq!(files(r#""C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -Command Remove-Item C:\x"#), None);
        assert_eq!(files(r"C:\Windows\System32\mshta.exe vbscript:Close(Execute(1))"), None);
        assert_eq!(files(r#"powershell.exe "C:\App\u.ps1""#), None, "poziční příkaz, ne -File");
        assert_eq!(files("powershell.exe \u{2013}File C:\\App\\u.ps1"), None, "pomlčka z Unicode");
        assert_eq!(
            files(r#""C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -File "C:\App\u.ps1""#),
            Some(vec![r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe".to_string(), r"C:\App\u.ps1".to_string()])
        );
        // Skript v parametru PowerShellu i se souborem, cesta, kterou rozbor nezachytí
        assert_eq!(files(r#"powershell.exe -File "C:\App\u.ps1" -EncodedCommand ZQBjAGgAbwA="#), None);
        assert_eq!(files(r#"pwsh -ec ZQBj "C:\App\u.ps1""#), None);
        assert_eq!(files(r#"powershell.exe -ExecutionPolicy Bypass -File "C:\App\u.ps1""#), Some(vec![r"C:\App\u.ps1".to_string()]));
        assert_eq!(files(r"regsvr32 /u /i:D:\x\a.sct scrobj.dll"), Some(vec![r"D:\x\a.sct".to_string()]));
        assert_eq!(files(r"cmd /c C:\App\u.cmd x:\\y"), None);
        assert_eq!(files("uninstall.exe /S"), None);
        assert_eq!(files(r"C:\App\u.exe \\server\share\x.dll"), None);
        assert_eq!(files(r"%LOCALAPPDATA%\App\Uninstall.exe --x"), None);
        let vars = vec![("ProgramFiles".to_string(), r"C:\Program Files".to_string())];
        assert_eq!(command_files(r#""%ProgramFiles%\App\u.exe" /S"#, &vars), Some(vec![r"C:\Program Files\App\u.exe".to_string()]));

        // Složky produktu MSI podle tabulky Directory
        assert_eq!(msi_dir_name("qknafvsw|PowerToys"), Some("PowerToys".to_string()));
        assert_eq!(msi_dir_name("Assets"), Some("Assets".to_string()));
        assert_eq!(msi_dir_name(".:Source"), None);
        assert_eq!(msi_dir_name("App:src|Zdroj"), Some("App".to_string()));
        let dirs = [
            ("TARGETDIR", "", "SourceDir"),
            ("ProgramFiles64Folder", "TARGETDIR", "PFiles64"),
            ("INSTALLFOLDER", "ProgramFiles64Folder", "qknafvsw|PowerToys"),
            ("WinUI3AppsInstallFolder", "INSTALLFOLDER", "n6jtkbfw|WinUI3Apps"),
            ("AssetsFolder", "WinUI3AppsInstallFolder", "Assets"),
            ("DataDir", "TARGETDIR", "Data"),
            ("SameFolder", "INSTALLFOLDER", "."),
        ];
        let layout = |location: Option<&str>, anchors: &[(&str, &str)], redirected: &[&str]| MsiLayout {
            dirs: dirs.iter().map(|(key, parent, name)| (key.to_string(), (parent.to_string(), msi_dir_name(name)))).collect(),
            anchors: anchors.iter().map(|(key, path)| (key.to_string(), path.to_string())).collect(),
            standard: [("ProgramFiles64Folder".to_string(), r"C:\Program Files\".to_string())].into_iter().collect(),
            redirected: redirected.iter().map(|s| s.to_string()).collect(),
            location: location.map(str::to_string),
        };
        // Složka nastavitelná při instalaci (INSTALLFOLDER) jen podle umístění z Přidat/odebrat programy
        let pinned = layout(Some(r"C:\Program Files\PowerToys\"), &[], &[]);
        assert_eq!(pinned.resolve("AssetsFolder").as_deref(), Some(r"C:\Program Files\PowerToys\WinUI3Apps\Assets\"));
        assert_eq!(pinned.resolve("SameFolder").as_deref(), Some(r"C:\Program Files\PowerToys\"));
        // Bez umístění, nebo umístění jinde (aplikace přesunutá třeba na D:) – nejde zjistit
        assert_eq!(layout(None, &[], &[]).resolve("AssetsFolder"), None);
        assert_eq!(layout(Some(r"D:\Apps\PowerToys\"), &[], &[]).resolve("AssetsFolder"), None);
        // Evidovaná složka platí, i když je jinde
        let anchored = layout(None, &[("WinUI3AppsInstallFolder", r"D:\Apps\PowerToys\WinUI3Apps\")], &[]);
        assert_eq!(anchored.resolve("AssetsFolder").as_deref(), Some(r"D:\Apps\PowerToys\WinUI3Apps\Assets\"));
        // Složka přímo pod TARGETDIR (bez systémové složky) a složka z vlastní akce – nejde zjistit
        assert_eq!(layout(None, &[], &[]).resolve("DataDir"), None);
        assert_eq!(layout(Some(r"C:\Program Files\PowerToys\"), &[], &["WinUI3AppsInstallFolder"]).resolve("AssetsFolder"), None);
        // Systémová složka přesměrovaná vlastní akcí už systémová není
        assert_eq!(layout(None, &[], &["ProgramFiles64Folder"]).resolve("ProgramFiles64Folder"), None);

        assert!(is_guid("{074ABF02-D68A-4C41-B1F8-D62F04502864}"));
        assert!(!is_guid("{074ABF02-D68A-4C41-B1F8-D62F0450286}"));
        assert!(!is_guid("Git_is1"));
        assert!(!is_guid(r"{074ABF02-D68A-4C41-B1F8-D62F04502864}\.."));

        assert_eq!(icon_file(r#""C:\Program Files\PowerToys\PowerToys.exe",0"#).as_deref(), Some(r"C:\Program Files\PowerToys\PowerToys.exe"));
        assert_eq!(icon_file(r"C:\Program Files\App\app.exe,-101").as_deref(), Some(r"C:\Program Files\App\app.exe"));
        assert_eq!(icon_file(r"C:\Program Files\App, Inc\app.ico").as_deref(), Some(r"C:\Program Files\App, Inc\app.ico"));
        assert_eq!(icon_file("  "), None);

        let vars = vec![("ProgramFiles".to_string(), r"C:\Program Files".to_string()), ("SystemRoot".to_string(), r"C:\Windows".to_string())];
        assert_eq!(expand_vars(r"%programfiles%\App\u.exe", &vars).as_deref(), Some(r"C:\Program Files\App\u.exe"));
        assert_eq!(expand_vars(r"%SystemRoot%\x;%ProgramFiles%", &vars).as_deref(), Some(r"C:\Windows\x;C:\Program Files"));
        assert_eq!(expand_vars(r"C:\bez", &vars).as_deref(), Some(r"C:\bez"));
        assert_eq!(expand_vars(r"%LOCALAPPDATA%\App", &vars), None, "neznámá proměnná");
        assert_eq!(expand_vars(r"%ProgramFiles\App", &vars), None, "neuzavřená");
        assert_eq!(expand_vars(r"%%\App", &vars), None);
    }

    #[test]
    fn definice_ulohy() {
        let sid = "S-1-5-21-1-2-3-1001";
        let xml = task_xml(r"C:\Program Files\HubGet & Helper\S-1-5-21-1-2-3-1001\hubget-helper.exe", sid, r"C:\Users\Jiří\AppData\Local\HubGet\unibox.exe");
        assert!(xml.contains("<UserId>S-1-5-18</UserId>"));
        assert!(!xml.contains("InteractiveToken"));
        assert!(xml.contains("<SecurityDescriptor>D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;S-1-5-21-1-2-3-1001)</SecurityDescriptor>"));
        assert!(xml.contains(r"<Command>C:\Program Files\HubGet &amp; Helper\S-1-5-21-1-2-3-1001\hubget-helper.exe</Command>"));
        assert!(xml.contains(r"<Arguments>--unibox-admin-helper S-1-5-21-1-2-3-1001 &quot;C:\Users\Jiří\AppData\Local\HubGet\unibox.exe&quot;</Arguments>"));
        assert!(xml.contains(r"<WorkingDirectory>C:\Program Files\HubGet &amp; Helper\S-1-5-21-1-2-3-1001</WorkingDirectory>"));
        assert!(xml.contains("<MultipleInstancesPolicy>Parallel</MultipleInstancesPolicy>"));
        assert!(!xml.contains("<Triggers>"));
        assert!(task_name(sid).ends_with(" AdminUpdates S-1-5-21-1-2-3-1001"));
        assert!(pipe_name(sid).starts_with(r"\\.\pipe\HubGet") && !pipe_name(sid).contains(' '));
    }

    /// Umístění, oprávnění a prostředí podle systému tohoto počítače (winget jen když je App Installer).
    #[cfg(windows)]
    #[test]
    fn duveryhodna_umisteni() {
        let program_files = trusted::program_files().expect("Program Files");
        if let Some(winget) = trusted::winget() {
            println!("winget: {}", winget.display());
            assert!(winget.is_file() && inside(&winget, &program_files.join("WindowsApps")));
        }
        let windows = trusted::windows_dir().expect("Windows");
        assert!(acl::admin_only(&windows.join("System32")));
        assert!(acl::admin_file(&windows.join(r"System32\cmd.exe")));
        // Na upravených Windows (obrazy GitHub Actions) bývá v některé složce soubor, který správce
        // přidal pod svým účtem – taková složka právem neprojde, aspoň jedna ale musí
        let folders = ["System32", r"System32\wbem", r"System32\WindowsPowerShell\v1.0"].map(|dir| (dir, acl::trusted_folder(&windows.join(dir))));
        println!("{folders:?}");
        assert!(folders.iter().any(|(_, ok)| *ok), "{folders:?}");
        assert!(!acl::trusted_location(&windows.join(r"System32\cmd.exe")), "soubor není složka");
        // Dočasná složka uživatele mu patří – aplikaci v ní by pomocník neaktualizoval
        let temp = std::env::temp_dir();
        assert!(!acl::admin_only(&temp));
        assert!(!acl::protected_tree(&temp));
        assert!(!acl::trusted_location(&temp));
        let file = temp.join(format!("hubget-acl-{}.txt", std::process::id()));
        std::fs::write(&file, "x").unwrap();
        assert!(!acl::trusted_file(&file));
        let _ = std::fs::remove_file(&file);
        // Složky aplikací v Program Files (u nainstalovaných je vidět, co by pomocník převzal;
        // PowerToys má i podmíněná oprávnění, Git soubory, které patří uživateli)
        for app in ["Git", "PowerToys", "Notepad++", "7-Zip"] {
            let dir = program_files.join(app);
            if dir.is_dir() {
                let started = std::time::Instant::now();
                println!("{app}: {} ({} ms)", acl::trusted_location(&dir), started.elapsed().as_millis());
            }
        }
        let trees = [r"System32\WindowsPowerShell", r"System32\wbem", r"System32\oobe", r"System32\Dism"].map(|dir| {
            let started = std::time::Instant::now();
            (dir, acl::trusted_location(&windows.join(dir)), started.elapsed().as_millis())
        });
        println!("{trees:?}");
        assert!(trees.iter().any(|(_, ok, _)| *ok), "{trees:?}");

        let env = trusted::child_env(&temp).expect("prostředí");
        let get = |name: &str| env.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone());
        assert!(get("SystemRoot").is_some_and(|v| Path::new(&v).join("System32").is_dir()));
        assert!(get("ComSpec").is_some_and(|v| Path::new(&v).is_file()));
        let path = get("Path").expect("Path");
        assert!(path.split(';').all(|dir| inside(Path::new(dir), &windows) || same_path(Path::new(dir), &windows)), "{path}");
        assert_eq!(get("TEMP"), Some(temp.to_string_lossy().into_owned()));
        let sid = crate::startup::current_user_sid().expect("SID");
        assert!(trusted::helper_dir(&sid).is_some_and(|dir| dir.starts_with(&program_files) && dir.ends_with(&sid)));
        assert!(trusted::helper_dir("..").is_none());
        assert!(app_present(&std::env::current_exe().unwrap()));
        assert!(!app_present(&temp.join("hubget-neexistuje").join("unibox.exe")));
    }

    /// Kontrola umístění skutečných aplikací tohoto počítače (jen výpis wingetu pod účtem
    /// uživatele, nic se neinstaluje): `cargo test … umisteni_aplikaci -- --ignored --nocapture`.
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn umisteni_aplikaci() {
        for id in ["Git.Git", "Microsoft.PowerToys", "Python.Launcher", "RockstarGames.Launcher", "Notepad++.Notepad++", "7zip.7zip", "AppWork.JDownloader", "Neexistuje.Balicek"] {
            let started = std::time::Instant::now();
            println!("{id}: {:?} ({} ms)", installed_safely(Path::new("winget"), id, None), started.elapsed().as_millis());
        }
    }

    /// Klíč registru systému mění jen správci, klíč uživatele kdokoli z jeho programů.
    #[cfg(windows)]
    #[test]
    fn duveryhodny_registr() {
        use winreg::{enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ}, RegKey};
        let open = |root, path: &str| RegKey::predef(root).open_subkey_with_flags(path, KEY_READ).unwrap();
        assert!(acl::admin_key(&open(HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager"), true));
        assert!(!acl::admin_key(&open(HKEY_CURRENT_USER, "Software"), false));
        assert!(installer_cache(Path::new(r"C:\ProgramData\Package Cache\{X}")));
        assert!(!installer_cache(Path::new(r"C:\Program Files\App")));
    }

    /// Soubor, ze kterého běží test, se pozná podle namapovaného obrazu.
    #[cfg(windows)]
    #[test]
    fn vlastni_soubor() {
        let image = running_image().expect("obraz");
        let own = std::fs::File::open(std::env::current_exe().unwrap()).unwrap();
        assert!(file_id(&image).is_some() && file_id(&image) == file_id(&own));
        assert!(own_image().is_ok());
    }

    /// Celý rozhovor přes skutečnou rouru: pozdrav, žádost, průběh a výsledek; odmítnutí.
    /// Místo wingetu běží where.exe, bez práv správce a bez kontroly umístění aplikace.
    #[cfg(windows)]
    #[test]
    fn rozhovor_pres_rouru() {
        use std::io::Write;
        let sid = crate::startup::current_user_sid().expect("SID");
        let name = format!(r"\\.\pipe\HubGet.Test.{}.{}", std::process::id(), sid);
        let sddl = format!("D:(A;;GA;;;SY)(A;;0x{:x};;;{sid})S:(ML;;NWNR;;;ME)", pipe::CLIENT_ACCESS);

        let talk = |args: Vec<String>| {
            let server = {
                let (name, sddl) = (name.clone(), sddl.clone());
                std::thread::spawn(move || {
                    let pipe = pipe::create(&name, &sddl, true).expect("roura");
                    assert!(pipe::accept(&pipe));
                    let helper = Helper { winget: std::sync::OnceLock::from(Some(trusted::windows_dir().unwrap().join(r"System32\where.exe"))), env: None };
                    serve(pipe, &helper);
                })
            };
            let pipe = loop {
                match pipe::open(&name) {
                    Ok(pipe) => break pipe,
                    Err(_) => std::thread::sleep(Duration::from_millis(20)),
                }
            };
            // Testovací rouru vlastní uživatel, ne Systém – podvrh by HubGet odmítl
            assert!(!pipe::owned_by_system(&pipe));
            let mut reader = Reader::default();
            assert_eq!(reader.next(&pipe, None, Duration::from_secs(5)), Ok(Some(Message::Hello { v: PROTOCOL })));
            let mut request = serde_json::to_vec(&Request { v: PROTOCOL, args }).unwrap();
            request.push(b'\n');
            (&pipe).write_all(&request).unwrap();
            let mut events = Vec::new();
            let outcome = converse(&pipe, &mut reader, &CancelToken::default(), &mut |output| {
                events.push(match output {
                    Output::Started => "started".to_string(),
                    Output::Line(line) => line.to_string(),
                })
            });
            server.join().unwrap();
            (outcome, events)
        };

        let (outcome, events) = talk(s(&["upgrade", "--id", "Neexistuje.Balicek", "--exact", "--silent", "--source", "winget"]));
        // where.exe hledá každý argument (slovo „winget“ ze zdroje najde) – výsledek i výstup dorazí
        assert!(matches!(outcome, Conversation::Done(Exit { cancelled: false, .. })));
        assert_eq!(events.first().map(String::as_str), Some("started"));
        assert!(events.iter().any(|line| line.contains("Neexistuje.Balicek")), "{events:?}");

        let (outcome, events) = talk(s(&["upgrade", "--id", "A.B", "--exact", "--silent", "--source", "winget", "--custom", "/S"]));
        assert!(matches!(outcome, Conversation::Denied));
        assert!(events.is_empty());

        // Uživatel (jen čtení a zápis dat, ne FILE_APPEND_DATA) si vedle pravého pomocníka další
        // instanci roury nevytvoří – nemohl by tak odpovídat místo něj
        let server = pipe::create(&name, &sddl, true).expect("roura");
        assert!(pipe::create(&name, &sddl, false).is_err());
        drop(server);
    }
}
