/**
 * Stránka vývojáře (/publisher/:name – jako v App Storu, Google Play a Microsoft Storu): všechny
 * aplikace vydavatele z katalogu (lib/publisher.ts), řazené jako jinde (popularita / název); odznak
 * ověřeného vydavatele podle jeho hlavní aplikace. Bez balíčků jen pro vývojáře u běžného uživatele.
 */
import { UserSquare2 } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { PackageCollection } from "@/components/package/PackageCollection";
import { PartialCatalogNote } from "@/components/package/PartialCatalogNote";
import { VerifiedBadge } from "@/components/package/VerifiedBadge";
import { CollectionToolbar } from "@/components/ui/CollectionToolbar";
import { CardSkeletons, EmptyState, PageHeader } from "@/components/ui/States";
import { useCatalog, useModeFilter, useSortedPackages } from "@/hooks/usePackages";
import { appsByPublisher } from "@/lib/publisher";
import { isVerified } from "@/lib/verified";

export function PublisherPage() {
  const { t } = useTranslation();
  const { name = "" } = useParams();
  const { data, isLoading } = useCatalog();
  const modeFilter = useModeFilter();
  const withRetired = useModeFilter(true);
  // Vydavatel jen se zastaralými balíčky (odkaz z jejich detailu) je ukáže, ať stránka není prázdná
  const apps = useMemo(() => {
    const all = appsByPublisher(data?.catalog.packages ?? [], name);
    const current = modeFilter(all);
    return current.length ? current : withRetired(all);
  }, [data, name, modeFilter, withRetired]);
  // Název jako u nejoblíbenější aplikace („Microsoft Corp.“ z odkazu → „Microsoft Corporation“)
  const title = apps[0]?.publisher || name;
  // Ověření podle hlavní aplikace – volnější klíč spojí i neověřené zápisy („Microsoft®“ z Chocolatey)
  const verified = !!apps[0] && isVerified(apps[0]);
  const sorted = useSortedPackages(apps);

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            {title}
            {verified && <VerifiedBadge size={20} />}
          </span>
        }
        subtitle={t("publisher.subtitle", { count: apps.length })}
      />
      <PartialCatalogNote />
      {isLoading ? (
        <CardSkeletons count={6} />
      ) : apps.length === 0 ? (
        <EmptyState icon={UserSquare2} message={t("publisher.empty", { name: title })} />
      ) : (
        <>
          <div className="mb-5 flex justify-end">
            <CollectionToolbar />
          </div>
          <PackageCollection packages={sorted} />
        </>
      )}
    </>
  );
}
