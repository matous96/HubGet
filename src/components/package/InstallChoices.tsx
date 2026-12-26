import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { Children, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChannelVariants, useChannelVariants } from "@/components/package/ChannelLinks";
import { InlineInstallParameters, useChangedParameters } from "@/components/package/InstallParameters";
import { VersionPicker } from "@/components/package/VersionPicker";
import { useEffectiveSource } from "@/hooks/usePackages";
import { cn } from "@/lib/utils";
import { getSource } from "@/services/managers";
import { useSettings } from "@/store/settings";
import type { CatalogEntry, InstalledPackage, PackageSource, SourceId } from "@/types";

interface InstallChoicesProps {
  entry: CatalogEntry;
  /** Zdroj, ze kterého se bude instalovat. */
  pkg: PackageSource | undefined;
  installed: InstalledPackage | undefined;
  /** Jde aplikace teď nainstalovat (nenainstalovaná, bez běžící úlohy)? */
  canInstall: boolean;
  /** Nabídnout starší verze? */
  versions: boolean;
  /** Nabídnout předběžné verze (Beta, Insiders…)? */
  channels: boolean;
  /** Zamknout výběr zdroje (běží úloha). */
  busy: boolean;
  onSource: (source: SourceId) => void;
  /** Tiché údaje na začátku řádku (ověřený instalátor, odkud je nainstalovaná…). */
  children?: ReactNode;
}

/**
 * Tichý řádek pod tlačítkem Instalovat s rozbalením méně častých voleb: jiný zdroj, starší nebo
 * předběžná verze a volby instalace. Běžnému uživateli stačí tlačítko – volby, které se liší
 * od výchozích, jsou vidět i ve sbaleném stavu.
 */
export function InstallChoices({ entry, pkg, installed, canInstall, versions, channels, busy, onSource, children }: InstallChoicesProps) {
  const { t } = useTranslation();
  const enabledSources = useSettings((s) => s.enabledSources);
  const [open, setOpen] = useState(false);
  const picksSource = !installed && !!pkg && entry.sources.length > 1;
  const defaultSource = useEffectiveSource(entry)?.source;
  const parameters = useChangedParameters(entry, pkg);
  const changed = picksSource && pkg.source !== defaultSource ? [getSource(pkg.source).label, ...parameters] : parameters;
  const allVariants = useChannelVariants(entry);
  const variants = channels ? allVariants : [];
  const available = picksSource || canInstall || versions || variants.length > 0;
  if (!available && Children.toArray(children).length === 0) return null;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted">
        {children}
        {available && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex max-w-full cursor-pointer items-center gap-1.5 font-medium transition-colors hover:text-fg"
          >
            <SlidersHorizontal className="size-3.5 shrink-0" />
            {t(installed ? "package.otherVersions" : "package.choices")}
            <ChevronDown className={cn("size-3.5 shrink-0 transition-transform duration-200", open && "rotate-180")} />
            {!open && canInstall && changed.length > 0 && <span className="truncate text-accent">· {changed.join(" · ")}</span>}
          </button>
        )}
      </div>

      {open && available && (
        <div className="flex flex-col gap-3">
          {picksSource && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="mr-1 text-xs text-muted">{t("package.sourceLabel")}</span>
              {entry.sources.map((s) => {
                const enabled = enabledSources.includes(s.source);
                const active = pkg?.source === s.source;
                return (
                  <button
                    key={s.source}
                    type="button"
                    disabled={!enabled || busy}
                    aria-pressed={active}
                    title={enabled ? undefined : t("package.sourceDisabled")}
                    onClick={() => onSource(s.source)}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-2 rounded-full border px-3 transition-colors disabled:cursor-not-allowed disabled:opacity-40",
                      active ? "border-accent/40 bg-accent/12 text-accent" : "border-line bg-surface text-fg hover:bg-surface-2",
                    )}
                  >
                    <span className={cn("size-2 rounded-full", getSource(s.source).dot)} />
                    <span className="font-medium">{getSource(s.source).label}</span>
                    <span className={cn("text-xs tabular-nums", !active && "text-muted")}>{s.version}</span>
                  </button>
                );
              })}
            </div>
          )}
          {/* Volby instalátoru: tiše, jako správce, PATH, zástupci, pro koho */}
          {canInstall && <InlineInstallParameters entry={entry} pkg={pkg} />}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 empty:hidden">
            {/* Instalace konkrétní (starší) verze ze zvoleného zdroje */}
            {versions && pkg && <VersionPicker entry={entry} pkg={pkg} installed={installed} />}
            {/* Beta, Insiders… – jako TestFlight */}
            <ChannelVariants variants={variants} />
          </div>
        </div>
      )}
    </div>
  );
}
