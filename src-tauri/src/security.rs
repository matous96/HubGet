//! Oprávnění správce a další nebezpečná nastavení (Nastavení → Oprávnění
//! správce ve frontendu, store/security.ts). Frontend je posílá příkazem
//! `set_security_policy` po startu a při každé změně; operace se podle nich
//! řídí i tehdy, kdyby frontend volbu nepromítl (obrana do hloubky):
//!
//! - zákaz povýšení – žádný dialog UAC, operace bez práv správce selže,
//! - povýšení každé operace (winget, Chocolatey) a povýšení jen jednou za běh
//!   (povýšený pomocník zůstane běžet – elevation.rs),
//! - vlastní argumenty instalátoru a příkazy před / po instalaci – bez povolení
//!   se zahodí,
//! - vlastní cesty ke spustitelným souborům správců balíčků.
//!
//! Platné nastavení si backend ukládá sám (`security-policy.json` v datech aplikace) a okno aplikace
//! ho samo neuvolní: co je proti uloženému volnější, potvrdí uživatel v systémovém dialogu
//! s textem z backendu – kód podstrčený do okna by si jinak vlastní příkazy nebo povýšení bez
//! dialogu UAC prostě povolil. Přísnější nastavení platí hned a bez ptaní. Při prvním spuštění
//! (soubor ještě není) se jednou převezme, co frontend pošle – dosavadní nastavení uživatele.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock, RwLock};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

use crate::cli::Texts;

#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SecurityPolicy {
    pub elevation_prohibited: bool,
    pub always_elevate: bool,
    pub cache_elevation: bool,
    /// Aktualizace s právy správce bez ptaní přes úlohu Plánovače úloh (admin_task.rs).
    pub admin_task: bool,
    pub allow_custom_args: bool,
    pub allow_pre_post_commands: bool,
    /// „winget“ / „chocolatey“ / „scoop“ → cesta (jen s povolením ve frontendu).
    pub manager_paths: HashMap<String, String>,
}

/// Správci s nastavitelnou cestou: id, název a jméno spustitelného souboru.
const MANAGERS: &[(&str, &str, &str)] = &[("winget", "WinGet", "winget.exe"), ("chocolatey", "Chocolatey", "choco.exe"), ("scoop", "Scoop", "scoop.ps1")];

impl SecurityPolicy {
    /// Jen to, co může platit: cesty ke správcům v povoleném tvaru, u spravovaného počítače
    /// (`DisableCustomCommands`) bez vlastních argumentů, příkazů a cest.
    fn checked(mut self, custom_disabled: bool) -> Self {
        if custom_disabled {
            self.allow_custom_args = false;
            self.allow_pre_post_commands = false;
            self.manager_paths.clear();
        }
        self.manager_paths = MANAGERS
            .iter()
            .filter_map(|(id, ..)| Some((id.to_string(), manager_file(id, self.manager_paths.get(*id)?).ok()?.to_string_lossy().into_owned())))
            .collect();
        self
    }
}

/// Co nové nastavení povoluje navíc.
#[derive(Debug, PartialEq)]
enum Loosened {
    CustomArgs,
    PrePostCommands,
    CacheElevation,
    Elevation,
    /// Nová nebo jiná cesta ke správci (název správce, cesta).
    ManagerPath(&'static str, String),
}

/// Rozdělí změnu nastavení: to, co platí hned (přísnější a nezávadné změny, uvolněné položky zůstanou,
/// jak byly), a co musí potvrdit uživatel.
fn split_change(current: &SecurityPolicy, incoming: &SecurityPolicy) -> (SecurityPolicy, Vec<Loosened>) {
    let mut strict = incoming.clone();
    let mut loosened = Vec::new();
    if incoming.allow_custom_args && !current.allow_custom_args {
        strict.allow_custom_args = false;
        loosened.push(Loosened::CustomArgs);
    }
    if incoming.allow_pre_post_commands && !current.allow_pre_post_commands {
        strict.allow_pre_post_commands = false;
        loosened.push(Loosened::PrePostCommands);
    }
    if incoming.cache_elevation && !current.cache_elevation {
        strict.cache_elevation = false;
        loosened.push(Loosened::CacheElevation);
    }
    if !incoming.elevation_prohibited && current.elevation_prohibited {
        strict.elevation_prohibited = true;
        loosened.push(Loosened::Elevation);
    }
    for (id, label, _) in MANAGERS {
        let (Some(path), old) = (incoming.manager_paths.get(*id), current.manager_paths.get(*id)) else { continue };
        if old.is_some_and(|old| old == path) {
            continue;
        }
        match old {
            Some(old) => strict.manager_paths.insert(id.to_string(), old.clone()),
            None => strict.manager_paths.remove(*id),
        };
        loosened.push(Loosened::ManagerPath(label, path.clone()));
    }
    (strict, loosened)
}

/// Text potvrzovacího dialogu – pevný, z okna aplikace v něm je jen ověřená cesta ke správci.
fn question(texts: &Texts, loosened: &[Loosened]) -> String {
    let mut text = texts.pick("HubGet chce povolit nebezpečná nastavení:", "HubGet wants to allow dangerous settings:").to_string();
    text.push('\n');
    for item in loosened {
        let line = match item {
            Loosened::CustomArgs => texts.pick("vlastní argumenty instalátorů", "custom installer arguments").to_string(),
            Loosened::PrePostCommands => texts.pick("vlastní příkazy před instalací a po ní", "custom commands before and after installation").to_string(),
            Loosened::CacheElevation => texts
                .pick("o práva správce požádat jen jednou – další operace poběží s právy správce bez ptaní", "ask for administrator rights only once – further operations run as administrator without asking")
                .to_string(),
            Loosened::Elevation => texts.pick("operace s právy správce (teď jsou zakázané)", "operations with administrator rights (currently prohibited)").to_string(),
            Loosened::ManagerPath(label, path) => format!("{} {label}: {path}", texts.pick("vlastní program správce", "custom program for")),
        };
        text.push_str(&format!("\n•  {line}"));
    }
    text.push_str("\n\n");
    text.push_str(texts.pick(
        "Pokračujte, jen když jste to právě sami zapnuli v Nastavení. Jinak zvolte Storno.",
        "Continue only if you have just turned this on in Settings yourself. Otherwise choose Cancel.",
    ));
    text
}

/// Platné nastavení a soubor, ve kterém je uložené.
struct Store {
    /// None = zatím žádné (první spuštění, soubor neexistuje).
    policy: RwLock<Option<SecurityPolicy>>,
    file: OnceLock<PathBuf>,
    /// Změny jedna po druhé – i po dobu otevřeného dialogu.
    turn: Mutex<()>,
}

static STORE: Store = Store::new();

impl Store {
    const fn new() -> Self {
        Store { policy: RwLock::new(None), file: OnceLock::new(), turn: Mutex::new(()) }
    }

    /// Načte uložené nastavení (jen poprvé). Poškozený nebo nečitelný soubor = vše vypnuté.
    fn load(&self, file: PathBuf) {
        let stored = match std::fs::read(&file) {
            Ok(bytes) => Some(serde_json::from_slice(&bytes).unwrap_or_default()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
            Err(_) => Some(SecurityPolicy::default()),
        };
        let mut policy = self.policy.write().unwrap_or_else(|e| e.into_inner());
        if self.file.set(file).is_ok() {
            *policy = stored;
        }
    }

    fn current(&self) -> Option<SecurityPolicy> {
        self.policy.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    fn save(&self, policy: &SecurityPolicy) {
        *self.policy.write().unwrap_or_else(|e| e.into_inner()) = Some(policy.clone());
        let Some(file) = self.file.get() else { return };
        // Celý najednou (přejmenováním) – přerušený zápis by jinak nastavení poškodil
        let pending = file.with_extension("tmp");
        let written = file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(&pending, serde_json::to_vec_pretty(policy)?)).and_then(|()| std::fs::rename(&pending, file));
        if let Err(error) = written {
            eprintln!("Nastavení oprávnění se nepodařilo uložit: {error}");
        }
    }

    /// Použije nastavení z frontendu a vrátí to, které opravdu platí. Uvolnění potvrdí `confirm`
    /// (na odpověď se čeká – ne v hlavním vlákně); `tightened` dostane přísnější část změny hned,
    /// ještě před dotazem.
    fn apply(&self, incoming: SecurityPolicy, tightened: impl FnOnce(&SecurityPolicy), confirm: impl FnOnce(&[Loosened]) -> bool) -> SecurityPolicy {
        let _turn = self.turn.lock().unwrap_or_else(|e| e.into_inner());
        let Some(current) = self.current() else {
            self.save(&incoming);
            return incoming;
        };
        let (strict, loosened) = split_change(&current, &incoming);
        if strict != current {
            self.save(&strict);
            tightened(&strict);
        }
        if loosened.is_empty() || !confirm(&loosened) {
            return strict;
        }
        self.save(&incoming);
        incoming
    }
}

/// Načte uložené nastavení – při startu, dřív než vznikne okno aplikace.
pub fn load<R: Runtime>(app: &AppHandle<R>) {
    if let Ok(dir) = app.path().app_local_data_dir() {
        STORE.load(dir.join("security-policy.json"));
    }
}

/// Nastavení z frontendu. Vrací nastavení, které platí – po odmítnutém dialogu zůstanou uvolněné
/// položky, jak byly, ostatní změny se použijí.
#[tauri::command]
pub async fn set_security_policy<R: Runtime>(app: AppHandle<R>, policy: SecurityPolicy) -> Result<SecurityPolicy, String> {
    crate::process::background(move || {
        let incoming = policy.checked(crate::org_policy::get().disable_custom_commands);
        // Povýšený pomocník relace po zpřísnění skončí – mimo toto vlákno, může chvíli dobíhat
        let tightened = |policy: &SecurityPolicy| {
            let policy = policy.clone();
            std::thread::spawn(move || crate::elevation::policy_changed(&policy));
        };
        Ok(STORE.apply(incoming, tightened, |loosened| confirm(&app, question(&Texts::new(), loosened))))
    })
    .await
}

/// Systémový dialog OK / Storno nad oknem HubGetu – text je vždy z backendu. Čeká na odpověď
/// (ne v hlavním vlákně).
pub(crate) fn confirm<R: Runtime>(app: &AppHandle<R>, text: String) -> bool {
    let mut dialog = app.dialog().message(text).title("HubGet").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancel);
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    dialog.blocking_show()
}

/// Aktuální nastavení (kopie – zámek se nedrží během operace). Firemní zásady
/// (org_policy.rs) vlastní argumenty, příkazy a cesty zakážou i proti volbě ve frontendu.
pub fn policy() -> SecurityPolicy {
    #[cfg(test)]
    if let Some(policy) = TEST_POLICY.with_borrow(Clone::clone) {
        return policy;
    }
    STORE.current().unwrap_or_default().checked(crate::org_policy::get().disable_custom_commands)
}

#[cfg(test)]
thread_local! {
    static TEST_POLICY: std::cell::RefCell<Option<SecurityPolicy>> = const { std::cell::RefCell::new(None) };
}

/// Test s vlastním nastavením – jen v tomto vlákně (ostatní testy běží souběžně).
#[cfg(test)]
pub(crate) fn with_policy(policy: SecurityPolicy, test: impl FnOnce()) {
    TEST_POLICY.set(Some(policy));
    test();
    TEST_POLICY.set(None);
}

/// Vlastní cesta ke správci, pokud ji uživatel nastavil a soubor má očekávaný
/// název (`expected` – „winget.exe“, „choco.exe“, „scoop.ps1“…) a existuje.
pub fn manager_path(manager: &str, expected: &[&str]) -> Option<PathBuf> {
    let path = PathBuf::from(policy().manager_paths.get(manager)?);
    let name = path.file_name()?.to_string_lossy().to_ascii_lowercase();
    (expected.contains(&name.as_str()) && path.is_file()).then_some(path)
}

/// Ověří vlastní cestu pro Nastavení: prázdná = výchozí, jinak musí být místní, existovat
/// a mít očekávaný název souboru.
#[tauri::command]
pub async fn check_manager_path(manager: String, path: String) -> Result<(), String> {
    crate::process::background(move || check_path(&manager, &path)).await
}

fn check_path(manager: &str, path: &str) -> Result<(), String> {
    if !manager_file(manager, path)?.is_file() {
        return Err("Soubor neexistuje".into());
    }
    Ok(())
}

/// Cesta ke spustitelnému souboru správce v povoleném tvaru: očekávaný název souboru a jen místní
/// „X:\…“ – ne síťová složka (program by na ní mohl kdykoli vyměnit někdo jiný), cesta zařízení,
/// relativní cesta ani „..“.
fn manager_file(manager: &str, path: &str) -> Result<PathBuf, String> {
    let (_, _, expected) = MANAGERS.iter().find(|(id, ..)| *id == manager).ok_or("Neznámý správce")?;
    let path = Path::new(path.trim().trim_matches('"'));
    let name = path.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    if name != *expected {
        return Err(format!("Očekává se soubor {expected}"));
    }
    let plain = !path.to_string_lossy().contains(|c: char| c.is_control() || r#"<>"|?*/"#.contains(c));
    if !plain || !crate::admin_task::local_path(path) || !local_drive(path) {
        return Err(r"Cesta musí vést na místní disk (C:\…)".into());
    }
    Ok(path.to_path_buf())
}

/// Není cesta „X:\…“ na připojené síťové jednotce? (Odpojený disk nevadí – soubor se jen nenajde.)
pub(crate) fn local_drive(path: &Path) -> bool {
    use windows_sys::Win32::Storage::FileSystem::GetDriveTypeW;
    const DRIVE_REMOTE: u32 = 4;
    let Some(root) = path.to_string_lossy().get(..3).map(|root| root.encode_utf16().chain(Some(0)).collect::<Vec<u16>>()) else { return false };
    // SAFETY: řetězec končí nulou a žije po dobu volání
    unsafe { GetDriveTypeW(root.as_ptr()) != DRIVE_REMOTE }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("hubget-policy-{name}-{}", std::process::id())).join("security-policy.json")
    }

    fn cleanup(file: &Path) {
        let _ = std::fs::remove_dir_all(file.parent().unwrap());
    }

    fn paths(items: &[(&str, &str)]) -> HashMap<String, String> {
        items.iter().map(|(id, path)| (id.to_string(), path.to_string())).collect()
    }

    const NEVER: fn(&[Loosened]) -> bool = |loosened| panic!("bez dotazu: {loosened:?}");

    #[test]
    fn uvolneni_jen_s_potvrzenim() {
        let current = SecurityPolicy { elevation_prohibited: true, ..Default::default() };
        let incoming = SecurityPolicy {
            elevation_prohibited: false,
            always_elevate: true,
            cache_elevation: true,
            admin_task: true,
            allow_custom_args: true,
            allow_pre_post_commands: true,
            manager_paths: paths(&[("winget", r"C:\Tools\winget.exe")]),
        };
        let (strict, loosened) = split_change(&current, &incoming);
        assert_eq!(
            loosened,
            [Loosened::CustomArgs, Loosened::PrePostCommands, Loosened::CacheElevation, Loosened::Elevation, Loosened::ManagerPath("WinGet", r"C:\Tools\winget.exe".into())]
        );
        // Bez potvrzení zůstane uvolněné, jak bylo, zbytek platí
        assert_eq!(strict, SecurityPolicy { elevation_prohibited: true, always_elevate: true, admin_task: true, ..Default::default() });

        // Zpřísnění a stejné nastavení se neptá
        assert_eq!(split_change(&incoming, &current), (current.clone(), vec![]));
        assert_eq!(split_change(&incoming, &incoming), (incoming.clone(), vec![]));
        // Jiná cesta ke správci je uvolnění, odebraná ne
        let moved = SecurityPolicy { manager_paths: paths(&[("winget", r"D:\winget.exe")]), ..incoming.clone() };
        let (strict, loosened) = split_change(&incoming, &moved);
        assert_eq!((strict, loosened), (incoming.clone(), vec![Loosened::ManagerPath("WinGet", r"D:\winget.exe".into())]));
        let removed = SecurityPolicy { manager_paths: HashMap::new(), ..incoming.clone() };
        assert_eq!(split_change(&incoming, &removed), (removed.clone(), vec![]));
    }

    #[test]
    fn ulozene_nastaveni() {
        let file = temp("ulozene");
        cleanup(&file);
        // První spuštění: převezme se jednou bez ptaní
        let first = SecurityPolicy { allow_custom_args: true, cache_elevation: true, ..Default::default() };
        let store = Store::new();
        store.load(file.clone());
        assert_eq!(store.current(), None);
        assert_eq!(store.apply(first.clone(), |_| {}, NEVER), first);

        // Po dalším startu platí uložené ještě dřív, než se frontend ozve
        let store = Store::new();
        store.load(file.clone());
        assert_eq!(store.current(), Some(first.clone()));
        // Druhé načtení už nic nemění
        store.load(temp("jiny"));
        assert_eq!(store.current(), Some(first.clone()));

        // Odmítnuté uvolnění: zbytek změny platí a uloží se
        let mixed = SecurityPolicy { allow_custom_args: false, cache_elevation: true, allow_pre_post_commands: true, ..Default::default() };
        let tightened = std::cell::Cell::new(false);
        let effective = store.apply(mixed.clone(), |strict| tightened.set(!strict.allow_custom_args && !strict.allow_pre_post_commands), |loosened| {
            assert!(tightened.get(), "zpřísnění se ohlásí před dotazem");
            assert_eq!(loosened, [Loosened::PrePostCommands]);
            // Zpřísnění platí už během dotazu
            assert!(!store.current().unwrap().allow_custom_args);
            false
        });
        assert_eq!(effective, SecurityPolicy { cache_elevation: true, ..Default::default() });
        assert_eq!(serde_json::from_slice::<SecurityPolicy>(&std::fs::read(&file).unwrap()).unwrap(), effective);
        // Potvrzené uvolnění
        assert_eq!(store.apply(mixed.clone(), |_| panic!("nic se nezpřísnilo"), |_| true), mixed);
        assert_eq!(serde_json::from_slice::<SecurityPolicy>(&std::fs::read(&file).unwrap()).unwrap(), mixed);
        assert_eq!(store.apply(mixed.clone(), |_| panic!("beze změny"), NEVER), mixed);

        // Poškozený soubor = vše vypnuté a uvolnění se ptá
        for broken in ["", "{", "null", "[]", r#"{"allowCustomArgs":"yes"}"#] {
            std::fs::write(&file, broken).unwrap();
            let store = Store::new();
            store.load(file.clone());
            assert_eq!(store.current(), Some(SecurityPolicy::default()), "{broken:?}");
            assert_eq!(store.apply(first.clone(), |_| {}, |_| false), SecurityPolicy::default());
        }
        cleanup(&file);
    }

    #[test]
    fn zmeny_jedna_po_druhe() {
        let store = Store::new();
        store.apply(SecurityPolicy::default(), |_| {}, NEVER);
        let open = std::sync::atomic::AtomicUsize::new(0);
        std::thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| {
                    store.apply(SecurityPolicy { allow_custom_args: true, ..Default::default() }, |_| {}, |_| {
                        use std::sync::atomic::Ordering;
                        assert_eq!(open.fetch_add(1, Ordering::SeqCst), 0, "dva dialogy najednou");
                        std::thread::sleep(std::time::Duration::from_millis(30));
                        open.fetch_sub(1, Ordering::SeqCst);
                        false
                    });
                });
            }
        });
        assert_eq!(store.current(), Some(SecurityPolicy::default()));
    }

    #[test]
    fn tvar_pro_frontend() {
        let json = serde_json::to_value(SecurityPolicy::default()).unwrap();
        let mut keys: Vec<&str> = json.as_object().unwrap().keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(keys, ["adminTask", "allowCustomArgs", "allowPrePostCommands", "alwaysElevate", "cacheElevation", "elevationProhibited", "managerPaths"]);
    }

    #[test]
    fn cesty_ke_spravcum() {
        let windows = crate::admin_task::trusted::windows_dir().unwrap();
        let drive = windows.to_string_lossy()[..2].to_string();
        assert!(manager_file("winget", &format!(r#" "{drive}\Tools\winget.exe" "#)).is_ok());
        assert!(manager_file("scoop", &format!(r"{drive}\Users\x\scoop\shims\Scoop.ps1")).is_ok());
        assert_eq!(check_path("winget", &format!(r"{drive}\HubGet neexistuje\winget.exe")), Err("Soubor neexistuje".into()));
        for bad in [
            r"\\server\share\winget.exe".to_string(),
            r"\\?\C:\Tools\winget.exe".into(),
            r"\\.\C:\winget.exe".into(),
            r"\\?\UNC\server\share\winget.exe".into(),
            r"Tools\winget.exe".into(),
            r"winget.exe".into(),
            r"\Tools\winget.exe".into(),
            format!(r"{drive}winget.exe"),
            format!(r"{drive}\Tools\..\Users\Public\winget.exe"),
            format!(r"{drive}/Tools/winget.exe"),
            format!("{drive}\\a\nb\\winget.exe"),
            format!(r"{drive}\Tools\evil.exe"),
            format!(r"{drive}\Tools\winget.exe:evil.exe"),
            r"%USERPROFILE%\winget.exe".into(),
            String::new(),
        ] {
            assert!(manager_file("winget", &bad).is_err(), "{bad:?}");
        }
        assert!(manager_file("npm", &format!(r"{drive}\npm.exe")).is_err());

        let given = SecurityPolicy {
            allow_custom_args: true,
            manager_paths: paths(&[("winget", &format!(r"{drive}\Tools\winget.exe")), ("chocolatey", r"\\server\choco.exe"), ("scoop", ""), ("npm", r"C:\npm.exe")]),
            ..Default::default()
        };
        let checked = given.clone().checked(false);
        assert_eq!(checked.manager_paths, paths(&[("winget", &format!(r"{drive}\Tools\winget.exe"))]));
        assert!(checked.allow_custom_args);
        // Firemní zásada DisableCustomCommands zakáže i vlastní cesty
        assert_eq!(given.checked(true), SecurityPolicy::default());
    }

    #[test]
    fn text_dialogu() {
        let items = [Loosened::CustomArgs, Loosened::ManagerPath("Scoop", r"C:\x\scoop.ps1".into())];
        let czech = question(&Texts { czech: true }, &items);
        assert!(czech.contains("•  vlastní argumenty instalátorů\n•  vlastní program správce Scoop: C:\\x\\scoop.ps1") && czech.contains("Storno"));
        let english = question(&Texts { czech: false }, &items);
        assert!(english.contains("•  custom installer arguments\n•  custom program for Scoop: C:\\x\\scoop.ps1") && english.contains("Cancel"));
    }
}
