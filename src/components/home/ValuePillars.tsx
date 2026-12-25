import {
  Ban,
  BadgeCheck,
  Boxes,
  Fingerprint,
  LayoutGrid,
  ListOrdered,
  MousePointerClick,
  Power,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Trash2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/Button";
import { HoverHint } from "@/components/ui/Tooltip";
import { HubGetLogo } from "@/components/ui/Logo";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

type PillarId = "safe" | "simple" | "manage";

interface Pillar {
  id: PillarId;
  Icon: LucideIcon;
  /** Barva ikony a podklad ikony v okně s podrobnostmi. */
  tone: string;
  tint: string;
  /** Body vysvětlení (klíče pillars.<id>.points.<bod>) s ikonami. */
  points: [string, LucideIcon][];
}

const PILLARS: Pillar[] = [
  {
    id: "safe",
    Icon: ShieldCheck,
    tone: "text-emerald-500",
    tint: "bg-emerald-500/12",
    points: [
      ["sources", Boxes],
      ["checksum", Fingerprint],
      ["antivirus", ShieldCheck],
      ["publishers", BadgeCheck],
    ],
  },
  {
    id: "simple",
    Icon: MousePointerClick,
    tone: "text-accent",
    tint: "bg-accent/12",
    points: [
      ["silent", Zap],
      ["noExtras", Ban],
      ["queue", ListOrdered],
      ["fallback", Repeat],
    ],
  },
  {
    id: "manage",
    Icon: RefreshCw,
    tone: "text-violet-400",
    tint: "bg-violet-500/12",
    points: [
      ["overview", LayoutGrid],
      ["updates", RefreshCw],
      ["uninstall", Trash2],
      ["startup", Power],
    ],
  },
];

/** Název a krátký popis slibu (stejné texty jako dřív v bublině). */
const TITLE: Record<PillarId, string> = { safe: "hero.safeTitle", simple: "hero.simpleTitle", manage: "hero.manageTitle" };
const SHORT: Record<PillarId, string> = { safe: "hero.safeText", simple: "hero.simpleText", manage: "hero.manageText" };

/**
 * Minimalistický řádek vedle nadpisu „Dnes“ na domovské stránce a na stránce
 * O HubGetu: tři hlavní sliby – bezpečné (bez virů), jednoduché, vše pod
 * kontrolou; s `eyebrow` před nimi i „Obchod s aplikacemi pro Windows“.
 * Po najetí myší krátké vysvětlení v bublině, kliknutím okno s podrobnostmi
 * (odkud aplikace jsou, tichá instalace, aktualizace…).
 */
export function ValuePillars({ className, eyebrow }: { className?: string; eyebrow?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<PillarId | null>(null);
  // Naposledy otevřený slib – obsah zůstane při animaci zavírání
  const [shown, setShown] = useState<PillarId>("safe");
  const tooltipBase = useId();

  const openPillar = (id: PillarId) => {
    setShown(id);
    setOpen(id);
  };
  const pillar = PILLARS.find((p) => p.id === shown)!;

  return (
    <div className={cn("flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm", className)}>
      {/* Až od 1400 px – výchozí okno má 1440 a vedle „Dnes“ se vejde ve všech jazycích */}
      {eyebrow && (
        <span className="hidden items-center gap-2 text-xs font-medium text-muted min-[1400px]:flex">
          <HubGetLogo size={16} className="rounded-[4px]" />
          {t("hero.eyebrow")}
        </span>
      )}
      {/* Pod 1024 px (velké písmo v malém okně) se sliby zalomí – bublina pak patří k celému řádku, u kraje by přečnívala */}
      <ul className="relative flex flex-wrap items-center gap-x-2 gap-y-2">
        {PILLARS.map(({ id, Icon, tone }, i) => (
          <li key={id} className="lg:relative">
            <button
              type="button"
              onClick={() => openPillar(id)}
              aria-haspopup="dialog"
              aria-describedby={`${tooltipBase}-${id}`}
              className="peer flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 font-medium text-fg/85 transition-colors hover:bg-surface-2 hover:text-fg focus-visible:bg-surface-2 focus-visible:outline-none"
            >
              <Icon className={cn("size-4", tone)} />
              {t(TITLE[id])}
            </button>
            {/* Poslední slib bývá u pravého okraje stránky – bublina na střed by přečnívala */}
            <HoverHint id={`${tooltipBase}-${id}`} hint={t("pillars.hint")} alignRight={i === PILLARS.length - 1}>
              {t(SHORT[id])}
            </HoverHint>
          </li>
        ))}
      </ul>

      <Modal
        open={open !== null}
        onClose={() => setOpen(null)}
        className="max-w-xl"
        title={
          <span className="flex items-center gap-3">
            <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", pillar.tint)}>
              <pillar.Icon className={cn("size-5", pillar.tone)} />
            </span>
            {t(TITLE[pillar.id])}
          </span>
        }
        footer={<Button onClick={() => setOpen(null)}>{t("pillars.close")}</Button>}
      >
        <p className="text-muted">{t(`pillars.${pillar.id}.lead`)}</p>
        <ul className="mt-5 grid gap-4">
          {pillar.points.map(([key, PointIcon]) => (
            <li key={key} className="flex gap-3">
              <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-surface-2">
                <PointIcon className={cn("size-4", pillar.tone)} />
              </span>
              <div className="min-w-0">
                <p className="font-semibold">{t(`pillars.${pillar.id}.points.${key}.title`)}</p>
                <p className="text-sm text-muted">{t(`pillars.${pillar.id}.points.${key}.text`)}</p>
              </div>
            </li>
          ))}
        </ul>
      </Modal>
    </div>
  );
}
