import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/States";
import { useAdminPendingUpdates } from "@/hooks/useInstalledItems";
import { runAdminBatch } from "@/services/adminBatch";
import { updateOptionsFor } from "@/store/installOptions";
import { useBusyAppIds } from "@/store/jobs";
import { isTauri } from "@/lib/tauri";
import { useSecurity } from "@/store/security";

/** Kolik názvů aplikací vypsat, zbytek jako „+ další“. */
const NAMES = 4;

/**
 * „Čeká na potvrzení“ v Dostupných aktualizacích: aktualizace, které automatika odložila,
 * protože potřebují práva správce (na pozadí se dialog UAC neotevírá). Jedním tlačítkem
 * se spustí všechny najednou s jediným dialogem UAC (services/adminBatch.ts). Odkaz vede k volbě
 * „Aktualizovat s právy správce bez ptaní“ (AdminUpdatesCard).
 */
export function AdminPendingPanel() {
  const { t } = useTranslation();
  const items = useAdminPendingUpdates();
  const busy = useBusyAppIds();
  const prohibited = useSecurity((s) => s.elevationProhibited);
  const adminUpdates = useSecurity((s) => s.adminUpdates);
  const [running, setRunning] = useState(false);
  if (!items.length) return null;

  const waiting = items.filter(({ entry }) => !busy.has(entry.id));
  const names = items.map(({ entry }) => entry.name);
  const shown = names.slice(0, NAMES).join(", ") + (names.length > NAMES ? ` +${names.length - NAMES}` : "");

  const run = async () => {
    setRunning(true);
    try {
      await runAdminBatch(
        waiting.map(({ pkg, entry }) => ({
          appId: entry.id,
          appName: entry.name,
          source: pkg.source,
          packageId: pkg.packageId,
          kind: "update" as const,
          options: { ...updateOptionsFor(entry.id, pkg, entry), asAdmin: true },
        })),
      );
    } finally {
      setRunning(false);
    }
  };

  return (
    <section
      aria-label={t("autoUpdates.pendingTitle", { n: items.length })}
      title={t("autoUpdates.pendingText")}
      className="mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line bg-surface py-2 pr-2 pl-4 text-sm"
    >
      <ShieldAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
      <span className="shrink-0 font-semibold">{t("autoUpdates.pendingTitle", { n: items.length })}</span>
      <span className="min-w-0 flex-1 basis-40 truncate text-muted" title={names.join(", ")}>
        {t("autoUpdates.pendingNames", { names: shown })}
      </span>
      {/* Příště bez ptaní: Nastavení → Aktualizace balíčků → Práva správce */}
      {isTauri() && !prohibited && !adminUpdates && (
        <Link to="/settings?section=updates" className="shrink-0 text-xs font-medium text-accent hover:underline">
          {t("adminUpdates.pendingLink")}
        </Link>
      )}
      {prohibited ? (
        <p className="text-xs text-muted">{t("installOptions.asAdminProhibited")}</p>
      ) : (
        <Button variant="secondary" size="sm" onClick={() => void run()} disabled={running || waiting.length === 0}>
          {running ? <Spinner className="size-4" /> : <ShieldCheck className="size-4" />}
          {t("autoUpdates.pendingAction")}
        </Button>
      )}
    </section>
  );
}
