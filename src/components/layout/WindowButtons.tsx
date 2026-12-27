import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/**
 * Tlačítka okna v pravém horním rohu (okno nemá systémové dekorace, viz `decorations: false`
 * v tauri.conf.json): minimalizace, maximalizace / obnovení a zavření ve stylu Windows 11
 * (glyfy systémového písma Segoe Fluent Icons).
 *
 * - Leží v jedné řadě s logem (Sidebar) a vyhledáváním (TopBar), samostatná titulková lišta není.
 *   Prázdná místa v té řadě jsou zóna pro přetahování okna (`data-tauri-drag-region`), dvojklik
 *   okno maximalizuje / obnoví. V úzkém okně jde vyhledávání pod tlačítka.
 * - Zavření okna podle nastavení HubGet jen schová do oznamovací oblasti
 *   (řeší backend, tray.rs).
 */
export function WindowButtons() {
  const { t } = useTranslation();
  const [maximized, setMaximized] = useState(false);
  const [focused, setFocused] = useState(true);

  useEffect(() => {
    const window = getCurrentWindow();
    const sync = () => void window.isMaximized().then(setMaximized);
    sync();
    const unlisten = [window.onResized(sync), window.onFocusChanged(({ payload }) => setFocused(payload))];
    return () => unlisten.forEach((promise) => void promise.then((stop) => stop()));
  }, []);

  // Kliknutí do přetahovací plochy nebere fokus (Tauri mu ruší výchozí chování). Pole ho ztratí tady,
  // jako při kliknutí kamkoli jinam – jinak by pod vyhledáváním zůstaly otevřené návrhy.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const onDragRegion = e.target instanceof Element && e.target.hasAttribute("data-tauri-drag-region");
      if (onDragRegion && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, []);

  const window = getCurrentWindow();

  return (
    <div className={cn("absolute top-0 right-0 z-20 flex transition-opacity select-none", !focused && "opacity-50")}>
      <CaptionButton label={t("titleBar.minimize")} onClick={() => void window.minimize()}>
        {""}
      </CaptionButton>
      <CaptionButton
        label={maximized ? t("titleBar.restore") : t("titleBar.maximize")}
        onClick={() => void window.toggleMaximize()}
      >
        {maximized ? "" : ""}
      </CaptionButton>
      <CaptionButton label={t("titleBar.close")} danger onClick={() => void window.close()}>
        {""}
      </CaptionButton>
    </div>
  );
}

/** Tlačítko 46 px široké jako ve Windows 11, vysoké jako horní řada okna (v úzkém okně 32 px). */
function CaptionButton({
  label,
  danger,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "flex h-14 w-[46px] items-center justify-center text-[10px] text-fg/80 transition-colors max-[900px]:h-8",
        danger ? "hover:bg-[#c42b1c] hover:text-white active:bg-[#c42b1c]/80" : "hover:bg-fg/10 active:bg-fg/5",
      )}
      style={{ fontFamily: '"Segoe Fluent Icons", "Segoe MDL2 Assets"' }}
    >
      {children}
    </button>
  );
}
