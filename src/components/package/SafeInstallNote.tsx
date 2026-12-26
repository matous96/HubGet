import { ShieldAlert, ShieldCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { getSource } from "@/services/managers";
import type { PackageSource } from "@/types";

/**
 * Krátké ujištění u tlačítka Instalovat: odkud se aplikace stáhne a že se instalátor ověřuje
 * (správci aplikací), u registrů pro vývojáře jen oficiální zdroj. Kliknutím nápověda, jak to
 * funguje; samotný kontrolní součet je v Technických údajích. Vypnutá kontrola součtu
 * v Možnostech instalace = varování.
 */
export function SafeInstallNote({ pkg, skipHash }: { pkg: PackageSource; skipHash?: boolean }) {
  const { t } = useTranslation();
  const meta = getSource(pkg.source);
  const apps = meta.group === "apps";

  if (apps && skipHash) {
    return (
      <p title={t("safe.hashOffHint")} className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-warning">
        <ShieldAlert className="size-4 shrink-0" />
        {t("safe.hashOff")}
      </p>
    );
  }
  // Vydavatele zdroje nic nedokládá – zelené ujištění by popřelo upozornění pod ním
  if (pkg.unconfirmed) return null;
  return (
    <Link to="/help?faq=safe" title={t("safe.how")} className="flex min-w-0 items-center gap-1.5 text-xs text-muted hover:text-fg">
      <ShieldCheck className="size-4 shrink-0 text-success" />
      <span className="min-w-0">{t(apps ? "safe.apps" : "safe.dev", { source: meta.label })}</span>
    </Link>
  );
}
