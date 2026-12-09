/**
 * Nevyžádané programy (Přehled počítače → Nevyžádané programy): podle názvu programu ve Windows.
 * Konzervativně – jen zkušební verze, které výrobci počítačů předinstalují, reklamní lišty
 * a známé pochybné „optimalizátory“ a prohlížeče, které se šíří přibalené k jiným instalátorům.
 * Užitečné nástroje výrobce (ovladače, podpora, správa baterie) sem nepatří.
 */

/** antivirus – často předinstalovaný na zkoušku (kdo ho má zaplacený, nechá si ho); trial – předinstalovaný program výrobce. */
export type BloatKind = "antivirus" | "trial" | "adware" | "pup";

export interface BloatRule {
  /** Klíč pro „Ponechat“ (zapamatuje se, že ho uživatel chce). */
  id: string;
  kind: BloatKind;
  match: RegExp;
}

export const BLOAT_RULES: BloatRule[] = [
  // Antiviry, které výrobci počítačů předinstalují na zkoušku – Microsoft Defender chrání zdarma
  { id: "mcafee", kind: "antivirus", match: /^McAfee (LiveSafe|Total Protection|WebAdvisor|Safe Connect|Security Scan Plus|AntiVirus|Personal Security|Smart Security)\b/i },
  { id: "norton", kind: "antivirus", match: /^Norton (360|Security|AntiVirus|Utilities|Safe Web|Power Eraser|Online Backup)\b/i },
  { id: "wildtangent", kind: "trial", match: /WildTangent/i },
  { id: "cyberlink-trial", kind: "trial", match: /^CyberLink .*\b(Trial|Essentials)\b/i },
  { id: "dropbox-promo", kind: "trial", match: /^Dropbox (25 GB|Promotion|Offer)\b/i },
  { id: "acer-collection", kind: "trial", match: /^Acer (Collection|Jumpstart|Portal)\b/i },
  // Ne HP Sure Click (bezpečnostní software HP)
  { id: "hp-jumpstart", kind: "trial", match: /^HP (JumpStart|Documentation|Connection Optimizer)\b/i },
  // Reklamní lišty a únosci vyhledávání
  { id: "toolbars", kind: "adware", match: /\b(Ask Toolbar|Ask\.com|Conduit|Babylon (Toolbar|Chrome)|MyWebSearch|Yahoo! Toolbar|Bing Bar|Search Protect|Wajam|Delta Toolbar|Snap\.do|SweetIM)\b/i },
  // Pochybné optimalizátory, „aktualizátory ovladačů“ a prohlížeče přibalené k instalátorům
  {
    id: "optimizers",
    kind: "pup",
    match: /^(Restoro|Reimage Repair|Reimage|PC Accelerate|PCKeeper|Driver Support|DriverFix|Driver Updater|Outbyte (PC Repair|Driver Updater)|PC Optimizer Pro|SpeedUpMyPC|WinZip System Utilities|Advanced PC Cleaner|Segurazo|SAntivirus|ByteFence|Total PC Cleaner|PC Cleaner Pro|Systweak)\b/i,
  },
  // Jen prohlížeče šířené přibalené k jiným instalátorům – ne běžné alternativní prohlížeče
  { id: "browsers", kind: "pup", match: /^(Wave Browser|WebDiscover Browser|OneLaunch|Mighty Search)\b/i },
];

/** Pravidlo, které program podle názvu zachytí, nebo null. */
export function bloatRule(name: string): BloatRule | null {
  return BLOAT_RULES.find((rule) => rule.match.test(name.trim())) ?? null;
}
