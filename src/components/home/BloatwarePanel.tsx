/**
 * Nevyžádané programy (Přehled počítače; data/bloatware.ts): zkušební verze od výrobce počítače,
 * reklamní lišty a pochybné optimalizátory mezi nainstalovanými programy – s důvodem a tlačítkem
 * Odinstalovat (s potvrzením, UninstallButton). „Ponechat“ program ze seznamu skryje natrvalo.
 */
import { ShieldAlert } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { PackageIcon } from "@/components/package/PackageIcon";
import { UninstallButton } from "@/components/package/UninstallButton";
import { Button } from "@/components/ui/Button";
import { bloatRule } from "@/data/bloatware";
import type { InstalledItem } from "@/hooks/useInstalledItems";

interface KeptState {
  /** Programy, které si uživatel nechal (podle názvu ve Windows). */
  kept: string[];
  keep: (name: string) => void;
}

export const useBloatKept = create<KeptState>()(
  persist((set, get) => ({ kept: [], keep: (name) => set({ kept: [...get().kept, name] }) }), { name: "unibox-bloat-kept" }),
);

export function BloatwarePanel({ items }: { items: InstalledItem[] }) {
  const { t } = useTranslation();
  const kept = useBloatKept((s) => s.kept);
  const keep = useBloatKept((s) => s.keep);
  const found = useMemo(
    () =>
      items
        .map((item) => ({ item, rule: bloatRule(item.pkg.name) }))
        .filter((f): f is { item: InstalledItem; rule: NonNullable<typeof f.rule> } => !!f.rule && !kept.includes(f.item.pkg.name)),
    [items, kept],
  );
  if (!found.length) return null;

  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <h2 className="mb-1 flex items-center gap-2 font-display text-lg font-bold">
        <ShieldAlert className="size-5 text-accent" />
        {t("bloat.title", { count: found.length })}
      </h2>
      <p className="mb-3 text-sm text-muted">{t("bloat.intro")}</p>
      <ul className="-mx-2">
        {found.map(({ item, rule }) => (
          <li key={`${item.pkg.source}:${item.pkg.packageId}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-surface-2">
            <PackageIcon id={item.entry.id} name={item.entry.name} iconUrl={item.entry.iconUrl} size={32} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{item.pkg.name}</p>
              <p className="text-xs text-muted">{t(`bloat.kind.${rule.kind}`)}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => keep(item.pkg.name)}>
              {t("bloat.keep")}
            </Button>
            <UninstallButton entry={item.entry} />
          </li>
        ))}
      </ul>
    </section>
  );
}
