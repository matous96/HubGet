import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TONES = { info: "text-muted", warning: "text-warning", danger: "text-danger" };

/**
 * Upozornění na klidné ploše: význam nese barevná ikona, text zůstává běžný a dobře čitelný.
 * `inset` = uvnitř karty nebo dialogu (jiný podklad místo rámečku).
 */
export function Notice({
  icon: Icon,
  tone = "info",
  inset,
  role,
  className,
  children,
}: {
  icon: LucideIcon;
  tone?: keyof typeof TONES;
  inset?: boolean;
  role?: "status" | "alert";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={role}
      className={cn("flex items-start gap-3 rounded-2xl text-sm", inset ? "bg-surface-2 px-3.5 py-2.5" : "border border-line bg-surface px-4 py-3", className)}
    >
      <Icon className={cn("mt-0.5 size-4 shrink-0", TONES[tone])} aria-hidden />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
