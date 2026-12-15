/**
 * Nedávná hledání (jako v Google Play, App Storu a Microsoft Storu): zůstávají jen
 * v tomto počítači, jdou smazat po jednom i všechna najednou. Ukazují se v návrzích
 * pod polem hledání (components/layout/SearchSuggestions).
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { normalize } from "@/lib/utils";

/** Kolik hledání si pamatovat. */
export const RECENT_LIMIT = 8;

interface SearchHistoryState {
  /** Od nejnovějšího. */
  recent: string[];
  add: (query: string) => void;
  remove: (query: string) => void;
  clear: () => void;
}

/** Nový seznam: dotaz nahoře, stejný dotaz (bez ohledu na velikost písmen a diakritiku) jen jednou. */
export function withRecent(recent: readonly string[], query: string, limit = RECENT_LIMIT): string[] {
  const text = query.trim().replace(/\s+/g, " ");
  if (text.length < 2) return [...recent];
  const key = normalize(text);
  return [text, ...recent.filter((q) => normalize(q) !== key)].slice(0, limit);
}

export const useSearchHistory = create<SearchHistoryState>()(
  persist(
    (set, get) => ({
      recent: [],
      add: (query) => {
        const next = withRecent(get().recent, query);
        if (next.join("\n") !== get().recent.join("\n")) set({ recent: next });
      },
      remove: (query) => set({ recent: get().recent.filter((q) => q !== query) }),
      clear: () => set({ recent: [] }),
    }),
    { name: "unibox-search-history" },
  ),
);
