/**
 * Nově v katalogu (/new): aplikace, které do katalogu HubGetu přibyly za posledních 7, 30
 * nebo 90 dní (addedAt – data pipeline ho zapisuje při prvním výskytu balíčku), od nejnovější.
 * Den přidání je nadpis skupiny, karty ukazují běžný popis aplikace. Bez balíčků jen pro
 * vývojáře u běžného uživatele, s filtrem platformy a zamčeným zdrojem. Katalog nové aplikace
 * sleduje od určitého dne – dřívější zmizí z výběru, na což stránka upozorní.
 */
import { BadgePlus, Info } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ArchFilter } from "@/components/package/ArchFilter";
import { PackageCollection } from "@/components/package/PackageCollection";
import { PartialCatalogNote } from "@/components/package/PartialCatalogNote";
import { CollectionToolbar, Segmented } from "@/components/ui/CollectionToolbar";
import { CardSkeletons, EmptyState, PageHeader } from "@/components/ui/States";
import { useToday } from "@/hooks/useToday";
import { useUrlState } from "@/hooks/useUrlState";
import { useArchFilter, useCatalog, useCatalogPartial, useModeFilter } from "@/hooks/usePackages";
import { byDayAdded, newInCatalog } from "@/lib/newApps";
import { dayLabel } from "@/lib/recentUpdates";
import { useSettings } from "@/store/settings";

const PERIODS = ["7", "30", "90"] as const;
type Period = (typeof PERIODS)[number];
const DAY_MS = 24 * 60 * 60_000;

export function NewPage() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const { data, isLoading } = useCatalog();
  const [period, setPeriod] = useUrlState<Period>("days", "30", (v) => (PERIODS as readonly string[]).includes(v));
  const modeFilter = useModeFilter();
  const { fits } = useArchFilter();
  const all = data?.catalog.packages;

  const packages = useMemo(
    // Běžný uživatel bez balíčků jen pro vývojáře; zamčený zdroj (levý panel) – obojí useModeFilter
    () => modeFilter(newInCatalog(all ?? [], Number(period)).filter((p) => fits(p))),
    [all, period, modeFilter, fits],
  );
  // Den přidání jednou nad skupinou („Dnes“, „Včera“, „Před 3 dny“, pak datum); počet jen když je dnů víc –
  // jediný den by opakoval celkový počet nad seznamem
  const today = useToday();
  const headings = useMemo(() => {
    const days = byDayAdded(packages);
    const now = new Date(today);
    return new Map(
      days.map((d) => [
        d[0].id,
        { title: dayLabel(d[0].addedAt!, language, now, "long"), detail: days.length > 1 ? t("newApps.count", { count: d.length }) : undefined },
      ]),
    );
  }, [packages, t, language, today]);
  // Od kdy katalog nové aplikace sleduje – starší přidání nezná
  const trackedSince = useMemo(() => {
    let first = Infinity;
    for (const p of all ?? []) if (p.addedAt) first = Math.min(first, Date.parse(p.addedAt));
    return Number.isFinite(first) ? first : null;
  }, [all]);
  // Startovní výběr (první spuštění) začátek sledování nezná
  const starter = useCatalogPartial();
  const partial = !starter && trackedSince !== null && trackedSince > Date.now() - Number(period) * DAY_MS;

  return (
    <>
      <PageHeader
        title={t("newApps.title")}
        subtitle={t("newApps.subtitle", { count: Number(period) })}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Segmented value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ value: p, label: t("newApps.days", { count: Number(p) }) }))} />
            <ArchFilter />
          </div>
        }
      />
      {partial && (
        <p className="mb-5 flex items-start gap-2 text-sm text-muted">
          <Info className="mt-0.5 size-4 shrink-0" />
          {t("newApps.trackedSince", { date: new Date(trackedSince!).toLocaleDateString(language, { day: "numeric", month: "numeric", year: "numeric" }) })}
        </p>
      )}
      <PartialCatalogNote />
      {isLoading ? (
        <CardSkeletons count={6} />
      ) : packages.length === 0 ? (
        <EmptyState icon={BadgePlus} message={t("newApps.empty", { count: Number(period) })} />
      ) : (
        <>
          <div className="mb-5 flex items-center justify-between gap-4">
            <p className="text-sm text-muted">{t("newApps.count", { count: packages.length })}</p>
            <CollectionToolbar hideSort />
          </div>
          <PackageCollection packages={packages} headings={headings} />
        </>
      )}
    </>
  );
}
