/**
 * Rodičovský zámek (Nastavení → Oprávnění správce a nebezpečná nastavení): instalace a odinstalace
 * v HubGetu jen s PINem – pro dětský nebo sdílený počítač. Aktualizace běží dál (bezpečnost).
 * PIN se ukládá jen jako SHA-256 se solí; po správném PINu je HubGet 10 minut odemčený. Aplikace,
 * u které rodič zaškrtne „Příště bez PINu“, se pak instaluje i bez něj (schválené aplikace).
 * Chrání před nechtěnou instalací v HubGetu – ne před instalací jinými cestami ve Windows.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { OperationKind } from "@/types";

/** Jak dlouho platí odemčení po správném PINu. */
export const UNLOCK_MS = 10 * 60_000;
/** Po kolika chybných PINech chvíli počkat. */
export const MAX_ATTEMPTS = 5;
export const WAIT_MS = 30_000;

/** PIN: 4–8 číslic. */
export const validPin = (pin: string) => /^\d{4,8}$/.test(pin);

/** SHA-256 ze soli a PINu (hex). */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${salt}:${pin}`));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Operace, které zámek hlídá. */
export const lockedKinds: ReadonlySet<OperationKind> = new Set<OperationKind>(["install", "uninstall"]);

interface ParentalLockState {
  enabled: boolean;
  salt: string;
  pinHash: string | null;
  /** Aplikace (id), které jdou instalovat bez PINu. */
  approved: string[];
  /** Odemčeno do (ms) – neukládá se. */
  unlockedUntil: number;
  /** Chybné pokusy a do kdy se čeká (neukládá se). */
  failures: number;
  waitUntil: number;
  /** Zapne zámek s novým PINem (nebo PIN změní). */
  setPin: (pin: string) => Promise<void>;
  disable: () => void;
  /** Ověří PIN; správný odemkne na UNLOCK_MS. */
  check: (pin: string) => Promise<boolean>;
  approve: (appId: string) => void;
  clearApproved: () => void;
}

export const useParentalLock = create<ParentalLockState>()(
  persist(
    (set, get) => ({
      enabled: false,
      salt: "",
      pinHash: null,
      approved: [],
      unlockedUntil: 0,
      failures: 0,
      waitUntil: 0,
      setPin: async (pin) => {
        const salt = crypto.randomUUID();
        set({ enabled: true, salt, pinHash: await hashPin(pin, salt), unlockedUntil: Date.now() + UNLOCK_MS, failures: 0 });
      },
      disable: () => set({ enabled: false, pinHash: null, salt: "", approved: [], unlockedUntil: 0 }),
      check: async (pin) => {
        const { salt, pinHash, failures, waitUntil } = get();
        if (Date.now() < waitUntil || !pinHash) return false;
        if ((await hashPin(pin, salt)) === pinHash) {
          set({ unlockedUntil: Date.now() + UNLOCK_MS, failures: 0 });
          return true;
        }
        const next = failures + 1;
        set(next >= MAX_ATTEMPTS ? { failures: 0, waitUntil: Date.now() + WAIT_MS } : { failures: next });
        return false;
      },
      approve: (appId) => set({ approved: [...new Set([...get().approved, appId])] }),
      clearApproved: () => set({ approved: [] }),
    }),
    {
      name: "unibox-parental-lock",
      // Čekání po chybných pokusech přežije restart HubGetu
      partialize: ({ enabled, salt, pinHash, approved, failures, waitUntil }) => ({ enabled, salt, pinHash, approved, failures, waitUntil }),
    },
  ),
);

/** Potřebuje operace PIN? (zámek zapnutý, HubGet zamčený, aplikace neschválená u instalace) */
export function needsPin(
  kind: OperationKind,
  appId: string,
  state: Pick<ParentalLockState, "enabled" | "pinHash" | "approved" | "unlockedUntil"> = useParentalLock.getState(),
  now = Date.now(),
): boolean {
  if (!state.enabled || !state.pinHash || !lockedKinds.has(kind) || now < state.unlockedUntil) return false;
  return !(kind === "install" && state.approved.includes(appId));
}

/** Na co se PIN ptá: operace s aplikací, nebo změna zámku v Nastavení. */
export type PinReason = OperationKind | "settings";

interface PinRequest {
  /** Pořadové číslo dotazu (nový dialog pro každý dotaz). */
  id: number;
  kind: PinReason;
  /** Aplikace, které na PIN čekají (hromadná odinstalace – jeden PIN pro všechny). */
  apps: { appId: string; appName: string }[];
  waiters: ((ok: boolean) => void)[];
}

interface PinPromptState {
  /** Dotazy na PIN – dialog ukazuje první; stejný druh operace se připojí k čekajícímu. */
  queue: PinRequest[];
  /** Zeptá se na PIN (ParentalPinDialog); true = správný PIN. */
  ask: (kind: PinReason, app?: { appId: string; appName: string }) => Promise<boolean>;
  /** Výsledek prvního dotazu. Správný PIN HubGet odemkne – další čekající dotazy pak projdou taky. */
  finish: (ok: boolean) => void;
}

let lastPinRequest = 0;

export const usePinPrompt = create<PinPromptState>()((set, get) => ({
  queue: [],
  ask: (kind, app) =>
    new Promise<boolean>((resolve) => {
      const queue = get().queue;
      const apps = app ? [app] : [];
      const same = queue.findIndex((r) => r.kind === kind);
      // Hromadná operace téhož druhu – jeden PIN pro všechny, se všemi názvy v dialogu
      if (same >= 0) set({ queue: queue.map((r, i) => (i === same ? { ...r, apps: [...r.apps, ...apps], waiters: [...r.waiters, resolve] } : r)) });
      else set({ queue: [...queue, { id: ++lastPinRequest, kind, apps, waiters: [resolve] }] });
    }),
  finish: (ok) => {
    const [first, ...rest] = get().queue;
    if (!first) return;
    // Po správném PINu je HubGet odemčený – čekající dotazy projdou; po zrušení se ukáže další
    const done = ok ? [first, ...rest] : [first];
    set({ queue: ok ? [] : rest });
    for (const request of done) for (const resolve of request.waiters) resolve(ok);
  },
}));
