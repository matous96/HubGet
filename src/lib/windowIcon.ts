/**
 * Ikona okna na hlavním panelu a v Alt+Tab v barvě rozhraní (src-tauri/src/window_icon.rs):
 * stejné barvy, jaké má logo v okně. `null` = výchozí ikona programu.
 */
import { invoke } from "@tauri-apps/api/core";
import type { accentColors } from "./color";
import { isTauri } from "./tauri";

/** Při tažení ve výběru barvy se barva mění mnohokrát za sekundu – ikona se překreslí až po ustálení (ms). */
const SETTLE_MS = 150;

let timer: ReturnType<typeof setTimeout> | undefined;

export function syncWindowIcon(colors: ReturnType<typeof accentColors>) {
  if (!isTauri()) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    invoke("set_window_icon", { colors: colors && { background: colors.fill, glyph: colors.ink } }).catch((error) =>
      console.warn("[HubGet] Ikona na hlavním panelu:", error),
    );
  }, SETTLE_MS);
}
