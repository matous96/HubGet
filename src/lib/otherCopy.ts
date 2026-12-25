/**
 * Druhá kopie odinstalované aplikace od jiného správce (Signal z WinGetu i ze Scoopu, Telegram
 * z WinGetu i z Microsoft Storu). Data v AppData mají kopie společná – dokud některá zůstává,
 * nejsou to zbytky a HubGet je nesmí nabídnout ke smazání.
 */
import { installedNameKey } from "@/lib/nameKey";
import { wingetBaseId } from "@/lib/wingetVariant";
import { getSource } from "@/services/managers/sources";
import type { CatalogEntry, InstalledPackage, Job } from "@/types";

const idOf = (source: string, packageId: string) => `${source}:${packageId}`.toLowerCase();

/**
 * Najde ji podle balíčků téže aplikace v katalogu (`extras/telegram` = `Telegram.TelegramDesktop`),
 * jinak podle názvu (knihovna z npm či pip se stejným názvem kopie není). Vynechá programy, které winget
 * zná jen z registru Windows a ze Storu bez zdroje („ARP\\…“, „MSIX\\…“) – ty porovnává backend, který pozná
 * i nedoběhlý odinstalátor a doplňky klasických programů – a nalezené jen podle složky na disku: to může
 * být právě zbytek. Program rozbalený na ploše (portable) kopie je.
 */
export function otherCopy(
  installed: InstalledPackage[],
  entry: CatalogEntry | undefined,
  job: Pick<Job, "appName" | "source" | "packageId">,
): InstalledPackage | undefined {
  const own = idOf(job.source, job.packageId);
  const ids = new Set(entry?.sources.map((s) => idOf(s.source, s.packageId)));
  const names = new Set([job.appName, entry?.name ?? ""].map(installedNameKey).filter((key) => key.length >= 2));
  return installed.find((p) => {
    if ((p.origin === "local" && !p.portable) || (p.diskLocation && !p.portable) || idOf(p.source, p.packageId) === own) return false;
    const base = p.source === "winget" ? wingetBaseId(p.packageId) : null;
    return ids.has(idOf(p.source, p.packageId)) || (base !== null && ids.has(idOf(p.source, base)))
      || (getSource(p.source).group === "apps" && names.has(installedNameKey(p.name)));
  });
}
