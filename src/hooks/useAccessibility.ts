/**
 * Přístupnost (Nastavení → Vzhled → Přístupnost) uplatněná na <html>:
 *  - velikost textu: na desktopu zoom WebView2 (celé okno i zalomení rozvržení, automaticky i podle
 *    velikosti okna – lib/windowScale.ts), v prohlížeči
 *    kořenová velikost písma (rem – Tailwind); „Podle Windows“ vezme Velikost textu z Nastavení
 *    Windows (system.rs text_scale_factor) – WebView2 ji sám neuplatní; změna ve Windows se
 *    projeví po návratu do okna HubGetu,
 *  - omezit animace: třída `reduce-motion` (styles/index.css) a MotionConfig v Layoutu; „Podle
 *    Windows“ řídí Efekty animace (prefers-reduced-motion),
 *  - podtržené odkazy: třída `underline-links`.
 * Vysoký kontrast Windows (motivy kontrastu) řeší CSS sám (@media (forced-colors: active)).
 */
import { useQuery } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState } from "react";
import { isTauri } from "@/lib/tauri";
import { windowScale } from "@/lib/windowScale";
import { useSettings } from "@/store/settings";

/** Velikost textu z Windows v procentech (100 = výchozí). */
export function useWindowsTextScale(enabled: boolean): number {
  const { data } = useQuery({
    queryKey: ["text-scale-factor"],
    queryFn: () => invoke<number>("text_scale_factor"),
    enabled: enabled && isTauri(),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  return data ?? 100;
}

/** Změna šířky okna, která už není tažení za okraj, ale maximalizace nebo obnovení (fyzické pixely). */
const WINDOW_JUMP = 300;
/** Nižší okno není skutečné – nejmenší povolené má 640 (minHeight v tauri.conf.json). */
const MIN_HEIGHT = 300;

/**
 * Měřítko podle velikosti okna. Velikost se bere od Windows (ne innerWidth – tu by měnil i samotný
 * zoom). Maximalizace se projeví hned, tažení za okraj až po puštění, ať rozhraní neposkakuje.
 */
function useWindowScale(enabled: boolean): number {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    if (!enabled || !isTauri()) return;
    const current = getCurrentWindow();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastWidth = 0;
    let stopped = false;
    const update = async () => {
      const [size, factor] = await Promise.all([current.innerSize(), current.scaleFactor()]);
      // Minimalizované okno hlásí jen zbytek titulku (215 × 26) – měřítko zůstane, ať po obnovení neposkočí
      if (stopped || size.height / factor < MIN_HEIGHT) return;
      lastWidth = size.width;
      setScale(windowScale(size.width / factor, size.height / factor));
    };
    const refresh = () => void update().catch(() => undefined);
    const later = (width?: number) => {
      clearTimeout(timer);
      if (width && lastWidth && Math.abs(width - lastWidth) > WINDOW_JUMP) refresh();
      else timer = setTimeout(refresh, 200);
    };
    refresh();
    const unlisten = [current.onResized(({ payload }) => later(payload.width)), current.onScaleChanged(() => later())];
    return () => {
      stopped = true;
      clearTimeout(timer);
      unlisten.forEach((promise) => void promise.then((stop) => stop()));
    };
  }, [enabled]);
  return enabled ? scale : 1;
}

/** Násobek velikosti písma okna (1 = výchozí 16 px): pevně zvolený, nebo podle Windows a velikosti okna. */
export function useTextScale(): number {
  const scale = useSettings((s) => s.textScale);
  const auto = scale === "system";
  const windows = useWindowsTextScale(auto);
  const fromWindow = useWindowScale(auto);
  return auto ? (windows / 100) * fromWindow : scale;
}

export function useAccessibility() {
  const scale = useTextScale();
  const motion = useSettings((s) => s.motion);
  const underline = useSettings((s) => s.underlineLinks);

  useEffect(() => {
    // Desktop: zvětšení celého okna jako zoom prohlížeče – zvětší se i šířka zalomení rozvržení
    // (breakpointy), takže se horní lišta a mřížky přeskládají místo přetečení. Písmo kořene by
    // breakpointy neposunulo (media queries v rem počítají s výchozími 16 px).
    if (isTauri()) {
      void getCurrentWebview()
        .setZoom(scale)
        .catch(() => undefined);
      return;
    }
    const root = document.documentElement;
    if (scale === 1) root.style.removeProperty("font-size");
    else root.style.fontSize = `${Math.round(scale * 100)}%`;
  }, [scale]);

  useEffect(() => {
    document.documentElement.classList.toggle("reduce-motion", motion === "reduce");
  }, [motion]);

  useEffect(() => {
    document.documentElement.classList.toggle("underline-links", underline);
  }, [underline]);
}
