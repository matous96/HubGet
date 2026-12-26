/**
 * Aplikace zaškrtnuté na stránce Nový počítač (pages/NewPcPage) – vydrží i po otevření detailu
 * aplikace a návratu zpět, do zařazení k instalaci nebo zavření HubGetu (neukládají se).
 */
import { create } from "zustand";

interface NewPcChoice {
  /** Id aplikací v katalogu, v pořadí zaškrtnutí. */
  selected: string[];
  toggle: (id: string) => void;
  clear: () => void;
}

export const useNewPcChoice = create<NewPcChoice>()((set) => ({
  selected: [],
  toggle: (id) => set(({ selected }) => ({ selected: selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id] })),
  clear: () => set({ selected: [] }),
}));
