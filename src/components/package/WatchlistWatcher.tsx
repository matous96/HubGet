/**
 * Hlídané aplikace (store/watchlist.ts): přepínač v nabídce detailu a kontrola
 * po každém načtení katalogu – oznámí, že aplikace z webu jde nainstalovat přes
 * HubGet, nebo že vyšla nová verze.
 */
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useCatalogIndex, useInstalledIndex } from "@/hooks/usePackages";
import i18n from "@/i18n";
import { compareVersions } from "@/lib/version";
import { isWebOnly } from "@/lib/webOnly";
import { notifyEvent } from "@/services/notify";
import { useToasts } from "@/store/toasts";
import { useWatchlist } from "@/store/watchlist";
import type { CatalogEntry } from "@/types";

/** Hlídat / nehlídat novou verzi (nabídka v detailu aplikace); nainstalovanou aplikaci hlídat netřeba. */
export function useWatchToggle(entry: CatalogEntry) {
  const { t } = useTranslation();
  const watched = useWatchlist((s) => !!s.items[entry.id]);
  const installed = useInstalledIndex().has(entry.id);
  const web = isWebOnly(entry);
  const toast = useToasts((s) => s.push);
  const toggle = () => {
    const { watch, remove } = useWatchlist.getState();
    if (watched) remove(entry.id);
    else watch(entry.id, { name: entry.name, version: entry.latestVersion, webOnly: web });
    // Nabídka se po kliknutí zavře – bez oznámení by nebylo poznat, že se něco stalo
    toast(watched ? "info" : "success", t(watched ? "watch.removed" : "watch.added", { name: entry.name }));
  };
  return { available: watched || !installed, watched, toggle, label: watched ? t("watch.stop") : t(web ? "watch.startWeb" : "watch.start") };
}

/** Kontrola hlídaných aplikací po načtení katalogu (bez vlastního vzhledu – v Layoutu). */
export function WatchlistWatcher() {
  const catalogIndex = useCatalogIndex();
  const installed = useInstalledIndex();
  const items = useWatchlist((s) => s.items);

  useEffect(() => {
    if (!catalogIndex.size) return;
    const { update, remove } = useWatchlist.getState();
    for (const [appId, watched] of Object.entries(items)) {
      // Nainstalovaná aplikace: aktualizace hlídají Dostupné aktualizace
      if (installed.has(appId)) {
        remove(appId);
        continue;
      }
      const entry = catalogIndex.get(appId);
      if (!entry) continue;
      const note = (message: string) =>
        notifyEvent({ type: "info", tone: "success", title: entry.name, message, toast: message, record: { appId } });
      if (watched.webOnly && !isWebOnly(entry)) {
        note(i18n.t("watch.nowInstallable", { name: entry.name }));
        update(appId, { webOnly: false, version: entry.latestVersion || watched.version });
      } else if (entry.latestVersion && watched.version && compareVersions(entry.latestVersion, watched.version) > 0) {
        note(i18n.t("watch.newVersion", { name: entry.name, version: entry.latestVersion }));
        update(appId, { version: entry.latestVersion });
      } else if (entry.latestVersion && !watched.version) {
        update(appId, { version: entry.latestVersion });
      }
    }
  }, [catalogIndex, installed, items]);

  return null;
}
