/// Knihovny, které se načtou až při prvním použití, tedy po omezení hledání na System32 v `main`
/// (dll_search.rs) – všechny kromě jádra Windows, generátoru náhodných čísel a runtime C. Nestačí vynechat KnownDLLs: i ty si
/// při načtení mohou vyžádat další knihovnu, kterou Windows hledá nejdřív ve složce programu
/// (advapi32 → cryptbase). Chybějící knihovnu ohlásí test tests/dll_search.rs.
const DELAY_LOADED: &[&str] = &[
    "advapi32.dll",
    "api-ms-win-core-winrt-error-l1-1-0.dll",
    "api-ms-win-core-winrt-l1-1-0.dll",
    "bcrypt.dll",
    "combase.dll",
    "comctl32.dll",
    "crypt32.dll",
    "dwmapi.dll",
    "gdi32.dll",
    "imm32.dll",
    "msi.dll",
    "ole32.dll",
    "oleaut32.dll",
    "powrprof.dll",
    "rstrtmgr.dll",
    "shell32.dll",
    "shlwapi.dll",
    "user32.dll",
    "version.dll",
    "wintrust.dll",
    "ws2_32.dll",
];

fn main() {
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        // Přímé importy HubGetu hledat jen v System32 (LOAD_LIBRARY_SEARCH_SYSTEM32)
        println!("cargo:rustc-link-arg-bins=/DEPENDENTLOADFLAG:0x800");
        for library in DELAY_LOADED {
            println!("cargo:rustc-link-arg-bins=/DELAYLOAD:{library}");
        }
        println!("cargo:rustc-link-arg-bins=delayimp.lib");
    }

    // Vlastní manifest místo výchozího z tauri-build: nesmí mít závislost na žádném sestavení
    // (Common-Controls). Tu jde souborem `unibox.exe.config` vedle programu přesměrovat na
    // podvržené sestavení, které nahradí libovolnou knihovnu včetně KnownDLLs ještě před `main`.
    // Vynechat ho ale nejde – bez manifestu Windows bere knihovny ze složky `unibox.exe.local`.
    // Ovládací prvky verze 6 si okno zapne samo – dll_search::enable_common_controls.
    let windows = tauri_build::WindowsAttributes::new_without_app_manifest().app_manifest(include_str!("windows-app-manifest.xml"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).expect("sestavení Tauri selhalo");
}
