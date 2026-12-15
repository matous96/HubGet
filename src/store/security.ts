/**
 * Oprávnění správce a další nebezpečná nastavení (Nastavení → Oprávnění
 * správce, po vzoru UniGetUI). Vše je ve výchozím stavu vypnuté.
 *
 * Nastavení se posílá do backendu (příkaz `set_security_policy`, hook
 * useSecurityPolicySync) – podle něj backend řídí povýšení přes UAC, vlastní
 * argumenty, příkazy před / po instalaci a cesty ke správcům balíčků.
 * Frontend podle něj skrývá odpovídající volby a čistí importované sady.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { InstallerFeatureId, InstallOptions } from "@/types";

/** Správci, kterým jde nastavit vlastní cestu ke spustitelnému souboru. */
export type PathManager = "winget" | "chocolatey" | "scoop";

export interface SecurityPolicy {
  /** Každou operaci spustit s právy správce (UAC). */
  elevateAlways: boolean;
  /** O práva správce požádat jen jednou za spuštění HubGetu (povýšený pomocník zůstane běžet). */
  elevateOnce: boolean;
  /**
   * Aktualizace s právy správce bez ptaní – pomocník z Plánovače úloh (Nastavení → Aktualizace
   * balíčků; admin_task.rs). Zapíná se až po úspěšném vytvoření úlohy (AdminUpdatesCard).
   */
  adminUpdates: boolean;
  /** Zakázat jakékoli povýšení – operace, která se nepovýší sama, selže. */
  elevationProhibited: boolean;
  /** Delegovat operace na broker Devolutions Agent (zatím nepodporováno). */
  devolutionsBroker: boolean;
  /** Povolit vlastní argumenty příkazového řádku (volby instalace). */
  allowCustomArgs: boolean;
  /** Povolit vlastní příkazy před instalací a po ní. */
  allowPrePostCommands: boolean;
  /** Povolit změnu cest ke spustitelným souborům správců balíčků. */
  allowCustomManagerPaths: boolean;
  managerPaths: Partial<Record<PathManager, string>>;
  /** Při importu sady převzít vlastní argumenty příkazového řádku. */
  allowImportCustomArgs: boolean;
  /** Při importu sady převzít příkazy před instalací a po ní. */
  allowImportPrePostCommands: boolean;
}

interface SecurityState extends SecurityPolicy {
  set: (changes: Partial<SecurityPolicy>) => void;
}

export const useSecurity = create<SecurityState>()(
  persist(
    (set) => ({
      elevateAlways: false,
      elevateOnce: false,
      adminUpdates: false,
      elevationProhibited: false,
      devolutionsBroker: false,
      allowCustomArgs: false,
      allowPrePostCommands: false,
      allowCustomManagerPaths: false,
      managerPaths: {},
      allowImportCustomArgs: false,
      allowImportPrePostCommands: false,
      set: (changes) => set(changes),
    }),
    { name: "unibox-security" },
  ),
);

/**
 * Volby instalace podle povolení: bez povolení zmizí vlastní argumenty,
 * příkazy před / po instalaci a při zákazu povýšení i „jako správce“.
 * (Backend totéž hlídá znovu – viz set_security_policy.)
 */
export function applySecurityPolicy(options: InstallOptions | undefined): InstallOptions | undefined {
  if (!options) return options;
  const s = useSecurity.getState();
  const result = { ...options };
  if (!s.allowCustomArgs) delete result.customArgs;
  if (!s.allowPrePostCommands) {
    delete result.preCommand;
    delete result.postCommand;
  }
  if (s.elevationProhibited) delete result.asAdmin;
  return result;
}

const isText = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 2000;
/** Cílová složka ze souboru: jen místní absolutní cesta (síťová by poslala přihlášení cizímu serveru). */
const LOCAL_FOLDER = /^[A-Za-z]:\\(?!.*(?:^|[\\/])\.\.(?:[\\/]|$))[^"<>|?*\p{Cc}]{0,250}$/u;

/**
 * Volby převzaté ze sady, profilu nebo účtu: jen vyjmenované volby se správným typem, všechno
 * ostatní se zahodí (parametry instalátoru skládá HubGet sám, přeskočení kontrolního součtu
 * a očekávaný podpis patří k počítači). Vlastní argumenty a příkazy jen s povolením importu.
 */
export function sanitizeImportedOptions(options: InstallOptions | undefined): InstallOptions | undefined {
  if (!options) return options;
  const s = useSecurity.getState();
  const result: InstallOptions = {};
  for (const key of ["asAdmin", "interactive", "noRestart", "uninstallPrevious"] as const) {
    if (typeof options[key] === "boolean") result[key] = options[key];
  }
  if (options.architecture === "x64" || options.architecture === "x86" || options.architecture === "arm64") result.architecture = options.architecture;
  if (options.scope === "user" || options.scope === "machine") result.scope = options.scope;
  if (isText(options.location) && LOCAL_FOLDER.test(options.location)) result.location = options.location;
  if (Array.isArray(options.features)) result.features = options.features.filter((f): f is InstallerFeatureId => typeof f === "string" && /^[A-Za-z]{1,40}$/.test(f)).slice(0, 20);
  if (s.allowImportCustomArgs) {
    if (isText(options.customArgs)) result.customArgs = options.customArgs;
    if (isText(options.updateArgs)) result.updateArgs = options.updateArgs;
  }
  if (s.allowImportPrePostCommands) {
    if (isText(options.preCommand)) result.preCommand = options.preCommand;
    if (isText(options.postCommand)) result.postCommand = options.postCommand;
  }
  return Object.keys(result).length ? result : undefined;
}

/** Nastavení pro backend (jen to, co backend uplatňuje). */
export interface BackendPolicy {
  elevationProhibited: boolean;
  alwaysElevate: boolean;
  cacheElevation: boolean;
  adminTask: boolean;
  allowCustomArgs: boolean;
  allowPrePostCommands: boolean;
  managerPaths: Partial<Record<PathManager, string>>;
}

export function backendPolicy(s: SecurityPolicy): BackendPolicy {
  const allowed = !s.elevationProhibited;
  return {
    elevationProhibited: s.elevationProhibited,
    alwaysElevate: allowed && s.elevateAlways,
    // Práva správce se vyžádají jednou a povýšený pomocník pak obslouží další operace
    cacheElevation: allowed && s.elevateOnce,
    // Aktualizace s právy správce bez ptaní (úloha Plánovače úloh) – ne se zákazem povýšení
    adminTask: allowed && s.adminUpdates,
    allowCustomArgs: s.allowCustomArgs,
    allowPrePostCommands: s.allowPrePostCommands,
    // Cesty jen se zapnutým povolením – jinak backend používá výchozí
    managerPaths: s.allowCustomManagerPaths ? s.managerPaths : {},
  };
}

/**
 * Co z poslaného nastavení backend nepřijal (uživatel uvolnění v dialogu Windows odmítl) – změny,
 * kterými se přepínače vrátí na to, co opravdu platí.
 */
export function declinedChanges(sent: BackendPolicy, effective: BackendPolicy | null | undefined): Partial<SecurityPolicy> {
  if (!effective) return {};
  const changes: Partial<SecurityPolicy> = {};
  if (sent.allowCustomArgs && !effective.allowCustomArgs) changes.allowCustomArgs = false;
  if (sent.allowPrePostCommands && !effective.allowPrePostCommands) changes.allowPrePostCommands = false;
  if (sent.cacheElevation && !effective.cacheElevation) changes.elevateOnce = false;
  if (!sent.elevationProhibited && effective.elevationProhibited) changes.elevationProhibited = true;
  const managers = Object.keys(sent.managerPaths) as PathManager[];
  if (managers.some((m) => (sent.managerPaths[m] ?? "") !== (effective.managerPaths[m] ?? ""))) {
    changes.managerPaths = { ...effective.managerPaths };
    if (!Object.values(effective.managerPaths).some(Boolean)) changes.allowCustomManagerPaths = false;
  }
  return changes;
}
