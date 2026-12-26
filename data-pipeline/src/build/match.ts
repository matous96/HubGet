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
 * Jméno ale vlastníka nedokazuje: stejně se jmenují různé programy a napodobenina
 * si ho opíše. Spojení proto potřebuje stejného vlastníka – účet, projekt, doménu
 * nebo vydavatele (sameOwner). Bez něj projde jen se stejným vydáním (sameRelease)
 * a karta si ho označí jako nedoložené; u oficiálních vydavatelů, nových balíčků
 * wingetu a málo stahovaných balíčků Chocolatey neprojde nikdy. Nový balíček
 * wingetu a balíček Scoopu musí vlastníka doložit tím, odkud se stahují – web si
 * opíše kdokoli. Co nerozliší ani to, je v curated.json (notSameAs). Radši dvě karty než cizí program na jedné.
 * Chocolatey a Scoop bez wingetu se párují podle id, názvu a webu aplikace,
 * vlastník nebo vydání musí sedět i tam.
 * Přiřazuje se hladově od nejsilnějších shod; každý balíček wingetu může mít
 * nejvýš jeden protějšek z každého správce. Co se nespáruje, je samostatná karta.
 * Opuštěný balíček Chocolatey („obs“ z roku 2020) nakonec nahradí udržovaný téže
 * aplikace („obs-studio“) – viz replaceOutdated.
 */
import { NOT_OWNERS } from "../../../src/lib/github.ts";
import { wingetVariant } from "../../../src/lib/wingetVariant.ts";
import type { ChocoPackage } from "../sources/chocolatey.ts";
import type { ScoopPackage } from "../sources/scoop.ts";
import type { WingetIndexEntry, WingetOrigin } from "../sources/winget.ts";
import { isOfficialPublisher, isOfficialSite, isOwnersFile, isUserContent } from "../lib/official.ts";
import { cleanName, nameKey, normalize, publisherFromId, siteKey, slugId, trimmedNameKey } from "../lib/text.ts";

export interface AppRecord {
  winget?: WingetIndexEntry;
  /** Varianty balíčku wingetu (jazyk, typ instalátoru) sloučené do této karty. */
  wingetVariants?: WingetIndexEntry[];
  choco?: ChocoPackage;
  scoop?: ScoopPackage;
  /** Zdroje, u kterých stejného vlastníka nic spolehlivě nedokládá (PackageSource.unconfirmed). */
  unconfirmed?: ("chocolatey" | "scoop")[];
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
 * Id „Google.Chrome.cs“ si ale zaregistruje kdokoli: varianta se musí stahovat
 * odtud co základní balíček, nebo mít stejného vydavatele a nebýt nová. Jinak má
 * vlastní kartu – i když se její manifest nepodařilo načíst. Bez manifestů úplně
 * (výpadek CDN) rozhodne jen id, ať se kvůli němu nerozpadnou všechny.
 */
export function dedupeWinget(
  entries: WingetIndexEntry[],
  { origins, newcomers }: PairingHints = {},
): { entries: WingetIndexEntry[]; variants: Map<string, WingetIndexEntry[]>; doubtful: string[] } {
  const byId = new Map(entries.map((e) => [e.id.toLowerCase(), e]));
  const ownerOfEntry = (e: WingetIndexEntry) => {
    const origin = origins?.get(e.id.toLowerCase());
    return ownerOf(origin?.sites ?? [], [e.publisherNorm, origin?.publisher].join(","), origin?.downloads);
  };
  const isNew = (e: WingetIndexEntry) => !!newcomers?.has(e.id.toLowerCase());
  const belongs = (e: WingetIndexEntry, base: WingetIndexEntry) => {
    if (!origins?.size) return !isNew(e);
    if (isNew(base) && !isNew(e)) return false; // zavedenou variantu si nesmí přivlastnit nový „základní“ balíček
    const [own, main] = [ownerOfEntry(e), ownerOfEntry(base)];
    return allFrom(own, main.places) || (!isNew(e) && shares(own.people, main.people));
  };
  const variants = new Map<string, WingetIndexEntry[]>();
  /** Zavedené varianty, u kterých sedí jen vydavatel (toho si opíše kdokoli) – do výpisu ke kontrole. */
  const doubtful: string[] = [];
  const kept = entries.filter((e) => {
    const key = wingetVariant(e.id)?.base.toLowerCase() ?? "";
    const base = byId.get(key);
    if (!base || !belongs(e, base)) return true;
    variants.set(key, [...(variants.get(key) ?? []), e]);
    if (origins?.size && !allFrom(ownerOfEntry(e), ownerOfEntry(base).places)) doubtful.push(e.id);
    return false;
  });
  return { entries: kept, variants, doubtful };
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

/**
 * Web i autory balíčku Chocolatey píše ten, kdo ho nahrál. Napodobenina je opíše, stažení ne:
 * bez doloženého vlastníka se proto spojí jen balíček s aspoň tolika staženími a méně stahovaný
 * se i s ním označí jako nepotvrzený (PackageSource.unconfirmed).
 */
const MIN_DOWNLOADS = 1000;

/** Má balíček aspoň `1/ratio` stažení zavedeného? */
const rivals = (c: ChocoPackage, established: ChocoPackage, ratio: number) => c.downloadCount * ratio >= established.downloadCount;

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

const flat = (text: string) => normalize(text).replace(/[^\p{L}\p{N}]/gu, "");
/** Hostingy kódu: vlastníka určuje účet (github.com/sharkdp). */
const CODE_HOSTS = new Set(["github.com", "gitlab.com", "codeberg.org", "bitbucket.org", "gitee.com", "gitea.com", "atomgit.com"]);
/** Cesty hostingů, které nejsou účtem (gitlab.com/-/project/1/uploads, github.com/user-attachments/files). */
const NOT_ACCOUNTS = /^(-|api|assets|attachments|uploads|user-attachments)$/;
/** Adresy, kde je účet až dál v cestě nebo na jiném serveru hostingu; projekt GitLabu může být i jen číslo. */
const ACCOUNT_PATHS: [RegExp, string][] = [
  [/^(?:(?:raw|gist)\.githubusercontent|(?:raw|gist|codeload)\.github)\.com\/([^/]+)/, "github.com"],
  [/^cloud\.github\.com\/downloads\/([^/]+)/, "github.com"],
  [/^(?:media\.githubusercontent\.com\/media|api\.github\.com\/(?:repos|users|orgs))\/([^/]+)/, "github.com"],
  [/^gitlab\.com\/(?:api\/v4\/projects|-\/project)\/(\d+)(?:\/|$)/, "gitlab.com/-"],
  [/^gitlab\.com\/api\/v4\/projects\/((?:(?!%2f)[^/])+)%2f/, "gitlab.com"],
  [/^codeberg\.org\/api\/(?:packages|v1\/repos)\/([^/]+)/, "codeberg.org"],
  [/^huggingface\.co\/(?:(?:spaces|datasets)\/)?([^/]+)/, "huggingface.co"],
];
/** Stránky a soubory účtu na jiné adrese téhož hostingu (sabrogden.github.io = github.com/sabrogden). */
const ACCOUNT_PAGES: Record<string, string> = { "github.io": "github.com", "gitlab.io": "gitlab.com", "codeberg.page": "codeberg.org" };
/** Hostingy webů a souborů, kde každému patří jen jeho subdoména (gnuwin32.codeplex.com, d2j9xt6n9dg5d3.cloudfront.net). */
const SUBDOMAIN_HOSTS =
  /\.(readthedocs\.io|netlify\.app|vercel\.app|pages\.dev|web\.app|firebaseapp\.com|fly\.dev|onrender\.com|herokuapp\.com|appspot\.com|azurewebsites\.net|codeplex\.com|itch\.io|free\.fr|xs4all\.nl|blogspot\.com|wordpress\.com|weebly\.com|wixsite\.com|synthasite\.com|altervista\.org|tuxfamily\.org|cloudfront\.net|windows\.net|azureedge\.net|azurefd\.net|b-cdn\.net|r2\.dev|workers\.dev|amazonaws\.com|digitaloceanspaces\.com|aliyuncs\.com|myqcloud\.com|sharepoint\.com|cloudapp\.azure\.com|msecnd\.net|js\.org|jfrog\.io|qq\.com|gumroad\.com)$/;
/** Weby, kde vlastníka určuje začátek cesty: kolik jejích částí (sites.google.com/site/qaacpage). */
const PATH_HOSTS: [RegExp, number][] = [
  [/^sites\.google\.com$/, 2],
  [/^code\.google\.com$/, 3],
  [/^store\.steampowered\.com$/, 2],
  [/^(launchpad\.net|storage\.googleapis\.com|download\.todesktop\.com|qsl\.net|datocms-assets\.com)$/, 1],
];
/** Weby, které o vlastníkovi nic neřeknou (sociální sítě, obchody, registry balíčků, katalogy a archivy software). */
const NO_OWNER_HOSTS =
  /(^|\.)(discord\.gg|discord\.com|t\.me|twitter\.com|x\.com|youtube\.com|youtu\.be|reddit\.com|facebook\.com|linkedin\.com|patreon\.com|ko-fi\.com|buymeacoffee\.com|play\.google\.com|chrome\.google\.com|chromewebstore\.google\.com|drive\.google\.com|docs\.google\.com|groups\.google\.com|addons\.mozilla\.org|marketplace\.visualstudio\.com|plugins\.jetbrains\.com|gallery\.technet\.microsoft\.com|apps\.apple\.com|apps\.microsoft\.com|npmjs\.com|pypi\.org|crates\.io|lib\.rs|docs\.rs|nuget\.org|maven\.org|powershellgallery\.com|vsixgallery\.com|chocolatey\.org|wikipedia\.org|softpedia\.com|filehippo\.com|fosshub\.com|majorgeeks\.com|informer\.com|uptodown\.com|videohelp\.com|gamebanana\.com|archive\.org|osuosl\.org|cachefly\.net|jsdelivr\.net|backblazeb2\.com|wasabisys\.com|dropbox\.com|dropboxusercontent\.com|googleapis\.com|bit\.ly|goo\.gl)$/;
/** Dokumentace balíčků Go: adresa obsahuje repozitář (godoc.org/github.com/gokcehan/lf). */
const GO_DOCS = new Set(["godoc.org", "pkg.go.dev"]);

/** Místo na internetu, které patří jednomu vlastníkovi. */
interface Place {
  /** Účet („github.com/sharkdp“), projekt („sourceforge.net/gretl“), doména („obsproject.com“). */
  key: string;
  /** Jméno vlastníka v adrese („sharkdp“, „obsproject“). */
  name?: string;
  /** Jméno je jen z domény – tutéž předponu s jinou koncovkou mívá někdo jiný (getoutline.com × .org). */
  domain?: boolean;
}

/** Adresa archivovaná na web.archive.org → původní. Jen jednou: vnořená už vlastníka nemá. */
const unarchived = (url: string) => {
  const original = url.trim().replace(/^https?:\/\/web\.archive\.org\/web\/[^/]*\//i, "");
  return original === url.trim() || /^https?:/i.test(original) ? original : `https://${original}`;
};

/** Komu patří adresa; null, když to z ní nejde poznat. Archivovaná (web.archive.org) podle původní. */
export function placeOf(url: string | null | undefined): Place | null {
  if (!url) return null;
  try {
    const u = new URL(unarchived(url));
    // „github.com.“ je tentýž server jako „github.com“, sf.net zkratka SourceForge
    const host = u.hostname.toLowerCase().replace(/\.+$/, "").replace(/^www\./, "").replace(/(^|\.)sf\.net$/, "$1sourceforge.net");
    if (/^[\d.]+$|^\[/.test(host)) return null; // IP adresa
    const path = u.pathname.toLowerCase().split("/").filter(Boolean);
    if (GO_DOCS.has(host) && CODE_HOSTS.has(path[0] ?? "")) return placeOf(`https://${path.join("/")}`);
    if (host === "aka.ms") return { key: "microsoft.com", name: "microsoft", domain: true };
    const account = (site: string, owner: string | undefined) => (owner && !NOT_OWNERS.test(owner) && !NOT_ACCOUNTS.test(owner) ? { key: `${site}/${owner}`, name: owner } : null);
    for (const [pattern, site] of ACCOUNT_PATHS) {
      const owner = [host, ...path].join("/").match(pattern)?.[1];
      if (owner) return account(site, owner);
    }
    if (CODE_HOSTS.has(host)) return account(host, path[0]);
    // Úložiště společná všem účtům (objects.githubusercontent.com) a adresy bez účtu
    if (/\.githubusercontent\.com$|^(api|codeload|gist)\.github\.com$|^huggingface\.co$/.test(host)) return null;
    // Dřívější adresa stránek účtu: git-lfs.github.com = github.com/git-lfs
    if (host.endsWith(".github.com")) return account("github.com", host.split(".").at(-3));
    const labels = host.split(".");
    const pages = ACCOUNT_PAGES[labels.slice(-2).join(".")];
    if (pages) return account(pages, labels.at(-3));
    // SourceForge: projekt z cesty (i na zrcadlech, master.dl.sourceforge.net/project/keepass) nebo ze subdomény
    if (/(^|\.)sourceforge\.(net|io)$/.test(host)) {
      const sub = labels.length === 3 && !/^(downloads?|dl|prdownloads|master)$/.test(labels[0]) ? labels[0] : undefined;
      const project = sub ?? (/^(projects?|p|sourceforge)$/.test(path[0] ?? "") ? path[1] : path[0] === "u" ? undefined : path[0]);
      return project ? { key: `sourceforge.net/${project}`, name: project } : null;
    }
    // Úložiště S3 má dvě podoby adresy: s3.amazonaws.com/<úložiště> a <úložiště>.s3.amazonaws.com
    const bucket = host.match(/^(?:(.+)\.)?s3[.-](?:[a-z0-9-]+\.)*amazonaws\.com$/);
    if (bucket) return bucket[1] || path[0] ? { key: `s3.amazonaws.com/${bucket[1] ?? path[0]}` } : null;
    const depth = PATH_HOSTS.find(([pattern]) => pattern.test(host))?.[1];
    if (depth) return path.length ? { key: [host, ...path.slice(0, depth)].join("/") } : null;
    if (SUBDOMAIN_HOSTS.test(host)) return { key: host, name: labels[0], domain: true };
    // Web bez vlastníka se počítá jen jako tatáž stránka (gamebanana.com/tools/6321)
    if (NO_OWNER_HOSTS.test(host) || isUserContent(u.href)) return path.length ? { key: `${host}/${path.join("/")}${u.search}` } : null;
    // example.co.uk, wilfred.me.uk – název domény je třetí od konce
    const take = labels.length >= 3 && /^(co|com|org|net|ac|gov|edu|me|ne|or|gr|go|ltd|plc|nom)$/.test(labels.at(-2)!) ? 3 : 2;
    return labels.length < take ? null : { key: labels.slice(-take).join("."), name: labels.at(-take)!, domain: true };
  } catch {
    return null;
  }
}

const LEGAL_FORMS =
  /\b(inc|corp|corporation|ltd|llc|gmbh|co|limited|company|ehf|oy|ab|ag|as|sa|sas|srl|spa|bv|pty|plc|software|technologies|the|team|project|contributors|developers|authors)\b\.?/g;
/** Autoři a vydavatelé, kteří nikoho neurčují. */
const NOBODY = new Set(["unknown", "various", "none", "admin", "community", "opensource", "freeware", "contributors", "authors", "developers", "team", "software", "github"]);

/** Jméno tak, jak ho mívá účet: „OBS Project“ → obsproject i obs-project. V účtu samotném se pomlčka nevynechává – „shark-dp“ není sharkdp. */
const nameForms = (name: string) => [flat(name), normalize(name).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "")];

/** Jména z autorů nebo vydavatele – celá i bez právní formy („Epic Games, Inc.“ → epicgames). */
const ownerNames = (text: string | null | undefined) =>
  (text ?? "")
    .toLowerCase()
    .split(/,|&|;|\/|\band\b/)
    .flatMap((name) => [...nameForms(name), ...nameForms(name.replace(LEGAL_FORMS, " "))])
    .filter((name) => name.length >= 2 && !NOBODY.has(name));

/** Komu balíček patří – podle toho se pozná stejný vlastník, nikdy podle názvu aplikace. */
interface Owner {
  urls: string[];
  places: Set<string>;
  /** Odkud se stahuje: místo, nebo jen adresa souboru, který vlastníka nedokládá (downloadPlace). */
  downloads: string[];
  /** Jména: vydavatel a autoři, účty a projekty, domény. */
  people: Set<string>;
  accounts: Set<string>;
  domains: Set<string>;
}

/** Web místo jména („eMule-Project.net“, „https://github.com/swift/swift/graphs/contributors“). */
const SITE_NAME = /^(https?:\/\/)?([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i;

/** Místo, odkud se soubor stahuje. Co tam mohl nahrát kdokoli (příloha hlášení na GitHubu), platí jen samo za sebe. */
const downloadPlace = (url: string) => (isOwnersFile(unarchived(url)) && placeOf(url)?.key) || url;

/** `people` = vydavatel nebo autoři, jak je uvádí balíček. */
function ownerOf(sites: (string | null | undefined)[], people = "", installers: string[] = []): Owner {
  const named = people.split(/[,;\s]+/).filter((name) => SITE_NAME.test(name)).map((name) => (/^http/i.test(name) ? name : `https://${name}`));
  const urls = [...sites, ...installers.filter((url) => isOwnersFile(unarchived(url)))].filter((url) => !!url) as string[];
  const places = [...urls, ...named].map(placeOf).filter((p) => !!p);
  const downloads = installers.map(downloadPlace);
  return {
    urls,
    places: new Set([...places.map((p) => p.key), ...downloads]),
    downloads,
    people: new Set(ownerNames(people)),
    accounts: new Set(places.flatMap((p) => (p.name && !p.domain ? [p.name] : []))),
    domains: new Set(places.flatMap((p) => (p.name && p.domain ? nameForms(p.name) : []))),
  };
}

const chocoOwner = (c: ChocoPackage) => ownerOf([c.projectUrl, c.sourceUrl, c.bugTrackerUrl], c.authors);
/** Pomocné skripty ze samotného repozitáře Scoopu o původu programu nic neříkají (cizí příloha u něj ano). */
const scoopOwner = (s: ScoopPackage) => ownerOf([s.homepage], "", s.downloads?.filter((url) => !(isOwnersFile(url) && placeOf(url)?.key === "github.com/scoopinstaller")));

const shares = (a: Iterable<string>, b: Set<string>) => [...a].some((value) => b.has(value));
/** Stahuje se úplně všechno od vlastníka? Jediný cizí instalátor mezi pravými stačí, aby si ho někdo nainstaloval. */
const allFrom = (owner: Owner, places: Set<string>) => owner.downloads.length > 0 && owner.downloads.every((place) => places.has(place));

/**
 * Patří oba balíčky stejnému vlastníkovi: společný účet, projekt nebo doména, jinak stejné jméno
 * (vydavatel = autor, účet nebo doména). Jméno shodné s názvem aplikace (`product`) jen opakuje název.
 * Stejně pojmenované účty na dvou hostinzích a domény lišící se koncovkou mívají různé majitele –
 * ty vlastníka nedokazují.
 */
function sameOwner(a: Owner, b: Owner, product: string[]): boolean {
  if (shares(a.places, b.places)) return true;
  const names = (list: Set<string>) => [...list].filter((name) => !product.includes(flat(name)));
  const [people, accounts] = [names(b.people), names(b.accounts)];
  return (
    [a.people, a.accounts, a.domains].some((known) => shares(people, known)) ||
    [a.people, a.domains].some((known) => shares(accounts, known)) ||
    [a.people, a.accounts].some((known) => shares(names(b.domains), known))
  );
}

/** Verze, jakou má kdekdo (0.4, 1.0, 2.0), nebo datum: samotná shoda prvních dvou čísel nic neříká. */
const isCommonVersion = ([major, minor = 0]: number[]) => major === 0 || (major <= 2 && minor === 0) || major >= 2000;

/** Stejné vydání: hlavní a vedlejší číslo, u běžných verzí i třetí. Bez čísel („latest“) ne. */
export function sameRelease(a: string, b: string): boolean {
  const [x, y] = [versionParts(a), versionParts(b)];
  if (!x.length || !y.length || compareRelease(a, b) !== 0) return false;
  return !isCommonVersion(x) || (x[2] ?? 0) === (y[2] ?? 0);
}

/** Je balíček wingetu jen pro jinou řadu verzí („OpenJS.Electron.33“ × 45.8)? */
const isOtherSeries = (id: string, version: string) => {
  const series = id.match(/\.(\d+(?:\.\d+)*)$/)?.[1];
  return !!series && !`${version}.`.startsWith(`${series}.`);
};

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
 *  - od vlastníka balíčku wingetu a s ním už spojená (`edges`), nebo s názvem, který
 *    ten původní jen prodlužuje („clink-maintained“),
 *  - se zlomkem stažení té původní, pokud i ta patří témuž vlastníkovi (jinak je to napodobenina),
 *  - verzí blízko wingetu (catchesUp).
 * Opuštěný smí být i cizí („clink“ od původního autora) – karta pak zatím nemá žádný.
 * Vrátí nahrazené balíčky: index opuštěného → index udržovaného.
 */
function replaceOutdated(
  winget: WingetIndexEntry[],
  choco: ChocoPackage[],
  chocoToWinget: Map<number, number>,
  /** Stejně pojmenované balíčky jiného vlastníka – [balíček, winget]. */
  strangers: [number, number][],
  edges: Edge[],
  /** Patří balíček Chocolatey vlastníkovi balíčku wingetu a smí na jeho kartu? */
  belongs: (from: number, to: number) => boolean,
): Map<number, number> {
  const linked = new Set(edges.map((e) => `${e.from}>${e.to}`));
  const long = (keys: string[]) => [...new Set(keys)].filter((key) => key.length >= 3);
  const keys = choco.map((c) => long([matchKey(chocoBase(c.id)), matchKey(c.title)]));
  const free = choco.map((_, i) => i).filter((i) => !chocoToWinget.has(i));
  const replaced = new Map<number, number>();
  const taken = new Set(chocoToWinget.values());
  for (const [from, to] of [...chocoToWinget, ...strangers.filter(([from, to]) => !chocoToWinget.has(from) && !taken.has(to))]) {
    if (taken.has(to) && chocoToWinget.get(from) !== to) continue; // náhradu už přivedl jiný cizí balíček
    const [old, w] = [choco[from], winget[to]];
    if (!versionParts(w.version).length || compareRelease(old.version, w.version) >= 0) continue;
    const names = long([...keys[from], matchKey(cleanName(w.name))]);
    let best: number | undefined;
    const isLinked = (i: number) => linked.has(`${i}>${to}`);
    const own = belongs(from, to);
    for (const i of free) {
      const c = choco[i];
      if (chocoToWinget.has(i) || !isOutdated(old, c)) continue;
      if (!catchesUp(old.version, c.version, w.version)) continue;
      if (!isLinked(i)) {
        const extends_ = keys[i].some((key) => names.some((name) => key.startsWith(name))) && !keys[i].some((key) => OTHER_EDITION.test(key));
        if (!extends_) continue;
      }
      if (!belongs(i, to) || (own && !rivals(c, old, 20))) continue;
      // Víc udržovaných (LibreOffice Fresh a Still) → se shodou názvu, pak novější verze, pak stahovanější
      const closer = best === undefined ? 1 : Number(isLinked(i)) - Number(isLinked(best)) || compareRelease(c.version, choco[best].version);
      if (best === undefined || closer > 0 || (closer === 0 && c.downloadCount > choco[best].downloadCount)) best = i;
    }
    if (best === undefined) continue;
    chocoToWinget.delete(from);
    chocoToWinget.set(best, to);
    taken.add(to);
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
function isAbandonedCopy(old: ChocoPackage, fresh: ChocoPackage, w: WingetIndexEntry, sameOwner: boolean): boolean {
  if (DEPRECATED.test(old.title)) return true;
  // Jiná edice (Glary Utilities Pro × Free) není kopie, i když se jinak jmenuje stejně
  if (OTHER_EDITION.test(matchKey(chocoBase(old.id))) && !OTHER_EDITION.test(matchKey(cleanName(w.name)))) return false;
  if (!sameOwner) return false;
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

/** Co o balíčcích vědí jiné zdroje než jejich seznamy. */
export interface PairingHints {
  /** Vydavatel, weby a instalátory balíčků wingetu z manifestu podle id malými písmeny. */
  origins?: Map<string, WingetOrigin>;
  /** Balíčky, které na kartu nesmí (curated.json → notSameAs): id karty → „chocolatey:flux“. */
  blocked?: Map<string, Set<string>>;
  /** Nedávno přidané balíčky wingetu (id malými písmeny) – vlastníka musí doložit i odkud se stahují. */
  newcomers?: Set<string>;
}

export function pairSources(
  winget: WingetIndexEntry[],
  chocoAll: ChocoPackage[],
  scoopAll: ScoopPackage[],
  variants: Map<string, WingetIndexEntry[]> = new Map(),
  { origins, blocked, newcomers }: PairingHints = {},
): AppRecord[] {
  const choco = dedupeChoco(chocoAll);
  const scoop = dedupeScoop(scoopAll);

  // Indexy wingetu podle jednotlivých signálů
  const byMoniker = indexBy(winget, (w) => [w.moniker?.toLowerCase()]);
  const byName = indexBy(winget, (w) => [matchKey(cleanName(w.name))]);
  // Id i s „+“ vynechaným – Chocolatey ho v id nemívá („paragon-hfs“ = „Paragon.HFS+“)
  const byId = indexBy(winget, (w) => [matchKey(w.id), nameKey(w.id)]);
  const byTrimmed = indexBy(winget, (w) => [matchTrimmed(w.name)]);
  // Hlavní verze na konci názvu: „Scratch 3“ = „scratch“ 3.32, ale ne „Python 2“ = „python“ 3.15
  const withMajor = (name: string | null, major: number | string | undefined) => (name && major !== undefined ? `${name}@${Number(major)}` : null);
  const byMajor = indexBy(winget, (w) => [withMajor(matchTrimmed(w.name.replace(/ \d+$/, "")), w.name.match(/ (\d+)$/)?.[1])]);
  const byTail = indexBy(winget, (w) => [matchKey(idTail(w.id)), nameKey(idTail(w.id))]);
  const wingetSide = winget.map((w) => {
    const origin = origins?.get(w.id.toLowerCase());
    const publisher = origin?.publisher ?? publisherFromId(w.id);
    // Bez úprav: „Go-ogle“ ani „Micrósoft“ není předpona pravého vydavatele
    const prefix = publisherFromId(w.id).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
    const owner = ownerOf(origin?.sites ?? [], [prefix, w.publisherNorm, publisher].join(","), origin?.downloads);
    return {
      owner,
      /** Stahuje se z webu, který uvádí jako svůj? Napodobenina s opsaným webem („Ev.WinRAR“) ne, dokud nepřidá i vlastní. */
      ownSite: shares(owner.downloads, ownerOf(origin?.sites ?? []).places),
      prefix,
      publisher,
      official: isOfficialPublisher(publisher),
      isNew: !!newcomers?.has(w.id.toLowerCase()),
      blocked: blocked?.get(slugId(w.id)),
      names: [matchKey(cleanName(w.name)), matchKey(w.name.replace(/\([^)]*\)/g, " ")), matchKey(idTail(w.id))],
    };
  });

  /** Doklad, který napodobenina („Ev.7zip“) jen neopíše jako web nebo vydavatele: odkud se stahuje a předpona id. */
  const strong = (to: number, other: Owner) => {
    const { owner, prefix } = wingetSide[to];
    return shares(owner.downloads, other.places) || [other.people, other.accounts, other.domains].some((names) => names.has(prefix));
  };

  /**
   * Doložený vlastník. Nový balíček musí celý stahovat od něj – předponu id („philharvey.exiftool“) si vybere každý sám.
   * U oficiálních vydavatelů nestačí jméno: „Microsoft“ si do autorů napíše kdokoli.
   */
  const proven = (to: number, other: Owner, names: string[]) => {
    const w = wingetSide[to];
    if (w.isNew && !allFrom(w.owner, other.places)) return false;
    if (w.official) return shares(w.owner.places, other.places) || other.urls.some((url) => isOfficialSite(w.publisher, url));
    return sameOwner(w.owner, other, [...w.names, ...names]);
  };
  /** Stahuje i Scoop od vlastníka balíčku wingetu? Domovskou stránku si do manifestu opíše kdokoli. */
  const provenScoop = (from: number, to: number) => {
    const [w, other] = [wingetSide[to], scoopOwners[from]];
    const official = () => other.downloads.length > 0 && scoop[from].downloads!.every((url) => isOwnersFile(url) && isOfficialSite(w.publisher, url));
    return proven(to, other, scoopNames(from)) && (allFrom(other, w.owner.places) || official());
  };

  /**
   * Kandidáti z wingetu pro daný klíč a jejich skóre. Shodný název ani moniker
   * neznamenají stejnou aplikaci („mc“ = MinIO Client i Midnight Commander,
   * „Pastel“ od Japplis i od sharkdp): bez doloženého vlastníka musí sedět vydání
   * a u oficiálního vydavatele se spojení zamítne vždy.
   */
  const candidates = (keys: { key: string | null; map: Map<string, number[]>; score: number }[], ref: string, version: string, other: Owner, names: string[]) => {
    const found = new Map<number, { score: number; proven: boolean }>();
    const rejected = new Set<number>();
    for (const { key, map, score } of keys) {
      if (!key) continue;
      for (const i of map.get(key) ?? []) {
        const known = found.get(i);
        if (known) {
          // Další shoda rozhodne mezi balíčky s týmž (i omylem uvedeným) monikerem
          known.score = Math.max(known.score, score) + 1;
          continue;
        }
        const w = wingetSide[i];
        if (w.blocked?.has(ref)) continue;
        const owner = proven(i, other, names);
        if (!owner && (w.official || w.isNew || !sameRelease(winget[i].version, version))) {
          rejected.add(i);
          continue;
        }
        // Stejné vydání rozhodne mezi balíčky s týmž monikerem („keeper“ = Commander 16 i Desktop 18), pokud nejde
        // o jinou edici. Jinak kratší id = spíš hlavní balíček („Git.Git“ před „Git.Git.PreRelease“)
        const otherEdition = OTHER_EDITION.test(w.names[0]) && !names.some((name) => OTHER_EDITION.test(name));
        const release = !otherEdition && sameRelease(winget[i].version, version) ? 4 : 0;
        found.set(i, { score: score + release - winget[i].id.length / 100, proven: owner });
      }
    }
    // Přednost má balíček, který v katalogu není nový a vlastníka dokládá i odkud se stahuje – jinak by rozhodlo kratší id
    const owners = [...found].filter(([, f]) => f.proven);
    const known = owners.filter(([i]) => !wingetSide[i].isNew);
    const best = [known.filter(([i]) => strong(i, other)), known.filter(([i]) => wingetSide[i].ownSite), known, owners].find((list) => list.length) ?? [];
    const trusted = new Set(best.map(([i]) => wingetSide[i].prefix));
    // Mezi balíčky téhož vydavatele (IDrive × IDrive Thin Client) rozhoduje název; doložený vlastník převáží jakoukoli
    // shodu názvu. Vedle zavedeného balíčku nový nesoutěží ani se stejnou předponou („Google.ChromeApp“) – leda že
    // zavedený je pro jinou řadu: „python3“ 3.15 patří k novému Pythonu 3.15, ne k 3.14
    const skipped = known.length && owners.length > known.length;
    const settled = known.some(([i]) => !isOtherSeries(winget[i].id, version));
    const edges = [...found]
      .filter(([i]) => !trusted.size || (trusted.has(wingetSide[i].prefix) && !(settled && wingetSide[i].isNew)))
      .filter(([i]) => !skipped || !isOtherSeries(winget[i].id, version))
      .map(([to, f]) => ({ to, score: f.score + (trusted.size ? 100 : 0), proven: f.proven }));
    return { edges, rejected };
  };

  // Scoop → winget
  const scoopOwners = scoop.map(scoopOwner);
  const scoopEdges: Edge[] = [];
  scoop.forEach((s, from) => {
    const name = s.name.toLowerCase();
    const found = candidates(
      [
        { key: name, map: byMoniker, score: 100 },
        { key: matchKey(name), map: byName, score: 85 },
        { key: matchKey(name), map: byId, score: 75 },
        { key: matchTrimmed(name), map: byTrimmed, score: 70 },
        { key: withMajor(matchTrimmed(name), versionParts(s.version)[0]), map: byMajor, score: 70 },
        { key: matchKey(name), map: byTail, score: 60 },
      ],
      `scoop:${s.bucket}/${name}`,
      s.version,
      scoopOwners[from],
      [matchKey(name)],
    );
    for (const { to, score } of found.edges) scoopEdges.push({ from, to, score });
  });
  const scoopToWinget = assign(scoopEdges);
  const scoopNames = (from: number) => [matchKey(scoop[from].name)];
  // Scoop stahuje z téhož místa jako winget → jeho web patří téže aplikaci, i když ho manifest wingetu
  // neuvádí (FFmpeg od Gyan.dev = ffmpeg.org). Doloží pak i balíček Chocolatey
  for (const [from, to] of scoopToWinget) {
    const home = placeOf(scoop[from].homepage);
    if (home && allFrom(scoopOwners[from], new Set(wingetSide[to].owner.downloads))) wingetSide[to].owner.places.add(home.key);
  }

  // Chocolatey → winget
  const chocoOwners = choco.map(chocoOwner);
  const chocoNames = (from: number) => [matchKey(choco[from].title), matchKey(chocoBase(choco[from].id))];
  const chocoEdges: (Edge & { proven: boolean })[] = [];
  /** Balíčky wingetu se stejně pojmenovaným cizím balíčkem Chocolatey – třeba předchůdcem („clink“ × „clink-maintained“). */
  const strangers: [number, number][] = [];
  choco.forEach((c, from) => {
    const base = chocoBase(c.id);
    const found = candidates(
      [
        { key: base, map: byMoniker, score: 100 },
        { key: matchKey(c.title), map: byName, score: 85 },
        { key: matchKey(base), map: byId, score: 75 },
        { key: matchTrimmed(c.title), map: byTrimmed, score: 70 },
        { key: withMajor(matchTrimmed(c.title), versionParts(c.version)[0]), map: byMajor, score: 70 },
        { key: matchKey(base), map: byTail, score: 60 },
      ],
      `chocolatey:${c.id.toLowerCase()}`,
      c.version,
      chocoOwners[from],
      chocoNames(from),
    );
    for (const edge of found.edges) if (edge.proven || c.downloadCount >= MIN_DOWNLOADS) chocoEdges.push({ from, ...edge });
    for (const to of found.rejected) strangers.push([from, to]);
  });
  const chocoProven = (from: number, to: number) => proven(to, chocoOwners[from], chocoNames(from));
  // Zavedený balíček nesmí předběhnout napodobenina se zlomkem stažení. Přísněji se počítá proti balíčku se stejným
  // hlavním číslem verze jako winget; jiné číslo mívá předchůdce („OctopusTools“ × „octopus-cli“). Balíček, který
  // patří spíš na jinou kartu („opencode“ × „opencode-desktop“), se nepočítá
  const home = new Map<number, Edge>();
  for (const edge of chocoEdges) if (edge.score > (home.get(edge.from)?.score ?? 0)) home.set(edge.from, edge);
  const major = (version: string) => versionParts(version)[0];
  const favourites = new Map<string, ChocoPackage>();
  const favouriteKey = (from: number, to: number) => `${to}>${major(choco[from].version) === major(winget[to].version)}`;
  for (const { from, to, proven } of chocoEdges) {
    const key = favouriteKey(from, to);
    if (proven && home.get(from)?.to === to && choco[from].downloadCount > (favourites.get(key)?.downloadCount ?? 0)) favourites.set(key, choco[from]);
  }
  const credible = chocoEdges.filter(({ from, to }) => {
    const c = choco[from];
    const [current, other] = [favourites.get(`${to}>true`), favourites.get(`${to}>false`)];
    return (!current || rivals(c, current, isOutdated(current, c) ? 20 : 10)) && (!other || rivals(c, other, 100));
  });
  const chocoToWinget = assign(credible);
  const belongs = (from: number, to: number) => !wingetSide[to].blocked?.has(`chocolatey:${choco[from].id.toLowerCase()}`) && chocoProven(from, to);
  const replaced = replaceOutdated(winget, choco, chocoToWinget, strangers, credible, belongs);
  // Nahrazený je i opuštěný balíček, který by názvem vyhrál, ale kvůli zlomku stažení ani nesoutěžil („obs“ × „obs-studio“)
  const onCard = new Map(chocoEdges.filter(({ from, to }) => chocoToWinget.get(from) === to).map((edge) => [edge.to, edge]));
  const outdated = [...replaced];
  for (const edge of chocoEdges) {
    const fresh = onCard.get(edge.to);
    if (!fresh || edge.score < fresh.score || chocoToWinget.has(edge.from) || !isOutdated(choco[edge.from], choco[fresh.from])) continue;
    outdated.push([edge.from, fresh.from]);
  }

  const abandoned = new Set(
    outdated.flatMap(([old, fresh]) => {
      const to = chocoToWinget.get(fresh)!;
      const owned = chocoProven(old, to) || sameOwner(chocoOwners[fresh], chocoOwners[old], [...chocoNames(fresh), ...chocoNames(old)]);
      return isAbandonedCopy(choco[old], choco[fresh], winget[to], owned) ? [old] : [];
    }),
  );
  /** Staré balíčky Scoopu, jejichž protějšek z Chocolatey je opuštěná kopie – bez karty stejně jako on. */
  const abandonedScoop = new Set<number>();
  // Udržovaný balíček Chocolatey si na kartu přivede i svůj protějšek ze Scoopu („mpc-hc-fork“)
  for (const [old, fresh] of outdated) {
    const to = chocoToWinget.get(fresh)!;
    const own = scoop.findIndex(
      (s, i) =>
        !scoopToWinget.has(i) &&
        sameScoopApp(s, choco[fresh]) &&
        compareRelease(s.version, winget[to].version) === 0 &&
        !wingetSide[to].blocked?.has(`scoop:${s.bucket}/${s.name.toLowerCase()}`) &&
        proven(to, scoopOwners[i], scoopNames(i)),
    );
    if (own < 0) continue;
    const current = [...scoopToWinget].find(([, w]) => w === to)?.[0];
    if (current !== undefined) {
      if (compareRelease(scoop[current].version, winget[to].version) >= 0) continue;
      scoopToWinget.delete(current);
    }
    scoopToWinget.set(own, to);
    if (!abandoned.has(old)) continue;
    scoop.forEach((s, i) => {
      if (!scoopToWinget.has(i) && sameScoopApp(s, choco[old]) && compareRelease(s.version, winget[to].version) < 0 && sameOwner(chocoOwners[old], scoopOwners[i], chocoNames(old))) abandonedScoop.add(i);
    });
  }

  // Záznamy s wingetem (i s jeho variantami – jazyky, typy instalátoru)
  const records: AppRecord[] = winget.map((w) => {
    const merged = variants.get(w.id.toLowerCase());
    return merged ? { winget: w, wingetVariants: merged } : { winget: w };
  });
  const attach = (r: AppRecord, source: "chocolatey" | "scoop", confirmed: boolean) => {
    if (!confirmed) r.unconfirmed = [...(r.unconfirmed ?? []), source];
  };
  for (const [c, w] of chocoToWinget) {
    records[w].choco = choco[c];
    attach(records[w], "chocolatey", chocoProven(c, w) && choco[c].downloadCount >= MIN_DOWNLOADS);
  }
  for (const [s, w] of scoopToWinget) {
    records[w].scoop = scoop[s];
    attach(records[w], "scoop", provenScoop(s, w));
  }

  // Chocolatey bez wingetu → samostatné záznamy; k nim ještě zkusit Scoop
  const chocoOnly = choco.map((_, i) => i).filter((i) => !chocoToWinget.has(i) && !abandoned.has(i));
  const chocoOnlyStart = records.length;
  for (const i of chocoOnly) records.push({ choco: choco[i] });

  const byChocoId = indexBy(chocoOnly, (i) => [chocoBase(choco[i].id)]);
  const byChocoTitle = indexBy(chocoOnly, (i) => [nameKey(choco[i].title), nameKey(chocoBase(choco[i].id)), trimmedNameKey(choco[i].title)]);
  // Stejný web aplikace (u GitHubu včetně repozitáře) – „sharkdp/bat“ = „bat“
  const byChocoSite = indexBy(chocoOnly, (i) => [siteKey(choco[i].projectUrl)]);
  const scoopChocoEdges: Edge[] = [];
  // Spark od Ignite Realtime nesmí podle jména získat Apache Spark: i tady vlastník, nebo vydání
  const provenChoco = (from: number, to: number) => sameOwner(chocoOwners[chocoOnly[to]], scoopOwners[from], [...chocoNames(chocoOnly[to]), ...scoopNames(from)]);
  scoop.forEach((s, from) => {
    if (scoopToWinget.has(from) || abandonedScoop.has(from)) return;
    const add = (to: number, score: number) => {
      const c = choco[chocoOnly[to]];
      if (blocked?.get(`choco-${slugId(c.id)}`)?.has(`scoop:${s.bucket}/${s.name.toLowerCase()}`)) return;
      const owner = provenChoco(from, to);
      if (owner || (c.downloadCount >= MIN_DOWNLOADS && sameRelease(c.version, s.version))) scoopChocoEdges.push({ from, to, score: score + (owner ? 50 : 0) });
    };
    for (const to of byChocoId.get(s.name.toLowerCase()) ?? []) add(to, 90);
    for (const to of byChocoTitle.get(nameKey(s.name)) ?? []) add(to, 80);
    const site = siteKey(s.homepage);
    // Jen weby konkrétní aplikace (repozitář), ne společné domény vydavatelů
    if (site && site.split("/").length === 3) for (const to of byChocoSite.get(site) ?? []) add(to, 70);
  });
  const scoopToChoco = assign(scoopChocoEdges);
  for (const [s, c] of scoopToChoco) {
    records[chocoOnlyStart + c].scoop = scoop[s];
    // Jako u wingetu (provenScoop): opsaná domovská stránka nestačí, od vlastníka se musí i stahovat
    attach(records[chocoOnlyStart + c], "scoop", provenChoco(s, c) && allFrom(scoopOwners[s], chocoOwners[chocoOnly[c]].places));
    attach(records[chocoOnlyStart + c], "chocolatey", choco[chocoOnly[c]].downloadCount >= MIN_DOWNLOADS);
  }

  // Scoop bez protějšku
  scoop.forEach((s, i) => {
    if (!scoopToWinget.has(i) && !scoopToChoco.has(i) && !abandonedScoop.has(i)) records.push({ scoop: s });
  });

  return records;
}
