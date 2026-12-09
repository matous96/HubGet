/**
 * Aktualizace Windows (Přehled počítače; backend windows_update.rs): po kliknutí najde, co
 * Windows Update nabízí (bez ovladačů – ty má DriversPanel), a vybrané nainstaluje s právy
 * správce (dialog UAC). Restart HubGet nespouští – jen ho ohlásí a nabídne Windows Update.
 */
import { useMutation } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { CheckCircle2, Download, ExternalLink, MonitorCog, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { Spinner } from "@/components/ui/States";
import { isTauri } from "@/lib/tauri";
import { formatSizeText } from "@/lib/utils";
import { useSettings } from "@/store/settings";
import { useToasts } from "@/store/toasts";

interface WindowsUpdate {
  id: string;
  title: string;
  kb: string;
  size: number;
  severity: string;
  reboot: boolean;
}

interface InstallResult {
  /** 2 = hotovo, 3 = hotovo s chybami, 4 = selhalo, 5 = přerušeno, 0 = nic k instalaci. */
  code: number;
  reboot: boolean;
}

export function WindowsUpdatePanel() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const toast = useToasts((s) => s.push);
  const search = useMutation({ mutationFn: () => invoke<WindowsUpdate[]>("windows_updates") });
  const [chosen, setChosen] = useState<string[]>([]);
  const updates = search.data;
  // Po hledání vybrané všechny
  useEffect(() => setChosen(updates?.map((u) => u.id) ?? []), [updates]);

  const install = useMutation({
    mutationFn: (ids: string[]) => invoke<InstallResult>("install_windows_updates", { ids }),
    onSuccess: (result) => {
      const key = result.code === 2 || result.code === 0 ? "done" : result.code === 3 ? "partial" : "failed";
      toast(key === "failed" ? "error" : "success", t(`windowsUpdate.${key}`) + (result.reboot ? ` ${t("windowsUpdate.reboot")}` : ""));
      search.mutate();
    },
    onError: (error) => {
      // Odmítnutý dialog UAC – nic se nestalo
      if (String(error) !== "cancelled") toast("error", t("windowsUpdate.error", { error: String(error) }));
    },
  });
  const open = () => invoke("open_windows_update").catch((error) => toast("error", String(error)));
  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  if (!isTauri()) return null;
  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-lg font-bold">
          <MonitorCog className="size-5 text-accent" />
          {t("windowsUpdate.title")}
        </h2>
        {updates?.length ? (
          <Button onClick={() => install.mutate(chosen)} disabled={!chosen.length || install.isPending}>
            {install.isPending ? <Spinner className="size-4" /> : <Download className="size-4" />}
            {install.isPending ? t("windowsUpdate.installing") : t("windowsUpdate.install", { count: chosen.length })}
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => search.mutate()} disabled={search.isPending}>
            {search.isPending ? <Spinner className="size-4" /> : <Search className="size-4" />}
            {search.isPending ? t("windowsUpdate.searching") : t("windowsUpdate.check")}
          </Button>
        )}
      </div>
      <p className="mb-3 text-sm text-muted">{t("windowsUpdate.hint")}</p>
      {search.isError && <p className="text-sm text-danger">{String(search.error)}</p>}
      {updates && updates.length === 0 && (
        <p className="flex items-center gap-2 text-sm text-success">
          <CheckCircle2 className="size-4" />
          {t("windowsUpdate.none")}
        </p>
      )}
      {!!updates?.length && (
        <ul className="-mx-2 mb-2">
          {updates.map((u) => (
            <li key={u.id}>
              <label className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
                <input
                  type="checkbox"
                  checked={chosen.includes(u.id)}
                  onChange={() => toggle(u.id)}
                  disabled={install.isPending}
                  aria-label={u.title}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm">{u.title}</span>
                  <span className="block text-xs text-muted">
                    {[
                      u.severity && t(`windowsUpdate.severity.${u.severity.toLowerCase()}`, { defaultValue: u.severity }),
                      u.size > 0 && t("windowsUpdate.size", { size: formatSizeText(u.size, language) }),
                      u.reboot && t("windowsUpdate.needsReboot"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <Button variant="ghost" size="sm" onClick={() => void open()}>
        <ExternalLink className="size-3.5" />
        {t("windowsUpdate.open")}
      </Button>
    </section>
  );
}
