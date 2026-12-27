import { useBrandPalette } from "@/hooks/useBrandPalette";
import { COLOR_TRANSITION } from "@/lib/color";
import { tintOf } from "@/lib/iconTile";
import { useCustomColor } from "@/store/appLooks";
import type { CatalogEntry } from "@/types";
import { AppLookEditor } from "./AppLookEditor";
import { Doodles } from "./Doodles";
import { PackageIcon } from "./PackageIcon";

/**
 * Banner v horní části detailu ve stylu App Store:
 * světlý odstín barvy značky (nebo dominantní barvy ikony) – stejný jako dlaždice
 * ikony (lib/iconTile.ts), dekorativní vzorek ikon podle kategorie v té barvě
 * a uprostřed ikona s názvem aplikace. Pokud katalog dodá `bannerUrl`, použije se obrázek –
 * leda by si uživatel u aplikace nastavil vlastní barvu (AppLookEditor vpravo nahoře).
 */
export function PackageBanner({ entry }: { entry: CatalogEntry }) {
  const { color } = useBrandPalette(entry);
  const { style: tint, ink, pattern } = tintOf(color);
  const customColor = useCustomColor(entry.id);

  if (entry.bannerUrl && !customColor) {
    return (
      <div className="relative">
        <div className="relative h-56 overflow-hidden rounded-3xl shadow-card">
          <img src={entry.bannerUrl} alt="" className="size-full object-cover" draggable={false} />
        </div>
        <AppLookEditor entry={entry} ink="#ffffff" base="#000000" />
      </div>
    );
  }

  // Úprava vzhledu je mimo plochu banneru – ta ořezává obsah (overflow-hidden) a nabídka by se do ní nevešla
  return (
    <div className="tint-vars relative" style={tint}>
      <div
        // Zaoblené rohy jako ostatní karty (banner už nesahá až k okrajům okna)
        className="tint-surface tint-strong relative flex h-56 items-center justify-center overflow-hidden rounded-3xl shadow-card"
        style={{ ...tint, transition: COLOR_TRANSITION }}
      >
        {/* Vzorek ikon */}
        <Doodles seedKey={entry.id} category={entry.categories[0]} ink={pattern} opacity={0.2} />

        {/* Plocha v barvě banneru za logem, aby vzorek nerušil (maska = měkký okraj) */}
        <div
          aria-hidden
          className="tint-surface tint-strong pointer-events-none absolute inset-0"
          style={{
            maskImage: "radial-gradient(ellipse 45% 60% at center, black 30%, transparent 100%)",
            transition: COLOR_TRANSITION,
          }}
        />

        {/* Logo: ikona + název; vydavatel, verze, licence a zdroje jsou v pruhu s údaji pod hlavičkou */}
        <div className="relative flex max-w-[80%] items-center gap-6 @max-2xl:gap-4">
          <PackageIcon
            id={entry.id}
            name={entry.name}
            iconUrl={entry.iconUrl}
            size={96}
            className="icon-lifted @max-2xl:[zoom:0.75]"
          />
          <span
            // Vyšší řádkování + padding, aby truncate neořízl ocásky písmen (p, y, g); v úzkém okně menší, ať se název vejde
            className="cursor-text truncate py-2 font-display text-6xl @max-2xl:text-4xl leading-[1.15] font-semibold tracking-tight select-text"
            style={{ color: ink, transition: COLOR_TRANSITION }}
          >
            {entry.name}
          </span>
        </div>
      </div>
      <AppLookEditor entry={entry} ink={ink} />
    </div>
  );
}
