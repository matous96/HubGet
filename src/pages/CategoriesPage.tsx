import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PartialCatalogNote } from "@/components/package/PartialCatalogNote";
import { PageHeader } from "@/components/ui/States";
import { useCategoryCounts, useVisibleCategories } from "@/hooks/useCategories";
import { cn } from "@/lib/utils";

/** Od kolika kategorií se dlaždice roztahují na výšku okna. */
const FILL_FROM = 12;

/** Mřížka kategorií s počtem aplikací (prázdné se neukazují). */
export function CategoriesPage() {
  const { t } = useTranslation();
  // Počet balíčků v každé kategorii (při zamčeném zdroji jen z něj)
  const counts = useCategoryCounts() ?? new Map<string, number>();
  const categories = useVisibleCategories();

  return (
    <>
      <PageHeader title={t("categories.title")} subtitle={t("categories.subtitle")} />
      <PartialCatalogNote />
      <div
        className={cn(
          "grid auto-rows-[minmax(9rem,1fr)] grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4",
          "2xl:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] min-[137rem]:grid-cols-[repeat(auto-fill,minmax(380px,1fr))]",
          // Ve velkém okně řádky vyplní výšku stránky (14,75 rem = lišty, nadpis a okraje); s pár
          // kategoriemi (zamčený zdroj) by z nich byly vysoké prázdné sloupce
          categories.length > FILL_FROM && "min-h-[calc(100vh-14.75rem)]",
        )}
      >
        {categories.map(({ id, icon: Icon }) => (
          // Neutrální dlaždice: ikona v rámečku, název, počet a velká obrysová ikona v rohu
          <Link
            key={id}
            to={`/categories/${id}`}
            className={cn(
              "group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-line bg-surface p-5 shadow-card",
              "transition-colors duration-150 hover:border-fg/20",
            )}
          >
            {/* Velká ikona v pozadí */}
            <Icon
              aria-hidden
              className="absolute -right-4 -bottom-4 size-28 text-fg opacity-[0.06]"
              strokeWidth={1.5}
            />
            <span className="flex size-11 items-center justify-center rounded-xl bg-surface-2 ring-1 ring-line">
              <Icon className="size-6 text-accent" />
            </span>
            <div>
              <p className="font-display text-lg font-semibold">{t(`categories.${id}`)}</p>
              <p className="text-xs text-muted">{t("categories.appsCount", { count: counts.get(id) ?? 0 })}</p>
            </div>
          </Link>
        ))}
      </div>
    </>
  );
}
