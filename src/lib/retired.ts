/**
 * Opuštěné balíčky, které jejich správce sám označil za zastaralé („[Deprecated] Visual Studio
 * Code“, „[RETIRED] …“). V přehledech obchodu se nenabízejí a ve výsledcích hledání jsou poslední;
 * v katalogu zůstávají, aby HubGet poznal ty, které už v počítači jsou.
 */
import type { CatalogEntry } from "@/types";

const IN_NAME = /[[(][^\])]*\b(?:deprecated|retired|obsolete|discontinued|eol)\b[^\])]*[\])]/i;
/** „Deprecated. Use …“, ne „Deprecated API scanner“. */
const STARTS_DESCRIPTION = /^[^\p{L}\p{N}]*(?:this package (?:is|has been) )?deprecated\s*(?:$|[^\p{L}\p{N}\s])/iu;
/** Poznámka na konci popisu: „… (Deprecated, please use `main/gel`)“. */
const ENDS_DESCRIPTION = /[[(]deprecated\s*(?:[^\p{L}\p{N}\s\])][^\])]*)?[\])][^\p{L}\p{N}]*$/iu;

export const isRetired = ({ name, description = "" }: Pick<CatalogEntry, "name" | "description">) =>
  IN_NAME.test(name) || STARTS_DESCRIPTION.test(description) || ENDS_DESCRIPTION.test(description);

/** Název k řazení podle abecedy – bez značky na začátku („[Deprecated] Ajour“ patří k A). */
export const sortName = (name: string) => name.replace(/^\s*\[[^\]]*\]\s*(?=\S)/, "");
