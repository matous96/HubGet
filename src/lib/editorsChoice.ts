/**
 * Výběr redakce (data/editorial.ts → EDITORS_CHOICE): je aplikace vybraná a proč.
 */
import { EDITORS_CHOICE, localize } from "@/data/editorial";

const PICKS = new Map(EDITORS_CHOICE.map((pick) => [pick.appId, pick.why]));

export const isEditorsChoice = (appId: string) => PICKS.has(appId);

/** Krátké zdůvodnění výběru v jazyce aplikace, nebo null. */
export function editorsChoiceWhy(appId: string, language: string): string | null {
  const why = PICKS.get(appId);
  return why ? localize(why, language) : null;
}

/** Id vybraných aplikací v pořadí redakce. */
export const editorsChoiceIds = () => EDITORS_CHOICE.map((pick) => pick.appId);
