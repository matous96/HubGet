/**
 * Nastavení → Aktualizace balíčků → Práva správce: aktualizace, které potřebují práva správce,
 * bez ptaní – i automatické na pozadí. Backend (admin_task.rs) zkopíruje pomocníka do Program Files
 * a vytvoří mu úlohu Plánovače úloh pod účtem Systém; zapnutí i vypnutí potvrdí jeden dialog
 * Windows. Volba se do backendu dostane s ostatními oprávněními (store/security.ts); podle
 * skutečného stavu pomocníka se srovná (nainstalovaný pomocník tak jde vždy vypnout – i se zákazem
 * povýšení).
 */
import { invoke } from "@tauri-apps/api/core";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { isTauri } from "@/lib/tauri";
import { useSecurity } from "@/store/security";
import { useToasts } from "@/store/toasts";
import { useUpdateHolds } from "@/store/updateHolds";
import { Card, SwitchRow } from "./SettingsUi";

interface AdminUpdatesStatus {
  /** Účet ve Windows je správce (s UAC). */
  supported: boolean;
  /** Pomocník je v Program Files a jeho úlohu uživatel smí spustit. */
  installed: boolean;
  helperVersion: string | null;
  appVersion: string;
}

const STATUS_KEY = ["admin-updates-status"] as const;

/** Je pomocník z jiné verze HubGetu? („0.3.6“ i „0.3.6.0“ jsou stejné) */
export function helperOutdated(helper: string | null | undefined, app: string): boolean {
  if (!helper) return false;
  const parts = (v: string) => v.trim().split(".").map(Number);
  const [a, b] = [parts(helper), parts(app)];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] || 0) !== (b[i] || 0)) return true;
  return false;
}

export function AdminUpdatesCard() {
  const { t } = useTranslation();
  const enabled = useSecurity((s) => s.adminUpdates);
  const prohibited = useSecurity((s) => s.elevationProhibited);
  const { data: status, refetch } = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => invoke<AdminUpdatesStatus>("admin_updates_status"),
    enabled: isTauri(),
    staleTime: 30_000,
  });
  const toggle = useMutation({
    mutationFn: (on: boolean) => invoke<boolean>("set_admin_updates", { enabled: on }),
    onSuccess: (done, on) => {
      void refetch();
      const toast = useToasts.getState().push;
      if (!done) return toast("info", t("adminUpdates.declined"));
      useSecurity.getState().set({ adminUpdates: on });
      if (!on) return toast("success", t("adminUpdates.disabled"));
      // Odložené aktualizace („Čeká na potvrzení“) zkusí příští automatická aktualizace znovu – už bez ptaní
      useUpdateHolds.setState({ needsAdmin: {} });
      toast("success", t("adminUpdates.enabled"));
    },
    onError: (error) => useToasts.getState().push("error", t("adminUpdates.failed", { error: String(error) })),
  });
  // Pomocník nainstalovaný bez zapnuté volby (třeba po obnovení nastavení) – ukázat ho jako zapnutý,
  // ať jde vypnout
  const installed = status?.installed;
  useEffect(() => {
    if (installed && !useSecurity.getState().adminUpdates) useSecurity.getState().set({ adminUpdates: true });
  }, [installed]);
  if (!isTauri()) return null;

  const supported = status?.supported ?? true;
  const busy = toggle.isPending;
  const hint = prohibited ? t("installOptions.asAdminProhibited") : !supported ? t("adminUpdates.notAdmin") : t("adminUpdates.hint");
  // Zapnuto, ale pomocník chybí (smazaný) nebo je ze starší verze HubGetu; se zákazem povýšení
  // pomocník nainstalovaný být nemá (zákaz platí jen pro HubGet, pomocníka by mohl dál používat
  // jiný program) – nabídnout vypnutí
  const problem =
    status && prohibited
      ? status.installed
        ? { text: t("adminUpdates.prohibitedInstalled"), action: t("adminUpdates.turnOff"), on: false }
        : null
      : enabled && status
        ? !status.installed
          ? { text: t("adminUpdates.missing"), action: t("adminUpdates.repair"), on: true }
          : helperOutdated(status.helperVersion, status.appVersion)
            ? { text: t("adminUpdates.outdated", { version: status.helperVersion }), action: t("adminUpdates.refresh"), on: true }
            : null
        : null;

  return (
    <Card title={t("adminUpdates.title")}>
      <SwitchRow
        label={t("adminUpdates.label")}
        hint={hint}
        checked={enabled}
        onChange={(on) => toggle.mutate(on)}
        disabled={busy || (!enabled && (prohibited || !supported))}
      />
      {problem && (
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <p className="min-w-0 flex-1 basis-64 text-xs text-amber-700 dark:text-amber-400">{problem.text}</p>
          <Button size="sm" variant="secondary" onClick={() => toggle.mutate(problem.on)} disabled={busy}>
            {problem.action}
          </Button>
        </div>
      )}
      <p className="px-4 py-3 text-xs text-muted">{t("adminUpdates.note")}</p>
    </Card>
  );
}
