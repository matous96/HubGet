/**
 * Ověřené oficiální aplikace (modrá fajfka u názvu): vydavatel je na seznamu
 * známých firem, nadací a projektů – Microsoft, Mozilla, Blender Foundation,
 * Valve… Rozhoduje výhradně generátor katalogu (pole `verified`, seznam a pravidla
 * v data-pipeline/src/lib/official.ts): jméno vydavatele samo nic nedokazuje,
 * u balíčků mimo winget ho píše ten, kdo balíček nahrál.
 */

/** Co ověření potřebuje z profilu aplikace (CatalogEntry). */
interface PublisherInfo {
  verified?: boolean;
}

/** Právní formy a zbytky interpunkce, které se při porovnání vynechají. */
const LEGAL_FORMS =
  /\b(incorporated|inc|llc|ltd|limited|corporation|corp|co|company|gmbh|ag|sa|bv|b v|nv|s r o|sro|spol|pty|plc|ab|oy|as|e v|ev|kg|srl|spa|sas|kk)\b/g;

/** Vydavatel v podobě pro porovnání se seznamem. */
export function publisherKey(publisher: string): string {
  return publisher
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[.,()"'’]/g, " ")
    .replace(/-/g, " ")
    .replace(LEGAL_FORMS, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ověřená oficiální aplikace: jen příznak z katalogu – jméno vydavatele může napsat kdokoli. */
export const isVerified = (entry: PublisherInfo): boolean => entry.verified === true;
