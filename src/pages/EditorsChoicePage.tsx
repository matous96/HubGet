/**
 * Výběr redakce (/editors-choice – jako „Editors' Choice“ v App Storu a Google Play): aplikace,
 * které HubGet doporučuje (data/editorial.ts → EDITORS_CHOICE), v pořadí redakce, u každé
 * krátké zdůvodnění. Bez balíčků jen pro vývojáře u běžného uživatele, se zamčeným zdrojem.
 */
import { Award } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { PackageCollection } from "@/components/package/PackageCollection";
import { CollectionToolbar } from "@/components/ui/CollectionToolbar";
import { CardSkeletons, EmptyState, PageHeader } from "@/components/ui/States";
import { useEditorsChoice } from "@/hooks/useEditorsChoice";
import { useCatalog } from "@/hooks/usePackages";
import { editorsChoiceWhy } from "@/lib/editorsChoice";
import { useSettings } from "@/store/settings";

export function EditorsChoicePage() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const { isLoading } = useCatalog();
  const apps = useEditorsChoice();
  const notes = useMemo(() => new Map(apps.map((p) => [p.id, editorsChoiceWhy(p.id, language) ?? ""])), [apps, language]);

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex items-center gap-2">
            <Award className="size-8 text-amber-500" />
            {t("editorsChoice.title")}
          </span>
        }
        subtitle={t("editorsChoice.subtitle")}
      />
      {isLoading ? (
        <CardSkeletons count={6} />
      ) : apps.length === 0 ? (
        <EmptyState icon={Award} message={t("editorsChoice.empty")} />
      ) : (
        <>
          <div className="mb-5 flex items-center justify-between gap-4">
            <p className="text-sm text-muted">{t("editorsChoice.count", { count: apps.length })}</p>
            <CollectionToolbar hideSort />
          </div>
          <PackageCollection packages={apps} notes={notes} />
        </>
      )}
    </>
  );
}
