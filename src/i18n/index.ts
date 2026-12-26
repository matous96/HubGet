/**
 * Internacionalizace (react-i18next).
 * Nový jazyk přidáte tak, že vytvoříte locales/<kód>.json se stejnými klíči
 * a zaregistrujete ho v poli LANGUAGES a v `TEXTS` níže.
 *
 * Při startu se načte jen jazyk uživatele (každý má kolem 200 kB), jiný až při přepnutí
 * nebo když si o něj kód řekne přes i18n.loadLanguages. Že mají všechny jazyky stejné klíče,
 * hlídá locales.test.ts – záložní jazyk za běhu proto není potřeba.
 *
 * Vedle textů rozhraní se stejně načítají krátké popisy nejpoužívanějších aplikací
 * (descriptions/<kód>.json, `DESCRIPTIONS`). Angličtina je nemá – popisy v katalogu jsou anglicky.
 */
import i18n, { type BackendModule } from "i18next";
import { initReactI18next } from "react-i18next";

export const LANGUAGES = [
  { code: "cs", label: "Čeština" },
  { code: "en", label: "English" },
  { code: "de", label: "Deutsch" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "pt", label: "Português" },
  { code: "zh", label: "简体中文" },
] as const;

type LanguageCode = (typeof LANGUAGES)[number]["code"];

/** Texty jazyků – každý ve vlastním souboru sestavení, stáhne se až při použití. */
const TEXTS: Record<LanguageCode, () => Promise<{ default: object }>> = {
  cs: () => import("./locales/cs.json"),
  en: () => import("./locales/en.json"),
  de: () => import("./locales/de.json"),
  es: () => import("./locales/es.json"),
  fr: () => import("./locales/fr.json"),
  pt: () => import("./locales/pt.json"),
  zh: () => import("./locales/zh.json"),
};

/** Popisy aplikací: id z katalogu → popis v daném jazyce (lib/appDescription). */
const DESCRIPTIONS: Partial<typeof TEXTS> = {
  cs: () => import("./descriptions/cs.json"),
  de: () => import("./descriptions/de.json"),
  es: () => import("./descriptions/es.json"),
  fr: () => import("./descriptions/fr.json"),
  pt: () => import("./descriptions/pt.json"),
  zh: () => import("./descriptions/zh.json"),
};
/** Jmenný prostor i18next s popisy aplikací. */
export const DESCRIPTIONS_NS = "descriptions";

/** Jazyk HubGetu pro kód jazyka („de-DE“ → „de“, „zh-Hans-CN“ → „zh“); který HubGet nemá, → angličtina. */
function knownLanguage(code: string): LanguageCode {
  const wanted = code.toLowerCase();
  return LANGUAGES.find((l) => wanted === l.code || wanted.startsWith(`${l.code}-`))?.code ?? "en";
}

/** Jazyk pro nového uživatele podle jazyka Windows (navigator.language). */
export const detectLanguage = (): string => knownLanguage(typeof navigator !== "undefined" ? navigator.language : "");

/** Jazyk uložený v nastavení (čteno přímo, aby nevznikla cyklická závislost). */
function storedLanguage(): string {
  try {
    const raw = localStorage.getItem("unibox-settings");
    return (raw && JSON.parse(raw)?.state?.language) || detectLanguage();
  } catch {
    return detectLanguage();
  }
}

/** Načte popisy aplikací; bez nich (angličtina, chyba načtení) zůstanou anglické z katalogu. */
const loadDescriptions = async (code: LanguageCode) => {
  try {
    return (await DESCRIPTIONS[code]?.()) ?? { default: {} };
  } catch {
    return { default: {} };
  }
};

/** Načítání textů pro i18next; když se jazyk načíst nepodaří, ukáže se anglicky, ne názvy klíčů. */
const texts: BackendModule = {
  type: "backend",
  init: () => undefined,
  read: (language, namespace, done) => {
    const code = knownLanguage(language);
    (namespace === DESCRIPTIONS_NS ? loadDescriptions(code) : TEXTS[code]().catch(() => TEXTS.en()))
      .then(
        ({ default: data }) => done(null, data as Parameters<typeof done>[1]),
        (error: unknown) => done(error instanceof Error ? error : String(error), null),
      );
  },
};

/** Splní se, až jsou texty jazyka uživatele načtené – okno se vykreslí potom (main.tsx). */
export const i18nReady = i18n
  .use(texts)
  .use(initReactI18next)
  .init({
    lng: knownLanguage(storedLanguage()),
    load: "currentOnly",
    ns: ["translation", DESCRIPTIONS_NS],
    defaultNS: "translation",
    fallbackLng: false,
    interpolation: { escapeValue: false }, // React escapuje sám
    react: { useSuspense: false },
  });

// Jazyk dokumentu (čtečky obrazovky, dělení slov) a titulek okna drží krok s jazykem aplikace
const syncDocument = () => {
  // Bez okna (testy logiky – pnpm test) není co nastavovat
  if (typeof document === "undefined") return;
  document.documentElement.lang = i18n.language;
  document.title = i18n.t("app.title");
};
i18n.on("languageChanged", syncDocument);

export default i18n;
