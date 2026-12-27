/**
 * Se startovním katalogem (první spuštění) se aplikace, kterou ještě nezná, vede v Oblíbených,
 * historii a zkouškách pod id „zdroj:balíček“. Po stažení celého katalogu se záznamy přepíšou na id
 * jejího profilu – karta by jinak nevěděla, že je aplikace oblíbená, a zkouška by skončila, jako by
 * se aplikace odinstalovala.
 *
 * Jen po startu se startovním katalogem (hooks/usePackageIndexSync.ts): jindy je id „zdroj:balíček“
 * u aplikace z katalogu záměr – druhá kopie téže aplikace od jiného správce (Git z WinGetu a ze
 * Scoopu) má vlastní kartu, historii i vrácení verze. Ze stejného důvodu se nikdy nepřepíše id,
 * pod kterým je právě nainstalovaná.
 */
import type { CatalogEntry } from "@/types";
import { useFavorites } from "./favorites";
import { useHistory } from "./history";
import { usePausedJobs } from "./pausedJobs";
import { useRecent } from "./recent";
import { useTrials } from "./trials";

type NewId = (id: string) => string | undefined;

/** Položky s přepsaným id; null, když není co měnit. `unique` = každá aplikace jen jednou (první záznam). */
function renamed<K extends string, T extends Record<K, string>>(items: T[], key: K, newId: NewId, unique: boolean): T[] | null {
  if (!items.some((item) => newId(item[key]))) return null;
  const seen = new Set<string>();
  return items.flatMap((item) => {
    const id = newId(item[key]) ?? item[key];
    if (unique && seen.has(id)) return [];
    seen.add(id);
    return [id === item[key] ? item : { ...item, [key]: id }];
  });
}

/** Totéž pro záznamy podle id; ten, který už je pod id z katalogu, má přednost. */
function renamedKeys<T>(items: Record<string, T>, newId: NewId, update: (item: T, id: string) => T = (item) => item): Record<string, T> | null {
  const entries = Object.entries(items);
  if (!entries.some(([id]) => newId(id))) return null;
  const result: Record<string, T> = {};
  for (const [id, item] of entries) if (!newId(id)) result[id] = item;
  for (const [id, item] of entries) {
    const next = newId(id);
    if (next && !(next in result)) result[next] = update(item, next);
  }
  return result;
}

/** `bySource`: „zdroj:balíček“ → profil v katalogu; `installed`: id, pod kterými je něco nainstalované. */
export function adoptCatalogIds(bySource: ReadonlyMap<string, Pick<CatalogEntry, "id">>, installed: ReadonlyMap<string, unknown>) {
  const newId: NewId = (id) => (installed.has(id) ? undefined : bySource.get(id)?.id);
  const favorites = renamed(useFavorites.getState().items, "appId", newId, true);
  if (favorites) useFavorites.setState({ items: favorites });
  const recent = renamed(useRecent.getState().items, "id", newId, true);
  if (recent) useRecent.setState({ items: recent });
  const history = renamed(useHistory.getState().items, "appId", newId, false);
  if (history) useHistory.setState({ items: history });
  const trials = renamedKeys(useTrials.getState().items, newId);
  if (trials) useTrials.setState({ items: trials });
  const paused = renamedKeys(usePausedJobs.getState().items, newId, (job, appId) => ({ ...job, request: { ...job.request, appId } }));
  if (paused) usePausedJobs.setState({ items: paused });
}
