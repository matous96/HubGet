/**
 * Lišta hromadných akcí dole v okně – objeví se, jakmile je zaškrtnutá
 * aspoň jedna aplikace (store/selection.ts). Instalace a aktualizace se
 * zařadí do fronty a běží na pozadí jedna po druhé (store/jobs.ts);
 * nainstalované a už zařazené aplikace se přeskočí. Akce, která se na výběr
 * nehodí (není co aktualizovat…), se neukáže.
 */
import { Columns3, Download, PackagePlus, RefreshCw, Trash2, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { isUnmanagedOrigin } from "@/hooks/useInstalledItems";
import { pickSource, useInstalledIndex } from "@/hooks/usePackages";
import { isWebOnly } from "@/lib/webOnly";
import { COMPARE_MAX } from "@/lib/compare";
import { isOwnApp } from "@/lib/ownPackage";
import { useBundle } from "@/store/bundle";
import { useCompare } from "@/store/compare";
import { updateOptionsFor } from "@/store/installOptions";
import { useBusyAppIds, useJobs } from "@/store/jobs";
import { useSelection } from "@/store/selection";
import { useSourceScope } from "@/store/sourceLock";
import { useToasts } from "@/store/toasts";

export function SelectionBar() {
  const { t } = useTranslation();
  const toast = useToasts((s) => s.push);
  const { items, clear } = useSelection();
  const busy = useBusyAppIds();
  const enqueue = useJobs((s) => s.enqueue);
  const addToBundle = useBundle((s) => s.add);
  const { enabled, preferred } = useSourceScope();
  const installedIndex = useInstalledIndex();
  const navigate = useNavigate();
  const setCompare = useCompare((s) => s.set);

  const selected = Object.values(items);
  const free = selected.filter((e) => !busy.has(e.id));
  // Co se s výběrem dá udělat: nainstalovat chybějící, aktualizovat zastaralé
  const toInstall = free.filter((e) => !installedIndex.has(e.id) && !isOwnApp(e) && pickSource(e, enabled, preferred));
  // Aplikaci jen z webu výrobce HubGet neaktualizuje (ani do sady nepatří – nemá zdroj)
  const toUpdate = free.filter((e) => !isWebOnly(e) && installedIndex.get(e.id)?.availableVersion);
  // Odinstalovat jde jen to, co HubGet spravuje (ne hry ze Steamu, programy mimo správce)
  const toUninstall = free.filter((e) => {
    const pkg = installedIndex.get(e.id);
    return !!pkg && !isUnmanagedOrigin(pkg.origin) && !pkg.diskLocation;
  });
  const [confirmUninstall, setConfirmUninstall] = useState(false);

  const uninstallAll = () => {
    for (const e of toUninstall) {
      const pkg = installedIndex.get(e.id)!;
      enqueue({ appId: e.id, appName: e.name, source: pkg.source, packageId: pkg.packageId, kind: "uninstall" });
    }
    toast("success", t("selection.uninstallQueued", { count: toUninstall.length }));
    clear();
  };

  const installAll = () => {
    for (const e of toInstall) {
      const source = pickSource(e, enabled, preferred)!;
      enqueue({ appId: e.id, appName: e.name, source: source.source, packageId: source.packageId, kind: "install" });
    }
    toast("success", t("bundles.queued", { count: toInstall.length }));
    clear();
  };

  const updateAll = () => {
    for (const e of toUpdate) {
      // Aktualizace přes správce a id, pod kterým je aplikace nainstalovaná
      const pkg = installedIndex.get(e.id)!;
      enqueue({ appId: e.id, appName: e.name, source: pkg.source, packageId: pkg.packageId, kind: "update", options: updateOptionsFor(e.id, pkg, e) });
    }
    toast("success", t("selection.updatesQueued", { count: toUpdate.length }));
    clear();
  };

  const toBundle = () => {
    let added = 0;
    for (const e of selected) {
      if (isWebOnly(e)) continue;
      const pkg = installedIndex.get(e.id);
      const source = pkg ? { source: pkg.source, packageId: pkg.packageId } : pickSource(e, enabled, preferred);
      if (!source) continue;
      addToBundle({ appId: e.id, name: e.name, source: source.source, packageId: source.packageId });
      added++;
    }
    toast("success", t("selection.addedToBundle", { count: added }));
    clear();
  };

  // Porovnat 2–COMPARE_MAX vybraných aplikací vedle sebe (stránka Porovnat)
  const canCompare = selected.length >= 2 && selected.length <= COMPARE_MAX;
  const compare = () => {
    setCompare(selected.map((e) => e.id));
    clear();
    navigate("/compare");
  };

  const button =
    "inline-flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap transition-colors disabled:cursor-default disabled:opacity-40";
  const primary = "bg-accent text-accent-fg hover:bg-accent-hover";
  const quiet = "bg-surface-2 hover:bg-surface-3";

  return (
    <>
      <AnimatePresence>
      {selected.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          // Přes celou šířku okna a vycentrovaná uvnitř – při left-1/2 by lišta dostala jen polovinu okna
          className="pointer-events-none fixed inset-x-6 bottom-6 z-40 flex justify-center"
        >
          <div
            role="toolbar"
            aria-label={t("selection.toolbar")}
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-3xl border border-line bg-surface/95 py-1.5 pr-1.5 pl-5 shadow-card-hover backdrop-blur"
          >
            <span className="mr-2 text-sm font-semibold whitespace-nowrap tabular-nums">{t("selection.count", { count: selected.length })}</span>
            {toInstall.length > 0 && (
              <button type="button" onClick={installAll} className={`${button} ${primary}`}>
                <Download className="size-4" />
                {t("selection.install", { count: toInstall.length })}
              </button>
            )}
            {toUpdate.length > 0 && (
              <button type="button" onClick={updateAll} className={`${button} ${toInstall.length ? quiet : primary}`}>
                <RefreshCw className="size-4" />
                {t("selection.update", { count: toUpdate.length })}
              </button>
            )}
            {toUninstall.length > 0 && (
              <button type="button" onClick={() => setConfirmUninstall(true)} className={`${button} bg-surface-2 hover:bg-danger/12 hover:text-danger`}>
                <Trash2 className="size-4" />
                {t("selection.uninstall", { count: toUninstall.length })}
              </button>
            )}
            <button type="button" onClick={toBundle} className={`${button} ${quiet}`}>
              <PackagePlus className="size-4" />
              {t("selection.toBundle")}
            </button>
            <button
              type="button"
              disabled={!canCompare}
              onClick={compare}
              title={canCompare ? undefined : t("selection.compareHint", { count: COMPARE_MAX })}
              className={`${button} ${quiet}`}
            >
              <Columns3 className="size-4" />
              {t("selection.compare")}
            </button>
            <button
              type="button"
              onClick={clear}
              aria-label={t("selection.clear")}
              title={t("selection.clear")}
              className="flex size-9 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>
        </motion.div>
      )}
      </AnimatePresence>
      <ConfirmDialog
        open={confirmUninstall}
        title={t("selection.uninstallConfirm", {
          count: toUninstall.length,
          names: toUninstall.slice(0, 4).map((e) => e.name).join(", ") + (toUninstall.length > 4 ? "…" : ""),
        })}
        confirmLabel={t("selection.uninstall", { count: toUninstall.length })}
        danger
        onConfirm={uninstallAll}
        onClose={() => setConfirmUninstall(false)}
      />
    </>
  );
}
