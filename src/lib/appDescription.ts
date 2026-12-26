import i18n, { DESCRIPTIONS_NS } from "@/i18n";
import type { CatalogEntry } from "@/types";

/**
 * Popis aplikace v jazyce rozhraní. Přeložené jsou nejpoužívanější aplikace
 * (i18n/descriptions), ostatní mají anglický popis z katalogu.
 */
export function appDescription(entry: Pick<CatalogEntry, "id" | "description">): string {
  const translated: Record<string, string> | undefined = i18n.getResourceBundle(i18n.language, DESCRIPTIONS_NS);
  return translated?.[entry.id] ?? entry.description;
}
