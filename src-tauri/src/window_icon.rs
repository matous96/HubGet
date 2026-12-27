//! Ikona okna (hlavní panel, Alt+Tab) v barvě rozhraní.
//!
//! - Bez vlastní barvy zvýraznění platí ikona programu (limetková, u testovací verze oranžová).
//!   S vlastní barvou se logo překreslí do stejných barev, jaké má v okně: posílá je frontend
//!   (`set_window_icon`, hooks/useTheme.ts) při startu a po každé změně barvy nebo motivu.
//! - Barvy se pamatují v souboru vedle dat aplikace, aby ikona seděla hned po spuštění –
//!   frontend se načítá až po ukázání okna a ikona by na chvíli problikla výchozí barvou.
//! - Testovací verze má kolem přebarveného loga oranžový rámeček (stejně jako logo v okně),
//!   ať nejde zaměnit s nainstalovaným HubGetem.
//! - Ikona zástupce (plocha, Start, připnutá na hlavním panelu, dokud HubGet neběží) je součástí
//!   programu a nemění se.

use image::{imageops, RgbaImage};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::image::Image;
use tauri::{AppHandle, Manager, Runtime};

use crate::tray::is_test_build;

/// Logo HubGet 256 × 256 (zdroj `assets/unibox-logo.svg`) a jeho barvy – z nich se pozná, co je
/// podklad a co písmeno. Shodu barev s obrázkem hlídá test.
const LOGO: &[u8] = include_bytes!("../icons/128x128@2x.png");
const LOGO_COLORS: IconColors = IconColors { background: Rgb([0xC5, 0xF0, 0x4A]), glyph: Rgb([0x12, 0x15, 0x0F]) };

/// Ikona okna testovací verze: oranžové logo s bílým H (zdroj `assets/unibox-test.svg`).
const TEST_LOGO: &[u8] = include_bytes!("../icons/window-test.png");
const TEST_FRAME: Rgb = Rgb([0xEA, 0x58, 0x0C]);
/// Podíl loga uvnitř oranžového rámečku testovací verze.
const FRAMED_LOGO: f32 = 0.8;

/// Barva #rrggbb; cokoli jiného se odmítne už při čtení.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(try_from = "String", into = "String")]
struct Rgb([u8; 3]);

impl TryFrom<String> for Rgb {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        let invalid = || "barva není ve tvaru #rrggbb".to_string();
        let digits = text.strip_prefix('#').filter(|d| d.len() == 6 && d.bytes().all(|b| b.is_ascii_hexdigit())).ok_or_else(invalid)?;
        let value = u32::from_str_radix(digits, 16).map_err(|_| invalid())?;
        let [_, r, g, b] = value.to_be_bytes();
        Ok(Rgb([r, g, b]))
    }
}

impl From<Rgb> for String {
    fn from(Rgb([r, g, b]): Rgb) -> String {
        format!("#{r:02x}{g:02x}{b:02x}")
    }
}

/// Barvy loga: podklad a písmeno.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
pub struct IconColors {
    background: Rgb,
    glyph: Rgb,
}

/// Barvy, které okno právě má (None = ikona programu).
static CURRENT: Mutex<Option<IconColors>> = Mutex::new(None);

/// Ikona při startu, ještě před ukázáním okna: naposledy použité barvy, u testovací verze
/// i bez nich její oranžová ikona.
pub fn setup<R: Runtime>(app: &AppHandle<R>) {
    let colors = saved_path(app).and_then(|path| load(&path));
    if colors.is_some() || is_test_build(app) {
        if let Err(error) = apply(app, colors) {
            eprintln!("Ikonu okna se nepodařilo nastavit: {error}");
        }
    }
}

/// Přebarví ikonu okna podle vlastní barvy rozhraní; bez barev vrátí ikonu programu.
#[tauri::command]
pub fn set_window_icon<R: Runtime>(app: AppHandle<R>, colors: Option<IconColors>) -> Result<(), String> {
    if *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) == colors {
        return Ok(());
    }
    apply(&app, colors)?;
    save(&saved_path(&app).ok_or("úložiště aplikace není dostupné")?, colors)
}

fn apply<R: Runtime>(app: &AppHandle<R>, colors: Option<IconColors>) -> Result<(), String> {
    let window = app.get_webview_window("main").ok_or("hlavní okno chybí")?;
    let test = is_test_build(app);
    let size = icon_size();
    let icon = match (colors, test) {
        (None, false) => app.default_window_icon().cloned().ok_or("ikona programu chybí")?,
        (None, true) => to_image(scaled(&decode(TEST_LOGO)?, size)),
        (Some(colors), test) => to_image(render(&decode(LOGO)?, colors, size, test)),
    };
    window.set_icon(icon).map_err(|e| e.to_string())?;
    *CURRENT.lock().unwrap_or_else(|e| e.into_inner()) = colors;
    Ok(())
}

fn saved_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|dir| dir.join("window-icon.json"))
}

/// Poškozený nebo chybějící soubor = ikona programu; frontend pošle správné barvy po načtení.
fn load(path: &Path) -> Option<IconColors> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

fn save(path: &Path, colors: Option<IconColors>) -> Result<(), String> {
    let Some(colors) = colors else {
        return match std::fs::remove_file(path) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error.to_string()),
            _ => Ok(()),
        };
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(path, serde_json::to_vec(&colors).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

fn decode(png: &[u8]) -> Result<RgbaImage, String> {
    Ok(image::load_from_memory(png).map_err(|e| e.to_string())?.to_rgba8())
}

fn to_image(icon: RgbaImage) -> Image<'static> {
    let (width, height) = icon.dimensions();
    Image::new_owned(icon.into_raw(), width, height)
}

/// Zmenší předlohu přesně na velikost ikon Windows – hlavní panel ji pak neškáluje z 256 px.
fn scaled(master: &RgbaImage, size: u32) -> RgbaImage {
    imageops::resize(master, size, size, imageops::FilterType::Lanczos3)
}

/// Logo v zadaných barvách a velikosti; testovací verze ho má menší v oranžovém rámečku.
fn render(logo: &RgbaImage, colors: IconColors, size: u32, test: bool) -> RgbaImage {
    let icon = recolor(logo, colors);
    if !test {
        return scaled(&icon, size);
    }
    let mut framed = scaled(&recolor(logo, IconColors { background: TEST_FRAME, glyph: TEST_FRAME }), size);
    // Stejný okraj ze všech stran
    let margin = ((size as f32 * (1.0 - FRAMED_LOGO) / 2.0).round() as u32).max(1);
    imageops::overlay(&mut framed, &scaled(&icon, size - 2 * margin), margin.into(), margin.into());
    framed
}

/// Přebarví logo: podíl podkladu a písmene v bodu (i na vyhlazené hraně) se pozná z červené
/// složky, ve které se obě barvy loga výrazně liší.
fn recolor(logo: &RgbaImage, colors: IconColors) -> RgbaImage {
    let (from, to) = (LOGO_COLORS.glyph.0[0] as f32, LOGO_COLORS.background.0[0] as f32);
    let mut icon = logo.clone();
    for pixel in icon.pixels_mut() {
        // Průhledný roh nese barvu podkladu, ať zmenšení neudělá kolem ikony tmavý lem
        let share = if pixel[3] == 0 { 1.0 } else { ((pixel[0] as f32 - from) / (to - from)).clamp(0.0, 1.0) };
        for channel in 0..3 {
            let (glyph, background) = (colors.glyph.0[channel] as f32, colors.background.0[channel] as f32);
            pixel[channel] = (glyph + (background - glyph) * share).round() as u8;
        }
    }
    icon
}

/// Velikost velkých ikon Windows (32 px × měřítko) v pixelech.
#[cfg(windows)]
fn icon_size() -> u32 {
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CXICON};
    // SAFETY: GetSystemMetrics jen čte systémovou hodnotu
    let size = unsafe { GetSystemMetrics(SM_CXICON) };
    if (16..=256).contains(&size) { size as u32 } else { 48 }
}

#[cfg(not(windows))]
fn icon_size() -> u32 {
    48
}

#[cfg(test)]
mod tests {
    use super::*;

    const BLUE: IconColors = IconColors { background: Rgb([0x25, 0x63, 0xEB]), glyph: Rgb([0xFF, 0xFF, 0xFF]) };

    fn close(pixel: &image::Rgba<u8>, Rgb(color): Rgb) -> bool {
        pixel[3] == 255 && (0..3).all(|i| pixel[i].abs_diff(color[i]) <= 2)
    }

    /// Bod na mřížce loga 64 × 64 (střed políčka).
    fn at(icon: &RgbaImage, x: f32, y: f32) -> &image::Rgba<u8> {
        let scale = icon.width() as f32 / 64.0;
        icon.get_pixel((x * scale) as u32, (y * scale) as u32)
    }

    #[test]
    fn logo_colors_match_the_picture() {
        let logo = decode(LOGO).unwrap();
        // Přebarvení do vlastních barev loga nesmí nic změnit – jinak konstanty neodpovídají obrázku
        let same = recolor(&logo, LOGO_COLORS);
        for (a, b) in logo.pixels().zip(same.pixels()).filter(|(a, _)| a[3] == 255) {
            assert!((0..3).all(|i| a[i].abs_diff(b[i]) <= 2), "{a:?} → {b:?}");
        }
        assert!(close(at(&logo, 32.0, 6.0), LOGO_COLORS.background));
        assert!(close(at(&logo, 18.0, 40.0), LOGO_COLORS.glyph));
    }

    #[test]
    fn icon_takes_the_accent_color() {
        let logo = decode(LOGO).unwrap();
        for size in [32, 40, 48, 64] {
            let icon = render(&logo, BLUE, size, false);
            assert_eq!(icon.dimensions(), (size, size));
            assert!(close(at(&icon, 32.0, 6.0), BLUE.background), "podklad, velikost {size}");
            assert!(close(at(&icon, 18.0, 40.0), BLUE.glyph), "písmeno, velikost {size}");
            assert_eq!(icon.get_pixel(0, 0)[3], 0, "roh zůstává průhledný");
            // Vyhlazené rohy nemají tmavý ani cizí lem
            for pixel in icon.pixels().filter(|p| p[3] > 32) {
                assert!(pixel[2] >= 0xD8, "cizí barva {pixel:?} ve velikosti {size}");
            }
        }
    }

    #[test]
    fn test_build_keeps_an_orange_frame() {
        let logo = decode(LOGO).unwrap();
        for size in [32, 48, 64] {
            let icon = render(&logo, BLUE, size, true);
            assert_eq!(icon.dimensions(), (size, size));
            for (x, y) in [(size / 2, 1), (1, size / 2), (size / 2, size - 2), (size - 2, size / 2)] {
                assert!(close(icon.get_pixel(x, y), TEST_FRAME), "rámeček v {x}, {y} ve velikosti {size}");
            }
            assert!(close(at(&icon, 32.0, 11.0), BLUE.background), "podklad, velikost {size}");
        }
        // Náhled pro kontrolu očima: HUBGET_ICON_PREVIEW=<složka> cargo test window_icon
        if let Some(dir) = std::env::var_os("HUBGET_ICON_PREVIEW") {
            for (name, test) in [("app", false), ("test", true)] {
                render(&logo, BLUE, 48, test).save(Path::new(&dir).join(format!("window-{name}-48.png"))).unwrap();
            }
        }
    }

    #[test]
    fn only_plain_hex_colors() {
        let read = |text: &str| serde_json::from_str::<IconColors>(text);
        assert_eq!(read(r##"{"background":"#2563EB","glyph":"#ffffff"}"##).unwrap(), BLUE);
        for bad in ["2563eb", "#256", "#2563ebff", "#+563eb", "#é63eb", "red", ""] {
            assert!(read(&format!(r##"{{"background":"{bad}","glyph":"#ffffff"}}"##)).is_err(), "{bad}");
        }
    }

    #[test]
    fn colors_survive_a_restart() {
        let dir = std::env::temp_dir().join(format!("hubget-window-icon-{}", std::process::id()));
        let path = dir.join("window-icon.json");
        assert_eq!(load(&path), None);
        save(&path, Some(BLUE)).unwrap();
        assert_eq!(load(&path), Some(BLUE));
        std::fs::write(&path, "{poškozený").unwrap();
        assert_eq!(load(&path), None);
        // Návrat na výchozí barvu soubor smaže, a podruhé nevadí, že už není
        save(&path, None).unwrap();
        save(&path, None).unwrap();
        assert!(!path.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
