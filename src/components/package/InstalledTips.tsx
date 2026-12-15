/**
 * Doporučení k nainstalovaným aplikacím v jednom řádku: programy bez bezpečnostních oprav, známé
 * zranitelnosti, aplikace nainstalované dvakrát, programy k převzetí do správy a opuštěné aplikace.
 * Podrobnosti (dřívější jednotlivé pruhy) se ukážou až po rozbalení – nad seznamem jinak zabíraly
 * celou obrazovku. Bezpečnostní věci mají vlastní nadpis, jsou červeně a zůstanou i při filtrování
 * textem (karty samy na ně neupozorňují). Řádek je i v Přehledu počítače.
 */
import { ChevronDown, Lightbulb, ShieldAlert } from "lucide-react";
import { Fragment, useState } from "react";
import { useTranslation } from "react-i18next";
import { useEndOfLife } from "@/hooks/useEndOfLife";
import type { InstalledItem } from "@/hooks/useInstalledItems";
import { useVulnerableItems } from "@/hooks/useSecurityUpdates";
import { cn } from "@/lib/utils";
import { AbandonedPanel, useAbandonedItems } from "./AbandonedNotice";
import { AdoptPanel, useAdoptable } from "./AdoptPanel";
import { DuplicatesPanel, EndOfLifePanel, useDuplicates } from "./InstalledNotices";
import { VulnerablePanel } from "./VulnerabilityWatcher";

const URGENT = ["vulnerable", "eol"];

/** `urgentOnly`: jen když je mezi doporučeními něco bezpečnostního (seznam je vyfiltrovaný textem). */
export function InstalledTips({ items, urgentOnly }: { items: InstalledItem[]; urgentOnly?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const counts = {
    vulnerable: useVulnerableItems(items).length,
    eol: useEndOfLife(items).length,
    duplicates: useDuplicates(items).length,
    adopt: useAdoptable(items).length,
    abandoned: useAbandonedItems(items).length,
  };
  const shown = (Object.keys(counts) as (keyof typeof counts)[]).filter((key) => counts[key] > 0);
  const urgent = shown.some((key) => URGENT.includes(key));
  if (!shown.length || (urgentOnly && !urgent)) return null;
  const title = t(urgent ? "tips.urgent" : "tips.title");
  const Icon = urgent ? ShieldAlert : Lightbulb;

  return (
    <section aria-label={title} className="mb-5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex w-full cursor-pointer items-center gap-3 rounded-2xl border bg-surface px-4 py-2.5 text-left text-sm transition-colors hover:bg-surface-2",
          urgent ? "border-danger/30" : "border-line",
        )}
      >
        <Icon className={cn("size-4 shrink-0", urgent ? "text-danger" : "text-accent")} />
        <span className="shrink-0 font-semibold">{title}</span>
        <span className="min-w-0 flex-1 truncate text-muted">
          {shown.map((key, i) => (
            <Fragment key={key}>
              {i > 0 && " · "}
              <span className={cn(URGENT.includes(key) && "font-medium text-danger")}>{t(`tips.${key}`, { n: counts[key] })}</span>
            </Fragment>
          ))}
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="mt-3">
          <VulnerablePanel items={items} />
          <EndOfLifePanel items={items} />
          <DuplicatesPanel items={items} />
          <AdoptPanel items={items} />
          <AbandonedPanel items={items} />
        </div>
      )}
    </section>
  );
}
