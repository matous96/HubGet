import { Download, Link2, PackagePlus } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router";
import { PackageRow } from "@/components/package/PackageRow";
import { Button } from "@/components/ui/Button";
import { CardSkeletons, EmptyState } from "@/components/ui/States";
import {
  parseSourceKey,
  pickSource,
  sourceKey,
  useCatalog,
  useCatalogPartial,
  useCatalogPending,
  useCatalogIndex,
  useInstalledIndex,
  useSourceIndex,
} from "@/hooks/usePackages";
import { useTrustedPackages } from "@/hooks/useTrustedPackages";
import { decodeBundle } from "@/lib/bundleShare";
import { isOwnPackage } from "@/lib/ownPackage";
import { anotherSource, cleanName, validPackage } from "@/lib/packageTrust";
import { getSource } from "@/services/managers";
import { useBundle } from "@/store/bundle";
import { useBusyAppIds, useJobs } from "@/store/jobs";
import { sourcePriority } from "@/store/settings";
import { useSourceScope } from "@/store/sourceLock";
import { useToasts } from "@/store/toasts";
import type { BundleFile, BundleItem } from "@/store/bundle";
import type { CatalogEntry, SourceId } from "@/types";

/** Nejvýš tolik aplikací z jednoho odkazu unibox://import. */
const MAX_IMPORT_APPS = 100;

/**
 * Sada z odkazu unibox://import?apps=…: id z katalogu, „zdroj:balíček“ nebo
 * samotné id balíčku WinGetu. Zdroj se vybere podle Nastavení (priorita, zapnuté).
 */
function bundleFromApps(
  apps: string,
  name: string,
  catalog: Map<string, CatalogEntry>,
  sources: Map<string, CatalogEntry>,
  enabled: SourceId[],
  preferred: SourceId,
): { bundle: BundleFile; missing: number } {
  const ids = [...new Set(apps.split(",").map((id) => id.trim()).filter(Boolean))].slice(0, MAX_IMPORT_APPS);
  const packages: BundleItem[] = [];
  let missing = 0;
  for (const id of ids) {
    const parsed = parseSourceKey(id);
    const key = parsed && validPackage(parsed.source, parsed.packageId) ? parsed : null;
    const entry = catalog.get(id) ?? (key ? sources.get(sourceKey(key.source, key.packageId)) : sources.get(sourceKey("winget", id)));
    const source = entry && (key ? entry.sources.find((s) => s.source === key.source && enabled.includes(s.source)) : pickSource(entry, enabled, preferred));
    if (entry && source) packages.push({ source: source.source, packageId: source.packageId, appId: entry.id, name: entry.name });
    // Balíček mimo katalog se zdrojem („scoop:extras/neco“) jde nainstalovat i tak
    else if (key && enabled.includes(key.source)) packages.push({ source: key.source, packageId: key.packageId, appId: id, name: key.packageId });
    else missing++;
  }
  return { bundle: { format: "unibox-bundle", version: 1, name: cleanName(name), createdAt: "", packages }, missing };
}

/**
 * Sada zakódovaná v odkazu: balíčky už pod skutečnou totožností. Správce, kterého tu uživatel nemá
 * zapnutého, odkaz nevnutí – aplikace z katalogu se vezme z jiného zapnutého, ostatní se vynechají.
 */
function withEnabledSources(bundle: BundleFile, catalog: Map<string, CatalogEntry>, enabled: SourceId[], preferred: SourceId): { bundle: BundleFile; missing: number } {
  const packages = bundle.packages.flatMap((p): BundleItem[] => {
    if (enabled.includes(p.source)) return [p];
    const entry = catalog.get(p.appId);
    const other = entry && anotherSource(entry, p.source, sourcePriority(enabled, preferred));
    return other ? [{ appId: p.appId, name: p.name, source: other.source, packageId: other.packageId }] : [];
  });
  return { bundle: { ...bundle, packages }, missing: bundle.packages.length - packages.length };
}

/**
 * Sdílená sada balíčků: seznam aplikací s možností nainstalovat vše, nebo si
 * sadu uložit a upravit. Zdroje odkazu:
 *  - …/bundles/shared?d=… (sada zakódovaná v odkazu, unibox://bundle?d=…),
 *  - …/bundles/shared?apps=…&name=… (seznam aplikací, unibox://import?apps=…).
 * Odkaz může vytvořit kdokoli, proto je u každé aplikace vidět, odkud a co se opravdu nainstaluje.
 */
export function SharedBundlePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const catalogIndex = useCatalogIndex();
  const sourceIndex = useSourceIndex();
  const installedIndex = useInstalledIndex();
  const busy = useBusyAppIds();
  const enqueue = useJobs((s) => s.enqueue);
  const loadBundle = useBundle((s) => s.load);
  const toast = useToasts((s) => s.push);
  const { enabled, preferred } = useSourceScope();
  const { isLoading: catalogLoading } = useCatalog();
  const catalogPending = useCatalogPending();
  const partial = useCatalogPartial();
  const trusted = useTrustedPackages();

  const { bundle, missing } = useMemo<{ bundle: BundleFile | null; missing: number }>(() => {
    const apps = params.get("apps");
    if (apps) return bundleFromApps(apps, params.get("name") ?? "", catalogIndex, sourceIndex, enabled, preferred);
    try {
      const shared = decodeBundle(params.get("d") ?? "");
      return withEnabledSources({ ...shared, packages: trusted.all(shared.packages) }, catalogIndex, enabled, preferred);
    } catch {
      return { bundle: null, missing: 0 };
    }
  }, [params, catalogIndex, sourceIndex, enabled, preferred, trusted]);

  // Aplikace z odkazu se párují s katalogem – počkat, než se načte
  if (catalogLoading || catalogPending) return <CardSkeletons count={4} />;
  // Bez internetu po prvním spuštění: aplikace můžou jen chybět ve startovním výběru – neúplnou sadu neuložit
  const incomplete = partial && missing > 0;
  if (!bundle || bundle.packages.length === 0) return <EmptyState icon={Link2} message={t(incomplete ? "catalog.partial" : "sharedBundle.invalid")} />;

  const pending = bundle.packages.filter((p) => !installedIndex.has(p.appId) && !isOwnPackage(p) && !busy.has(p.appId));

  const installAll = () => {
    for (const p of pending) enqueue(trusted.request(p));
    toast("success", t("bundles.queued", { count: pending.length }));
  };

  const saveAsMine = () => {
    loadBundle(bundle);
    toast("success", t("bundles.opened", { count: bundle.packages.length }));
    navigate("/bundles");
  };

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center gap-5">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-muted">{t("sharedBundle.eyebrow")}</p>
          <h1 className="font-display text-3xl font-semibold tracking-tight">{bundle.name || t("sharedBundle.untitled")}</h1>
          <p className="mt-0.5 text-sm text-muted">{t("sharedBundle.subtitle", { count: bundle.packages.length })}</p>
          {missing > 0 && <p className="mt-1 text-xs text-muted">{incomplete ? t("catalog.partial") : t("sharedBundle.missing", { count: missing })}</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={saveAsMine} disabled={incomplete}>
            <PackagePlus className="size-4" />
            {t("sharedBundle.save")}
          </Button>
          <Button onClick={installAll} disabled={pending.length === 0}>
            <Download className="size-4" />
            {pending.length ? t("home.installAll", { count: pending.length }) : t("home.allInstalled")}
          </Button>
        </div>
      </header>

      <div className="flex flex-col gap-1">
        {bundle.packages.map((p) => (
          <PackageRow key={p.appId} entry={trusted.entry(p)} note={[getSource(p.source).label, p.packageId, p.version].filter(Boolean).join(" · ")} noteTone="info" />
        ))}
      </div>
    </>
  );
}
