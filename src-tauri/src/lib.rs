//! Backend HubGetu (Tauri 2).
//!
//! - `system` – architektura a verze Windows,
//! - `cli` – příkaz `hubget` v terminálu (předání příkazu běžícímu HubGetu),
//! - `settings_backup` – záloha nastavení aplikace (AppData) před aktualizací a obnovení při vrácení,
//! - `sandbox` – vyzkoušení aplikace ve Windows Sandboxu (instalátor přes winget download),
//! - `jumplist` – rychlé akce na ikoně v hlavním panelu (Dostupné aktualizace, Aktualizovat vše…),
//! - `apps` – spouštění nainstalovaných aplikací (položky nabídky Start),
//! - `arp` – záznamy Programy a funkce: ověření, že program na disku opravdu je,
//! - `icons` – ikony s mezipamětí na disku (protokol icon://, ikony z EXE),
//! - `leftovers` – zbytky po odinstalaci v AppData (přesun do Koše),
//! - `oauth` – přihlášení v systémovém prohlížeči (návrat na 127.0.0.1),
//! - `secure_store` – šifrované uložení přihlášení (Windows DPAPI),
//! - `tray` – ikona v oznamovací oblasti a běh na pozadí,
//! - `process` – CLI motor (skryté spouštění, výstup po řádcích, zrušení),
//! - `download` – stažení instalátoru předem přes curl.exe s průběhem,
//! - `elevation` – spuštění s právy správce (UAC) přes pomocný proces,
//! - `files` – uložení exportu přes dialog „Uložit jako“,
//! - `powershell` – trvale běžící PowerShell pro modul Microsoft.WinGet.Client,
//! - `operations` – fronta operací nad balíčky,
//! - `progress` – fáze a procenta operace (i když správce průběh nevypisuje),
//! - `winget` – správce balíčků winget,
//! - `choco` – Chocolatey (stav, nainstalované balíčky z jeho manifestů, operace),
//! - `scoop` – Scoop (stav, nainstalované aplikace ze složek Scoopu, operace),
//! - `dev` – správci pro vývojáře (npm, Bun, pip, Cargo, vcpkg, .NET Tool, PowerShell 7 a 5.1),
//! - `security` – oprávnění správce a nebezpečná nastavení (povýšení, vlastní argumenty, cesty),
//! - `running` – běžící procesy aplikace (zavření před aktualizací, když aplikace běží),
//! - `startup` – aplikace po spuštění (registr Run, složky Po spuštění, plánovač, vliv na start),
//! - `tracker` – sledování instalace (snímek disku a registru) pro čisté odinstalování.
//!
//! Správci pro vývojáře přibudou ve stejné podobě.

mod admin_task;
mod apps;
mod arp;
mod caches;
mod cli;
mod choco;
mod dev;
mod disk;
mod dll_search;
mod download;
mod drivers;
mod elevation;
mod games;
mod files;
mod icons;
mod jumplist;
mod leftovers;
mod oauth;
mod offline;
mod operations;
mod org_policy;
mod powershell;
mod package_services;
mod privacy;
mod defender;
mod wake;
mod windows_update;
mod preinstalled;
mod process;
mod progress;
mod publish;
mod restore;
mod running;
mod sandbox;
mod scoop;
mod secure_store;
mod shortcut;
mod security;
mod sensor_access;
mod settings_backup;
mod settings_transfer;
mod signatures;
mod startup;
mod system;
mod tracker;
mod tray;
mod usage;
mod version_info;
mod window_icon;
mod winget;

pub use admin_task::{helper_main as admin_helper_main, manage_main as admin_task_main, ADMIN_HELPER_FLAG, ADMIN_TASK_FLAG};
pub use dll_search::restrict_dll_search;
pub use elevation::{helper_main as elevated_main, session_main as elevated_session_main, ELEVATED_FLAG, ELEVATED_SESSION_FLAG};
pub use leftovers::{elevated_cleanup_main, ELEVATED_CLEANUP_FLAG};
pub use startup::{elevated_startup_main, ELEVATED_STARTUP_FLAG};
pub use restore::{elevated_restore_main, ELEVATED_RESTORE_FLAG};
pub use cli::{cli_main, CLI_FLAG};

/// Příznak spuštění při startu Windows (zapisuje ho tauri-plugin-autostart do registru).
const AUTOSTART_FLAG: &str = "--autostart";

/// Smí okno HubGetu otevřít adresu? Jen samotnou aplikaci (ve vývojové verzi i server z `devUrl`)
/// a stránku hry ve Steamu – cizí stránka by v okně měla přístup k příkazům HubGetu. Odkazy na web
/// otevírá frontend v prohlížeči.
fn navigation_allowed(url: &tauri::Url, dev_url: Option<&tauri::Url>) -> bool {
    let app = match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost") && url.port().is_none(),
        _ => false,
    };
    let dev = dev_url.is_some_and(|dev| matches!(dev.scheme(), "http" | "https") && url.origin() == dev.origin());
    let steam = url.as_str().strip_prefix("steam://nav/games/details/").is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_digit()));
    ((app || dev) && url.username().is_empty() && url.password().is_none()) || steam || url.as_str() == "about:blank"
}

/// Ochrana okna: nastavení oprávnění načtené dřív, než okno vznikne, a jen povolené adresy.
fn guard_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri::Manager;
    tauri::plugin::Builder::new("hubget-guard")
        .setup(|app, _| {
            security::load(app);
            Ok(())
        })
        .on_navigation(|webview, url| navigation_allowed(url, webview.config().build.dev_url.as_ref().filter(|_| tauri::is_dev())))
        .build()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    dll_search::enable_common_controls();
    tauri::Builder::default()
        // Musí být první: druhé spuštění HubGetu jen ukáže už běžící okno
        // (odkaz unibox://, kterým bylo spuštěné, předá běžícímu přes deep-link; příkaz z terminálu – cli.rs)
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            cli::receive(app, &args);
            tray::show_main_window(app)
        }))
        .manage(cli::PendingCommands::default())
        .plugin(guard_plugin())
        // Odkazy unibox:// z webu a sdílených sad – zpracuje je frontend (lib/deepLink.ts)
        .plugin(tauri_plugin_deep_link::init())
        // Otevírání odkazů v systémovém prohlížeči a e-mailovém klientovi
        .plugin(tauri_plugin_opener::init())
        // Systémové dialogy (Uložit jako) – volá je jen backend (files.rs)
        .plugin(tauri_plugin_dialog::init())
        // Aktualizace HubGetu: latest.json z GitHub Releases, ověření podpisu, instalace
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Restart po instalaci aktualizace
        .plugin(tauri_plugin_process::init())
        // Oznámení Windows (výsledky operací, nalezené aktualizace) – podle Nastavení → Oznámení
        .plugin(tauri_plugin_notification::init())
        // Klávesová zkratka Win+Shift+H – zapíná ji frontend podle nastavení (shortcut.rs)
        .plugin(shortcut::plugin())
        // Spouštění při startu Windows – s příznakem, aby se HubGet spustil schovaný u hodin
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![AUTOSTART_FLAG]),
        ))
        // Ikony aplikací s mezipamětí na disku (http://icon.localhost/…)
        .register_asynchronous_uri_scheme_protocol(icons::SCHEME, icons::handle)
        .setup(|app| {
            tray::setup(app.handle())?;
            // Ikona na hlavním panelu v barvě rozhraní (u testovací verze oranžová nebo s oranžovým rámečkem)
            window_icon::setup(app.handle());
            // Testovací verze: „HubGet (test)“ v titulku okna (popisek a ikonu u hodin nastaví tray)
            if tray::is_test_build(app.handle()) {
                use tauri::Manager;
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.set_title(&tray::display_name(app.handle(), "HubGet"));
                }
            }
            // Obsluha odkazů hubget:// a unibox:// (dřívější název) pro tento HubGet (HKCU, bez práv správce). Instalátor ji
            // zapíše sám; tady kvůli vývojové verzi a přenosnému spuštění. Selhání start nezastaví.
            #[cfg(windows)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Err(error) = app.deep_link().register_all() {
                    eprintln!("Odkazy hubget:// a unibox:// se nepodařilo zaregistrovat: {error}");
                }
            }
            // Okno se vytváří skryté: po spuštění s Windows zůstane jen ikona u hodin
            if !std::env::args().any(|arg| arg == AUTOSTART_FLAG) {
                tray::show_main_window(app.handle());
            }
            // Spuštění příkazem z terminálu, když HubGet neběžel
            cli::receive(app.handle(), &std::env::args().collect::<Vec<_>>());
            winget::warm_up();
            std::thread::spawn(settings_backup::recover_interrupted);
            Ok(())
        })
        .on_window_event(tray::on_window_event)
        .invoke_handler(tauri::generate_handler![
            system::system_info,
            apps::start_apps,
            apps::launch_app,
            apps::launch_info,
            apps::launch_installed,
            tray::set_close_to_tray,
            tray::set_tray_labels,
            tray::set_tray_status,
            tray::show_window,
            window_icon::set_window_icon,
            operations::cancel_operation,
            operations::pause_operation,
            download::set_download_limit,
            operations::elevated_batch_begin,
            operations::elevated_batch_end,
            oauth::oauth_listen,
            oauth::oauth_wait,
            oauth::oauth_cancel,
            secure_store::secure_get,
            secure_store::secure_set,
            secure_store::secure_remove,
            files::save_text_file,
            files::reveal_path,
            leftovers::leftover_scan,
            leftovers::remove_leftovers,
            winget::winget_status,
            winget::winget_setup,
            winget::winget_installed,
            winget::winget_search,
            winget::winget_versions,
            winget::winget_cache,
            winget::winget_clear_cache,
            winget::winget_operation,
            winget::prefetch_ahead,
            winget::cancel_prefetch_ahead,
            winget::winget_installer_url,
            choco::choco_outdated,
            choco::choco_status,
            choco::choco_installed,
            choco::choco_search,
            choco::choco_versions,
            choco::choco_setup,
            choco::choco_operation,
            scoop::scoop_status,
            scoop::scoop_installed,
            scoop::scoop_refresh_buckets,
            scoop::scoop_search,
            scoop::scoop_versions,
            scoop::scoop_setup,
            scoop::scoop_own_app,
            scoop::scoop_operation,
            dev::dev_status,
            dev::dev_installed,
            dev::dev_search,
            dev::dev_versions,
            dev::dev_setup,
            dev::dev_operation,
            security::set_security_policy,
            org_policy::get_org_policy,
            security::check_manager_path,
            system::power_network_status,
            system::disk_space,
            system::text_scale_factor,
            system::windows_health,
            system::devolutions_agent_status,
            caches::cache_info,
            cli::take_cli_commands,
            cli::set_cli_command,
            jumplist::set_jump_list,
            sandbox::sandbox_available,
            sandbox::sandbox_try,
            preinstalled::preinstalled_apps,
            drivers::driver_updates,
            drivers::open_driver_updates,
            preinstalled::remove_preinstalled,
            preinstalled::preinstalled_store_page,
            offline::offline_bundle,
            offline::offline_cancel,
            settings_backup::settings_backup,
            settings_backup::settings_backup_version,
            settings_backup::settings_offload_finish,
            settings_backup::settings_restore,
            settings_backup::settings_backups_info,
            settings_backup::settings_backups_clear,
            settings_transfer::settings_transfer_scan,
            settings_transfer::settings_transfer_export,
            settings_transfer::settings_transfer_import,
            caches::clean_cache,
            restore::create_restore_point,
            shortcut::set_global_shortcut,
            signatures::check_signatures,
            usage::app_last_used,
            usage::offload_signals,
            sensor_access::sensor_access,
            sensor_access::open_sensor_settings,
            admin_task::admin_updates_status,
            admin_task::set_admin_updates,
            running::app_processes,
            running::app_file_users,
            running::app_blockers,
            system::session_info,
            system::power_action,
            system::keep_awake,
            privacy::privacy_status,
            privacy::privacy_set,
            defender::set_installer_scan,
            wake::set_wake_task,
            wake::wake_timers,
            windows_update::windows_updates,
            windows_update::install_windows_updates,
            windows_update::open_windows_update,
            running::close_processes,
            running::close_app,
            running::app_close_state,
            running::end_processes,
            startup::startup_items,
            startup::startup_set_enabled,
            startup::startup_delete,
            startup::startup_measure_impact,
            tracker::trace_begin,
            tracker::trace_end,
            tracker::trace_discard,
            tracker::install_traces,
            tracker::forget_trace,
            publish::publish_analyze_installer,
            publish::publish_validate_manifest,
            publish::publish_save_manifest,
            publish::github_device_start,
            publish::github_device_poll,
        ])
        .run(tauri::generate_context!())
        .expect("HubGet se nepodařilo spustit");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn povolene_adresy_okna() {
        let url = |text: &str| tauri::Url::parse(text).unwrap();
        let dev = url("http://localhost:1420");
        for good in ["http://tauri.localhost/", "https://tauri.localhost/index.html#/search?q=x", "tauri://localhost/", "steam://nav/games/details/730", "about:blank"] {
            assert!(navigation_allowed(&url(good), None), "{good}");
        }
        for bad in [
            "https://example.com/",
            "http://tauri.localhost.evil.com/",
            "http://evil.com/tauri.localhost",
            "http://tauri.localhost:8080/",
            "http://user@tauri.localhost/",
            "http://icon.localhost/remote?u=x",
            "http://ipc.localhost/",
            "http://localhost:1420/",
            "tauri://evil/",
            "file:///C:/Windows/win.ini",
            "data:text/html,<script>1</script>",
            "javascript:alert(1)",
            "about:srcdoc",
            "hubget://install",
            "steam://run/730",
            "steam://nav/games/details/",
            "steam://nav/games/details/730/..",
            "steam://nav/games/details/730?x=1",
            "steam://nav/games/details/7a",
            "ms-settings:",
        ] {
            assert!(!navigation_allowed(&url(bad), None), "{bad}");
        }
        // Vývojový server jen ve vývojové verzi a jen přesně podle nastavení
        assert!(navigation_allowed(&url("http://localhost:1420/#/home"), Some(&dev)));
        assert!(!navigation_allowed(&url("http://localhost:1421/"), Some(&dev)) && !navigation_allowed(&url("https://localhost:1420/"), Some(&dev)));
        assert!(!navigation_allowed(&url("https://example.com/"), Some(&dev)));
    }
}
