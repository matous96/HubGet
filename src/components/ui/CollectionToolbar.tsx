import { LayoutGrid, List } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { PillSelect } from "./MoreMenu";
import { useSettings } from "@/store/settings";
import type { SortMode, ViewMode } from "@/types";

/**
 * Přepínač zobrazení (mřížka / seznam) a řazení (popularita / název, s `recentSort`
 * i nově nainstalované, se `sizeSort` podle velikosti – jen u nainstalovaných; jinde se takové
 * řazení ukáže jako popularita).
 */
export function CollectionToolbar({
  count,
  hideSort,
  recentSort,
  sizeSort,
}: {
  count?: number;
  hideSort?: boolean;
  recentSort?: boolean;
  sizeSort?: boolean;
}) {
  const { t } = useTranslation();
  const { viewMode, setViewMode, sortMode: chosen, setSortMode } = useSettings();
  const sortMode: SortMode = (chosen === "recent" && !recentSort) || (chosen === "size" && !sizeSort) ? "popularity" : chosen;

  const views: { id: ViewMode; icon: typeof List }[] = [
    { id: "grid", icon: LayoutGrid },
    { id: "list", icon: List },
  ];
  const sorts: SortMode[] = ["popularity", "name", ...(recentSort ? ["recent" as const] : []), ...(sizeSort ? ["size" as const] : [])];

  return (
    <div className="flex flex-wrap items-center gap-3">
      {count !== undefined && (
        <span className="mr-auto text-sm text-muted">{t("categories.appsCount", { count })}</span>
      )}

      {!hideSort && (
        <PillSelect value={sortMode} onChange={setSortMode} label={t("view.sortBy")} options={sorts.map((s) => ({ value: s, label: t(`view.sort.${s}`) }))} />
      )}

      {/* Zobrazení */}
      <div className="flex rounded-full border border-line bg-surface-2 p-0.5">
        {views.map(({ id, icon: Icon }) => (
          <button
            key={id}
            type="button"
            title={t(`view.${id}`)}
            aria-label={t(`view.${id}`)}
            aria-pressed={viewMode === id}
            onClick={() => setViewMode(id)}
            className={cn(
              "flex size-7 cursor-pointer items-center justify-center rounded-full transition-colors",
              viewMode === id ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
            )}
          >
            <Icon className="size-4" />
          </button>
        ))}
      </div>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
}

/** Obecný segmentový přepínač (použitý i v Nastavení). */
export function Segmented<T extends string>({ value, onChange, options }: SegmentedProps<T>) {
  return (
    // Popisky se nelámou; když se volby do řádku nevejdou, přejde na další celá volba
    <div className="flex max-w-full shrink-0 flex-wrap rounded-[17px] border border-line bg-surface-2 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-7 cursor-pointer rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors",
            value === o.value ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
