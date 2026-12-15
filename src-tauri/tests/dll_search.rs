//! HubGet spuštěný s právy správce nesmí načíst knihovnu ze své složky (viz src/dll_search.rs).
//!
//! Část testů podstrčí vedle kopie HubGetu prázdné soubory pojmenované jako knihovny Windows –
//! kdyby některou načetl před `main`, vůbec se nespustí. Zbytek kontroluje samotný soubor programu:
//! knihovna načtená až za běhu by pokusem neprošla vidět a KnownDLLs se liší podle verze Windows.
#![cfg(windows)]

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

const EXE: &str = env!("CARGO_BIN_EXE_unibox");
/// Pomocník skončí hned po spuštění, protože nerozumí zadání (ERROR_INVALID_PARAMETER).
const HELPER_ENDED: i32 = 87;
/// Knihovny, které se smí načíst před `main`.
const STATIC_IMPORTS: &[&str] = &["kernel32.dll", "ntdll.dll", "bcryptprimitives.dll"];
/// … a sady API (schéma Windows je překládá samo, soubor se nehledá).
const STATIC_API_SETS: &[&str] = &["api-ms-win-crt-", "api-ms-win-core-synch-"];

extern "system" {
    fn SetErrorMode(mode: u32) -> u32;
}

/// Kopie HubGetu ve vlastní složce, po testu se smaže.
struct Copy(PathBuf);

impl Copy {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("hubget-dll-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        fs::copy(EXE, dir.join("unibox.exe")).unwrap();
        Self(dir)
    }

    /// Spustí povýšený režim (bez povýšení) se složkou HubGetu jako aktuální.
    fn run_helper(&self) -> Option<i32> {
        const SEM_FAILCRITICALERRORS: u32 = 1;
        // SAFETY: jen potlačí okno „Chybná bitová kopie“, které by test zastavilo (potomek nastavení zdědí)
        unsafe { SetErrorMode(SEM_FAILCRITICALERRORS) };
        let status = Command::new(self.0.join("unibox.exe")).args(["--unibox-elevated", "test"]).current_dir(&self.0).status();
        status.ok().and_then(|status| status.code())
    }
}

impl Drop for Copy {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Prázdný soubor za každou knihovnu v System32.
fn plant_system_libraries(dir: &Path) {
    let system = Path::new(&std::env::var_os("SystemRoot").unwrap()).join("System32");
    let mut count = 0;
    for entry in fs::read_dir(system).unwrap().flatten() {
        let name = entry.file_name();
        if Path::new(&name).extension().is_some_and(|e| e.eq_ignore_ascii_case("dll")) {
            fs::write(dir.join(name), b"").unwrap();
            count += 1;
        }
    }
    assert!(count > 1000);
}

#[test]
fn helper_ignores_libraries_in_its_folder() {
    let copy = Copy::new("folder");
    plant_system_libraries(&copy.0);
    assert_eq!(copy.run_helper(), Some(HELPER_ENDED));
}

/// Složku `unibox.exe.local` Windows bere v úvahu jen u programu bez manifestu.
#[test]
fn helper_ignores_local_redirection() {
    let copy = Copy::new("local");
    let local = copy.0.join("unibox.exe.local");
    fs::create_dir_all(&local).unwrap();
    plant_system_libraries(&local);
    assert_eq!(copy.run_helper(), Some(HELPER_ENDED));
}

/// `unibox.exe.config` nesmí mít co přesměrovat – manifest HubGetu nezávisí na žádném sestavení.
#[test]
fn helper_ignores_redirected_assembly() {
    let copy = Copy::new("assembly");
    let identity = r#"type="win32" name="Microsoft.Windows.Common-Controls" processorArchitecture="amd64" publicKeyToken="6595b64144ccf1df""#;
    fs::write(
        copy.0.join("unibox.exe.config"),
        format!(
            r#"<configuration><windows><assemblyBinding xmlns="urn:schemas-microsoft-com:asm.v1"><dependentAssembly><assemblyIdentity {identity}/><bindingRedirect oldVersion="6.0.0.0" newVersion="99.0.0.0"/></dependentAssembly></assemblyBinding></windows></configuration>"#
        ),
    )
    .unwrap();
    let assembly = copy.0.join("Microsoft.Windows.Common-Controls");
    fs::create_dir_all(&assembly).unwrap();
    // bcryptprimitives.dll HubGet načítá před `main` – na ní by se přesměrování projevilo
    let libraries = ["bcryptprimitives.dll", "comctl32.dll"];
    for name in libraries {
        fs::write(assembly.join(name), b"").unwrap();
    }
    let files: String = libraries.iter().map(|name| format!(r#"<file name="{name}"/>"#)).collect();
    fs::write(
        assembly.join("Microsoft.Windows.Common-Controls.manifest"),
        format!(r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity {identity} version="99.0.0.0"/>{files}</assembly>"#),
    )
    .unwrap();
    assert_eq!(copy.run_helper(), Some(HELPER_ENDED));
}

/// Soubor programu (PE32+) – jen to, co je potřeba ke kontrole importů.
struct Pe(Vec<u8>);

impl Pe {
    fn number(&self, at: usize, bytes: usize) -> usize {
        self.0[at..at + bytes].iter().rev().fold(0, |value, byte| value << 8 | *byte as usize)
    }

    fn header(&self) -> usize {
        self.number(0x3c, 4)
    }

    /// Pozice v souboru podle adresy v paměti (tabulka sekcí).
    fn offset(&self, rva: usize) -> usize {
        let sections = self.header() + 24 + self.number(self.header() + 20, 2);
        (0..self.number(self.header() + 6, 2))
            .map(|index| sections + index * 40)
            .find_map(|s| {
                let (start, size) = (self.number(s + 12, 4), self.number(s + 16, 4));
                (start..start + size).contains(&rva).then(|| rva - start + self.number(s + 20, 4))
            })
            .unwrap()
    }

    /// Pozice tabulky z adresáře dat (1 = importy, 10 = nastavení zavaděče).
    fn directory(&self, index: usize) -> usize {
        self.offset(self.number(self.header() + 24 + 112 + index * 8, 4))
    }

    fn imports(&self) -> Vec<String> {
        (self.directory(1)..)
            .step_by(20)
            .map(|entry| self.number(entry + 12, 4))
            .take_while(|name| *name != 0)
            .map(|name| self.0[self.offset(name)..].iter().take_while(|byte| **byte != 0).map(|byte| byte.to_ascii_lowercase() as char).collect())
            .collect()
    }
}

/// Novou knihovnu je potřeba přidat do DELAY_LOADED v build.rs.
#[test]
fn only_core_libraries_load_before_main() {
    let pe = Pe(fs::read(EXE).unwrap());
    let imports = pe.imports();
    assert!(imports.contains(&"kernel32.dll".to_string()));
    let unexpected: Vec<_> = imports
        .iter()
        .filter(|name| !STATIC_IMPORTS.contains(&name.as_str()) && !STATIC_API_SETS.iter().any(|set| name.starts_with(set)))
        .collect();
    assert!(unexpected.is_empty(), "přidat do DELAY_LOADED v build.rs: {unexpected:?}");
    // DependentLoadFlags = LOAD_LIBRARY_SEARCH_SYSTEM32
    assert_eq!(pe.number(pe.directory(10) + 78, 2), 0x800);
}

/// Bez omezení hledání by se zpožděně načítané knihovny hledaly ve složce programu.
#[test]
fn main_restricts_search_first() {
    let body = include_str!("../src/main.rs").split_once("fn main() {").unwrap().1;
    let first = body.lines().map(str::trim).find(|line| !line.is_empty() && !line.starts_with("//"));
    assert_eq!(first, Some("if !unibox_lib::restrict_dll_search() {"));
}
