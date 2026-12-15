//! Knihovny (DLL) jen ze systémových složek.
//!
//! HubGet je nainstalovaný ve složce uživatele, kam smí zapisovat každý jeho program, a s právy
//! správce spouští sám sebe (elevation.rs). Windows přitom knihovny hledá nejdřív ve složce
//! programu – podstrčená `version.dll` by běžela s právy správce. Ochrana má tři části, samotná
//! žádná nestačí:
//!
//! 1. build.rs: přímé importy se hledají jen v System32 (`/DEPENDENTLOADFLAG`). Na jejich další
//!    závislosti se to nevztahuje, proto se knihovny kromě jádra Windows načítají až při použití
//!    (`/DELAYLOAD`),
//! 2. [`restrict_dll_search`] jako první příkaz `main` omezí na System32 všechno další,
//! 3. manifest bez závislosti na Common-Controls – přes ni by šlo souborem `unibox.exe.config`
//!    podvrhnout i knihovny načítané před `main`. Okno si je zapne v [`enable_common_controls`].
//!    Úplně chybět manifest nesmí, jinak Windows bere knihovny ze složky `unibox.exe.local`.
//!
//! Hlídá to test tests/dll_search.rs.

/// Knihovny hledat jen v System32 (ne ve složce programu, aktuální složce ani v PATH).
/// Musí být první příkaz `main` – dřív než se použije jakákoli zpožděně načítaná knihovna.
/// Vrátí false, když se omezení nepodařilo nastavit – HubGet pak nesmí pokračovat.
#[must_use]
pub fn restrict_dll_search() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::System::LibraryLoader::{SetDefaultDllDirectories, LOAD_LIBRARY_SEARCH_SYSTEM32};
        // SAFETY: jen nastavení hledání knihoven pro tento proces
        unsafe { SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32) != 0 }
    }
    #[cfg(not(windows))]
    true
}

/// Ovládací prvky Windows verze 6 (comctl32 ze složky WinSxS) pro okno HubGetu – bez nich mají
/// systémové dialogy starý vzhled a chybí funkce `TaskDialogIndirect`, kterou Tauri volá. Závislost
/// se bere z manifestu systémové `shell32.dll`, vlastní ji kvůli bezpečnosti mít nesmí (viz výše).
/// Volat na hlavním vlákně před vytvořením okna; vlákna spuštěná z něj kontext zdědí.
#[cfg(windows)]
pub fn enable_common_controls() {
    use windows_sys::Win32::Foundation::{GetLastError, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::ApplicationInstallationAndServicing::{ActivateActCtx, CreateActCtxW, ACTCTXW};
    use windows_sys::Win32::System::SystemInformation::GetSystemDirectoryW;

    const ACTCTX_FLAG_RESOURCE_NAME_VALID: u32 = 8;
    /// Manifest s Common-Controls 6 v prostředcích shell32.dll
    const SHELL_MANIFEST: usize = 124;

    let mut source = [0u16; 320];
    let name: Vec<u16> = "\\shell32.dll\0".encode_utf16().collect();
    // SAFETY: zápis do vlastního pole se správnou délkou
    let length = unsafe { GetSystemDirectoryW(source.as_mut_ptr(), (source.len() - name.len()) as u32) } as usize;
    if length == 0 || length + name.len() > source.len() {
        return;
    }
    source[length..length + name.len()].copy_from_slice(&name);

    // SAFETY: vynulovaná struktura s ukazatelem na řetězec, který žije do konce funkce; kontext
    // zůstává aktivní do konce procesu, proto se neuvolňuje
    unsafe {
        let mut context: ACTCTXW = std::mem::zeroed();
        context.cbSize = std::mem::size_of::<ACTCTXW>() as u32;
        context.dwFlags = ACTCTX_FLAG_RESOURCE_NAME_VALID;
        context.lpSource = source.as_ptr();
        context.lpResourceName = SHELL_MANIFEST as *const u16;
        let handle = CreateActCtxW(&context);
        let mut cookie = 0;
        if handle == INVALID_HANDLE_VALUE || ActivateActCtx(handle, &mut cookie) == 0 {
            eprintln!("Ovládací prvky Windows se nepodařilo zapnout (chyba {})", GetLastError());
        }
    }
}
