/**
 * Úvodní průvodce pro nové uživatele (store/onboarding.ts): při prvním spuštění
 * po instalaci se sám ukáže a v sedmi krocích představí HubGet – univerzální
 * katalog, hodnocení a recenze, filtrování podle zdroje, oznámení a aktualizace,
 * pokročilou odinstalaci a správu po spuštění se zálohami. Každý krok má vlevo ukázku (zjednodušený výřez aplikace),
 * vpravo popis; na prvním si uživatel pod logem rovnou vybere barvu loga a aplikace. Další / Předchozí (i šipkami), tečky pro skok na krok,
 * „Přeskočit úvod“ (i Esc). Znovu ho spustí Nastavení → Obecné.
 */
import {
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  FileJson,
  FileCode2,
  FolderOpen,
  KeyRound,
  Link2,
  Search,
  ShieldCheck,
  SquarePen,
  Star,
  Trash2,
  Upload,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AccentSwatches } from "@/components/settings/AccentColorRow";
import { Switch } from "@/components/settings/SettingsUi";
import { SourceIcon } from "@/components/package/SourceIcon";
import { Button } from "@/components/ui/Button";
import { Stars } from "@/components/ui/Stars";
import { HubGetLogo } from "@/components/ui/Logo";
import { useOverlay } from "@/hooks/useOverlay";
import { useInstallableStats } from "@/hooks/usePackages";
import { LOGO_MARK_PATH } from "@/lib/logo";
import { SETTLE } from "@/lib/motion";
import { isTauri } from "@/lib/tauri";
import { cn, formatAppCount } from "@/lib/utils";
import { getSource } from "@/services/managers";
import { TestBuildBadge } from "./TestBuildBadge";
import { useOnboarding } from "@/store/onboarding";
import { useSettings } from "@/store/settings";
import type { SourceId } from "@/types";

const STEPS = ["welcome", "catalog", "reviews", "filter", "notifications", "uninstall", "startup"] as const;
type Step = (typeof STEPS)[number];

/** Průvodce počká, až se okno po spuštění vykreslí a usadí. */
const SHOW_DELAY = 900;
const APP_SOURCES: SourceId[] = ["winget", "chocolatey", "scoop"];

export function OnboardingDialog() {
  const { t } = useTranslation();
  const open = useOnboarding((s) => s.open);
  const complete = useOnboarding((s) => s.complete);
  // [krok, směr posunu pro animaci]
  const [[index, direction], setPage] = useState<[number, number]>([0, 1]);
  const step: Step = STEPS[index];
  const last = index === STEPS.length - 1;

  // První spuštění po instalaci → ukázat sám (jen v desktopové aplikaci)
  useEffect(() => {
    if (!isTauri() || useOnboarding.getState().hasCompletedOnboarding) return;
    const timer = setTimeout(() => useOnboarding.getState().show(), SHOW_DELAY);
    return () => clearTimeout(timer);
  }, []);

  // Při každém otevření od začátku
  useEffect(() => {
    if (open) setPage([0, 1]);
  }, [open]);

  const go = useCallback((next: number) => {
    setPage(([current]) => (next < 0 || next >= STEPS.length ? [current, 0] : [next, next > current ? 1 : -1]));
  }, []);

  const dialog = useRef<HTMLDivElement>(null);
  useOverlay(
    open,
    (e) => {
      if (e.key === "Escape") complete();
      // Při výběru barvy klávesnicí šipky krok nepřepínají – vzorník by zmizel i s fokusem
      else if (e.target instanceof Element && e.target.closest("[role=group]") && e.target.matches(":focus-visible")) return;
      else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
    },
    dialog,
  );

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            ref={dialog}
            role="dialog"
            aria-modal
            aria-label={t("onboarding.title")}
            tabIndex={-1}
            className="relative flex max-h-full w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-line bg-surface shadow-card-hover"
            initial={{ scale: 0.95, y: 12 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.95, y: 12 }}
            transition={SETTLE}
          >
            <button
              type="button"
              onClick={complete}
              aria-label={t("onboarding.skip")}
              className="absolute top-4 right-4 z-10 flex size-8 cursor-pointer items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <X className="size-4" />
            </button>
            {/* Průvodce překryje levý panel se štítkem testovací verze – proto i tady */}
            <TestBuildBadge className="absolute top-4 left-4 z-10" />

            <div className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
              <AnimatePresence mode="wait" initial={false} custom={direction}>
                <motion.div
                  key={step}
                  custom={direction}
                  initial={{ opacity: 0, x: direction * 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: direction * -16 }}
                  transition={{ duration: 0.22, ease: "easeOut" }}
                  className="grid md:grid-cols-[1.1fr_1fr]"
                >
                  {/* Ukázka */}
                  <div className="relative flex min-h-64 items-center justify-center overflow-hidden bg-surface-2 p-8 md:min-h-[29rem]">
                    <div className="relative w-full max-w-sm">
                      <Visual step={step} />
                    </div>
                  </div>
                  {/* Popis */}
                  <StepText step={step} index={index} />
                </motion.div>
              </AnimatePresence>
            </div>

            <footer className="flex flex-wrap items-center gap-3 border-t border-line px-6 py-4">
              {/* Na posledním kroku jen skryté – tečky zůstanou na místě */}
              <button
                type="button"
                onClick={complete}
                tabIndex={last ? -1 : undefined}
                aria-hidden={last || undefined}
                className={cn("cursor-pointer text-sm font-medium text-muted transition-colors hover:text-fg", last && "invisible")}
              >
                {t("onboarding.skip")}
              </button>
              {/* Tečky – průběh a skok na krok */}
              <div className="mx-auto flex items-center gap-1.5">
                {STEPS.map((id, i) => (
                  <button
                    key={id}
                    type="button"
                    aria-label={t("onboarding.stepOf", { current: i + 1, total: STEPS.length })}
                    aria-current={i === index ? "step" : undefined}
                    onClick={() => go(i)}
                    className={cn(
                      "h-2 cursor-pointer rounded-full transition-[width,background-color]",
                      i === index ? "w-6 bg-(--accent)" : "w-2 bg-surface-3 hover:bg-muted/50",
                    )}
                  />
                ))}
              </div>
              <div className="flex gap-2">
                {index > 0 && (
                  <Button variant="secondary" onClick={() => go(index - 1)}>
                    {t("onboarding.prev")}
                  </Button>
                )}
                <Button onClick={() => (last ? complete() : go(index + 1))} autoFocus>
                  {last ? t("onboarding.finish") : t("onboarding.next")}
                  <ArrowRight className="size-4" />
                </Button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Pravá část kroku: pořadí, nadpis, text a body (u odinstalace i přepínač). */
function StepText({ step, index }: { step: Step; index: number }) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const advancedUninstall = useSettings((s) => s.advancedUninstall);
  const setAdvancedUninstall = useSettings((s) => s.setAdvancedUninstall);
  const stats = useInstallableStats();
  // „Přes 25 000 aplikací“ – zaokrouhleno dolů na tisíce
  const count = formatAppCount(stats.loaded && stats.total >= 1000 ? Math.floor(stats.total / 1000) * 1000 : 25_000, language);
  const points = (step === "welcome" ? [1, 2, 3, 4] : [1, 2, 3]).map((n) => t(`onboarding.${step}.point${n}`, { count })).filter(Boolean);

  return (
    <div className="flex flex-col justify-center gap-4 p-8 md:pr-12">
      <p className="text-xs font-medium text-muted">
        {t("onboarding.stepOf", { current: index + 1, total: STEPS.length })}
      </p>
      <h2 className="font-display text-3xl font-semibold tracking-tight">{t(`onboarding.${step}.title`)}</h2>
      <p className="text-base leading-relaxed text-muted">{t(`onboarding.${step}.text`)}</p>
      <ul className="flex flex-col gap-2">
        {points.map((point) => (
          <li key={point} className="flex gap-2.5 text-sm">
            <Check className="mt-0.5 size-4 shrink-0 text-accent" />
            {point}
          </li>
        ))}
      </ul>
      {/* Pokročilou odinstalaci jde zapnout rovnou (jinak Nastavení → Obecné) */}
      {step === "uninstall" && isTauri() && (
        <label className="mt-1 flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-line bg-surface-2 px-4 py-3">
          <span>
            <span className="block text-sm font-medium">{t("onboarding.uninstall.toggle")}</span>
            <span className="block text-xs text-muted">{t("onboarding.uninstall.toggleHint")}</span>
          </span>
          <Switch checked={advancedUninstall} onChange={setAdvancedUninstall} label={t("onboarding.uninstall.toggle")} />
        </label>
      )}
      {(step === "welcome" || step === "reviews" || step === "notifications" || step === "startup") && <p className="text-xs text-pretty text-muted">{t(`onboarding.${step}.where`)}</p>}
    </div>
  );
}

function Visual({ step }: { step: Step }) {
  switch (step) {
    case "welcome":
      return <WelcomeVisual />;
    case "catalog":
      return <CatalogVisual />;
    case "reviews":
      return <ReviewsVisual />;
    case "filter":
      return <FilterVisual />;
    case "notifications":
      return <NotificationsVisual />;
    case "uninstall":
      return <UninstallVisual />;
    case "startup":
      return <StartupVisual />;
  }
}

/** Panel ukázky – zjednodušený výřez aplikace. */
function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-line bg-surface p-4 shadow-card", className)}>{children}</div>;
}

function WelcomeVisual() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-6">
      <HubGetLogo size={112} />
      {/* Barva loga i celé aplikace – přebarví se hned, stejné nastavení jako Nastavení → Vzhled */}
      <AccentSwatches compact className="justify-center rounded-2xl border border-line bg-surface p-3 shadow-sm" />
      <div className="flex flex-wrap justify-center gap-2">
        {[ShieldCheck, Search, Check].map((Icon, i) => (
          <span key={i} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface/90 px-3 py-1.5 text-xs font-medium shadow-sm">
            <Icon className="size-3.5 text-muted" />
            {t(`onboarding.welcome.pill${i + 1}`)}
          </span>
        ))}
      </div>
    </div>
  );
}

function SourceChip({ source }: { source: SourceId }) {
  const meta = getSource(source);
  return (
    <span
      className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold shadow-sm"
    >
      <SourceIcon source={source} className="size-3.5" />
      {meta.label}
      <span className={cn("size-2 rounded-full", meta.dot)} />
    </span>
  );
}

function CatalogVisual() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="flex flex-wrap justify-center gap-2">
        {APP_SOURCES.map((s) => (
          <SourceChip key={s} source={s} />
        ))}
      </div>
      {/* Tři zdroje se slijí do jedné karty */}
      <svg viewBox="0 0 200 36" className="h-9 w-48 text-muted/60" aria-hidden>
        <path d="M30 2 C30 22 100 14 100 34 M100 2 V34 M170 2 C170 22 100 14 100 34" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <Panel className="w-full">
        <div className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl bg-orange-500 text-lg font-semibold text-white">▶</span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold">VLC media player</p>
            <p className="flex items-center gap-1.5 text-xs text-muted">
              VideoLAN
              {APP_SOURCES.map((s) => (
                <span key={s} className={cn("size-1.5 rounded-full", getSource(s).dot)} />
              ))}
            </p>
          </div>
          <span className="rounded-full bg-fg/5 px-3 py-1.5 text-xs font-semibold text-accent">{t("onboarding.mock.install")}</span>
        </div>
      </Panel>
    </div>
  );
}

/** Hodnocení a recenze jako v detailu aplikace: průměr, pruhy 5 → 1, recenze a vlastní hodnocení. */
function ReviewsVisual() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const bars = [100, 22, 7, 3, 4];
  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex items-center gap-5">
        <div className="shrink-0">
          <p className="font-display text-5xl leading-none font-semibold tracking-tight">{(4.7).toLocaleString(language)}</p>
          <p className="mt-1.5 text-xs text-muted">{t("reviews.ratingsCount", { formatted: (1284).toLocaleString(language) })}</p>
        </div>
        <div className="flex flex-1 flex-col gap-1">
          {bars.map((width, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="flex w-11 justify-end gap-px text-fg/70">
                {Array.from({ length: 5 - i }, (_, k) => (
                  <Star key={k} className="size-2" fill="currentColor" strokeWidth={0} />
                ))}
              </span>
              <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
                <span className="block h-full rounded-full bg-fg/70" style={{ width: `${width}%` }} />
              </span>
            </div>
          ))}
        </div>
      </Panel>
      <Panel className="p-3.5">
        <p className="text-sm font-semibold">{t("onboarding.mock.reviewTitle")}</p>
        <p className="mt-1 flex items-center gap-2 text-[11px] text-muted">
          <Stars value={5} size={11} className="text-fg/80" />
          {t("onboarding.mock.reviewMeta")}
        </p>
        <p className="mt-1.5 text-xs leading-relaxed text-fg/80">{t("onboarding.mock.reviewText")}</p>
      </Panel>
      <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-2.5 shadow-sm">
        <span className="text-xs font-semibold">{t("reviews.yourRating")}</span>
        <Stars value={4} size={16} className="text-accent" />
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1.5 text-xs font-semibold">
          <SquarePen className="size-3.5 text-accent" />
          {t("reviews.write")}
        </span>
      </div>
    </div>
  );
}

function FilterVisual() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-xs shadow-sm">
        <span className={cn("size-2 rounded-full", getSource("winget").dot)} />
        <span className="flex-1 font-semibold">{t("onboarding.mock.onlyWinget")}</span>
        <span className="rounded-full border border-line bg-surface px-2 py-0.5 text-[11px] font-semibold">{t("onboarding.mock.showAll")}</span>
      </div>
      <Panel className="relative p-3">
        <p className="px-2 pb-2 text-xs font-medium text-muted">{t("community.sources")}</p>
        {APP_SOURCES.map((s, i) => (
          <div
            key={s}
            className={cn(
              "flex items-center gap-3 rounded-xl px-3 py-2 text-sm",
              i === 0 ? "bg-accent/12 font-semibold text-accent" : "text-fg/85",
            )}
          >
            <span className={cn("size-2 rounded-full", getSource(s).dot)} />
            <span className="flex-1">{getSource(s).label}</span>
            <span className="text-[11px] tabular-nums opacity-80">{["15 776", "12 027", "4 702"][i]}</span>
          </div>
        ))}
        {/* Kurzor nad zamčeným zdrojem */}
        <svg viewBox="0 0 24 24" className="absolute top-[3.4rem] right-16 size-6 drop-shadow" aria-hidden>
          <path d="M5 3 L5 19 L9.5 14.5 L12.5 21 L15 20 L12 13.5 L18 13.5 Z" fill="white" stroke="black" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      </Panel>
    </div>
  );
}

/** Zvoneček s výsledky operací (hotovo, chyba) a oranžová tečka aktualizací na ikoně u hodin. */
function NotificationsVisual() {
  const { t } = useTranslation();
  const rows: [LucideIcon, string, string, string][] = [
    [CheckCircle2, "text-success", "VLC media player", t("notifications.updateDone", { source: "WinGet" })],
    [
      XCircle,
      "text-danger",
      "Zoom Workplace",
      t("notifications.failed", { kind: t("history.kind.update"), source: "WinGet", error: t("wingetError.installerFailed", { code: "0x80070643" }) }),
    ],
    [CheckCircle2, "text-success", "7-Zip", t("notifications.installDone", { source: "Scoop" })],
  ];
  return (
    <div className="flex flex-col gap-3">
      <Panel className="p-0">
        <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-sm font-semibold">
          <Bell className="size-4 text-muted" />
          {t("notifications.title")}
        </p>
        {rows.map(([Icon, tone, name, message]) => (
          <div key={name} className="flex gap-2.5 border-b border-line px-4 py-2.5 last:border-b-0">
            <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} />
            <div className="min-w-0">
              <p className="text-xs font-semibold">{name}</p>
              <p className={cn("text-[11px] leading-snug", tone === "text-danger" ? "text-fg/85" : "text-muted")}>{message}</p>
            </div>
          </div>
        ))}
      </Panel>
      {/* Ikona u hodin s tečkou – jsou k dispozici aktualizace */}
      <div className="flex items-center gap-3 self-end rounded-xl border border-line bg-surface px-3 py-2 shadow-sm">
        <span className="text-[11px] text-muted">{t("tray.updatesCount", { count: 3 })}</span>
        <span className="relative">
          {/* Ikona u hodin je jednobarevná jako systémové ikony, barvu zvýraznění nepřebírá */}
          <svg viewBox="5 5 54 54" className="size-5" aria-hidden>
            <path d={LOGO_MARK_PATH} fill="currentColor" />
          </svg>
          <span className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-orange-500 ring-2 ring-surface" />
        </span>
        <span className="text-[11px] font-medium tabular-nums">10:24</span>
      </div>
    </div>
  );
}

function UninstallVisual() {
  const { t } = useTranslation();
  const rows: [LucideIcon, string][] = [
    [FolderOpen, "%AppData%\\Example"],
    [FolderOpen, "C:\\Program Files\\Example"],
    [KeyRound, "HKCU\\Software\\Example"],
    [Link2, t("onboarding.mock.shortcut")],
  ];
  return (
    <Panel>
      <p className="mb-3 text-sm font-semibold">{t("onboarding.mock.leftovers")}</p>
      <div className="flex flex-col gap-1.5">
        {rows.map(([Icon, label]) => (
          <div key={label} className="flex items-center gap-2.5 rounded-lg bg-surface-2 px-2.5 py-2 text-xs">
            <span className="flex size-4 items-center justify-center rounded bg-accent text-accent-fg">
              <Check className="size-3" strokeWidth={3} />
            </span>
            <Icon className="size-3.5 shrink-0 text-muted" />
            <span className="truncate font-mono">{label}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger">
          <Trash2 className="size-3.5" />
          {t("onboarding.mock.toRecycleBin")}
        </span>
      </div>
    </Panel>
  );
}

function StartupVisual() {
  const { t } = useTranslation();
  const items: [string, "high" | "medium" | "low", boolean][] = [
    ["Spotify", "high", false],
    ["OneDrive", "medium", true],
    ["Discord", "low", true],
  ];
  const impact = { high: "bg-danger/12 text-danger", medium: "bg-warning/12 text-warning", low: "bg-success/12 text-success" };
  const actions: [LucideIcon, string][] = [
    [FileJson, t("onboarding.mock.exportJson")],
    [FileCode2, t("onboarding.mock.exportHtml")],
    [Upload, t("onboarding.mock.import")],
  ];
  return (
    <div className="flex flex-col gap-3">
      <Panel className="p-3">
        {items.map(([name, level, on]) => (
          <div key={name} className="flex items-center gap-3 rounded-xl px-2 py-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-surface-2 text-xs font-semibold">{name[0]}</span>
            <span className="flex-1 text-sm font-medium">{name}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", impact[level])}>{t(`onboarding.mock.impact_${level}`)}</span>
            <span className={cn("relative inline-flex h-5 w-9 items-center rounded-full", on ? "bg-accent" : "bg-surface-3")}>
              <span className={cn("inline-block size-4 rounded-full shadow", on ? "translate-x-[18px] bg-accent-fg" : "translate-x-0.5 bg-white")} />
            </span>
          </div>
        ))}
      </Panel>
      <div className="flex gap-2">
        {actions.map(([Icon, label]) => (
          <span key={label} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-2 py-2 text-xs font-semibold shadow-sm">
            <Icon className="size-3.5 text-muted" />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
