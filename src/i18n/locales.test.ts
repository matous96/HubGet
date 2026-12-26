// Za běhu je načtený jen jazyk uživatele, chybějící text by se neukázal anglicky, ale jako název
// klíče – všechny jazyky proto musí mít stejné klíče a stejné proměnné ({{count}}, {{name}}…).
import { expect, test } from "vitest";
import i18n, { i18nReady, LANGUAGES } from "@/i18n";

const files = import.meta.glob<Record<string, unknown>>("./locales/*.json", { eager: true, import: "default" });
const PLURAL = /_(zero|one|two|few|many|other)$/;

function flatten(node: Record<string, unknown>, prefix = ""): [string, string][] {
  return Object.entries(node).flatMap(([key, value]) =>
    typeof value === "object" && value !== null ? flatten(value as Record<string, unknown>, `${prefix}${key}.`) : [[prefix + key, String(value)] as [string, string]],
  );
}
const texts = (code: string) => flatten(files[`./locales/${code}.json`]);
const keys = (code: string) => new Set(texts(code).map(([key]) => key.replace(PLURAL, "")));

test.each(LANGUAGES.map((l) => l.code))("%s má stejné texty jako angličtina", (code) => {
  const [own, english] = [keys(code), keys("en")];
  expect([...english].filter((key) => !own.has(key))).toEqual([]);
  expect([...own].filter((key) => !english.has(key))).toEqual([]);
});

test.each(LANGUAGES.map((l) => l.code))("%s má všechny tvary množného čísla", (code) => {
  const own = new Map(texts(code));
  const forms = new Intl.PluralRules(code).resolvedOptions().pluralCategories;
  const plural = new Set([...own.keys()].filter((key) => PLURAL.test(key)).map((key) => key.replace(PLURAL, "")));
  // „many“ (češtině patří desetinným číslům, románským jazykům milionům) nahradí tvar „other“
  const missing = [...plural].flatMap((key) => forms.filter((form) => form !== "many" && !own.has(`${key}_${form}`)).map((form) => `${key}_${form}`));
  expect(missing).toEqual([]);
});

// <Trans> čte značky jako HTML: „<link>“ je v něm prázdný prvek, text za ním by zůstal mimo odkaz
test.each(LANGUAGES.map((l) => l.code))("%s nemá v textech značky, které HTML bere jako prázdné prvky", (code) => {
  const empty = /<(area|base|col|embed|hr|img|input|link|meta|source|track|wbr)>/;
  expect(texts(code).filter(([, text]) => empty.test(text))).toEqual([]);
});

test("jiný jazyk se načte až při přepnutí", async () => {
  await i18nReady;
  const start = i18n.language;
  const other = start === "de" ? "fr" : "de";
  expect(i18n.hasResourceBundle(other, "translation")).toBe(false);
  await i18n.changeLanguage(other);
  expect(i18n.t("nav.settings")).toBe(new Map(texts(other)).get("nav.settings"));
  await i18n.changeLanguage(start);
  expect(i18n.t("nav.settings")).toBe(new Map(texts(start)).get("nav.settings"));
});

test("neznámý jazyk v nastavení ukáže angličtinu", async () => {
  await i18nReady;
  await i18n.loadLanguages("xx");
  expect(i18n.t("nav.settings", { lng: "xx" })).toBe(new Map(texts("en")).get("nav.settings"));
});
