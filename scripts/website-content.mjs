// Novinky a Co chystáme na webu z datových souborů ve website/content/ – upravuje je
// Pages CMS (konfigurace .pages.yml v kořeni repozitáře), ručně stačí upravit JSON.
// Ve stránkách přepíše oblasti mezi značkami <!--obsah:klíč--> … <!--/obsah:klíč-->:
//   novinky.html, en/changelog.html (vydání z content/novinky/*.json – jeden soubor na řadu
//   verzí, „0.1“, „0.2“…, s počtem vydání v řadě `releases`; jde i jednotlivá verze „0.1.23“):
//     releases        řady verzí od nejnovější: barevný panel s hlavními novinkami (`highlights`,
//                     ikona z website-icons.mjs) a pod ním rozbalovací seznam změn po jednotlivých
//                     verzích (číslo z „(0.3.7)“ v textu, body bez čísla patří k první verzi řady),
//     latest          karta nejnovější verze v úvodu stránky,
//     versions        čipy verzí pod nadpisem,
//     version, updates, updates-words, updates-words-capital
//                     aktuální verze a počet aktualizací od první verze (číslem i slovy –
//                     součet `releases` všech řad bez první verze),
//   co-chystame.html, en/roadmap.html (content/co-chystame.json):
//     lead            úvod stránky,
//     plans           připravované věci (stav wait): barevný panel s kroky `steps`,
//     done            hotové věci (stav ready): karty s ikonou.
// Spouští ho workflow Katalog před zveřejněním webu (úprava v Pages CMS se tak projeví hned)
// a `pnpm release`; ručně `pnpm website:content`.
//
// Texty v datech jsou prosté s malým Markdownem: **tučně** a [odkaz](adresa) – adresa
// „@github“ / „@releases“ je odkaz z LINKS ve website/main.js. V češtině se za jednopísmenné
// předložky a spojky doplní nezlomitelná mezera.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ICONS } from "./website-icons.mjs";
import { enforceWebsite, isSafeHref, rejectLink } from "./website-security.mjs";

const MONTHS_EN = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Texty stránek pro jednotlivé jazyky webu. */
const PAGES = {
  cs: {
    changelog: "website/novinky.html",
    roadmap: "website/co-chystame.html",
    date: (y, m, d) => `${d}. ${m}. ${y}`,
    sections: { new: "Nové", improved: "Vylepšeno", fixed: "Opraveno" },
    series: "Celá řada",
    changes: (n) => `${n} ${n === 1 ? "změna" : n < 5 ? "změny" : "změn"}`,
    spotlight: {
      label: "Nejnovější verze",
      download: "Stáhnout HubGet",
      hint: "Už ho máte? Novou verzi vám nabídne sám.",
      all: (n) => `Zobrazit všech ${n} změn`,
      few: "Zobrazit podrobnosti",
    },
    latest: "Nejnovější",
    first: "První verze",
    steps: { done: "Hotovo", now: "Teď čekáme", next: "Pak" },
    publisher: { today: "Dnes", signed: "S podpisem", label: "Vydavatel", unknown: "Neznámý", file: "Instalátor HubGetu" },
    words: czechNumber,
  },
  en: {
    changelog: "website/en/changelog.html",
    roadmap: "website/en/roadmap.html",
    date: (y, m, d) => `${MONTHS_EN[m - 1]} ${d}, ${y}`,
    sections: { new: "New", improved: "Improved", fixed: "Fixed" },
    series: "Whole series",
    changes: (n) => `${n} ${n === 1 ? "change" : "changes"}`,
    spotlight: {
      label: "Latest version",
      download: "Download HubGet",
      hint: "Already have it? HubGet will offer you the new version.",
      all: (n) => `See all ${n} changes`,
      few: "See the details",
    },
    latest: "Latest",
    first: "First release",
    steps: { done: "Done", now: "Waiting now", next: "Next" },
    publisher: { today: "Today", signed: "Signed", label: "Publisher", unknown: "Unknown", file: "HubGet installer" },
    words: englishNumber,
  },
};

/** Druhy změn v pořadí na stránce. */
const KINDS = ["new", "improved", "fixed"];

/** Barva panelu podle druhého čísla verze (0.1 fialová, 0.2 růžová, 0.3 neutrální, 0.4 zelená, …) – řadě zůstává. */
const PANEL_COLORS = ["teal", "violet", "pink", "brand"];

/** Číslo verze a počet aktualizací stránka mít nemusí, počet slovy jen v jednom jazyce – česky malým písmenem uprostřed věty, anglicky velkým na začátku. */
const OPTIONAL_KEYS = new Set(["version", "updates", "updates-words", "updates-words-capital"]);

const escapeHtml = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Česká typografie: jednopísmenné předložky a spojky se nenechávají na konci řádku (i dvě za sebou – „i s“). */
const typography = (text, lang) => (lang === "cs" ? text.replace(/(?<=^|\s)([AaIiKkOoSsUuVvZz]) /g, "$1&nbsp;") : text);

/** Text z editoru → HTML: **tučně**, [odkaz](adresa), nezlomitelné mezery jako &nbsp;. */
function inline(text, lang) {
  return typography(escapeHtml(text.trim()), lang)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\[([^\]]+)\]\(([^)\s"]+)\)/g, (_, label, href) =>
      href.startsWith("@") ? `<a data-link="${href.slice(1)}" href="#">${label}</a>` : isSafeHref(href) ? `<a href="${href}">${label}</a>` : rejectLink(label, href),
    )
    .replaceAll(" ", "&nbsp;");
}

/** Číslo slovy (do 99, větší číslicemi) – „dvaadvacet“. */
function czechNumber(n) {
  const units = ["nula", "jedna", "dva", "tři", "čtyři", "pět", "šest", "sedm", "osm", "devět", "deset", "jedenáct", "dvanáct",
    "třináct", "čtrnáct", "patnáct", "šestnáct", "sedmnáct", "osmnáct", "devatenáct"];
  const tens = ["", "", "dvacet", "třicet", "čtyřicet", "padesát", "šedesát", "sedmdesát", "osmdesát", "devadesát"];
  if (n < 20) return units[n];
  if (n > 99) return String(n);
  return n % 10 ? `${units[n % 10]}a${tens[Math.floor(n / 10)]}` : tens[n / 10];
}

/** Číslo slovy (do 99, větší číslicemi) – „twenty-two“. */
function englishNumber(n) {
  const units = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
  const tens = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
  if (n < 20) return units[n];
  if (n > 99) return String(n);
  return n % 10 ? `${tens[Math.floor(n / 10)]}-${units[n % 10]}` : tens[n / 10];
}

/** Velké písmeno na začátku věty – názvy a příkazy psané malým (npm, winget…) zůstanou. */
const capitalize = (text) => (/^(npm|pip|winget|vcpkg|hubget|i[A-Z])/.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1));
const anchor = (version) => `v${version.replaceAll(".", "-")}`;
const compareVersions = (a, b) => {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  return pa[0] - pb[0] || pa[1] - pb[1] || (pa[2] ?? 0) - (pb[2] ?? 0);
};
/** Kolik vydání záznam pokrývá – řada verzí („0.1“ = 0.1.0 až 0.1.23) víc, jednotlivá verze jedno. */
const releaseCount = (release) => (Number.isInteger(release.releases) && release.releases > 0 ? release.releases : 1);
const list = (value) => (Array.isArray(value) ? value.filter((item) => typeof item === "string" && item.trim()) : []);

/** Vydání z content/novinky/*.json seřazená od nejnovějšího; vadné soubory přeskočí s varováním. */
function loadReleases(root, warn) {
  const dir = join(root, "website", "content", "novinky");
  const releases = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
    const where = `website/content/novinky/${file}`;
    let data;
    try {
      data = JSON.parse(readFileSync(join(dir, file), "utf8"));
    } catch (error) {
      warn(where, `nejde přečíst (${error.message}) – vydání se přeskočí`);
      continue;
    }
    if (!/^\d+\.\d+(\.\d+)?$/.test(data.version ?? "")) {
      warn(where, "chybí číslo řady verzí ve tvaru 0.2 (nebo verze 0.1.23) – vydání se přeskočí");
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date ?? "")) {
      warn(where, "chybí datum vydání – vydání se přeskočí");
      continue;
    }
    if (!data.cs?.title?.trim()) {
      warn(where, "chybí český nadpis – vydání se přeskočí");
      continue;
    }
    if (releases.some((r) => r.version === data.version)) {
      warn(where, `verze ${data.version} už je v jiném souboru – vydání se přeskočí`);
      continue;
    }
    if (!data.en?.title?.trim()) warn(where, "chybí anglický text – anglická stránka ukáže český");
    releases.push(data);
  }
  return releases.sort((a, b) => compareVersions(b.version, a.version));
}

/** Text v jazyce `lang` a jazyk, ve kterém opravdu je (bez anglického překladu český). */
const localized = (entry, lang) => (entry[lang]?.title?.trim() ? [entry[lang], lang] : [entry.cs, "cs"]);

const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ICONS.sparkles}</svg>`;

/** Vzorek obrysových ikon v pozadí panelu (stejný klíč = stejné rozmístění), jako na kartách v aplikaci. */
function symbols(id, names) {
  const [width, height, cols, rows] = [1800, 620, 13, 4];
  let seed = [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 2147483647 || 1;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const uses = Array.from({ length: cols * rows }, (_, i) => {
    const name = (i * 5 + Math.floor(rand() * names.length)) % names.length;
    const x = (((i % cols) + 0.5 + (rand() - 0.5) * 0.6) / cols) * width;
    const y = ((Math.floor(i / cols) + 0.5 + (rand() - 0.5) * 0.5) / rows) * height;
    const scale = (60 + rand() * 40) / 24;
    const turn = (rand() - 0.5) * 50;
    return `<use href="#${id}-${name}" transform="translate(${x.toFixed(0)} ${y.toFixed(0)}) rotate(${turn.toFixed(0)}) scale(${scale.toFixed(2)}) translate(-12 -12)"/>`;
  });
  const defs = names.map((name, i) => `<g id="${id}-${i}">${ICONS[name]}</g>`);
  return `<svg class="symbols" viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs>${defs.join("")}</defs>${uses.join("")}</svg>`;
}

/**
 * Bod seznamu „**Nadpis** (0.3.7) – popis“ → { version, title, body }. Bod bez tučného nadpisu
 * má jen body, číslo verze se vyjme i z něj.
 */
function parseChange(source) {
  let version = null;
  const text = source
    .trim()
    .replace(/ ?\((\d+\.\d+\.\d+)(?:, ([^)]+))?\)/, (_, number, note) => {
      version = number;
      return note ? ` (${note})` : "";
    });
  const split = text.startsWith("**") ? text.indexOf(" – ") : -1;
  return split > 0 ? { version, title: text.slice(0, split).replaceAll("**", ""), body: capitalize(text.slice(split + 3)) } : { version, title: null, body: text };
}

/**
 * Změny řady seskupené po verzích, od nejnovější: [{ version, items: [{ kind, title, body }] }].
 * Body bez čísla patří k první verzi řady (0.3 → 0.3.0); když číslo nemá žádný bod, je version
 * null a skupina platí pro celou řadu.
 */
function changesByVersion(release, text) {
  const items = KINDS.flatMap((kind) => list(text[kind]).map((source) => ({ kind, ...parseChange(source) })));
  const numbered = items.some((item) => item.version);
  const groups = new Map();
  for (const item of items) {
    const version = item.version ?? (numbered ? `${release.version}.0` : null);
    if (!groups.has(version)) groups.set(version, []);
    groups.get(version).push(item);
  }
  return [...groups].map(([version, list]) => ({ version, items: list })).sort((x, y) => (x.version && y.version ? compareVersions(y.version, x.version) : 0));
}

/** Krátké pojmenování změny do přehledu: nadpis, nebo začátek věty do první interpunkce. */
const changeName = (item) => item.title ?? item.body.replaceAll("**", "").split(/[:;,.(]| – /)[0].trim();

/** Data vydání jednotlivých verzí ze seznamu změn aplikace (bez něj se datum neukáže). */
function releaseDates(root) {
  try {
    const source = readFileSync(join(root, "src", "data", "changelog.ts"), "utf8");
    return new Map([...source.matchAll(/version: "(\d+\.\d+\.\d+)",\s*date: "(\d{4}-\d{2}-\d{2})"/g)].map((m) => [m[1], m[2]]));
  } catch {
    return new Map();
  }
}

const timeTag = (date, page) => `<time datetime="${date}">${page.date(...date.split("-").map(Number))}</time>`;

/** HTML jedné řady verzí (odsazení vůči značce). */
function releaseBlock(release, lang, { latest, first, dates }) {
  const page = PAGES[lang];
  const [text, textLang] = localized(release, lang);
  const badge = latest ? page.latest : first ? page.first : null;
  const id = anchor(release.version);
  const highlights = (Array.isArray(text.highlights) ? text.highlights : []).filter((h) => h?.title?.trim());
  const iconOf = (h) => (Object.hasOwn(ICONS, h.icon ?? "") ? h.icon : "sparkles");
  const color = PANEL_COLORS[(Number(release.version.split(".")[1]) || 0) % PANEL_COLORS.length];
  const groups = changesByVersion(release, text);
  return [
    `<!-- ${release.version} -->`,
    `<article class="release" id="${id}">`,
    `  <div class="release__panel panel--${color}">`,
    `    <div class="release__head">`,
    `      <p class="release__ver">${release.version}${badge ? ` <span class="badge">${badge}</span>` : ""}</p>`,
    `      <h2>${inline(text.title, textLang)}</h2>`,
    text.lead?.trim()
      ? `      <p>${inline(text.lead, textLang)}</p>`
      : `      <p>${timeTag(release.date, page)}</p>`,
    `    </div>`,
    ...(highlights.length
      ? [
          `    <div class="release__cards">`,
          ...highlights.flatMap((h) => [
            `      <div class="release__card">`,
            `        <span class="release__icon">${icon(iconOf(h))}</span>`,
            `        <h3>${inline(h.title, textLang)}</h3>`,
            ...(h.text?.trim() ? [`        <p>${inline(h.text, textLang)}</p>`] : []),
            `      </div>`,
          ]),
          `    </div>`,
        ]
      : []),
    `  </div>`,
    ...(groups.length
      ? [
          `  <div class="changes">`,
          ...groups.flatMap(({ version, items }) => [
            `    <details>`,
            `      <summary>`,
            `        <span class="changes__ver">${version ?? page.series}${dates.has(version) ? timeTag(dates.get(version), page) : ""}</span>`,
            `        <span class="changes__names">${items.slice(0, 3).map((item) => inline(changeName(item), textLang)).join("<i></i>")}</span>`,
            `        <span class="tag">${page.changes(items.length)}</span>`,
            `      </summary>`,
            `      <ul id="${version ? anchor(version) : `${id}-zmeny`}">`,
            ...items.flatMap(({ kind, title, body }) => [
              `        <li>`,
              `          <span class="tag tag--${kind}">${page.sections[kind]}</span>`,
              ...(title ? [`          <h4>${inline(title, textLang)}</h4>`] : []),
              `          <p>${inline(body, textLang)}</p>`,
              `        </li>`,
            ]),
            `      </ul>`,
            `    </details>`,
          ]),
          `  </div>`,
        ]
      : []),
    `</article>`,
  ];
}

/** Karta nejnovější verze v úvodu: číslo, datum, tlačítko a názvy hlavních změn. */
function spotlightBlock(release, lang, current, dates) {
  const page = PAGES[lang];
  const [text, textLang] = localized(release, lang);
  const groups = changesByVersion(release, text);
  const group = groups.find(({ version }) => version === current) ?? groups[0];
  const items = group?.items ?? [];
  const target = group?.version ? anchor(group.version) : `${anchor(release.version)}-zmeny`;
  const { label, download, hint, all, few } = page.spotlight;
  return [
    `<div class="latest">`,
    `  <div class="latest__copy">`,
    `    <img class="latest__box" src="${lang === "en" ? "../" : ""}assets/unibox-logo.svg" alt="" width="176" height="176">`,
    `    <p class="latest__label">${label}</p>`,
    `    <h2>HubGet ${current}</h2>`,
    `    <p>${timeTag(dates.get(current) ?? release.date, page)}</p>`,
    `    <a class="btn btn--primary btn--lg" href="index.html#stahnout">${download}</a>`,
    `    <p class="latest__hint">${typography(hint, lang)}</p>`,
    `  </div>`,
    `  <div class="latest__news">`,
    `    <ul>`,
    ...items.slice(0, 5).map((item) => `      <li>${icon("sparkles")}${inline(changeName(item), textLang)}</li>`),
    `    </ul>`,
    `    <a class="more" href="#${target}">${items.length > 4 ? all(items.length) : few}</a>`,
    `  </div>`,
    `</div>`,
  ];
}

/** Hodnoty značek stránky Novinky v jazyce `lang`. */
function changelogValues(releases, lang, current, dates) {
  const page = PAGES[lang];
  const updates = releases.reduce((sum, release) => sum + releaseCount(release), 0) - 1;
  return {
    version: releases[0].version,
    updates: String(updates),
    "updates-words": page.words(updates),
    "updates-words-capital": capitalize(page.words(updates)),
    latest: spotlightBlock(releases[0], lang, current, dates),
    versions: releases.map((r) => `<a class="chip" href="#${anchor(r.version)}">${r.version}</a>`),
    releases: releases.flatMap((release, i) => [
      ...(i ? [""] : []),
      ...releaseBlock(release, lang, { latest: i === 0, first: i === releases.length - 1 && releases.length > 1, dates }),
    ]),
  };
}

/** Ukázka k připravované věci (podle její ikony): co Windows řeknou o vydavateli dnes a s podpisem. */
function planVisual(name, lang) {
  if (name !== "signature") return [];
  const { today, signed, label, unknown, file } = PAGES[lang].publisher;
  const card = (state, title, shield, value) => [
    `    <div class="publisher publisher--${state}">`,
    `      <b class="publisher__when">${title}</b>`,
    `      <span class="publisher__shield">${icon(shield)}</span>`,
    `      <span class="publisher__text"><b>${file}</b><span>${label}: <strong>${value}</strong></span></span>`,
    `    </div>`,
  ];
  return [`  <div class="publishers">`, ...card("unknown", today, "alert", unknown), ...card("signed", signed, "shield", "SignPath Foundation"), `  </div>`];
}

/** Obrázek na kartě hotové věci podle její ikony; bez vlastního obrázku velká ikona. */
function doneVisual(name) {
  const tiles = { upload: ["code", "shield", "store"], cloud: ["laptop", "refresh", "monitor"] }[name];
  if (name === "star") return `<span class="done__review">${icon("users")}<span class="done__stars">${icon("star").repeat(5)}</span><i></i><i></i></span>`;
  return (tiles ?? [name]).map((tile) => `<span class="done__tile">${icon(tile)}</span>`).join("");
}

/** Hodnoty značek stránky Co chystáme v jazyce `lang`. */
function roadmapValues(roadmap, lang, warn) {
  const items = (roadmap.items ?? []).filter((item, i) => {
    if (item?.cs?.title?.trim()) return true;
    if (lang === "cs") warn("website/content/co-chystame.json", `plán č. ${i + 1} nemá český nadpis – přeskočí se`);
    return false;
  });
  const lead = roadmap.lead?.[lang]?.trim() ? [roadmap.lead[lang], lang] : [roadmap.lead?.cs ?? "", "cs"];
  const words = PAGES[lang].steps;
  const iconOf = (item) => (Object.hasOwn(ICONS, item.icon ?? "") ? item.icon : "sparkles");
  const colors = ["brand", "pink", "violet", "teal"];
  return {
    lead: inline(...lead),
    plans: items
      .filter((item) => item.status !== "ready")
      .flatMap((item, i) => {
        const [text, textLang] = localized(item, lang);
        const steps = (Array.isArray(item.steps) ? item.steps : []).filter((step) => step?.cs?.trim());
        const current = steps.findIndex((step) => step.done !== true);
        return [
          `<article class="plan panel--${colors[i % colors.length]}">`,
          `  <div class="plan__copy">`,
          `    <span class="plan__icon">${icon(iconOf(item))}</span>`,
          `    <h2>${inline(text.title, textLang)}</h2>`,
          ...(text.text?.trim() ? [`    <p>${inline(text.text, textLang)}</p>`] : []),
          ...(text.label?.trim() ? [`    <span class="badge">${inline(text.label, textLang)}</span>`] : []),
          `  </div>`,
          ...planVisual(iconOf(item), lang),
          ...(steps.length
            ? [
                `  <ol class="steps">`,
                ...steps.map((step, n) => {
                  const state = step.done === true ? "done" : n === current ? "now" : "next";
                  const label = step[lang]?.trim() ? [step[lang], lang] : [step.cs, "cs"];
                  return `    <li class="is-${state}"><b>${inline(...label)}</b><span>${words[state]}</span></li>`;
                }),
                `  </ol>`,
              ]
            : []),
          `</article>`,
        ];
      }),
    done: items
      .filter((item) => item.status === "ready")
      .flatMap((item, i) => {
        const [text, textLang] = localized(item, lang);
        const name = iconOf(item);
        const id = `hotovo-${i + 1}`;
        return [
          `<article class="done panel--${["violet", "pink", "teal", "brand"][i % 4]}">`,
          `  ${symbols(id, [...new Set([name, "sparkles", "package", "users", "star", "download"])])}`,
          `  <div class="done__visual" aria-hidden="true">${doneVisual(name)}</div>`,
          `  <h3>${inline(text.title, textLang)}</h3>`,
          ...(text.text?.trim() ? [`  <p>${inline(text.text, textLang)}</p>`] : []),
          ...(text.label?.trim() ? [`  <span class="done__label">${inline(text.label, textLang)}</span>`] : []),
          `</article>`,
        ];
      }),
  };
}

/**
 * Přepíše značky v souboru: text se vloží, jak je, pole řádků jako blok odsazený podle
 * otevírací značky. Vrátí klíče, které v souboru chybí.
 */
function fill(path, values) {
  const html = readFileSync(path, "utf8");
  const found = new Set();
  const next = html.replace(/<!--obsah:([\w-]+)-->([\s\S]*?)<!--\/obsah:\1-->/g, (whole, key, _content, offset) => {
    found.add(key);
    if (!(key in values)) return whole;
    const value = values[key];
    let body = value;
    if (Array.isArray(value)) {
      const indent = /[ \t]*$/.exec(html.slice(html.lastIndexOf("\n", offset) + 1, offset))[0];
      body = `\n${value.map((line) => (line ? indent + line : line)).join("\n")}\n${indent}`;
    }
    return `<!--obsah:${key}-->${body}<!--/obsah:${key}-->`;
  });
  if (next !== html) writeFileSync(path, next);
  return Object.keys(values).filter((key) => !found.has(key) && !OPTIONAL_KEYS.has(key));
}

/**
 * Vygeneruje Novinky a Co chystáme (CZ i EN) z website/content/. Vrátí seznam varování
 * (vadná data, chybějící značky), vygenerované verze a počet plánů.
 */
/**
 * Aktuální verze pro Novinky: verze aplikace (src-tauri/tauri.conf.json), když patří do nejnovější
 * řady („0.2.0“ k „0.2“) – záznamy jsou po řadách a samotné číslo řady by verzi nepřesně zkrátilo.
 */
function currentVersion(root, releases) {
  const latest = releases[0]?.version ?? "";
  try {
    const app = JSON.parse(readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8")).version;
    if (typeof app === "string" && (app === latest || app.startsWith(`${latest}.`))) return app;
  } catch {
    /* bez konfigurace aplikace číslo z Novinek */
  }
  return latest;
}

export function updateContent(root) {
  const warnings = [];
  const warn = (file, message) => warnings.push({ file, message });
  const releases = loadReleases(root, warn);
  const roadmap = JSON.parse(readFileSync(join(root, "website", "content", "co-chystame.json"), "utf8"));
  const current = currentVersion(root, releases);
  const dates = releaseDates(root);
  for (const [lang, page] of Object.entries(PAGES)) {
    if (releases.length) {
      for (const key of fill(join(root, page.changelog), { ...changelogValues(releases, lang, current, dates), version: current })) {
        warn(page.changelog, `chybí značka <!--obsah:${key}-->`);
      }
    } else {
      warn("website/content/novinky", "žádné platné vydání – Novinky zůstaly beze změny");
    }
    for (const key of fill(join(root, page.roadmap), roadmapValues(roadmap, lang, warn))) warn(page.roadmap, `chybí značka <!--obsah:${key}-->`);
  }
  return { warnings, versions: releases.map((r) => r.version), plans: roadmap.items?.length ?? 0 };
}

// Spuštění samostatně (pnpm website:content, workflow Katalog)
if (resolve(process.argv[1] ?? "").toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const { warnings, versions, plans } = updateContent(root);
  console.log(`Web: Novinky (${versions.length} verzí) a Co chystáme (${plans} plánů) vygenerované z website/content/.`);
  // V GitHub Actions jako upozornění u běhu – web se zveřejní i tak, bez vadných záznamů
  for (const { file, message } of warnings) {
    console.warn(process.env.GITHUB_ACTIONS ? `::warning file=${file}::${message}` : `! ${file}: ${message}`);
  }
  // Nebezpečný obsah stránky (vložený skript…) zveřejnění zastaví
  enforceWebsite(root);
}
