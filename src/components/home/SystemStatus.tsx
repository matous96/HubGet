import { BrushCleaning, Check, Download, Loader2, RefreshCw, Upload, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { PackageIcon } from "@/components/package/PackageIcon";
import { useUpdates } from "@/hooks/useInstalledItems";
import { PROFILE_ACCEPT, useProfileTransfer } from "@/hooks/useProfileTransfer";
import { CleanupDialog } from "./CleanupDialog";

/**
 * Rychlý přehled stavu počítače nahoře na domovské stránce: dostupné
 * aktualizace s „Aktualizovat vše“ a rychlé akce – export / import profilu a vyčištění
 * systému (další formáty exportu jsou v Nastavení → Záloha a katalog).
 */
export function SystemStatus() {
  return (
    <div className="mb-10 grid gap-4 lg:grid-cols-2">
      <UpdatesCard />
      <QuickActionsCard />
    </div>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col rounded-3xl border border-line bg-surface p-5 shadow-card">
      <h2 className="text-sm font-medium text-muted">{title}</h2>
      {children}
    </section>
  );
}

/** Dostupné aktualizace a hromadná aktualizace jedním kliknutím. */
function UpdatesCard() {
  const { t } = useTranslation();
  const { updatable, pending, running, updateAll, isLoading } = useUpdates();
  const count = updatable.length;

  return (
    <Card title={t("status.updates")}>
      {isLoading ? (
        <div className="mt-3 h-14 animate-pulse rounded-xl bg-surface-2" />
      ) : count === 0 ? (
        <div className="mt-3 flex flex-1 items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-success/15 text-success">
            <Check className="size-6" />
          </span>
          <div>
            <p className="text-lg font-semibold">{t("status.upToDate")}</p>
            <p className="text-sm text-muted">{t("status.upToDateText")}</p>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-lg leading-snug font-semibold">{t("status.updatesReady", { count })}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            {updatable.slice(0, 6).map(({ entry }) => (
              <Link key={entry.id} to={`/package/${encodeURIComponent(entry.id)}`} title={entry.name} className="rounded-xl transition-opacity hover:opacity-80">
                <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={40} />
              </Link>
            ))}
            {count > 6 && <span className="ml-1 text-sm font-medium text-muted tabular-nums">+{count - 6}</span>}
          </div>
          <div className="mt-auto flex flex-wrap items-center gap-3 pt-4">
            {pending > 0 ? (
              <button
                type="button"
                onClick={updateAll}
                className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
              >
                <RefreshCw className="size-4" />
                {t("status.updateAll")}
              </button>
            ) : (
              <span className="inline-flex h-10 items-center gap-2 text-sm font-semibold text-accent">
                <Loader2 className="size-4 animate-spin" />
                {t("status.updating", { count: running })}
              </span>
            )}
            <Link to="/installed?filter=updates" className="text-sm font-medium text-muted hover:text-fg">
              {t("status.showUpdates")}
            </Link>
          </div>
        </>
      )}
    </Card>
  );
}

/** Rychlé akce: export / import profilu (přenos na nový počítač) a vyčištění mezipamětí. */
function QuickActionsCard() {
  const { t } = useTranslation();
  const { portableCount, exportProfile, importFile } = useProfileTransfer();
  const fileInput = useRef<HTMLInputElement>(null);
  const [cleanupOpen, setCleanupOpen] = useState(false);

  return (
    <Card title={t("status.quickActions")}>
      <div className="-mx-2 mt-2 flex flex-col gap-1">
        <Action icon={Download} title={t("profile.export")} hint={t("profile.exportHint", { count: portableCount })} onClick={() => void exportProfile()} />
        <Action icon={Upload} title={t("profile.import")} hint={t("profile.importHint")} onClick={() => fileInput.current?.click()} />
        <Action icon={BrushCleaning} title={t("cleanup.title")} hint={t("cleanup.hint")} onClick={() => setCleanupOpen(true)} />
      </div>
      <input
        ref={fileInput}
        type="file"
        accept={PROFILE_ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void importFile(file);
          e.target.value = "";
        }}
      />
      <CleanupDialog open={cleanupOpen} onClose={() => setCleanupOpen(false)} />
    </Card>
  );
}

function Action({ icon: Icon, title, hint, onClick }: { icon: LucideIcon; title: string; hint: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-2 py-1.5 text-left transition-colors hover:bg-surface-2"
    >
      <Icon className="size-[18px] shrink-0 text-muted" />
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="block truncate text-xs text-muted">{hint}</span>
      </span>
    </button>
  );
}
