import { useBrandPalette } from "@/hooks/useBrandPalette";
import { COLOR_TRANSITION } from "@/lib/color";
import { tintOf } from "@/lib/iconTile";
import { useCustomColor } from "@/store/appLooks";
import type { CatalogEntry } from "@/types";
import { AppLookEditor } from "./AppLookEditor";
import { Doodles } from "./Doodles";

/**
 * Pás v horní části detailu: světlý odstín barvy značky (nebo dominantní barvy ikony) – stejný
 * jako dlaždice ikony (lib/iconTile.ts) – a dekorativní vzorek ikon podle kategorie v té barvě.
 * Ikonu a název má hlavička pod ním (ikona přesahuje přes jeho okraj). Pokud katalog dodá
 * `bannerUrl`, použije se obrázek –
 * leda by si uživatel u aplikace nastavil vlastní barvu (AppLookEditor vpravo nahoře).
 */
export function PackageBanner({ entry }: { entry: CatalogEntry }) {
  const { color } = useBrandPalette(entry);
  const { style: tint, ink, pattern } = tintOf(color);
  const customColor = useCustomColor(entry.id);

  if (entry.bannerUrl && !customColor) {
    return (
      <div className="relative">
        <div className="relative h-44 overflow-hidden rounded-3xl shadow-card">
          <img src={entry.bannerUrl} alt="" className="size-full object-cover" draggable={false} />
        </div>
        <AppLookEditor entry={entry} ink="#ffffff" />
      </div>
    );
  }

  // Úprava vzhledu je mimo plochu banneru – ta ořezává obsah (overflow-hidden) a nabídka by se do ní nevešla
  return (
    <div className="relative">
      <div
        // Zaoblené rohy jako ostatní karty (banner už nesahá až k okrajům okna)
        className="tint-surface tint-strong relative h-36 overflow-hidden rounded-3xl shadow-card"
        style={{ ...tint, transition: COLOR_TRANSITION }}
      >
        {/* Vzorek ikon */}
        <Doodles seedKey={entry.id} category={entry.categories[0]} ink={pattern} opacity={0.2} />
      </div>
      <AppLookEditor entry={entry} ink={ink} />
    </div>
  );
}
