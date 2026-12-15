import { useMemo } from "react";
import { useCatalogIndex, useModeFilter } from "@/hooks/usePackages";
import { editorsChoiceIds } from "@/lib/editorsChoice";
import type { CatalogEntry } from "@/types";

/** Výběr redakce, které katalog zná (v pořadí redakce), bez balíčků mimo režim / zamčený zdroj. */
export function useEditorsChoice(): CatalogEntry[] {
  const index = useCatalogIndex();
  const modeFilter = useModeFilter();
  return useMemo(
    () => modeFilter(editorsChoiceIds().map((id) => index.get(id)).filter((p): p is CatalogEntry => !!p)),
    [index, modeFilter],
  );
}
