/**
 * Párování balíčků napříč správci do jedné karty aplikace.
 *
 * Základem je winget. Balíček z Chocolatey / Scoopu se k balíčku wingetu
 * přiřadí podle signálů s různou váhou:
 *  - 100  shoda s „monikerem“ wingetu (krátké jméno: firefox, vscode, vlc),
 *   85  stejný název („Mozilla Firefox“ = „Mozilla Firefox (en-US)“),
 *   75  shoda s celým id wingetu („googlechrome“ = „Google.Chrome“),
 *   70  stejný název bez přívěsků („Signal Desktop“ = „Signal“, „Zoom Client“ = „Zoom“),
 *   60  shoda s poslední částí id („git“ = „Git.Git“).
 * Web balíčku (Chocolatey projectUrl, Scoop homepage) rozhodne mezi stejně
 * pojmenovanými aplikacemi: patří-li jasně jinému vlastníkovi než balíček wingetu,
 * spojení se zamítne, patří-li stejnému, dostane přednost (+30, i před monikerem).
 * Chocolatey a Scoop bez wingetu se párují podle id, názvu a webu aplikace.
 * Přiřazuje se hladově od nejsilnějších shod; každý balíček wingetu může mít
 * nejvýš jeden protějšek z každého správce. Co se nespáruje, je samostatná karta.
 * Opuštěný balíček Chocolatey („obs“ z roku 2020) nakonec nahradí udržovaný téže
 * aplikace („obs-studio“) – viz replaceOutdated.
 */
import { wingetVariant } from "../../../src/lib/wingetVariant.ts";
import type { ChocoPackage } from "../sources/chocolatey.ts";
import type { ScoopPackage } from "../sources/scoop.ts";
import type { WingetIndexEntry } from "../sources/winget.ts";
import { cleanName, nameKey, normalize, siteKey, trimmedNameKey } from "../lib/text.ts";

export interface AppRecord {
  winget?: WingetIndexEntry;
  /** Varianty balíčku wingetu (jazyk, typ instalátoru) sloučené do této karty. */
  wingetVariants?: WingetIndexEntry[];
  choco?: ChocoPackage;
  scoop?: ScoopPackage;
}

interface Edge {
  /** Index balíčku v jeho zdroji. */
  from: number;
  /** Cíl (index balíčku wingetu, resp. záznamu Chocolatey). */
  to: number;
  score: number;
}

/** Index pro rychlé hledání podle klíče. */
function indexBy<T>(items: T[], keys: (item: T) => (string | null | undefined)[]): Map<string, number[]> {
  const map = new Map<string, number[]>();
  items.forEach((item, i) => {
    for (const key of new Set(keys(item))) {
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(i);
      else map.set(key, [i]);
    }
  });
  return map;
}

/** Hladové přiřazení: hrany od nejsilnější, každý zdroj i cíl nejvýš jednou. */
function assign(edges: Edge[]): Map<number, number> {
  edges.sort((a, b) => b.score - a.score);
  const usedFrom = new Set<number>();
  const usedTo = new Set<number>();
  const result = new Map<number, number>();
  for (const e of edges) {
    if (usedFrom.has(e.from) || usedTo.has(e.to)) continue;
    usedFrom.add(e.from);
    usedTo.add(e.to);
    result.set(e.from, e.to);
  }
  return result;
}

/**
 * Základní id a přípona varianty balíčku wingetu, nebo null:
 *  - jazyk („Mozilla.Firefox.cs“, „Mozilla.Firefox.en-GB“ → „Mozilla.Firefox“),
 *  - jiný typ instalátoru („Google.Chrome.EXE“, „Mozilla.Firefox.MSIX“,
 *    „KDE.Kate.appx“ → „Google.Chrome“, …).
 * Krátké přípony, které jazykem nejsou („.dev“, „.cli“, „.pro“…), jsou
 * samostatné balíčky. Stejné pravidlo používá aplikace (src/lib/wingetVariant.ts).
 */
export { wingetBaseId, wingetVariant } from "../../../src/lib/wingetVariant.ts";

/**
 * Varianty balíčku (jazyk, typ instalátoru) nedostanou vlastní kartu, pokud
 * existuje základní balíček – jinak by vznikly desítky karet stejné aplikace.
 * Do karty základního balíčku se připojí jako varianty (výběr ve volbách
 * instalace), takže katalog obsahuje všechny balíčky wingetu.
 */
export function dedupeWinget(entries: WingetIndexEntry[]): { entries: WingetIndexEntry[]; variants: Map<string, WingetIndexEntry[]> } {
  const ids = new Set(entries.map((e) => e.id.toLowerCase()));
  const variants = new Map<string, WingetIndexEntry[]>();
  const kept = entries.filter((e) => {
    const variant = wingetVariant(e.id);
    if (!variant || !ids.has(variant.base.toLowerCase())) return true;
    const key = variant.base.toLowerCase();
    variants.set(key, [...(variants.get(key) ?? []), e]);
    return false;
  });
  return { entries: kept, variants };
}

/** Id balíčku Chocolatey bez typu („vlc.install“ → „vlc“). */
const chocoBase = (id: string) => id.toLowerCase().replace(/\.(install|portable)$/, "");

/** Pomocné balíčky Chocolatey, které nejsou aplikacemi (rozšíření, šablony). */
const isChocoHelper = (id: string) => /\.(extension|template)$/i.test(id) || /^chocolatey-/i.test(id);

/** Čísla verze („26.8.3“ → [26, 8, 3], „5.02“ → [5, 2]); bez čísel („latest“) prázdné. */
const versionParts = (version: string) => (version.match(/\d+/g) ?? []).map(Number);

/** Porovná první dvě čísla verze – drobnější části mají správci každý jiné. */
function compareRelease(a: string, b: string): number {
  const [x, y] = [versionParts(a), versionParts(b)];
  return (x[0] ?? 0) - (y[0] ?? 0) || (x[1] ?? 0) - (y[1] ?? 0);
}

/** O kolik musí být udržovaný balíček novější, aby se starší považoval za opuštěný. */
const OUTDATED_MS = 180 * 24 * 3600 * 1000;

/** Je `old` proti `fresh` opuštěný – vydaný aspoň o půl roku dřív a s nižší verzí? */
function isOutdated(old: ChocoPackage, fresh: ChocoPackage): boolean {
  const age = Date.parse(fresh.published ?? "") - Date.parse(old.published ?? "");
  return age >= OUTDATED_MS && compareRelease(old.version, fresh.version) < 0;
}

const DEPRECATED = /\b(deprecated|obsolete|discontinued)\b/i;

/** Název balíčku Chocolatey bez značek a závorek („[Deprecated] FreeRDP (Stable)“ → freerdp). */
const plainTitle = (title: string) => matchKey(title.replace(/\[[^\]]*\]|\([^)]*\)/g, " "));

/**
 * Smí varianta (.install, .portable) zastoupit opuštěný základní balíček? Jen když je to
 * týž program: „powershell“ je Windows PowerShell 5.1, „powershell.portable“ PowerShell 7.
 */
function supersedesMain(main: ChocoPackage, variant: ChocoPackage): boolean {
  if (!isOutdated(main, variant)) return false;
  const [a, b] = [plainTitle(main.title), plainTitle(variant.title)];
  return versionParts(main.version)[0] === versionParts(variant.version)[0] || (!!a && !!b && (a.startsWith(b) || b.startsWith(a)));
}

/**
 * Chocolatey má často trojici „app“ (meta), „app.install“ a „app.portable“.
 * Ponechá se základní balíček; varianta jen tehdy, když základní neexistuje
 * nebo je proti ní opuštěný („freecommander-xe“ × „freecommander-xe.install“).
 */
export function dedupeChoco(packages: ChocoPackage[]): ChocoPackage[] {
  const byId = new Map(packages.map((p) => [p.id.toLowerCase(), p]));
  const kept = new Map<string, ChocoPackage>();
  for (const p of packages) {
    if (isChocoHelper(p.id)) continue;
    const base = chocoBase(p.id);
    const main = byId.get(base);
    if (main && main !== p && !supersedesMain(main, p)) continue; // existuje udržovaný základní balíček
    const existing = kept.get(base);
    // Z .install a .portable ponechat ten stahovanější; opuštěný základní balíček jim ustoupí
    if (!existing || existing === main || (p !== main && p.downloadCount > existing.downloadCount)) kept.set(base, p);
  }
  return [...kept.values()];
}

/** Scoop: stejná aplikace ve více bucketech → první podle pořadí bucketů (main > extras > …). */
export function dedupeScoop(packages: ScoopPackage[]): ScoopPackage[] {
  const kept = new Map<string, ScoopPackage>();
  for (const p of packages) if (!kept.has(p.name.toLowerCase())) kept.set(p.name.toLowerCase(), p);
  return [...kept.values()];
}

const idTail = (id: string) => id.split(".").pop() ?? id;

/** Klíče názvu pro párování – „+“ se počítá: „Notepad++“ ≠ „Notepad--“ (nameKey by z obou udělal „notepad“). */
const plus = (text: string) => text.replace(/\+/g, " plus ");
const matchKey = (text: string) => nameKey(plus(text));
const matchTrimmed = (text: string) => trimmedNameKey(plus(text));

const flat = (text: string) => normalize(text).replace(/[^a-z0-9]/g, "");
const CODE_HOSTS = new Set(["github.com", "gitlab.com", "codeberg.org", "bitbucket.org", "gitee.com"]);
/** Hostingy, kde projekt nebo autora určuje subdoména (gnuwin32.sourceforge.net, sabrogden.github.io, fixounet.free.fr). */
const SUBDOMAIN_HOSTS =
  /\.(github\.io|gitlab\.io|sourceforge\.net|sourceforge\.io|readthedocs\.io|netlify\.app|vercel\.app|pages\.dev|codeplex\.com|itch\.io|free\.fr|xs4all\.nl|blogspot\.com|wordpress\.com|tuxfamily\.org)$/;
/** Weby, které o vlastníkovi nic neřeknou (sociální sítě, obchody, registry balíčků, katalogy software). */
const NO_OWNER_HOSTS =
  /(^|\.)(discord\.gg|discord\.com|t\.me|twitter\.com|x\.com|youtube\.com|youtu\.be|reddit\.com|facebook\.com|linkedin\.com|patreon\.com|ko-fi\.com|buymeacoffee\.com|play\.google\.com|apps\.apple\.com|apps\.microsoft\.com|npmjs\.com|pypi\.org|crates\.io|lib\.rs|docs\.rs|nuget\.org|chocolatey\.org|wikipedia\.org|softpedia\.com|filehippo\.com|majorgeeks\.com|informer\.com|uptodown\.com|bit\.ly|goo\.gl)$/;
/** Dokumentace balíčků Go: adresa obsahuje repozitář (godoc.org/github.com/gokcehan/lf). */
const GO_DOCS = new Set(["godoc.org", "pkg.go.dev"]);
/** Části adres a názvů, které nic neprozradí. */
const WEAK = new Set([
  "www", "web", "app", "apps", "download", "downloads", "docs", "home", "blog", "get", "en", "us", "github", "archive", "sourceforge",
  "codeplex", "sites", "projects", "products", "product", "software", "tools", "cli", "client", "desktop", "studio", "launcher", "server",
  "tool", "editor", "browser", "player", "manager", "core", "lite", "pro", "sync", "connect", "tunnel", "portable",
]);
const LEGAL_FORMS = /\b(inc|corp|corporation|ltd|llc|gmbh|co|limited|software|technologies|the)\b\.?/g;

/**
 * Stopy webu nebo balíčku: vlastník (účet, doména, autor), produkt (repozitář, stránka
 * produktu) a subdomény, které se počítají jen při přesné shodě s produktem
 * (klogg.filimonov.dev = klogg, ale spark.apache.org ≠ Spark Desktop).
 */
interface Identity {
  owners: string[];
  products: string[];
  exact?: string[];
}

/** Stopy bez prázdných a nic neříkajících; dvě písmena stačí (k6.io), u částí cesty až tři. */
const clean = (values: (string | null | undefined)[], min = 2) =>
  [...new Set(values.map((v) => flat(v ?? "")))].filter((v) => v.length >= min && !WEAK.has(v));

/**
 * Stopy webu: účet a repozitář na hostingu kódu (github.com/sharkdp/pastel), projekt na
 * SourceForge, subdoména hostingu (gnuwin32.sourceforge.net), jinak název domény a první
 * části cesty (uvviewsoft.com/cudatext). Archivovaná adresa (web.archive.org) podle původní.
 */
export function siteIdentity(url: string | null | undefined): Identity {
  const none: Identity = { owners: [], products: [] };
  if (!url) return none;
  try {
    const u = new URL(url.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    const path = u.pathname.split("/").filter(Boolean);
    if (host === "web.archive.org") {
      const original = u.pathname.replace(/^\/web\/[^/]*\//, "");
      return original === u.pathname ? none : siteIdentity(/^https?:/.test(original) ? original : `https://${original}`);
    }
    if (GO_DOCS.has(host) && CODE_HOSTS.has(path[0] ?? "")) return siteIdentity(`https://${path.join("/")}`);
    if (NO_OWNER_HOSTS.test(host)) return none;
    if (host === "aka.ms") return { owners: ["microsoft"], products: [] };
    if (CODE_HOSTS.has(host)) return { owners: clean([path[0]]), products: clean([path[1]?.replace(/\.git$/, "")]) };
    if (host === "sourceforge.net") return { owners: [], products: clean([path[0] === "projects" || path[0] === "p" ? path[1] : undefined]) };
    // Stránky na Google Sites (sites.google.com/site/qaacpage) – vlastníka určuje cesta
    if (host === "sites.google.com") return { owners: [], products: clean(path.slice(0, 3), 3) };
    const pages = clean(path.slice(0, 2), 3);
    if (SUBDOMAIN_HOSTS.test(host)) {
      const sub = host.split(".")[0];
      return /sourceforge/.test(host) ? { owners: [], products: clean([sub, ...pages]) } : { owners: clean([sub]), products: pages };
    }
    const labels = host.split(".");
    // example.co.uk, wilfred.me.uk – název domény je třetí od konce. Subdomény jen při přesné
    // shodě: spark.apache.org i ant.apache.org patří Apache, ne Sparku od Readdle a Antu od Anthropicu
    const take = labels.length >= 3 && /^(co|com|org|net|ac|gov|edu|me|ne|or|gr|go|ltd|plc|nom)$/.test(labels.at(-2)!) ? 3 : 2;
    if (labels.length < take) return none;
    return { owners: clean([labels.at(-take)]), products: pages, exact: clean(labels.slice(0, -take), 3) };
  } catch {
    return none;
  }
}

/** Přívěsky, které ke krátkému názvu patří („k9s“ + cli = k9scli.io), na rozdíl od „zap“ + roxy (zaproxy.org). */
const AFFIXES = new Set([...WEAK, "hq", "dev", "io", "js", "rs", "py", "go", "lang", "team", "labs", "official", "site", "org", "installer", "setup"]);

/** Souvisí stopy? Shoda, delší obsahuje kratší („ffmpegessentialsbuild“ × „ffmpeg“), u krátkých jen s přívěskem („k9scli“ × „k9s“). */
const overlaps = (a: string[], b: string[]) =>
  a.some((x) =>
    b.some((y) => {
      if (x === y) return true;
      const [short, long] = x.length <= y.length ? [x, y] : [y, x];
      if (short.length >= 4) return long.includes(short);
      return short.length >= 2 && long.startsWith(short) && AFFIXES.has(long.slice(short.length));
    }),
  );

/**
 * Stopy balíčku wingetu: vlastník (vydavatel z id a z indexu, weby z manifestu) a produkt
 * (název i bez úvodního vydavatele: „Mozilla Firefox“ → firefox; repozitář z webu).
 * `known` = balíček má web – bez něj se spojení nezamítá.
 */
function wingetIdentity(w: WingetIndexEntry, sites: string[]): Identity & { known: boolean } {
  const publisher = flat(w.id.split(".")[0]);
  const product = matchKey(cleanName(w.name));
  // I bez závorky: „mpv (shinchiro build)“ → mpv
  const bare = matchKey(w.name.replace(/\([^)]*\)/g, " "));
  const fromSites = sites.map(siteIdentity);
  return {
    owners: clean([publisher, w.publisherNorm, ...fromSites.flatMap((s) => s.owners)]),
    products: clean([product, bare, product.startsWith(publisher) ? product.slice(publisher.length) : undefined, ...fromSites.flatMap((s) => s.products)]),
    known: fromSites.some((s) => s.owners.length + s.products.length > 0),
  };
}

/** Autoři balíčku Chocolatey jako stopy vlastníka („Epic Games, Inc.“ → epicgames). */
const authorOwners = (authors: string) => clean(authors.toLowerCase().replace(LEGAL_FORMS, "").split(/,|&|;|\/|\band\b/));

/**
 * Dohání `fresh` winget? Chocolatey bývá o vydání pozadu, přesná shoda verzí by proto náhradu
 * střídavě zapínala a vypínala. Stačí, když urazil aspoň půl cesty od staré verze k verzi
 * wingetu (5 → 25 → 26) nebo je za ní jediné hlavní číslo (3.0 → 3.34 → 4.0), a nepředbíhá
 * ji víc než o jedno číslo.
 */
function catchesUp(old: string, fresh: string, target: string): boolean {
  const [a, b, c] = [old, fresh, target].map(versionParts);
  const i = (a[0] ?? 0) === (c[0] ?? 0) ? 1 : 0;
  if (i === 1 && b[0] !== c[0]) return false;
  if (i === 0 && (c[0] ?? 0) - (b[0] ?? 0) === 1) return true;
  const [from, now, to] = [a[i] ?? 0, b[i] ?? 0, c[i] ?? 0];
  return now > from && now - from >= (to - from) / 2 && now <= to + 1;
}

/** Přívěsky, které znamenají jinou edici nebo jiný produkt, ne udržovaný balíček téže aplikace. */
const OTHER_EDITION =
  /(oss|community|ultimate|enterprise|professional|pro|edu|education|express|lite|beta|alpha|rc|preview|prerelease|insiders?|canary|nightly|dev|eap|esr|lts|cli|sdk|server|agent|plugin|addon|extension|chrome|firefox|edge|vscode|viewer|reader|docs?|jre|jdk)$/;

/**
 * Opuštěné balíčky Chocolatey u karet wingetu nahradí udržovanými: „obs“ (2020) má
 * silnější shodu (moniker) než „obs-studio“, „libreoffice“ (2018) než „libreoffice-fresh“,
 * ale nabízely by roky starou verzi. Náhrada musí být
 *  - výrazně novější s vyšší verzí (isOutdated) a bez vlastní karty wingetu,
 *  - téže aplikace: buď už s balíčkem wingetu spojená (`edges`), nebo od stejného vlastníka
 *    s názvem, který ten původní jen prodlužuje („clink-maintained“),
 *  - verzí blízko wingetu (catchesUp).
 * Vrátí nahrazené balíčky: index opuštěného → index udržovaného.
 */
function replaceOutdated(
  winget: WingetIndexEntry[],
  choco: ChocoPackage[],
  chocoToWinget: Map<number, number>,
  edges: Edge[],
  identities: (Identity & { known: boolean })[],
): Map<number, number> {
  const linked = new Set(edges.map((e) => `${e.from}>${e.to}`));
  const keys = choco.map((c) => clean([matchKey(chocoBase(c.id)), matchKey(c.title)], 3));
  const free = choco.map((_, i) => i).filter((i) => !chocoToWinget.has(i));
  const replaced = new Map<number, number>();
  for (const [from, to] of [...chocoToWinget]) {
    const [old, w] = [choco[from], winget[to]];
    if (!versionParts(w.version).length || compareRelease(old.version, w.version) >= 0) continue;
    const names = [...new Set([...keys[from], ...clean([matchKey(cleanName(w.name))], 3)])];
    let best: number | undefined;
    const isLinked = (i: number) => linked.has(`${i}>${to}`);
    for (const i of free) {
      const c = choco[i];
      if (chocoToWinget.has(i) || !isOutdated(old, c)) continue;
      if (!catchesUp(old.version, c.version, w.version)) continue;
      if (!isLinked(i)) {
        const extends_ = keys[i].some((key) => names.some((name) => key.startsWith(name))) && !keys[i].some((key) => OTHER_EDITION.test(key));
        // Autory uvádějí i cizí odnože (JPEGView_L), proto rozhoduje web a autoři jen bez něj
        const site = siteIdentity(c.projectUrl).owners;
        const owners = site.length ? site : authorOwners(c.authors);
        if (!extends_ || !overlaps(owners, identities[to].owners)) continue;
      }
      // Víc udržovaných (LibreOffice Fresh a Still) → se shodou názvu, pak novější verze, pak stahovanější
      const closer = best === undefined ? 1 : Number(isLinked(i)) - Number(isLinked(best)) || compareRelease(c.version, choco[best].version);
      if (best === undefined || closer > 0 || (closer === 0 && c.downloadCount > choco[best].downloadCount)) best = i;
    }
    if (best === undefined) continue;
    chocoToWinget.delete(from);
    chocoToWinget.set(best, to);
    replaced.set(from, best);
  }
  return replaced;
}

/**
 * Je opuštěný balíček jen starou kopií aplikace, kterou teď zastupuje udržovaný? Pak nedostane
 * vlastní kartu (dvakrát „LM Studio“). Buď je označený „deprecated“, nebo má stejného vlastníka
 * i název jako udržovaný. Když se jmenuje jen jako balíček wingetu, musí mít navíc stejné
 * hlavní číslo verze nebo být o dva roky starší. Jiný program
 * (Spark od Ignite Realtime, HTTPie pro terminál) zůstane samostatně.
 */
function isAbandonedCopy(old: ChocoPackage, fresh: ChocoPackage, w: WingetIndexEntry, identity: Identity): boolean {
  if (DEPRECATED.test(old.title)) return true;
  // Jiná edice (Glary Utilities Pro × Free) není kopie, i když se jinak jmenuje stejně
  if (OTHER_EDITION.test(matchKey(chocoBase(old.id))) && !OTHER_EDITION.test(matchKey(cleanName(w.name)))) return false;
  const site = siteIdentity(fresh.projectUrl);
  if (!overlaps([...siteIdentity(old.projectUrl).owners, ...authorOwners(old.authors)], [...identity.owners, ...site.owners])) return false;
  const title = plainTitle(old.title);
  if (title === plainTitle(fresh.title)) return true;
  if (title !== matchKey(cleanName(w.name))) return false;
  const years = (Date.parse(fresh.published ?? "") - Date.parse(old.published ?? "")) / (365 * 24 * 3600 * 1000);
  return years >= 2 || versionParts(old.version)[0] === versionParts(fresh.version)[0];
}

/** Patří balíček Scoopu k balíčku Chocolatey (stejné id, název nebo repozitář)? */
function sameScoopApp(s: ScoopPackage, c: ChocoPackage): boolean {
  if (s.name.toLowerCase() === chocoBase(c.id) || nameKey(s.name) === nameKey(c.title)) return true;
  const site = siteKey(s.homepage);
  return !!site && site.split("/").length === 3 && site === siteKey(c.projectUrl);
}

/** Mají balíčky zjevně různé weby? Bez webu nebo stop na jedné straně se to nedá říct. */
function unrelatedSites(s: ScoopPackage, c: ChocoPackage): boolean {
  const [a, b] = [siteIdentity(s.homepage), siteIdentity(c.projectUrl)].map((x) => [...x.owners, ...x.products]);
  return a.length > 0 && b.length > 0 && !overlaps(a, b);
}

export function pairSources(
  winget: WingetIndexEntry[],
  chocoAll: ChocoPackage[],
  scoopAll: ScoopPackage[],
  variants: Map<string, WingetIndexEntry[]> = new Map(),
  /** Weby balíčků wingetu z manifestu (PackageUrl, PublisherUrl) podle id malými písmeny. */
  wingetSites: Map<string, string[]> = new Map(),
): AppRecord[] {
  const choco = dedupeChoco(chocoAll);
  const scoop = dedupeScoop(scoopAll);

  // Indexy wingetu podle jednotlivých signálů
  const byMoniker = indexBy(winget, (w) => [w.moniker?.toLowerCase()]);
  const byName = indexBy(winget, (w) => [matchKey(cleanName(w.name))]);
  // Id i s „+“ vynechaným – Chocolatey ho v id nemívá („paragon-hfs“ = „Paragon.HFS+“)
  const byId = indexBy(winget, (w) => [matchKey(w.id), nameKey(w.id)]);
  const byTrimmed = indexBy(winget, (w) => [matchTrimmed(w.name)]);
  const byTail = indexBy(winget, (w) => [matchKey(idTail(w.id)), nameKey(idTail(w.id))]);
  const identities = winget.map((w) => wingetIdentity(w, wingetSites.get(w.id.toLowerCase()) ?? []));

  /**
   * Kandidáti z wingetu pro daný klíč a jejich skóre. Shodný název ani moniker
   * neznamenají stejnou aplikaci („mc“ = MinIO Client i Midnight Commander,
   * „Pastel“ od Japplis i od sharkdp): když web ani autoři balíčku nesouvisí s balíčkem
   * wingetu, spojení se zamítne; když sedí vlastník (účet, doména, autor), má přednost.
   */
  const candidates = (
    keys: { key: string | null; map: Map<string, number[]>; score: number }[],
    publisherHint: string,
    site: Identity,
    /** Autoři (Chocolatey) – shoda přidá přednost, sami spojení nezamítnou (bývají to jména lidí). */
    authors: string[] = [],
  ) => {
    const best = new Map<number, number>();
    const described = site.owners.length + site.products.length > 0;
    for (const { key, map, score } of keys) {
      if (!key) continue;
      for (const i of map.get(key) ?? []) {
        let bonus = 0;
        const w = identities[i];
        const all = [...w.owners, ...w.products];
        const sameOwner = overlaps([...site.owners, ...authors], all);
        const sameProduct = overlaps(site.products, all) || !!site.exact?.some((name) => w.products.includes(name));
        if (described && !sameOwner && w.known && !sameProduct) continue;
        // Jen konec id (Logitech.Sync = „sync“ od Sysinternals) u balíčku bez webu – nic to nedokazuje
        if (described && !sameOwner && !w.known && score <= 60) continue;
        if (sameOwner) bonus += 30;
        // Drobný bonus, když sedí i vydavatel (rozhodne mezi stejně pojmenovanými balíčky)
        if (publisherHint && winget[i].publisherNorm && publisherHint.includes(winget[i].publisherNorm!)) bonus += 5;
        // Kratší id = spíš hlavní balíček („Git.Git“ před „Git.Git.PreRelease“)
        const s = score + bonus - winget[i].id.length / 100;
        if ((best.get(i) ?? 0) < s) best.set(i, s);
      }
    }
    return best;
  };

  // Chocolatey → winget
  const chocoEdges: Edge[] = [];
  choco.forEach((c, from) => {
    const base = chocoBase(c.id);
    const found = candidates(
      [
        { key: base, map: byMoniker, score: 100 },
        { key: matchKey(c.title), map: byName, score: 85 },
        { key: matchKey(base), map: byId, score: 75 },
        { key: matchTrimmed(c.title), map: byTrimmed, score: 70 },
        { key: matchKey(base), map: byTail, score: 60 },
      ],
      normalize(c.authors),
      siteIdentity(c.projectUrl),
      authorOwners(c.authors),
    );
    for (const [to, score] of found) chocoEdges.push({ from, to, score });
  });
  const chocoToWinget = assign(chocoEdges);
  const outdated = replaceOutdated(winget, choco, chocoToWinget, chocoEdges, identities);

  // Scoop → winget
  const scoopEdges: Edge[] = [];
  scoop.forEach((s, from) => {
    const name = s.name.toLowerCase();
    const found = candidates(
      [
        { key: name, map: byMoniker, score: 100 },
        { key: matchKey(name), map: byName, score: 85 },
        { key: matchKey(name), map: byId, score: 75 },
        { key: matchTrimmed(name), map: byTrimmed, score: 70 },
        { key: matchKey(name), map: byTail, score: 60 },
      ],
      "",
      siteIdentity(s.homepage),
    );
    for (const [to, score] of found) scoopEdges.push({ from, to, score });
  });
  const scoopToWinget = assign(scoopEdges);
  const abandoned = new Set(
    [...outdated].flatMap(([old, fresh]) => {
      const to = chocoToWinget.get(fresh)!;
      return isAbandonedCopy(choco[old], choco[fresh], winget[to], identities[to]) ? [old] : [];
    }),
  );
  /** Staré balíčky Scoopu, jejichž protějšek z Chocolatey je opuštěná kopie – bez karty stejně jako on. */
  const abandonedScoop = new Set<number>();
  // Udržovaný balíček Chocolatey si na kartu přivede i svůj protějšek ze Scoopu („mpc-hc-fork“)
  for (const [old, fresh] of outdated) {
    const to = chocoToWinget.get(fresh)!;
    const own = scoop.findIndex((s, i) => !scoopToWinget.has(i) && sameScoopApp(s, choco[fresh]) && compareRelease(s.version, winget[to].version) === 0);
    if (own < 0) continue;
    const current = [...scoopToWinget].find(([, w]) => w === to)?.[0];
    if (current !== undefined) {
      if (compareRelease(scoop[current].version, winget[to].version) >= 0) continue;
      scoopToWinget.delete(current);
      if (abandoned.has(old) && sameScoopApp(scoop[current], choco[old])) abandonedScoop.add(current);
    }
    scoopToWinget.set(own, to);
  }

  // Záznamy s wingetem (i s jeho variantami – jazyky, typy instalátoru)
  const records: AppRecord[] = winget.map((w) => {
    const merged = variants.get(w.id.toLowerCase());
    return merged ? { winget: w, wingetVariants: merged } : { winget: w };
  });
  for (const [c, w] of chocoToWinget) records[w].choco = choco[c];
  for (const [s, w] of scoopToWinget) records[w].scoop = scoop[s];

  // Chocolatey bez wingetu → samostatné záznamy; k nim ještě zkusit Scoop
  const chocoOnly = choco.filter((_, i) => !chocoToWinget.has(i) && !abandoned.has(i));
  // Vytlačený balíček („Spark“ od Ignite Realtime) nesmí podle jména získat cizí Scoop (Apache Spark)
  const displaced = new Set([...outdated.keys()].map((i) => choco[i]));
  const chocoOnlyStart = records.length;
  for (const c of chocoOnly) records.push({ choco: c });

  const byChocoId = indexBy(chocoOnly, (c) => [chocoBase(c.id)]);
  const byChocoTitle = indexBy(chocoOnly, (c) => [nameKey(c.title), nameKey(chocoBase(c.id)), trimmedNameKey(c.title)]);
  // Stejný web aplikace (u GitHubu včetně repozitáře) – „sharkdp/bat“ = „bat“
  const byChocoSite = indexBy(chocoOnly, (c) => [siteKey(c.projectUrl)]);
  const scoopChocoEdges: Edge[] = [];
  scoop.forEach((s, from) => {
    if (scoopToWinget.has(from) || abandonedScoop.has(from)) return;
    const foreign = (to: number) => displaced.has(chocoOnly[to]) && unrelatedSites(s, chocoOnly[to]);
    for (const to of byChocoId.get(s.name.toLowerCase()) ?? []) if (!foreign(to)) scoopChocoEdges.push({ from, to, score: 90 });
    for (const to of byChocoTitle.get(nameKey(s.name)) ?? []) if (!foreign(to)) scoopChocoEdges.push({ from, to, score: 80 });
    const site = siteKey(s.homepage);
    // Jen weby konkrétní aplikace (repozitář), ne společné domény vydavatelů
    if (site && site.split("/").length === 3) for (const to of byChocoSite.get(site) ?? []) scoopChocoEdges.push({ from, to, score: 70 });
  });
  const scoopToChoco = assign(scoopChocoEdges);
  for (const [s, c] of scoopToChoco) records[chocoOnlyStart + c].scoop = scoop[s];

  // Scoop bez protějšku
  scoop.forEach((s, i) => {
    if (!scoopToWinget.has(i) && !scoopToChoco.has(i) && !abandonedScoop.has(i)) records.push({ scoop: s });
  });

  return records;
}
