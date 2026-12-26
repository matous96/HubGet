/**
 * Zopakování operace (po zavření aplikace, souběhu instalací MSI, pozastavení, z historie…).
 * Přenáší se všechno, co operaci určuje: bez `offload` by se z „Uvolnit aplikaci“ stala obyčejná
 * odinstalace, která nabídne smazat i nastavení, bez `skipVersion` by se vrácená vadná verze
 * nainstalovala znovu.
 */
import type { EnqueueRequest } from "@/store/jobs";

/** Jak se úloha pustí (samostatně, už schválená) určuje až to, kdo ji opakuje. */
type RepeatedField = Exclude<keyof EnqueueRequest, "solo" | "confirmed">;

/** Úplný výčet hlídá překladač – nové pole v EnqueueRequest sem musí přibýt taky. */
const FIELDS: Record<RepeatedField, true> = {
  appId: true,
  appName: true,
  source: true,
  packageId: true,
  kind: true,
  version: true,
  replaceInstalled: true,
  restoreLatest: true,
  returnTo: true,
  returning: true,
  skipVersion: true,
  options: true,
  background: true,
  track: true,
  targetVersion: true,
  offload: true,
};

/** Požadavek na stejnou operaci z úlohy nebo ze záznamu historie. */
export function requestOf(operation: Pick<EnqueueRequest, RepeatedField>): EnqueueRequest {
  const fields = Object.keys(FIELDS) as RepeatedField[];
  return Object.fromEntries(fields.filter((key) => operation[key] !== undefined).map((key) => [key, operation[key]])) as unknown as EnqueueRequest;
}

/** Totéž spuštěné uživatelem – i když původní operace běžela na pozadí. */
export function userRequestOf(operation: Pick<EnqueueRequest, RepeatedField>): EnqueueRequest {
  const request = requestOf(operation);
  delete request.background;
  return request;
}
