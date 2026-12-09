/**
 * Aplikace v jazyce HubGetu (Nastavení → Aktualizace balíčků → Jazyk instalovaných aplikací):
 * jazyková varianta balíčku wingetu, kterou katalog slučuje do karty („Mozilla.Firefox.cs“),
 * se instaluje místo základního balíčku. Jen u instalace a stažení – aktualizace zůstane
 * u nainstalované varianty. (winget --locale nejde: jako požadavek odmítne každý instalátor,
 * který jazyk v manifestu neuvádí – tedy většinu balíčků.)
 */
import type { PackageVariant } from "@/types";

/** Kódy jazykových variant balíčků v pořadí přednosti (angličtina je obvykle základní balíček). */
const VARIANT_CODES: Record<string, string[]> = {
  cs: ["cs", "cs-CZ"],
  de: ["de", "de-DE"],
  es: ["es-ES", "es"],
  fr: ["fr", "fr-FR"],
  pt: ["pt-BR", "pt", "pt-PT"],
  zh: ["zh-CN", "zh-Hans", "zh"],
};

/** Id jazykové varianty pro jazyk HubGetu, nebo null (žádná taková varianta). */
export function languageVariant(variants: PackageVariant[] | undefined, language: string): string | null {
  for (const code of VARIANT_CODES[language] ?? []) {
    const found = variants?.find((v) => v.code.toLowerCase() === code.toLowerCase());
    if (found) return found.packageId;
  }
  return null;
}
