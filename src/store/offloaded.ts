/**
 * Uvolněné aplikace (jako „Uvolnit aplikaci“ v iOS): HubGet aplikaci odinstaloval, ale její
 * nastavení a data nechal – předem je zálohoval (settings_backup.rs) a zbytky po odinstalaci
 * nenabízí smazat. Po „Nainstalovat znovu“ (mráček) nastavení ze zálohy vrátí na místo
 * (store/jobs.ts) a záznam zmizí. Když to nejde (aplikace hned po instalaci běží), záznam zůstane
 * a nastavení vrátí uživatel z nabídky aplikace.
 *
 * Než je jisté, že se aplikace opravdu odinstalovala, je uvolnění rozdělané (`pending`): záloha je
 * připravená a zahodí se, až když aplikace zůstala. Záznam přežije i zavření HubGetu.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { EnqueueRequest } from "./jobs";

export interface OffloadedApp {
  /** Verze, ke které patří záloha nastavení. */
  version: string;
  /** Kdy byla aplikace uvolněna (ms). */
  at: number;
  /** Nastavení je zálohované (false = v AppData nic nebylo, nebo bylo moc velké – zůstalo jen na místě). */
  backup: boolean;
  /**
   * Nastavení vrátit jen na požádání (nabídka aplikace): aplikaci mezitím vrátil někdo jiný a uživatel
   * ji používá – staré nastavení by přepsalo současné –, nebo se vrácení nepovedlo.
   */
  onRequest?: boolean;
}

/** Rozdělané uvolnění: verze, ke které patří připravená záloha (backup = false: aplikace nastavení nemá). */
export interface PendingOffload extends Pick<OffloadedApp, "version" | "at" | "backup"> {
  request: EnqueueRequest;
}

interface OffloadedState {
  items: Record<string, OffloadedApp>;
  pending: Record<string, PendingOffload>;
  begin: (appId: string, pending: PendingOffload) => void;
  /** Konec rozdělaného uvolnění; `app` = aplikace je uvolněná. */
  settle: (appId: string, app?: OffloadedApp) => void;
  add: (appId: string, app: OffloadedApp) => void;
  remove: (appId: string) => void;
  setOnRequest: (appId: string) => void;
}

export const useOffloaded = create<OffloadedState>()(
  persist(
    (set, get) => ({
      items: {},
      pending: {},
      begin: (appId, pending) => set({ pending: { ...get().pending, [appId]: pending } }),
      settle: (appId, app) => {
        const pending = { ...get().pending };
        delete pending[appId];
        set({ pending, ...(app && { items: { ...get().items, [appId]: app } }) });
      },
      add: (appId, app) => set({ items: { ...get().items, [appId]: app } }),
      remove: (appId) => {
        if (!(appId in get().items)) return;
        const items = { ...get().items };
        delete items[appId];
        set({ items });
      },
      setOnRequest: (appId) => {
        const app = get().items[appId];
        if (app && !app.onRequest) set({ items: { ...get().items, [appId]: { ...app, onRequest: true } } });
      },
    }),
    { name: "unibox-offloaded" },
  ),
);
