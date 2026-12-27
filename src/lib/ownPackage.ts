/** Balíčky HubGetu u správců – id wingetu, Chocolatey a aplikace v bucketu Scoopu (packaging/). */
import type { CatalogEntry, InstalledPackage } from "@/types";

const OWN: Partial<Record<InstalledPackage["source"], string>> = { winget: "hubget.hubget", chocolatey: "hubget", scoop: "hubget" };

export function isOwnPackage({ source, packageId }: Pick<InstalledPackage, "source" | "packageId">): boolean {
  const id = packageId.toLowerCase();
  // Scoop: „bucket/aplikace“
  return (source === "scoop" ? id.slice(id.lastIndexOf("/") + 1) : id) === OWN[source];
}

/** Karta samotného HubGetu – kdo ji vidí, HubGet už má: místo Instalovat jen „Už máte“. */
export const isOwnApp = (entry: Pick<CatalogEntry, "sources">): boolean => entry.sources.some(isOwnPackage);
