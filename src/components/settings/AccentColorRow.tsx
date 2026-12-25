/**
 * Barva zvýraznění: přednastavené palety a vlastní barva přes výběr barvy / HEX
 * kód – v Nastavení → Vzhled a v úvodním průvodci pod logem. Uplatňuje ji useTheme
 * (proměnná --accent), takže se logo, tlačítka, odznaky a aktivní stavy přebarví hned.
 */
import { Check, Pipette } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LOGO_COLORS } from "@/lib/logo";
import { cn } from "@/lib/utils";
import { useSettings } from "@/store/settings";
import { Row } from "./SettingsUi";

/** Přednastavené barvy; null = výchozí limetka z loga HubGetu. */
const PRESETS: { id: string; color: string | null }[] = [
  { id: "default", color: null },
  { id: "purple", color: "#7c3aed" },
  { id: "blue", color: "#2563eb" },
  { id: "teal", color: "#0d9488" },
  { id: "green", color: "#16a34a" },
  { id: "orange", color: "#ea580c" },
  { id: "pink", color: "#db2777" },
  { id: "red", color: "#dc2626" },
];

/** Výchozí barva – kvůli náhledu ve výběru barvy. */
const DEFAULT_ACCENT = LOGO_COLORS.background;

export function AccentColorRow() {
  const { t } = useTranslation();
  return (
    <Row label={t("accent.label")} hint={t("accent.hint")}>
      {/* Popis se zalomí dřív než vzorník – vlastní barva by jinak spadla na druhý řádek */}
      <AccentSwatches className="shrink-0 justify-end" />
    </Row>
  );
}

/**
 * Samotný vzorník. Mezera kolem označené barvy má barvu --surface, patří tedy na kartu.
 * `compact` u vlastní barvy vynechá HEX kód, aby vzorník zůstal na jednom řádku.
 */
export function AccentSwatches({ className, compact }: { className?: string; compact?: boolean }) {
  const { t } = useTranslation();
  const accent = useSettings((s) => s.accentColor);
  const setAccent = useSettings((s) => s.setAccentColor);
  const custom = accent && !PRESETS.some((p) => p.color === accent);

  return (
    <div role="group" aria-label={t("accent.label")} className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {PRESETS.map((preset) => {
        const active = preset.color === accent;
        const shown = preset.color ?? DEFAULT_ACCENT;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => setAccent(preset.color)}
            aria-pressed={active}
            aria-label={t(`accent.${preset.id}`)}
            title={t(`accent.${preset.id}`)}
            className={cn(
              "flex size-7 cursor-pointer items-center justify-center rounded-full ring-offset-2 ring-offset-surface transition-shadow",
              active ? "ring-2 ring-fg/60" : "hover:ring-2 hover:ring-fg/30",
            )}
            style={{ background: shown }}
          >
            {active && (
              <Check
                className={cn("size-3.5", preset.color && "text-white drop-shadow")}
                style={preset.color ? undefined : { color: LOGO_COLORS.glyph }}
                strokeWidth={3}
              />
            )}
          </button>
        );
      })}
      {/* Vlastní barva: systémový výběr barvy, HEX kód se zobrazí vedle */}
      <label
        title={t("accent.custom")}
        className={cn(
          "relative flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-line px-2 text-xs font-medium text-muted transition-colors hover:text-fg has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-4 has-[:focus-visible]:outline-(--accent)",
          custom && "border-transparent ring-2 ring-fg/60 ring-offset-2 ring-offset-surface",
        )}
      >
        <span className="size-4 rounded-full" style={{ background: custom ? accent : "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)" }} />
        {custom && !compact ? accent.toUpperCase() : <Pipette className="size-3.5" />}
        <input
          type="color"
          value={accent ?? DEFAULT_ACCENT}
          onChange={(e) => setAccent(e.target.value)}
          aria-label={t("accent.custom")}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
