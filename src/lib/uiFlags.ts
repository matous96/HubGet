/** Drobné stavy rozhraní (rozbalené skupiny) v localStorage; nedostupné úložiště = jen se nezapamatují. */
export const readFlag = (key: string): boolean => readChoice(key) === true;

/** Totéž, ale pozná i „uživatel zatím nevybral“ (null). */
export function readChoice(key: string): boolean | null {
  try {
    const value = localStorage.getItem(key);
    return value === null ? null : value === "1";
  } catch {
    return null;
  }
}

export function writeFlag(key: string, on: boolean) {
  try {
    localStorage.setItem(key, on ? "1" : "0");
  } catch {
    /* stav se jen nezapamatuje */
  }
}
