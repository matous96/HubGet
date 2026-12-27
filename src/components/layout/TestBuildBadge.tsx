import { AlertTriangle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isTestBuild } from "@/lib/tauri";
import { cn } from "@/lib/utils";

/**
 * Oranžový štítek „Testovací verze“ – jen ve vývojovém sestavení desktopové aplikace (tauri dev), ať nejde
 * zaměnit s nainstalovaným HubGetem. `short` = jen „test“ jako v názvu okna (vedle loga v panelu).
 */
export function TestBuildBadge({ className, short }: { className?: string; short?: boolean }) {
  const { t } = useTranslation();
  if (!isTestBuild()) return null;
  return (
    <span
      aria-label={short ? t("app.testBuild") : undefined}
      role={short ? "img" : undefined}
      className={cn(
        "pointer-events-none flex w-fit items-center gap-1 rounded-full bg-orange-500 px-2 text-[11px] leading-4 font-semibold text-white shadow-sm",
        className,
      )}
    >
      {!short && <AlertTriangle className="size-3" />}
      {short ? "test" : t("app.testBuild")}
    </span>
  );
}
