// Zabezpečení webu. GitHub Pages neumí vlastní hlavičky HTTP, pravidla proto nesou samy stránky:
//   - Content-Security-Policy v <meta> hned za kódováním: skripty jen z webu a dva schválené
//     vložené skripty (podle otisku SHA-256), odesílat jde jen kontaktní formulář do Web3Forms,
//   - kontrola hotových stránek a souborů: cizí nebo neschválený skript, atribut on…, style, vložený rám
//     nebo odkaz javascript: zastaví zveřejnění. Texty webu upravuje Pages CMS a smí v nich být
//     HTML – vložený kód by se bez kontroly dostal až k návštěvníkům.
// Pravidla zapisuje `pnpm website:content`, kontrolu spouští i workflow Katalog (oba přes
// website-texts.mjs a website-content.mjs).
//
// Meta neumí frame-ancestors – vložení webu do cizí stránky brání skript THEME_SCRIPT.
// Po změně vloženého skriptu ve stránkách upravit i jeho znění tady, jinak ho prohlížeč odmítne.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";

/** Motiv před vykreslením; v rámu cizí stránky (clickjacking) se web nezobrazí. */
const THEME_SCRIPT = `
    try { const t = localStorage.getItem("unibox-theme"); if (t) document.documentElement.dataset.theme = t; } catch {}
    try { if (top !== self) void top.location.href; } catch { document.documentElement.hidden = true; }
  `;

/** Jazyk podle uložené volby nebo prohlížeče. */
const LANG_SCRIPT = `
    try {
      const page = document.documentElement.lang;
      let want = localStorage.getItem("unibox-lang");
      if (!want && !localStorage.getItem("unibox-lang-auto") && !/bot|crawl|spider|slurp|lighthouse/i.test(navigator.userAgent)) {
        localStorage.setItem("unibox-lang-auto", "1");
        if (!/^(cs|sk)\\b/i.test((navigator.languages || [])[0] || navigator.language || "")) want = "en";
      }
      const alt = want && want !== page && document.querySelector('link[rel=alternate][hreflang="' + want + '"]');
      if (alt) location.replace(alt.href + location.hash);
    } catch {}
  `;

const APPROVED_SCRIPTS = [THEME_SCRIPT, LANG_SCRIPT];
const ALLOWED_SCRIPTS = [
  ...APPROVED_SCRIPTS.map((script) => `<script>${script}</script>`),
  '<script type="module" src="main.js"></script>',
  '<script type="module" src="../main.js"></script>',
];
const CONTACT_PAGES = new Set(["kontakt.html", "en/contact.html"]);
const CHARSET = '<meta charset="utf-8">';

const hash = (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;

/** Pravidla pro stránku (cesta ve website/). */
export function policy(page) {
  return [
    "default-src 'none'",
    `script-src 'self' ${APPROVED_SCRIPTS.map(hash).join(" ")}`,
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self'${CONTACT_PAGES.has(page) ? " https://api.web3forms.com" : ""}`,
    "base-uri 'none'",
    // Formulář odesílá main.js přes fetch – bez skriptu by zpráva i e-mail skončily v adrese
    "form-action 'none'",
  ].join("; ");
}

const securityMeta = (page) =>
  `  <meta http-equiv="Content-Security-Policy" content="${policy(page)}">\n  <meta name="referrer" content="strict-origin-when-cross-origin">\n`;

/** Odkaz z textů webu: jen https, http, mailto, kotva nebo cesta na webu (ne javascript:, data:, //cizí.web). */
export function isSafeHref(href) {
  // Entity by prohlížeč převedl na znaky (javascript&#58;…), řídicí znaky z adresy vypustí
  if (/&#|&(?!amp;)[a-z][^=&]*;/i.test(href) || /[\u0000- \\]/.test(href)) return false;
  if (/^(https?:\/\/|mailto:)/i.test(href)) return true;
  return !href.startsWith("//") && !/^[^/?#]*:/.test(href);
}

/** Nebezpečný odkaz z textů: zůstane jen popisek a upozornění. */
export function rejectLink(label, href) {
  console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : "! "}Odkaz „${href}“ není povolený (jen https, http, mailto a stránky webu) – zůstal jen text „${label}“`);
  return label;
}

/** Stránky webu (cesty ve website/). */
const listPages = (dir) =>
  ["", "en/"].flatMap((sub) => readdirSync(join(dir, sub)).filter((f) => f.endsWith(".html")).map((f) => sub + f));

/** Vloží do stránky pravidla, nebo přepíše dosavadní. */
export function securePage(html, page) {
  const clean = html.replace(/^[ \t]*<meta (?:http-equiv="Content-Security-Policy"|name="referrer")[^>]*>\r?\n/gm, "");
  return clean.replace(new RegExp(`${CHARSET}\\r?\\n`), (line) => line + securityMeta(page));
}

/** Nebezpečný obsah stránky – seznam chyb, prázdný = v pořádku. */
export function checkPage(html, page) {
  const errors = [];
  if (!html.includes(`${CHARSET}\n${securityMeta(page)}`.trimEnd())) errors.push("chybí nebo nesedí Content-Security-Policy – spusťte pnpm website:content");

  // Schválené části se odeberou jako přesný text a zbytek nesmí nebezpečné značky obsahovat nikde –
  // ani v komentáři nebo atributu, kde by se pro jednoduchý výraz tvářily jinak než pro prohlížeč
  let markup = html.replace(/\r\n/g, "\n").replace(securityMeta(page), "");
  for (const script of ALLOWED_SCRIPTS) markup = markup.replaceAll(script, "");
  for (const [tag] of markup.matchAll(/<\/?script[^>]{0,60}/gi)) errors.push(`neschválený skript: ${tag}`);
  for (const [tag] of markup.matchAll(/<\/?(?:iframe|frame|object|embed|applet|base|style|portal)(?![\w-])[^>]{0,60}/gi)) errors.push(`nepovolená značka: ${tag}`);
  if (/http-equiv/i.test(markup)) errors.push("nepovolené http-equiv");
  // Druhá vrstva: atributy jednotlivých značek
  for (const [tag, name] of markup.matchAll(/<([a-z][\w-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi)) {
    const short = tag.slice(0, 80);
    for (const [, attr, quoted, single, bare] of tag.slice(name.length + 1).matchAll(/(?<=[\s/"'])([^\s"'=<>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
      const value = quoted ?? single ?? bare;
      if (/^on/i.test(attr)) errors.push(`atribut ${attr}: ${short}`);
      if (/^(style|srcdoc|formaction)$/i.test(attr)) errors.push(`atribut ${attr}: ${short}`);
      if (/^(href|src|action|xlink:href)$/i.test(attr) && !isSafeHref(value)) errors.push(`nebezpečná adresa: ${short}`);
    }
  }
  return errors;
}

/** Složky, které se nezveřejňují (workflow Katalog) nebo vznikají místně. */
const SKIPPED = new Set(["content", "dist", ".omc"]);
const IMAGES = new Set([".webp", ".png", ".jpg", ".jpeg", ".gif", ".avif", ".ico"]);

/**
 * Ostatní soubory ve website/ – zveřejní se tak, jak jsou, a bez Content-Security-Policy. SVG se
 * skriptem nebo nahraná stránka by po otevření běžely přímo na adrese webu.
 */
export function checkFile(file, read) {
  if (["styles.css", "main.js", "vite.config.mjs"].includes(file) || /^(en\/)?[^/]+\.html$/.test(file)) return [];
  const ext = extname(file).toLowerCase();
  if (IMAGES.has(ext)) return [];
  // Písmo webu (Inter) a jeho licence
  if (/^assets\/fonts\/[\w-]+\.woff2$/.test(file)) return read().startsWith("wOF2") ? [] : ["soubor není písmo WOFF2"];
  if (file === "assets/fonts/OFL.txt") return [];
  if (ext !== ".svg") return ["soubor tohoto typu se na webu nezveřejňuje"];
  return /<\/?(?:[\w-]+:)?(?:script|foreignObject|iframe|animate|set|handler)\b|[\s/"']on\w+\s*=|javascript:|<!ENTITY|<!DOCTYPE|<\?xml-stylesheet|&#/i.test(read()) ? ["SVG s aktivním obsahem"] : [];
}

const listFiles = (dir, sub = "") =>
  readdirSync(join(dir, sub), { withFileTypes: true }).flatMap((entry) =>
    SKIPPED.has(entry.name) && !sub ? [] : entry.isDirectory() ? listFiles(dir, `${sub}${entry.name}/`) : [sub + entry.name],
  );

/** Zapíše pravidla do stránek webu (write) a zkontroluje je; vrací chyby „stránka: popis“. */
export function secureWebsite(root, { write = false } = {}) {
  const dir = join(root, "website");
  const files = listFiles(dir).flatMap((file) => checkFile(file, () => readFileSync(join(dir, file), "utf8")).map((error) => `website/${file}: ${error}`));
  const pages = listPages(dir).flatMap((page) => {
    const path = join(dir, page);
    let html = readFileSync(path, "utf8");
    if (write) {
      const next = securePage(html, page);
      if (next !== html) writeFileSync(path, next);
      html = next;
    }
    return checkPage(html, page).map((error) => `website/${page}: ${error}`);
  });
  return [...files, ...pages];
}

/** Kontrola na konci skriptů webu: chyby vypíše a běh (i zveřejnění) skončí chybou. */
export function enforceWebsite(root, options) {
  const errors = secureWebsite(root, options);
  for (const error of errors) console.error(process.env.GITHUB_ACTIONS ? `::error::${error}` : `✗ ${error}`);
  if (errors.length) process.exitCode = 1;
  else console.log("Web: zabezpečení stránek v pořádku.");
}
