/**
 * Kamera, mikrofon a poloha (jako „Zpráva o soukromí aplikací“ v iPhonu a „Panel ochrany
 * soukromí“ v Androidu) – backend sensor_access.rs čte záznamy, které si Windows vede samo:
 *  - SensorAccessPanel – Přehled počítače: které aplikace schopnost naposledy použily,
 *    odkaz do Nastavení Windows, kde jde přístup odebrat,
 *  - SensorAccessNote – věta v detailu nainstalované aplikace (Soukromí aplikací).
 * Jen čtení v tomto počítači, nic se neodesílá.
 */
import { invoke } from "@tauri-apps/api/core";
import { useQuery } from "@tanstack/react-query";
import { Camera, MapPin, Mic, ScanEye, type LucideIcon } from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { type InstalledItem, useInstalledItems } from "@/hooks/useInstalledItems";
import { nameKey } from "@/hooks/usePackages";
import { isTauri } from "@/lib/tauri";
import { cn, formatRelative } from "@/lib/utils";
import { useSettings } from "@/store/settings";
import { useToasts } from "@/store/toasts";

export const SENSOR_CAPABILITIES = ["camera", "microphone", "location"] as const;
export type SensorCapability = (typeof SENSOR_CAPABILITIES)[number];

const ICONS: Record<SensorCapability, LucideIcon> = { camera: Camera, microphone: Mic, location: MapPin };

/** Záznam z backendu (sensor_access.rs). */
export interface SensorUse {
  capability: SensorCapability;
  name: string;
  target: string;
  packaged: boolean;
  system: boolean;
  lastStart: number;
  /** null = používá právě teď. */
  lastStop: number | null;
  appIndex: number | null;
}

interface SensorReport {
  uses: SensorUse[];
  denied: SensorCapability[];
}

/** Záznam s nainstalovanou aplikací, které patří (je-li známá). */
export type SensorRow = SensorUse & { item?: InstalledItem };

/** Kolik záznamů na schopnost ukázat, než se rozbalí všechny. */
const SHOWN = 4;

/** Rodina balíčku z id balíčku MSIX od wingetu („MSIX\\Name_1.2.3.0_x64__pubid“ → „name_pubid“). */
export function msixFamily(packageId: string): string | null {
  const match = /^MSIX\\([^_\\]+)_[^_]*_[^_]*_[^_]*_([^_]+)$/i.exec(packageId);
  return match ? `${match[1]}_${match[2]}`.toLowerCase() : null;
}

/**
 * Aplikace z Microsoft Storu podle rodiny balíčku: nejdřív přesně podle id balíčku MSIX,
 * jinak (ne u součástí Windows) podle názvu – název balíčku („5319275A.WhatsAppDesktop_…“)
 * začíná názvem nainstalované aplikace (nejdelší shoda, aspoň 4 znaky).
 */
export function packagedOwner(family: string, items: readonly InstalledItem[], system = false): InstalledItem | undefined {
  const exact = items.find((i) => msixFamily(i.pkg.packageId) === family.toLowerCase());
  if (exact || system) return exact;
  const name = family.split("_")[0].split(".").pop() ?? "";
  const key = nameKey(name);
  let best: InstalledItem | undefined;
  let bestLength = 0;
  for (const item of items) {
    const itemKey = nameKey(item.entry.name);
    if (itemKey.length >= 4 && itemKey.length > bestLength && key.startsWith(itemKey)) {
      best = item;
      bestLength = itemKey.length;
    }
  }
  return best;
}

/** Přiřadí záznamům nainstalované aplikace (index z backendu, u balíčků podle názvu). */
export function withOwners(uses: readonly SensorUse[], items: readonly InstalledItem[]): SensorRow[] {
  return uses.map((use) => ({
    ...use,
    item: use.appIndex !== null ? items[use.appIndex] : use.packaged ? packagedOwner(use.target, items, use.system) : undefined,
  }));
}

export function useSensorAccess() {
  const { items, isLoading } = useInstalledItems();
  const apps = useMemo(() => items.map((i) => ({ packageId: i.pkg.packageId, name: i.pkg.name })), [items]);
  // Se zdrojem: stejné id balíčku u dvou správců (git ve Scoopu i Chocolatey) by jinak mohlo prohodit pořadí
  const key = items.map((i) => `${i.pkg.source}:${i.pkg.packageId}`).join("|");
  const query = useQuery({
    // Pořadí aplikací je v klíči – appIndex odpovídá `items` se stejným klíčem
    queryKey: ["sensor-access", key],
    queryFn: () => invoke<SensorReport>("sensor_access", { apps }),
    enabled: isTauri() && !isLoading,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
  const rows = useMemo(() => (query.data ? withOwners(query.data.uses, items) : []), [query.data, items]);
  // Načítání i dokud se čeká na seznam nainstalovaných (dotaz je zatím vypnutý)
  return { rows, denied: query.data?.denied ?? [], isLoading: isLoading || query.isPending, isError: query.isError };
}

/** „Právě teď“ / „před 3 dny“. */
function useWhen() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  return (row: SensorUse) =>
    row.lastStop === null ? t("sensors.now") : formatRelative(new Date(Math.max(row.lastStop, row.lastStart)).toISOString(), language);
}

const openSettings = (capability: SensorCapability) =>
  invoke("open_sensor_settings", { capability }).catch((error) => useToasts.getState().push("error", String(error)));

export function SensorAccessPanel() {
  const { t } = useTranslation();
  const { rows, denied, isLoading, isError } = useSensorAccess();
  const [showSystem, setShowSystem] = useState(false);
  const [expanded, setExpanded] = useState<SensorCapability | null>(null);
  const when = useWhen();
  if (!isTauri() || isError) return null;

  return (
    <section className="mb-6 rounded-2xl border border-line bg-surface p-5 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold">{t("sensors.title")}</h2>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
          <input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} className="size-3.5 accent-[var(--accent)]" />
          {t("sensors.showSystem")}
        </label>
      </div>
      <p className="mb-4 text-sm text-muted">{t("sensors.intro")}</p>
      {isLoading ? (
        <p className="text-sm text-muted">{t("sensors.loading")}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {SENSOR_CAPABILITIES.map((capability) => {
            const Icon = ICONS[capability];
            const list = rows.filter((r) => r.capability === capability && (showSystem || !r.system));
            const shown = expanded === capability ? list : list.slice(0, SHOWN);
            return (
              <div key={capability}>
                <h3 className="mb-1.5 flex flex-wrap items-center gap-2 text-sm font-semibold">
                  <Icon className="size-4 text-muted" aria-hidden />
                  {t(`sensors.cap.${capability}`)}
                  {denied.includes(capability) && (
                    <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-fg/80">{t("sensors.denied")}</span>
                  )}
                  <button type="button" onClick={() => void openSettings(capability)} className="ml-auto text-xs font-semibold text-accent hover:underline">
                    {t("sensors.settings")}
                  </button>
                </h3>
                {list.length === 0 ? (
                  <p className="text-sm text-muted">{t("sensors.none")}</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {shown.map((row) => (
                      <li key={`${row.capability}:${row.target}`} className="flex items-center gap-3 text-sm">
                        {row.item ? (
                          <Link to={`/package/${encodeURIComponent(row.item.entry.id)}`} className="min-w-0 flex-1 truncate font-medium hover:underline" title={row.target}>
                            {row.item.entry.name}
                          </Link>
                        ) : (
                          <span className="min-w-0 flex-1 truncate" title={row.target}>
                            {row.name}
                          </span>
                        )}
                        <span className={cn("flex shrink-0 items-center gap-1.5 text-xs tabular-nums", row.lastStop === null ? "font-semibold text-success" : "text-muted")}>
                          {row.lastStop === null && <span className="size-1.5 rounded-full bg-success" aria-hidden />}
                          {when(row)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {list.length > SHOWN && (
                  <button
                    type="button"
                    onClick={() => setExpanded(expanded === capability ? null : capability)}
                    className="mt-1.5 text-xs font-semibold text-accent hover:underline"
                  >
                    {expanded === capability ? t("sensors.less") : t("sensors.more", { count: list.length - SHOWN })}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/**
 * Detail nainstalované aplikace: kdy naposledy použila kameru, mikrofon nebo polohu. Jen text
 * v řádku (vedle sbaleného „Soukromí aplikací“ se zkrátí výpustkou); `icon` = i s ikonou.
 */
export function SensorAccessNote({ appId, icon }: { appId: string; icon?: boolean }) {
  const { t } = useTranslation();
  const { rows } = useSensorAccess();
  const when = useWhen();
  // Jeden záznam na schopnost – nejčerstvější (EXE aplikace může být víc)
  // Bez součástí Windows (herní panel Xboxu není aplikace Xbox)
  const mine = SENSOR_CAPABILITIES.map((c) => rows.find((r) => r.capability === c && !r.system && r.item?.entry.id === appId)).filter((r) => r !== undefined);
  if (!mine.length) return null;
  return (
    <span>
      {icon && <ScanEye className="mr-1.5 inline size-3.5 align-[-0.2em]" aria-hidden />}
      {t("sensors.lastUsed")}{" "}
      {mine.map((row, i) => (
        <Fragment key={row.capability}>
          {i > 0 && " · "}
          <span className={cn(row.lastStop === null && "font-semibold text-success")}>
            {t(`sensors.capShort.${row.capability}`)} {when(row)}
          </span>
        </Fragment>
      ))}
    </span>
  );
}
