/**
 * Vydavatelé instalátorů (digitální podpis Authenticode – signatures.rs): u každé aplikace,
 * kterou HubGet nainstaloval nebo aktualizoval přes winget, kdo podepsal její instalátor.
 * Při další aktualizaci ho backend porovná: instalátor podepsaný někým jiným nebo bez podpisu
 * (dříve podepsaný) se nespustí – podvržený balíček s jiným instalátorem by se tak neprosadil
 * (doplňuje kontrolu SHA-256 z manifestu a změny serveru instalátoru, store/installerUrls.ts).
 * Změnu jde přijmout v detailu aplikace („Důvěřovat novému vydavateli“).
 *
 * Když HubGet instalátor nestáhne sám (server ho odmítl), podpis ověřit nejde a operace se taky
 * zastaví (`unverified`) – jinak by stačilo stažení HubGetu zablokovat a kontrola by se přeskočila.
 * Povolení platí jen pro tu jednu verzi a jen pro neověřitelný podpis: známý vydavatel zůstane
 * zapamatovaný a backend ho porovná, jakmile podpis přečíst jde (`allowUnverified`).
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface SignerChange {
  /** Dřívější vydavatel. */
  from: string;
  /** Nový („“ = instalátor bez podpisu). */
  to: string;
  /** Podpis se nepodařilo ověřit (instalátor nešel předem stáhnout nebo přečíst) – `to` je prázdné. */
  unverified?: boolean;
  /** Verze, kterou HubGet kvůli změně nenainstaloval. */
  version?: string;
  at: string;
}

interface SignersState {
  /** Klíč pinKey („winget:Mozilla.Firefox“) → vydavatel posledního instalátoru („“ = bez podpisu). */
  known: Record<string, string>;
  /** Zastavené instalace kvůli změně vydavatele (klíč pinKey). */
  changed: Record<string, SignerChange>;
  remember: (key: string, signer: string) => void;
  markChanged: (key: string, change: Omit<SignerChange, "at">) => void;
  /** Verze povolená uživatelem, i když její podpis nejde ověřit (klíč pinKey → verze). */
  allowed: Record<string, string>;
  /** Přijmout nového vydavatele – příští instalace ho bude brát jako známého; neověřený povolí jen jednou. */
  trust: (key: string) => void;
  /** Smí se tato verze nainstalovat, i když podpis nejde ověřit? */
  allowsUnverified: (key: string, version: string | undefined) => boolean;
}

export const useSigners = create<SignersState>()(
  persist(
    (set, get) => ({
      known: {},
      changed: {},
      allowed: {},
      remember: (key, signer) => {
        const { [key]: _change, ...changed } = get().changed;
        const { [key]: _allowed, ...allowed } = get().allowed;
        void _change;
        void _allowed;
        set({ known: { ...get().known, [key]: signer }, changed, allowed });
      },
      markChanged: (key, change) => set({ changed: { ...get().changed, [key]: { ...change, at: new Date().toISOString() } } }),
      trust: (key) => {
        const change = get().changed[key];
        if (!change) return;
        const changed = { ...get().changed };
        delete changed[key];
        if (change.unverified) set({ changed, allowed: { ...get().allowed, [key]: change.version ?? "" } });
        else set({ known: { ...get().known, [key]: change.to }, changed });
      },
      allowsUnverified: (key, version) => get().allowed[key] === (version ?? ""),
    }),
    { name: "unibox-signers" },
  ),
);

/** Kontroluje se podpis? Jen winget – instalátor stahuje předem HubGet (operations.rs). */
export const checksSigner = (source: string, kind: string) => source === "winget" && (kind === "install" || kind === "update");
