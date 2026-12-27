/**
 * Nabídka „⋯“ s méně častými akcemi stránky – ať v záhlaví zůstane jen hlavní tlačítko.
 * Položky (MoreItem) nabídku po kliknutí zavřou.
 */
import { Check, Ellipsis, type LucideIcon } from "lucide-react";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMenu } from "@/hooks/useMenu";
import { cn } from "@/lib/utils";

const CloseMenu = createContext<() => void>(() => undefined);

/** `solid` = větší tlačítko s podkladem do řady s ostatními v záhlaví detailu aplikace. */
export function MoreMenu({ children, label, solid }: { children: ReactNode; label?: string; solid?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useMenu(root, open, () => setOpen(false));
  const name = label ?? t("menu.more");
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label={name}
        title={name}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          "flex cursor-pointer items-center justify-center rounded-full transition-colors",
          solid ? "size-11 text-fg" : "size-9",
          solid ? (open ? "bg-surface-3" : "bg-surface-2 hover:bg-surface-3") : open ? "bg-surface-2 text-fg" : "text-muted hover:bg-surface-2 hover:text-fg",
        )}
      >
        <Ellipsis className="size-5" />
      </button>
      {open && (
        <div
          role="menu"
          className={cn(
            "absolute top-full right-0 z-30 mt-2 w-64 rounded-2xl border border-line bg-surface p-1.5 shadow-card-hover",
            // V úzkém detailu jsou tlačítka vlevo – nabídka se otevře doprava, ať nezajede mimo stránku
            solid && "@max-2xl:right-auto @max-2xl:left-0",
          )}
        >
          <CloseMenu.Provider value={() => setOpen(false)}>{children}</CloseMenu.Provider>
        </div>
      )}
    </div>
  );
}

interface MoreItemProps {
  icon?: LucideIcon;
  label: string;
  /** Vybraná položka ze skupiny voleb (fajfka vpravo). */
  checked?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function MoreItem({ icon: Icon, label, checked, disabled, onClick }: MoreItemProps) {
  const close = useContext(CloseMenu);
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        close();
        onClick();
      }}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm outline-none transition-colors hover:bg-surface-2 focus-visible:bg-surface-2 disabled:cursor-default disabled:opacity-50"
    >
      {Icon && <Icon className="size-4 shrink-0 text-muted" />}
      <span className="min-w-0 flex-1">{label}</span>
      {checked && <Check className="size-4 shrink-0 text-accent" />}
    </button>
  );
}

/** Nadpis skupiny položek v nabídce. */
export function MoreGroup({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 border-t border-line px-3 pt-2.5 pb-1 text-xs text-muted first:mt-0 first:border-t-0 first:pt-1.5">{children}</p>;
}

interface PillSelectProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  label: string;
}

/** Výběr ve tvaru pilulky (řazení, zdroj…) – místo řady tlačítek. */
export function PillSelect<T extends string>({ value, onChange, options, label }: PillSelectProps<T>) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      aria-label={label}
      title={label}
      className="h-9 cursor-pointer rounded-full border border-line bg-surface px-3 text-sm outline-none transition-colors hover:bg-surface-2 focus:border-accent/50"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
