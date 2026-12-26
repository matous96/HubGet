//! Záloha nastavení aplikace před aktualizací (Nastavení → Aktualizace balíčků):
//! složky aplikace v AppData (Roaming a Local – podle názvu a vydavatele jako u zbytků
//! po odinstalaci, leftovers.rs) se před aktualizací zkopírují do zálohy HubGetu. Když
//! pak uživatel aktualizaci vrátí (RollbackDialog), vrátí se i nastavení z doby před ní –
//! nová verze ho mohla převést do formátu, kterému stará nerozumí.
//!
//! Pro každou aplikaci se drží jen poslední záloha před aktualizací a zvlášť záloha z uvolnění aplikace
//! (store/offloaded.ts) – ta je jediná a čeká na vrácení, tak ji žádná jiná nesmí přepsat. Mezipaměti (Cache, GPUCache, logy…)
//! se nekopírují; aplikace s nastavením nad [`LIMIT`] (profil prohlížeče) se nezálohuje.
//! Obnovení přesune současnou složku do Koše (jde vrátit) a nahradí ji zálohou.
//!
//! Kopie se vždy nejdřív připraví celá vedle a teprve hotová nahradí tu starou, která se do té doby
//! jen odsune stranou – plný disk nebo zamčený soubor tak nezničí ani předchozí zálohu, ani současné
//! nastavení. Soubory, které se do zálohy nedostaly (drží je běžící aplikace), si záloha pamatuje
//! a při obnovení se nechají současné.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager, Runtime};

use crate::leftovers;
use crate::process::background;

/// Největší záloha jedné aplikace (bez mezipamětí).
pub(crate) const LIMIT: u64 = 200 * 1024 * 1024;

/// Podsložky, které se nekopírují (mezipaměti a logy – aplikace si je vytvoří znovu).
const SKIPPED: &[&str] = &[
    "cache", "caches", "code cache", "gpucache", "dawncache", "dawngraphitecache", "dawnwebgpucache", "grshadercache",
    "shadercache", "crashpad", "crashdumps", "crash reports", "logs", "log", "temp", "tmp", "service worker", "blob_storage",
    "updates", "update", "packages",
];

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
struct Meta {
    /// Verze aplikace, ke které nastavení patří (před aktualizací).
    version: String,
    created: String,
    /// Původní složky – záloha i-té je v podsložce `i`.
    folders: Vec<String>,
    /// Soubory, které se nepodařilo zálohovat: pořadí složky a cesta v ní.
    #[serde(default)]
    missing: Vec<(usize, PathBuf)>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum BackupOutcome {
    Saved,
    /// Uloženo bez souborů, které nešlo přečíst (drží je běžící aplikace).
    Partial,
    /// Aplikace v AppData nic nemá.
    Nothing,
    /// Nastavení je větší než LIMIT.
    TooLarge,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    outcome: BackupOutcome,
    bytes: u64,
}

/// Zálohy se mění po jedné: zrušené a hned znovu spuštěné uvolnění by jinak psalo do téže složky a úklid
/// po pádu (`recover_interrupted`) by zasáhl do právě běžící výměny.
pub(crate) fn exclusive() -> std::sync::MutexGuard<'static, ()> {
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    ONE.lock().unwrap_or_else(|e| e.into_inner())
}

/// Zálohy před aktualizacemi a zálohy uvolněných aplikací.
struct Roots {
    updates: PathBuf,
    offloaded: PathBuf,
}

fn roots<R: Runtime>(app: &AppHandle<R>) -> Result<Roots, String> {
    let data = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok(Roots { updates: data.join("settings-backups"), offloaded: data.join("settings-offloaded") })
}

pub(crate) fn skipped(dir: &Path) -> bool {
    dir.file_name().is_some_and(|n| SKIPPED.contains(&n.to_string_lossy().to_lowercase().as_str()))
}

/// Složka s programem (aplikace nainstalovaná do AppData – Discord, Teams…) není nastavení.
pub(crate) fn holds_program(dir: &Path) -> bool {
    std::fs::read_dir(dir).is_ok_and(|entries| {
        entries.flatten().any(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("exe") || x.eq_ignore_ascii_case("dll")))
    })
}

/// Složky nastavení aplikace v AppData (Roaming a Local, ne Local\Programs).
pub(crate) fn settings_folders(name: &str, package_id: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    for root in ["APPDATA", "LOCALAPPDATA"].iter().filter_map(|v| std::env::var_os(v).map(PathBuf::from)) {
        for dir in leftovers::subdirectories(&root) {
            match folder_match(name, package_id, &[&leftovers::folder_key(&dir)]) {
                FolderMatch::App => found.push(dir),
                // Podsložka vydavatele: Mozilla\Firefox, JetBrains\IntelliJ
                FolderMatch::Publisher => {
                    let publisher = leftovers::folder_key(&dir);
                    found.extend(
                        leftovers::subdirectories(&dir).into_iter().filter(|sub| folder_match(name, package_id, &[&publisher, &leftovers::folder_key(sub)]) == FolderMatch::App),
                    );
                }
                FolderMatch::Other => {}
            }
        }
    }
    found.retain(|dir| !holds_program(dir));
    found
}

/// Čí je složka v AppData.
#[derive(Debug, PartialEq)]
pub(crate) enum FolderMatch {
    /// Nastavení aplikace.
    App,
    /// Složka vydavatele – nastavení aplikace může být v její podsložce.
    Publisher,
    Other,
}

/// Patří složka aplikaci? `path` = klíče názvů složek (`leftovers::folder_key`) od %APPDATA% /
/// %LOCALAPPDATA%: složka aplikace přímo, nebo ve složce vydavatele. Stejně se vybírá složka
/// k záloze i k přenosu a ověřuje složka ze souboru přenosu (settings_transfer.rs).
pub(crate) fn folder_match(name: &str, package_id: &str, path: &[&str]) -> FolderMatch {
    let (apps, publisher) = leftovers::name_keys(name, package_id);
    match path {
        _ if apps.is_empty() => FolderMatch::Other,
        [folder] if apps.contains(*folder) => FolderMatch::App,
        [folder] if publisher.as_deref() == Some(*folder) => FolderMatch::Publisher,
        [vendor, folder] if publisher.as_deref() == Some(*vendor) && !apps.contains(*vendor) && apps.contains(*folder) => FolderMatch::App,
        _ => FolderMatch::Other,
    }
}

/// Velikost bez vynechaných podsložek; zastaví se nad `limit`.
pub(crate) fn size(dir: &Path, limit: u64) -> u64 {
    let mut total = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                if !skipped(&entry.path()) {
                    stack.push(entry.path());
                }
            } else {
                total += entry.metadata().map(|m| m.len()).unwrap_or(0);
                if total > limit {
                    return total;
                }
            }
        }
    }
    total
}

/// Kopie složky bez vynechaných podsložek. Vrací cesty (ve složce `from`), které drží běžící
/// aplikace nebo na ně uživatel nemá právo. Err = kopii nejde dokončit (třeba došlo místo na disku).
fn copy(from: &Path, to: &Path) -> Result<Vec<PathBuf>, String> {
    /// Přístup odepřen, soubor sdílený jen výhradně, zamčená část souboru.
    const HELD: [i32; 3] = [5, 32, 33];
    fn walk(from: &Path, to: &Path, inside: &Path, held: &mut Vec<PathBuf>) -> Result<(), String> {
        let (source, target) = (from.join(inside), to.join(inside));
        let failed = |path: &Path, error: std::io::Error, held: &mut Vec<PathBuf>| {
            let there = from.join(path);
            match error.raw_os_error() {
                Some(code) if HELD.contains(&code) => held.push(path.to_path_buf()),
                // Dočasný soubor aplikace, který mezitím zmizel
                _ if matches!(there.try_exists(), Ok(false)) => {}
                _ => return Err(format!("{}: {error}", there.display())),
            }
            Ok(())
        };
        std::fs::create_dir_all(&target).map_err(|e| format!("{}: {e}", target.display()))?;
        let entries = match std::fs::read_dir(&source) {
            Ok(entries) => entries,
            Err(error) => return failed(inside, error, held),
        };
        for entry in entries {
            let entry = match entry {
                Ok(entry) => entry,
                Err(error) => return failed(inside, error, held),
            };
            let path = inside.join(entry.file_name());
            let copied = match entry.file_type() {
                Ok(kind) if kind.is_symlink() => Ok(()),
                Ok(kind) if kind.is_dir() => {
                    if !skipped(&path) {
                        walk(from, to, &path, held)?;
                    }
                    Ok(())
                }
                Ok(_) => std::fs::copy(entry.path(), to.join(&path)).map(|_| ()),
                Err(error) => Err(error),
            };
            if let Err(error) = copied {
                failed(&path, error, held)?;
            }
        }
        Ok(())
    }
    let mut held = Vec::new();
    walk(from, to, Path::new(""), &mut held).map(|()| held)
}

fn beside(original: &Path, suffix: &str) -> PathBuf {
    original.with_file_name(format!("{}.{suffix}", original.file_name().unwrap_or_default().to_string_lossy()))
}

/// Rozpracovaná kopie složky – vedle ní, na stejném svazku (hotová se jen přejmenuje).
pub(crate) fn staging(original: &Path) -> PathBuf {
    beside(original, "hubget-nova")
}

/// Složka odsunutá stranou, dokud její místo nezaujme nová.
fn retired(original: &Path) -> PathBuf {
    beside(original, RETIRED)
}

const RETIRED: &str = "hubget-stara";
/// Nastavení odsunuté uprostřed výměny – zůstalo-li bez náhrady, patří zpátky (`recover_interrupted`).
const SWAPPED: &str = "hubget-vymena";

/// Volný název vedle složky `original`.
fn free(original: &Path, suffix: &str) -> PathBuf {
    (1..).map(|n| if n == 1 { beside(original, suffix) } else { beside(original, &format!("{suffix}-{n}")) }).find(|path| !path.exists()).unwrap_or_default()
}

/// Přejmenuje složku. Čerstvě zapsané soubory chvíli drží antivirus – pár pokusů s krátkou pauzou.
fn rename(from: &Path, to: &Path) -> Result<(), String> {
    let mut attempt = 0;
    loop {
        match std::fs::rename(from, to) {
            Ok(()) => return Ok(()),
            Err(error) if attempt == 5 => return Err(format!("{} drží jiný program ({error})", from.display())),
            Err(_) => attempt += 1,
        }
        std::thread::sleep(std::time::Duration::from_millis(100 * attempt));
    }
}

/// Jak se uklidí současná složka (`leftovers::to_recycle_bin`, v testech smazání).
type Recycle = fn(&Path) -> Result<(), String>;

/// Proč se složky nenahradily.
pub(crate) struct NotSwapped {
    error: String,
    /// Kde zůstalo původní nastavení, které se nepodařilo vrátit na místo (jinak je tam, kde bylo).
    pub(crate) left: Vec<PathBuf>,
}

impl From<NotSwapped> for String {
    fn from(NotSwapped { error, left }: NotSwapped) -> String {
        let left: Vec<String> = left.iter().map(|path| path.display().to_string()).collect();
        if left.is_empty() { error } else { format!("{error}. Původní nastavení zůstalo ve složce {}", left.join(", ")) }
    }
}

/// Vrátí odsunutou složku na místo. Novou, kterou si tam mezitím založila běžící aplikace, dá do Koše.
fn put_back(old: &Path, original: &Path, recycle: Recycle) -> Result<(), String> {
    // Už ji vrátil jiný spuštěný HubGet (`recover_interrupted`) – na místě je původní, ne nová
    if !old.exists() && original.exists() {
        return Ok(());
    }
    if original.exists() {
        let new = free(original, RETIRED);
        rename(original, &new)?;
        let _ = recycle(&new);
    }
    rename(old, original)
}

/// Hotové kopie (kopie, původní složka) nahradí původní složky – všechny, nebo žádnou. Současné se
/// nejdřív jen přejmenují: to jde vrátit a selže to hned, když z nich některý soubor drží běžící
/// aplikace. Do Koše (jde vrátit) jdou, až když jsou všechny kopie na místě.
pub(crate) fn swap_in(ready: &[(PathBuf, PathBuf)], recycle: Recycle) -> Result<(), NotSwapped> {
    let (mut aside, mut placed) = (Vec::new(), Vec::new());
    let mut swap = || -> Result<(), String> {
        for (_, original) in ready.iter().filter(|(_, original)| original.exists()) {
            let old = free(original, SWAPPED);
            rename(original, &old)?;
            aside.push((old, original));
        }
        for (fresh, original) in ready {
            rename(fresh, original)?;
            placed.push((fresh, original));
        }
        Ok(())
    };
    if let Err(error) = swap() {
        placed.iter().for_each(|(fresh, original)| drop(rename(original, fresh)));
        ready.iter().for_each(|(fresh, _)| discard(fresh));
        let left = aside.into_iter().filter(|(old, original)| put_back(old, original, recycle).is_err()).map(|(old, _)| old).collect();
        return Err(NotSwapped { error, left });
    }
    // Nastavení už je zpátky. Přejmenovat hned: kdyby HubGet skončil, `recover_interrupted` by staré
    // časem vrátil. Co se do Koše nedostane, zůstane vedle
    for (old, original) in &aside {
        let done = free(original, RETIRED);
        let _ = recycle(if rename(old, &done).is_ok() { &done } else { old });
    }
    Ok(())
}

/// HubGet minule skončil uprostřed výměny: nastavení, které zůstalo odsunuté bez náhrady, zpátky na místo.
pub fn recover_interrupted() {
    let _one = exclusive();
    for root in ["APPDATA", "LOCALAPPDATA"].iter().filter_map(|v| std::env::var_os(v).map(PathBuf::from)) {
        let dirs = leftovers::subdirectories(&root);
        dirs.iter().for_each(|dir| recover_swapped(leftovers::subdirectories(dir)));
        recover_swapped(dirs);
    }
}

/// Z několika odsunutých složek téhož nastavení se vrátí poslední (s nejvyšším číslem).
fn recover_swapped(dirs: Vec<PathBuf>) {
    let marker = format!(".{SWAPPED}");
    let mut found: Vec<(u32, PathBuf, PathBuf)> = dirs
        .into_iter()
        .filter_map(|old| {
            let name = old.file_name()?.to_string_lossy().to_string();
            let (original, number) = name.rsplit_once(&marker)?;
            Some((number.trim_start_matches('-').parse().unwrap_or(1), old.with_file_name(original), old))
        })
        .collect();
    found.sort_by_key(|(number, ..)| std::cmp::Reverse(*number));
    for (_, original, old) in found {
        if !original.exists() {
            let _ = rename(&old, &original);
        }
    }
}

/// Zahodí nepoužitou kopii.
pub(crate) fn discard(fresh: &Path) {
    let _ = std::fs::remove_dir_all(fresh);
}

/// Smaže složku, když existuje.
fn clear(path: &Path) -> Result<(), String> {
    if path.exists() { std::fs::remove_dir_all(path).map_err(|e| e.to_string()) } else { Ok(()) }
}

/// Připraví zálohu složek `folders` aplikace vedle předchozí (tu nahradí až `commit`). Neúplnou
/// (`partial` = false) zahodí.
fn prepare(root: &Path, app_id: &str, folders: &[PathBuf], version: String, partial: bool) -> Result<BackupOutcome, String> {
    let fresh = app_dir(&staging(root), app_id);
    let write = || -> Result<BackupOutcome, String> {
        clear(&fresh)?;
        let mut missing = Vec::new();
        for (i, folder) in folders.iter().enumerate() {
            missing.extend(copy(folder, &fresh.join(i.to_string()))?.into_iter().map(|path| (i, path)));
        }
        let outcome = if missing.is_empty() { BackupOutcome::Saved } else { BackupOutcome::Partial };
        let meta = Meta { version, created: leftovers::utc_stamp(), folders: folders.iter().map(|f| f.to_string_lossy().to_string()).collect(), missing };
        let json = serde_json::to_string_pretty(&meta).map_err(|e| e.to_string())?;
        std::fs::write(fresh.join("meta.json"), json).map_err(|e| e.to_string())?;
        Ok(outcome)
    };
    let result = write();
    if result.is_err() || (!partial && result == Ok(BackupOutcome::Partial)) {
        discard(&fresh);
    }
    result
}

/// Připravená záloha nahradí předchozí, tu uklidí `recycle`. Err = platí dál předchozí a připravená
/// zůstala, kde je.
fn commit(root: &Path, app_id: &str, recycle: Recycle) -> Result<(), String> {
    let [dir, fresh, old] = [root, &staging(root), &retired(root)].map(|root| app_dir(root, app_id));
    let swap = || -> Result<(), String> {
        if !fresh.join("meta.json").is_file() {
            return Err("Záloha nastavení není připravená".into());
        }
        // Jediná záloha zůstala odsunutá stranou a nejde vrátit – nesmazat ji
        if current(root, app_id) != dir {
            return Err(format!("{} drží jiný program", old.display()));
        }
        clear(&old)?;
        for parent in [&dir, &old].into_iter().filter_map(|path| path.parent()) {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if dir.exists() {
            rename(&dir, &old)?;
        }
        rename(&fresh, &dir)
    };
    let result = swap();
    if result.is_err() {
        current(root, app_id);
    } else if old.exists() {
        let _ = recycle(&old);
    }
    result
}

/// Uloží zálohu složek `folders` aplikace: připraví ji vedle a hotovou vymění za předchozí.
fn save(root: &Path, app_id: &str, folders: &[PathBuf], version: String) -> Result<BackupOutcome, String> {
    let outcome = prepare(root, app_id, folders, version, true)?;
    let result = commit(root, app_id, clear);
    if result.is_err() {
        discard(&app_dir(&staging(root), app_id));
    }
    result.map(|()| outcome)
}

/// Značka v připravené záloze: aplikace už je odinstalovaná, tohle je možná jediná kopie nastavení.
const UNINSTALLED: &str = "odinstalovano";

/// Aplikace se odinstalovala: připravená záloha platí, nevrácenou z dřívějška uklidí `recycle`. Když ji
/// teď nejde přesunout na místo (drží ji antivirus), platí tam, kde je (`stored`), a nikdy se nezahodí.
/// Zopakovat jde bez následků (HubGet skončil dřív, než si konec zapsal).
fn finish(root: &Path, app_id: &str, version: &str, recycle: Recycle) -> Result<(), String> {
    let fresh = app_dir(&staging(root), app_id);
    if !fresh.join("meta.json").is_file() && stored(root, app_id).is_some_and(|(_, meta)| meta.version == version) {
        return Ok(());
    }
    let marked = std::fs::write(fresh.join(UNINSTALLED), "");
    match commit(root, app_id, recycle) {
        Err(error) if marked.is_err() => Err(if fresh.exists() { format!("{error}. Záloha nastavení zůstala ve složce {}", fresh.display()) } else { error }),
        _ => Ok(()),
    }
}

/// Platná záloha uvolněné aplikace, kterou po odinstalaci nešlo přesunout na místo.
fn pending(root: &Path, app_id: &str) -> Option<PathBuf> {
    Some(app_dir(&staging(root), app_id)).filter(|fresh| fresh.join(UNINSTALLED).is_file())
}

/// Připraví zálohu před uvolněním aplikace – jen úplnou. Předchozí, která ještě čeká na přesun, nejdřív
/// přesune; nejde-li to, nová nevznikne.
fn prepare_offload(root: &Path, app_id: &str, folders: &[PathBuf], version: String, recycle: Recycle) -> Result<BackupOutcome, String> {
    if pending(root, app_id).is_some() {
        commit(root, app_id, recycle)?;
    }
    prepare(root, app_id, folders, version, false)
}

/// Složka zálohy aplikace. Předchozí zálohu odsunutou stranou, kterou nová nenahradila (HubGet skončil
/// uprostřed výměny), vrátí na místo; když ji něco drží, platí tam, kde je.
fn current(root: &Path, app_id: &str) -> PathBuf {
    let (dir, old) = (app_dir(root, app_id), app_dir(&retired(root), app_id));
    if !dir.exists() && old.join("meta.json").is_file() && rename(&old, &dir).is_err() {
        return old;
    }
    dir
}

/// Záloha aplikace: složka a údaje o ní.
fn stored(root: &Path, app_id: &str) -> Option<(PathBuf, Meta)> {
    let dir = pending(root, app_id).unwrap_or_else(|| current(root, app_id));
    let meta = read_meta(&dir)?;
    Some((dir, meta))
}

/// Záloha z uvolnění ve starším HubGetu ležela mezi zálohami před aktualizacemi – přesunout ji
/// k uvolněným, ať ji další aktualizace nepřepíše. `waiting` = verze, ke které patří. Err = nejde přesunout,
/// novou zálohu nedělat.
fn adopt(roots: &Roots, app_id: &str, waiting: &str) -> Result<(), String> {
    if stored(&roots.offloaded, app_id).is_some() {
        return Ok(());
    }
    let Some((dir, _)) = stored(&roots.updates, app_id).filter(|(_, meta)| meta.version == waiting) else { return Ok(()) };
    std::fs::create_dir_all(&roots.offloaded).map_err(|e| e.to_string())?;
    rename(&dir, &app_dir(&roots.offloaded, app_id))
}

/// Obnoví složky ze zálohy `dir`. Všechny se nejdřív připraví vedle – když se některá nepovede,
/// současné nastavení zůstane, jak je.
fn restore(dir: &Path, meta: &Meta, recycle: Recycle) -> Result<(), String> {
    let mut ready: Vec<(PathBuf, PathBuf)> = Vec::new();
    let mut prepare = || -> Result<(), String> {
        for (i, original) in meta.folders.iter().enumerate() {
            let (stored, original) = (dir.join(i.to_string()), PathBuf::from(original));
            if !stored.is_dir() {
                return Err(format!("V záloze chybí složka {}", original.display()));
            }
            let fresh = staging(&original);
            ready.push((fresh.clone(), original.clone()));
            if fresh.exists() {
                std::fs::remove_dir_all(&fresh).map_err(|e| e.to_string())?;
            }
            if let Some(file) = copy(&stored, &fresh)?.first() {
                return Err(format!("{} se nepodařilo zapsat", original.join(file).display()));
            }
            // Co v záloze chybí, zůstane současné
            for (_, file) in meta.missing.iter().filter(|(folder, _)| *folder == i) {
                let (from, to) = (original.join(file), fresh.join(file));
                let kept = if from.is_dir() {
                    copy(&from, &to)?.is_empty()
                } else {
                    !from.exists() || std::fs::copy(&from, &to).is_ok()
                };
                if !kept {
                    return Err(format!("{} drží jiný program", from.display()));
                }
            }
        }
        Ok(())
    };
    if let Err(error) = prepare() {
        ready.iter().for_each(|(fresh, _)| discard(fresh));
        return Err(error);
    }
    swap_in(&ready, recycle).map_err(String::from)
}

/// Složka zálohy aplikace – vždy podsložka `root`: id bez použitelných znaků („..“) by jinak znamenalo
/// všechny zálohy. Zkrácené dlouhé id doplní otisk celého, ať se dvě aplikace nepřepisují.
fn app_dir(root: &Path, app_id: &str) -> PathBuf {
    use sha2::{Digest, Sha256};
    let name = leftovers::safe_file_name(app_id);
    if name.is_empty() {
        return root.join("_");
    }
    if app_id.trim().chars().count() <= name.chars().count() + 1 {
        return root.join(name);
    }
    let hash: String = Sha256::digest(app_id.as_bytes()).iter().take(4).map(|b| format!("{b:02x}")).collect();
    root.join(format!("{name}-{hash}"))
}

fn read_meta(dir: &Path) -> Option<Meta> {
    serde_json::from_str(&std::fs::read_to_string(dir.join("meta.json")).ok()?).ok()
}

/// Zálohuje nastavení aplikace před aktualizací z verze `version`. Před uvolněním aplikace (`offload`)
/// zálohu jen připraví, celou – platit začne, až se aplikace odinstaluje (`settings_offload_finish`).
/// `waiting` = verze, ke které patří záloha z dřívějšího uvolnění, která ještě čeká na vrácení.
#[tauri::command]
pub async fn settings_backup<R: Runtime>(
    app: AppHandle<R>,
    app_id: String,
    name: String,
    package_id: String,
    version: String,
    offload: bool,
    waiting: Option<String>,
) -> Result<BackupResult, String> {
    let roots = roots(&app)?;
    background(move || {
        let _one = exclusive();
        if let Some(waiting) = &waiting {
            adopt(&roots, &app_id, waiting)?;
        }
        let folders = settings_folders(&name, &package_id);
        if folders.is_empty() {
            return Ok(BackupResult { outcome: BackupOutcome::Nothing, bytes: 0 });
        }
        let mut bytes = 0;
        for folder in &folders {
            bytes += size(folder, LIMIT.saturating_sub(bytes));
            if bytes > LIMIT {
                return Ok(BackupResult { outcome: BackupOutcome::TooLarge, bytes });
            }
        }
        let outcome = if offload { prepare_offload(&roots.offloaded, &app_id, &folders, version, leftovers::to_recycle_bin)? } else { save(&roots.updates, &app_id, &folders, version)? };
        Ok(BackupResult { outcome, bytes })
    })
    .await
}

/// Konec uvolnění aplikace: odinstalovala se (`done`) – připravená záloha platí a nevrácená z dřívějšího
/// uvolnění jde do Koše; jinak se připravená zahodí a dřívější zůstane.
#[tauri::command]
pub async fn settings_offload_finish<R: Runtime>(app: AppHandle<R>, app_id: String, version: String, done: bool) -> Result<(), String> {
    let root = roots(&app)?.offloaded;
    background(move || {
        let _one = exclusive();
        if done {
            return finish(&root, &app_id, &version, leftovers::to_recycle_bin);
        }
        if pending(&root, &app_id).is_none() {
            discard(&app_dir(&staging(&root), &app_id));
        }
        Ok(())
    })
    .await
}

/// Verze, ke které patří záloha nastavení aplikace (RollbackDialog), jinak None.
#[tauri::command]
pub async fn settings_backup_version<R: Runtime>(app: AppHandle<R>, app_id: String) -> Result<Option<String>, String> {
    let root = roots(&app)?.updates;
    background(move || {
        let _one = exclusive();
        Ok(stored(&root, &app_id).map(|(_, meta)| meta.version))
    })
    .await
}

/// Obnoví nastavení ze zálohy verze `version`: současné složky do Koše, záloha na jejich místo.
/// False = záloha k této verzi není. Chyba = současné nastavení zůstalo (drží ho běžící aplikace).
/// `offload` = záloha z uvolnění aplikace, jinak před aktualizací.
#[tauri::command]
pub async fn settings_restore<R: Runtime>(app: AppHandle<R>, app_id: String, version: String, offload: bool) -> Result<bool, String> {
    let roots = roots(&app)?;
    background(move || {
        let _one = exclusive();
        if offload {
            adopt(&roots, &app_id, &version)?;
        }
        let Some((dir, meta)) = stored(if offload { &roots.offloaded } else { &roots.updates }, &app_id).filter(|(_, meta)| meta.version == version) else { return Ok(false) };
        if let Some(outside) = meta.folders.iter().find(|folder| !crate::settings_transfer::in_app_data(Path::new(folder))) {
            return Err(format!("{outside} není složka nastavení"));
        }
        restore(&dir, &meta, leftovers::to_recycle_bin).map(|()| true)
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupsInfo {
    count: usize,
    bytes: u64,
}

/// Zálohy, které jde smazat, i s těmi, které čekají na přesun (`pending`). Rozpracované ne.
fn all_removable(roots: &Roots, keep: &[String]) -> Vec<PathBuf> {
    let waiting = removable(&staging(&roots.offloaded), keep).into_iter().filter(|dir| dir.join(UNINSTALLED).is_file());
    [&roots.updates, &roots.offloaded].iter().flat_map(|root| removable(root, keep)).chain(waiting).collect()
}

/// Zálohy, které jde smazat: všechny kromě aplikací `keep`.
fn removable(root: &Path, keep: &[String]) -> Vec<PathBuf> {
    let keep: Vec<PathBuf> = keep.iter().map(|id| app_dir(root, id)).collect();
    leftovers::subdirectories(root).into_iter().filter(|dir| !keep.contains(dir)).collect()
}

/// Kolik záloh nastavení jde smazat a kolik zabírají (Přehled počítače). `keep` = uvolněné
/// aplikace: jejich záloha je jediná kopie nastavení.
#[tauri::command]
pub async fn settings_backups_info<R: Runtime>(app: AppHandle<R>, keep: Vec<String>) -> Result<BackupsInfo, String> {
    let roots = roots(&app)?;
    background(move || {
        let apps = all_removable(&roots, &keep);
        Ok(BackupsInfo { count: apps.len(), bytes: apps.iter().map(|d| size(d, u64::MAX)).sum() })
    })
    .await
}

/// Smaže zálohy nastavení kromě aplikací `keep` (uvolněné).
#[tauri::command]
pub async fn settings_backups_clear<R: Runtime>(app: AppHandle<R>, keep: Vec<String>) -> Result<(), String> {
    let roots = roots(&app)?;
    background(move || {
        let _one = exclusive();
        // I zálohy odsunuté stranou, které HubGet nestihl uklidit
        let aside = [retired(&roots.updates), retired(&roots.offloaded)].iter().flat_map(|root| removable(root, &keep)).collect::<Vec<_>>();
        aside.into_iter().chain(all_removable(&roots, &keep)).try_for_each(|dir| std::fs::remove_dir_all(dir).map_err(|e| e.to_string()))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kopie_bez_mezipameti() {
        let base = std::env::temp_dir().join(format!("hubget-settings-test-{}", std::process::id()));
        let from = base.join("App");
        std::fs::create_dir_all(from.join("Cache")).unwrap();
        std::fs::create_dir_all(from.join("profile")).unwrap();
        std::fs::write(from.join("settings.json"), b"{}").unwrap();
        std::fs::write(from.join("profile").join("prefs.ini"), b"a=1").unwrap();
        std::fs::write(from.join("Cache").join("big.bin"), vec![0u8; 4096]).unwrap();
        assert_eq!(size(&from, u64::MAX), 5);
        assert!(copy(&from, &base.join("copy")).unwrap().is_empty());
        assert!(base.join("copy").join("settings.json").is_file());
        assert!(base.join("copy").join("profile").join("prefs.ini").is_file());
        assert!(!base.join("copy").join("Cache").exists());
        let _ = std::fs::remove_dir_all(&base);
    }

    /// Soubor otevřený bez sdílení – jako databáze běžící aplikace.
    #[cfg(windows)]
    fn locked(path: &Path) -> std::fs::File {
        use std::os::windows::fs::OpenOptionsExt;
        std::fs::OpenOptions::new().read(true).write(true).share_mode(0).open(path).unwrap()
    }

    /// Zamčený soubor: záloha to přizná a obnovení místo něj nechá současný; bez zavření aplikace
    /// se neobnoví nic a současné nastavení zůstane celé.
    #[cfg(windows)]
    #[test]
    fn neuplna_zaloha_nic_neztrati() {
        let base = std::env::temp_dir().join(format!("hubget-settings-partial-{}", std::process::id()));
        let (app, root) = (base.join("App"), base.join("zalohy"));
        let dir = app_dir(&root, "app");
        std::fs::create_dir_all(app.join("db")).unwrap();
        let write = |file: &str, text: &str| std::fs::write(app.join(file), text).unwrap();
        let read = |file: &str| std::fs::read_to_string(app.join(file)).unwrap();
        write("settings.json", "stare");
        write(r"db\data", "stara data");
        let folders = [app.clone()];
        assert_eq!(save(&root, "app", &folders, "1".into()).unwrap(), BackupOutcome::Saved);

        let lock = locked(&app.join("db").join("data"));
        // Pro uvolnění aplikace neúplná nestačí a předchozí nenahradí
        assert_eq!(prepare(&root, "app", &folders, "2".into(), false).unwrap(), BackupOutcome::Partial);
        assert!(commit(&root, "app", clear).is_err());
        assert_eq!(read_meta(&dir).unwrap().version, "1");
        assert_eq!(save(&root, "app", &folders, "2".into()).unwrap(), BackupOutcome::Partial);
        let meta = read_meta(&dir).unwrap();
        assert_eq!((meta.version.as_str(), meta.missing.clone()), ("2", vec![(0, PathBuf::from("db").join("data"))]));
        assert!(!app_dir(&staging(&root), "app").exists() && !app_dir(&retired(&root), "app").exists());

        // Aplikace pořád běží: obnovení skončí chybou a nic nezmění
        write("settings.json", "nove");
        let remove: Recycle = |dir| std::fs::remove_dir_all(dir).map_err(|e| e.to_string());
        assert!(restore(&dir, &meta, remove).unwrap_err().contains("drží jiný program"));
        assert!(read("settings.json") == "nove" && !staging(&app).exists());
        drop(lock);

        write(r"db\data", "nova data");
        restore(&dir, &meta, remove).unwrap();
        assert_eq!((read("settings.json").as_str(), read(r"db\data").as_str()), ("stare", "nova data"));
        assert!(!staging(&app).exists());
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Druhou složku drží běžící aplikace: první se vrátí do původního stavu, nic se nesmíchá.
    #[cfg(windows)]
    #[test]
    fn obnova_vsech_slozek_nebo_zadne() {
        let base = std::env::temp_dir().join(format!("hubget-settings-swap-{}", std::process::id()));
        let (first, second, root) = (base.join(r"Roaming\App"), base.join(r"Local\App"), base.join("zalohy"));
        let folders = [first.clone(), second.clone()];
        let write = |text: &str| folders.iter().for_each(|dir| std::fs::write(dir.join("a"), text).unwrap());
        let read = || folders.each_ref().map(|dir| std::fs::read_to_string(dir.join("a")).unwrap());
        folders.iter().for_each(|dir| std::fs::create_dir_all(dir).unwrap());
        write("stare");
        assert_eq!(save(&root, "app", &folders, "1".into()).unwrap(), BackupOutcome::Saved);
        write("nove");
        std::fs::write(second.join("databaze"), "").unwrap();

        let (dir, meta) = stored(&root, "app").unwrap();
        let recycle: Recycle = |dir| std::fs::remove_dir_all(dir).map_err(|e| e.to_string());
        let lock = locked(&second.join("databaze"));
        assert!(restore(&dir, &meta, recycle).unwrap_err().contains("drží jiný program"));
        assert_eq!(read(), ["nove", "nove"]);
        drop(lock);
        assert!(folders.iter().all(|dir| !staging(dir).exists() && !retired(dir).exists() && !beside(dir, SWAPPED).exists()));

        // Starou složku nejde vyhodit: nastavení je přesto zpátky a stará zůstane vedle
        restore(&dir, &meta, |_| Err("plný Koš".into())).unwrap();
        assert_eq!(read(), ["stare", "stare"]);
        assert!(folders.iter().all(|dir| std::fs::read_to_string(retired(dir).join("a")).unwrap() == "nove"));
        // … a další obnova ji nepřepíše
        write("novejsi");
        restore(&dir, &meta, |_| Err("plný Koš".into())).unwrap();
        assert_eq!(std::fs::read_to_string(retired(&first).join("a")).unwrap(), "nove");
        assert_eq!(std::fs::read_to_string(beside(&first, "hubget-stara-2").join("a")).unwrap(), "novejsi");

        // Záloha, ve které složka chybí, se neobnoví z poloviny
        std::fs::remove_dir_all(dir.join("1")).unwrap();
        write("nove");
        assert!(restore(&dir, &meta, recycle).is_err());
        assert_eq!(read(), ["nove", "nove"]);
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Běžící aplikace si během výměny založí novou složku: původní nastavení se vrátí na její místo,
    /// a když to nejde, chyba řekne, kde zůstalo.
    #[cfg(windows)]
    #[test]
    fn slozka_zalozena_behem_vymeny() {
        let base = std::env::temp_dir().join(format!("hubget-settings-race-{}", std::process::id()));
        let (original, old) = (base.join("App"), base.join("App.hubget-vymena"));
        let recycle: Recycle = |dir| std::fs::remove_dir_all(dir).map_err(|e| e.to_string());
        std::fs::create_dir_all(&old).unwrap();
        std::fs::create_dir_all(&original).unwrap();
        std::fs::write(old.join("a"), "moje").unwrap();
        std::fs::write(original.join("a"), "vychozi").unwrap();
        let lock = locked(&original.join("a"));
        assert!(put_back(&old, &original, recycle).is_err());
        drop(lock);
        put_back(&old, &original, recycle).unwrap();
        assert_eq!(std::fs::read_to_string(original.join("a")).unwrap(), "moje");
        assert_eq!(std::fs::read_dir(&base).unwrap().count(), 1);
        let text = String::from(NotSwapped { error: "chyba".into(), left: vec![old.clone()] });
        assert!(text.contains("App.hubget-vymena"), "{text}");

        // HubGet skončil uprostřed: odsunutá složka se při spuštění vrátí, novou ale nepřepíše
        std::fs::rename(&original, &old).unwrap();
        recover_swapped(leftovers::subdirectories(&base));
        assert!(original.join("a").is_file() && !old.exists());
        let newer = base.join("App.hubget-vymena-2");
        std::fs::create_dir_all(&newer).unwrap();
        recover_swapped(leftovers::subdirectories(&base));
        assert!(newer.exists() && original.join("a").is_file());
        // Mezitím ji vrátil jiný HubGet: původní nastavení nepatří do Koše
        put_back(&old, &original, |_| panic!("původní nastavení")).unwrap();
        assert!(original.join("a").is_file());
        // Zůstaly dvě: platí ta z poslední výměny
        std::fs::write(newer.join("a"), "novejsi").unwrap();
        std::fs::rename(&original, &old).unwrap();
        recover_swapped(leftovers::subdirectories(&base));
        assert_eq!(std::fs::read_to_string(original.join("a")).unwrap(), "novejsi");
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Druhé uvolnění aplikace, jejíž nastavení se ještě nevrátilo: dřívější záloha platí, dokud se aplikace
    /// opravdu neodinstaluje, a pak jde stranou (do Koše). Záloha před aktualizací ji nepřepíše nikdy.
    #[test]
    fn zaloha_uvolnene_ma_vlastni_misto() {
        let base = std::env::temp_dir().join(format!("hubget-settings-offload-{}", std::process::id()));
        let app = base.join("App");
        let roots = Roots { updates: base.join("zalohy"), offloaded: base.join("uvolnene") };
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("a"), "1").unwrap();
        let folders = [app.clone()];
        let version = |root: &Path| stored(root, "app").map(|(_, meta)| meta.version);
        // Starší HubGet: záloha z uvolnění mezi zálohami před aktualizací
        save(&roots.updates, "app", &folders, "1".into()).unwrap();
        adopt(&roots, "app", "0").unwrap();
        assert_eq!(version(&roots.offloaded), None);
        adopt(&roots, "app", "1").unwrap();
        save(&roots.updates, "app", &folders, "2".into()).unwrap();
        adopt(&roots, "app", "2").unwrap();
        assert_eq!((version(&roots.updates).as_deref(), version(&roots.offloaded).as_deref()), (Some("2"), Some("1")));

        prepare_offload(&roots.offloaded, "app", &folders, "3".into(), clear).unwrap();
        assert_eq!(version(&roots.offloaded).as_deref(), Some("1"));
        // Předchozí záloha jde do Koše celá
        finish(&roots.offloaded, "app", "3", |old| if old.join("0").join("a").is_file() { clear(old) } else { panic!("{}", old.display()) }).unwrap();
        assert_eq!(version(&roots.offloaded).as_deref(), Some("3"));
        // Zopakovaný konec (HubGet skončil dřív, než si ho zapsal) nevadí, bez připravené zálohy je to chyba
        finish(&roots.offloaded, "app", "3", |_| panic!("nic připraveného")).unwrap();
        assert!(finish(&roots.offloaded, "app", "4", |_| panic!("nic připraveného")).is_err());
        assert_eq!(version(&roots.offloaded).as_deref(), Some("3"));
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Aplikace už je odinstalovaná a zálohu (novou nebo předchozí) drží antivirus: nová se nezahodí, platí
    /// tam, kde je, a na místo se přesune před dalším uvolněním.
    #[cfg(windows)]
    #[test]
    fn drzena_zaloha_odinstalovane_plati() {
        for held_new in [true, false] {
            let base = std::env::temp_dir().join(format!("hubget-settings-pending-{held_new}-{}", std::process::id()));
            let app = base.join("App");
            let roots = Roots { updates: base.join("zalohy"), offloaded: base.join("uvolnene") };
            let root = &roots.offloaded;
            let folders = [app.clone()];
            let version = || stored(root, "app").map(|(_, meta)| meta.version);
            std::fs::create_dir_all(&app).unwrap();
            std::fs::write(app.join("a"), "1").unwrap();
            prepare_offload(root, "app", &folders, "1".into(), clear).unwrap();
            finish(root, "app", "1", clear).unwrap();
            std::fs::write(app.join("a"), "2").unwrap();
            prepare_offload(root, "app", &folders, "2".into(), clear).unwrap();
            let fresh = app_dir(&staging(root), "app");
            let lock = locked(&if held_new { fresh.clone() } else { app_dir(root, "app") }.join("0").join("a"));
            finish(root, "app", "2", |_| panic!("předchozí ještě nejde uklidit")).unwrap();
            assert_eq!(version().as_deref(), Some("2"));
            // Dokud ji něco drží, nová nevznikne a smazání záloh ji u uvolněné aplikace nechá
            assert!(prepare_offload(root, "app", &folders, "3".into(), clear).is_err());
            assert_eq!((all_removable(&roots, &["app".into()]).len(), all_removable(&roots, &[]).len()), (0, 2));
            drop(lock);

            std::fs::remove_dir_all(&app).unwrap();
            let (dir, meta) = stored(root, "app").unwrap();
            assert_eq!(dir, fresh);
            restore(&dir, &meta, clear).unwrap();
            assert_eq!(std::fs::read_to_string(app.join("a")).unwrap(), "2");
            prepare_offload(root, "app", &folders, "3".into(), clear).unwrap();
            assert_eq!(version().as_deref(), Some("2"));
            finish(root, "app", "3", clear).unwrap();
            assert_eq!((version().as_deref(), fresh.exists()), (Some("3"), false));
            std::fs::remove_dir_all(&base).unwrap();
        }
    }

    #[test]
    fn slozka_zalohy_je_vzdy_podslozka() {
        let root = Path::new("zalohy");
        for id in ["", "..", " . ", "."] {
            assert_eq!(app_dir(root, id), root.join("_"), "{id:?}");
        }
        assert_eq!(app_dir(root, "videolan-vlc"), root.join("videolan-vlc"));
        assert_eq!(app_dir(root, r"winget:..\Foo.Bar"), root.join("winget_.._Foo.Bar"));
        // Id, která se liší až za šedesátým znakem
        let long = |end: &str| app_dir(root, &format!("winget:{}{end}", "a".repeat(70)));
        assert_ne!(long("1"), long("2"));
        assert_eq!(long("1").parent(), Some(root));
    }

    /// Jediná záloha zůstala odsunutá stranou a něco ji drží: použije se odtud a nová ji nesmaže.
    #[cfg(windows)]
    #[test]
    fn drzena_odsunuta_zaloha_se_nesmaze() {
        let base = std::env::temp_dir().join(format!("hubget-settings-held-{}", std::process::id()));
        let (app, root) = (base.join("App"), base.join("zalohy"));
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("a"), "1").unwrap();
        save(&root, "app", std::slice::from_ref(&app), "1".into()).unwrap();
        let old = app_dir(&retired(&root), "app");
        std::fs::create_dir_all(retired(&root)).unwrap();
        std::fs::rename(app_dir(&root, "app"), &old).unwrap();
        let lock = locked(&old.join("0").join("a"));
        assert!(save(&root, "app", &[app], "2".into()).is_err());
        assert_eq!(stored(&root, "app").map(|(dir, meta)| (dir, meta.version)), Some((old, "1".to_string())));
        drop(lock);
        assert!(stored(&root, "app").unwrap().0.join("0").join("a").is_file());
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// HubGet skončil uprostřed výměny: předchozí záloha se najde.
    #[test]
    fn odsunuta_zaloha_se_vrati() {
        let base = std::env::temp_dir().join(format!("hubget-settings-recover-{}", std::process::id()));
        let (app, root) = (base.join("App"), base.join("zalohy"));
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("a"), "1").unwrap();
        save(&root, "app", &[app], "1".into()).unwrap();
        std::fs::create_dir_all(retired(&root)).unwrap();
        std::fs::rename(app_dir(&root, "app"), app_dir(&retired(&root), "app")).unwrap();
        assert_eq!(stored(&root, "app").unwrap().1.version, "1");
        assert!(stored(&root, "jina").is_none());
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Nová záloha, kterou nejde dokončit, nesmaže předchozí.
    #[test]
    fn nedokoncena_zaloha_necha_predchozi() {
        let base = std::env::temp_dir().join(format!("hubget-settings-keep-{}", std::process::id()));
        let (app, root) = (base.join("App"), base.join("zalohy"));
        let dir = app_dir(&root, "app");
        std::fs::create_dir_all(&app).unwrap();
        std::fs::write(app.join("a"), "1").unwrap();
        let folders = [app.clone()];
        save(&root, "app", &folders, "1".into()).unwrap();
        // Na místě rozpracované složky je soubor – nic se nezapíše
        std::fs::remove_dir_all(staging(&root)).unwrap();
        std::fs::write(staging(&root), "").unwrap();
        assert!(save(&root, "app", &folders, "2".into()).is_err());
        assert_eq!(read_meta(&dir).unwrap().version, "1");
        assert_eq!(std::fs::read_to_string(dir.join("0").join("a")).unwrap(), "1");
        std::fs::remove_dir_all(&base).unwrap();
    }

    /// Smazání záloh nechá zálohy uvolněných aplikací.
    #[test]
    fn zalohy_uvolnenych_zustanou() {
        let root = std::env::temp_dir().join(format!("hubget-settings-clear-{}", std::process::id()));
        for app in ["videolan-vlc", "winget:Foo.Bar", "gimp"] {
            std::fs::create_dir_all(app_dir(&root, app)).unwrap();
        }
        let left = removable(&root, &["winget:Foo.Bar".into(), "nezname".into()]);
        assert_eq!(left.len(), 2);
        assert!(!left.contains(&app_dir(&root, "winget:Foo.Bar")));
        assert_eq!(removable(&root, &[]).len(), 3);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn slozky_aplikace_a_vydavatele() {
        let of = |path: &[&str]| folder_match("Mozilla Firefox", "Mozilla.Firefox", path);
        assert_eq!(of(&["mozilla"]), FolderMatch::Publisher);
        assert_eq!(of(&["mozilla", "firefox"]), FolderMatch::App);
        assert_eq!(of(&["firefox"]), FolderMatch::App);
        for other in [&["mozilla", "thunderbird"][..], &["microsoft", "firefox"], &["mozilla", "firefox", "profiles"], &[], &["startup"]] {
            assert_eq!(of(other), FolderMatch::Other, "{other:?}");
        }
        // Obecný název aplikace nevybere nic
        assert_eq!(folder_match("App", "", &["app"]), FolderMatch::Other);
    }

    #[test]
    fn slozka_s_programem_neni_nastaveni() {
        let base = std::env::temp_dir().join(format!("hubget-settings-prog-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        assert!(!holds_program(&base));
        std::fs::write(base.join("Update.exe"), b"MZ").unwrap();
        assert!(holds_program(&base));
        let _ = std::fs::remove_dir_all(&base);
    }
}
