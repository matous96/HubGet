/**
 * Dialog po importu profilu počítače: kolik aplikací profil obsahuje a kolik
 * jich tu ještě chybí, převzetí nastavení (ignorované a automatické
 * aktualizace) a „Nainstalovat vše“ – chybějící aplikace se zařadí do fronty
 * a průběh je vidět v Sadách balíčků.
 *
 * Potvrzuje i aplikace, které k instalaci poslal jiný počítač na účtu (DeviceCommandRunner):
 * bez potvrzení tady by stačil přístup k účtu a šlo by na počítač instalovat na dálku.
 * Aplikace se ukazují pod skutečnou totožností (hooks/useTrustedPackages) a s volbami, které
 * soubor zadal (jako správce, vlastní složka).
 */
import { Check, Download, ListChecks, Settings2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useInstalledIndex } from "@/hooks/usePackages";
import { useTrustedPackages } from "@/hooks/useTrustedPackages";
import { isOwnPackage } from "@/lib/ownPackage";
import { cn } from "@/lib/utils";
import { getSource } from "@/services/managers";
import { useBundle, type BundleItem } from "@/store/bundle";
import { useDevices } from "@/store/devices";
import { useJobs } from "@/store/jobs";
import { applyProfileConfig, useProfileImport } from "@/store/profileImport";
import { useToasts } from "@/store/toasts";
import { PackageIcon } from "./PackageIcon";

export function ProfileImportDialog() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const toast = useToasts((s) => s.push);
  const { pending, remote, close } = useProfileImport();
  const installedIndex = useInstalledIndex();
  const trusted = useTrustedPackages();
  const enqueue = useJobs((s) => s.enqueue);
  const loadBundle = useBundle((s) => s.load);
  const [withSettings, setWithSettings] = useState(true);
  if (!pending) return null;

  const packages = trusted.all(pending.packages);
  const present = (p: BundleItem) => installedIndex.has(p.appId) || isOwnPackage(p);
  const missing = packages.filter((p) => !present(p));
  // Aplikace, které by se podle profilu přestaly aktualizovat – vypsat, ne jen spočítat
  const pinned = Object.keys(pending.config?.pins ?? {}).map((key) => packages.find((p) => `${p.source}:${p.packageId}`.toLowerCase() === key.toLowerCase())?.name ?? key);
  const settingsCount = Object.keys(pending.config?.pins ?? {}).length + (pending.config?.autoUpdate?.length ?? 0);

  /** Zavřít; žádost jiného počítače je tím vyřízená (odmítnutá). */
  const dismiss = () => {
    for (const id of remote?.commandIds ?? []) useDevices.getState().markHandled(id);
    close();
  };

  const installMissing = () => {
    const { jobs } = useJobs.getState();
    const todo = missing.filter((p) => !jobs[p.appId]);
    for (const p of todo) enqueue(trusted.request(p));
    toast(todo.length ? "success" : "info", todo.length ? t("bundles.queued", { count: todo.length }) : t("bundles.nothingToInstall"));
  };

  /** Načte profil do Sad balíčků, převezme nastavení a případně zařadí instalaci. */
  const finish = (install: boolean) => {
    // Z jiného počítače: jen nainstalovat – vlastní sada tady zůstane, jak je
    if (remote) {
      installMissing();
      return dismiss();
    }
    loadBundle({ ...pending, packages });
    const applied = withSettings && pending.config ? applyProfileConfig(pending.config) : 0;
    if (applied) toast("info", t("profileImport.settingsApplied", { count: applied }));
    if (install) installMissing();
    else toast("success", t("profile.imported", { count: packages.length }));
    close();
    navigate("/bundles");
  };

  return (
    <Modal
      open
      onClose={dismiss}
      title={t(remote ? "profileImport.remoteTitle" : "profileImport.title")}
      className="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={dismiss}>
            {t(remote ? "profileImport.decline" : "package.cancel")}
          </Button>
          {!remote && (
            <Button variant="secondary" onClick={() => finish(false)}>
              <ListChecks className="size-4" />
              {t("profileImport.review")}
            </Button>
          )}
          {/* Bez katalogu nejde ověřit, co balíčky ve skutečnosti jsou. Žádost z jiného počítače přijde
              sama – bez předvybraného tlačítka, ať ji nepotvrdí rozepsaný Enter */}
          <Button onClick={() => finish(true)} disabled={!missing.length || !trusted.ready} autoFocus={!remote}>
            <Download className="size-4" />
            {t("profileImport.installAll", { count: missing.length })}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted">
        {remote ? (
          t("profileImport.remoteText", { device: remote.device })
        ) : (
          <>
            {pending.name && <span className="font-semibold text-fg">{pending.name} · </span>}
            {t("profileImport.summary", { count: packages.length, missing: missing.length })}
          </>
        )}
      </p>

      <ul className="mt-4 flex max-h-80 flex-col gap-1 overflow-y-auto pr-1">
        {packages.map((p) => {
          const entry = trusted.entry(p);
          const details = [getSource(p.source).label, p.packageId, p.version, p.options?.asAdmin && t("profileImport.asAdmin"), p.options?.location].filter(Boolean);
          const installed = present(p);
          return (
            <li key={p.appId} className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-surface-2/60">
              <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{entry.name}</p>
                <p className="truncate text-xs text-muted" title={details.join(" · ")}>
                  {details.join(" · ")}
                </p>
              </div>
              <span className={cn("shrink-0 text-xs", installed ? "inline-flex items-center gap-1 font-semibold text-success" : "text-muted")}>
                {installed && <Check className="size-3.5" />}
                {installed ? t(isOwnPackage(p) ? "package.own" : "package.installed") : t("profileImport.willInstall")}
              </span>
            </li>
          );
        })}
      </ul>

      {settingsCount > 0 && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-surface-2/60 px-3 py-2.5">
          <input
            type="checkbox"
            checked={withSettings}
            onChange={(e) => setWithSettings(e.target.checked)}
            className="mt-0.5 size-4 accent-[var(--accent)]"
          />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Settings2 className="size-4 text-muted" />
              {t("profileImport.applySettings")}
            </span>
            <span className="block text-xs text-muted">{t("profileImport.applySettingsHint", { count: settingsCount })}</span>
            {pinned.length > 0 && <span className="mt-0.5 block text-xs text-muted">{t("profileImport.pinned", { names: pinned.join(", ") })}</span>}
          </span>
        </label>
      )}
    </Modal>
  );
}
