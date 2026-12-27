import { LOGO_COLORS, LOGO_MARK_PATH, LOGO_PATH, LOGO_RADIUS, LOGO_TEST_COLORS } from "@/lib/logo";
import { isTestBuild } from "@/lib/tauri";

interface HubGetLogoProps {
  /** Velikost v pixelech (logo je čtvercové). */
  size?: number;
  className?: string;
  /** Přístupný popis; bez něj je logo dekorativní. */
  title?: string;
}

/**
 * Logo HubGet – písmeno H, v jehož horní mezeře je šipka stahování. Stejná kresba je
 * v assets/unibox-logo.svg (zdroj ikon aplikace) a pro malé velikosti v assets/unibox-mark.svg
 * a public/favicon.svg. Testovací verze (tauri dev) má oranžový podklad a bílé písmeno –
 * stejně jako ikona okna (assets/unibox-test.svg).
 *
 * S vlastní barvou zvýraznění se přebarví i logo: useTheme nastaví --logo-fill a --logo-fg,
 * bez ní platí barvy z kresby (i v testovací verzi). Stejně se přebarví ikona na hlavním panelu (lib/windowIcon);
 * ikona u hodin zůstává jednobarevná a ikona zástupce na ploše je součástí programu.
 */
export function HubGetLogo({ size = 36, className, title }: HubGetLogoProps) {
  const { background, glyph } = isTestBuild() ? LOGO_TEST_COLORS : LOGO_COLORS;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <rect width="64" height="64" rx={LOGO_RADIUS} fill={`var(--logo-fill, ${background})`} />
      <path d={size < 24 ? LOGO_MARK_PATH : LOGO_PATH} fill={`var(--logo-fg, ${glyph})`} />
    </svg>
  );
}
