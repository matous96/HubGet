/**
 * Načtený profil počítače čekající na potvrzení (dialog ProfileImportDialog):
 * souhrn aplikací, převzetí nastavení a instalace všeho jedním kliknutím. Stejný
 * dialog potvrzuje i aplikace, které k instalaci poslal jiný počítač na účtu (`remote`).
 */
import { create } from "zustand";
import { useAutoUpdates } from "./autoUpdates";
import type { BundleFile, ProfileConfig } from "./bundle";
import { useUpdatePins } from "./updatePins";

/** Žádost jiného počítače o instalaci: jeho název a id žádostí, které odpověď vyřídí. */
export interface RemoteInstall {
  device: string;
  commandIds: string[];
}

interface ProfileImportState {
  pending: BundleFile | null;
  remote: RemoteInstall | null;
  show: (profile: BundleFile, remote?: RemoteInstall) => void;
  close: () => void;
}

export const useProfileImport = create<ProfileImportState>()((set) => ({
  pending: null,
  remote: null,
  show: (pending, remote) => set({ pending, remote: remote ?? null }),
  close: () => set({ pending: null, remote: null }),
}));

/**
 * Převezme nastavení z profilu: ignorované / odložené aktualizace
 * a automatické aktualizace. Stávající nastavení se nepřepisuje.
 * Vrátí, kolik položek přibylo.
 */
export function applyProfileConfig(config: ProfileConfig): number {
  let added = config.pins ? useUpdatePins.getState().merge(config.pins) : 0;
  if (config.autoUpdate?.length) {
    const { selected, set } = useAutoUpdates.getState();
    const fresh = config.autoUpdate.filter((key) => !selected.includes(key));
    if (fresh.length) set({ selected: [...selected, ...fresh] });
    added += fresh.length;
  }
  return added;
}
