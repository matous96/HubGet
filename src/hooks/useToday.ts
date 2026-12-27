import { useSyncExternalStore } from "react";

const today = () => new Date().toDateString();

function subscribe(changed: () => void) {
  document.addEventListener("visibilitychange", changed);
  window.addEventListener("focus", changed);
  return () => {
    document.removeEventListener("visibilitychange", changed);
    window.removeEventListener("focus", changed);
  };
}

/**
 * Dnešní den (Date.toDateString). Okno HubGetu bývá otevřené i přes noc – po návratu do něj se
 * komponenta s popisky „Dnes“ a „Včera“ překreslí, když se mezitím změnil den.
 */
export const useToday = () => useSyncExternalStore(subscribe, today);
