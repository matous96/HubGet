/**
 * Balíčky z odkazu, souboru nebo účtu pod skutečnou totožností (lib/packageTrust.ts) – napojení
 * na načtený katalog. `request` připraví instalaci: aplikace z katalogu dostane parametry
 * instalátoru složené tady (části instalátoru, bez restartu), nikdy převzaté ze souboru.
 */
import { useMemo } from "react";
import { resolveInstallOptions } from "@/lib/installArgs";
import { belongsToEntry, trustedRef, trustedRefs } from "@/lib/packageTrust";
import type { BundleItem } from "@/store/bundle";
import type { EnqueueRequest } from "@/store/jobs";
import { fallbackEntry, useCatalogIndex, useCatalogPending, useSourceIndex } from "./usePackages";

export function useTrustedPackages() {
  const catalog = useCatalogIndex();
  const bySource = useSourceIndex();
  const pending = useCatalogPending();
  return useMemo(() => {
    const one = (item: BundleItem) => (catalog.size ? trustedRef(item, catalog, bySource) : item);
    return {
      /** Katalog je načtený – bez něj nejde poznat, kam balíček patří. */
      ready: catalog.size > 0 && !pending,
      one,
      all: (items: BundleItem[]) => (catalog.size ? trustedRefs(items, catalog, bySource) : items),
      /** Profil aplikace k zobrazení; balíček mimo katalog jen s id a zdrojem. */
      entry: (item: BundleItem) => {
        const trusted = one(item);
        return catalog.get(trusted.appId) ?? fallbackEntry(trusted.source, trusted.packageId, trusted.name, trusted.version ?? "");
      },
      request: (item: BundleItem): EnqueueRequest => {
        const { appId, name, source, packageId, version, options } = one(item);
        const entry = catalog.get(appId);
        const pkg = entry?.sources.find((s) => s.source === source && belongsToEntry({ ...entry, sources: [s] }, source, packageId));
        return { appId, appName: name, source, packageId, kind: "install", version, options: entry && pkg ? resolveInstallOptions(entry, pkg, options) : options };
      },
    };
  }, [catalog, bySource, pending]);
}
