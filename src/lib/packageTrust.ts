/**
 * Kontrola balíčků, které přišly zvenku – z odkazu, ze souboru sady nebo profilu, z účtu
 * (synchronizace, jiný počítač). Dvě věci:
 *
 *  - Tvar: id balíčku, verze a název jen s povolenými znaky. Z id a verze se skládají příkazy
 *    (i do skriptů .ps1 a install.cmd), název se vypisuje – nesmí v nich být nic navíc.
 *  - Totožnost: jméno, ikonu a fajfku ověřeného vydavatele z katalogu dostane jen balíček, který
 *    k té aplikaci v katalogu opravdu patří. Jinak by odkaz mohl ukázat Firefox a nainstalovat
 *    úplně jiný balíček. Nepatří-li, ukáže se pod svým skutečným id.
 */
import type { CatalogEntry, PackageSource, SourceId } from "@/types";

/** Id balíčku: písmena a číslice (i s diakritikou) a znaky, které správci v id používají; „@“ na začátku jen u npm (@skupina/název); ne přepínač. */
const PACKAGE_ID = /^(?=.{1,200}$)(?:@[\p{L}\p{N}][\p{L}\p{N}._-]*\/)?[\p{L}\p{N}][\p{L}\p{N}._\-/@+,&!]*$/u;
/** Modul PowerShellu: příkaz se ve skriptu předává dalšímu PowerShellu, který uvozovky ztratí – jen prostá id a verze. */
const MODULE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
/** vcpkg: nainstalovaný balíček má za dvojtečkou cílovou platformu („fmt:x64-windows“). */
const VCPKG = /^[a-z0-9][a-z0-9-]{0,99}(?::[a-z0-9][a-z0-9-]{0,49})?$/i;
export const isModuleSource = (source: unknown) => source === "pwsh" || source === "powershell";
/** Verze: i mezery a závorky („11.00.19041.1 (WinBuild.160101.0800)“); ne přepínač. */
const VERSION = /^[\p{L}\p{N}][\p{L}\p{N} ._\-+@#(),~:]{0,99}$/u;

export const validPackageId = (id: unknown): id is string => typeof id === "string" && PACKAGE_ID.test(id) && !id.includes("..");
export const validVersion = (version: unknown): version is string => typeof version === "string" && VERSION.test(version);

/** Platné id a verze balíčku z daného zdroje (moduly PowerShellu přísněji). */
export const validPackage = (source: unknown, id: unknown, version?: unknown): boolean =>
  isModuleSource(source)
    ? typeof id === "string" && MODULE.test(id) && (!version || (typeof version === "string" && MODULE.test(version)))
    : (source === "vcpkg" ? typeof id === "string" && VCPKG.test(id) : validPackageId(id)) && (!version || validVersion(version));

/** Název k zobrazení: bez řídicích znaků a znaků, které obracejí směr textu, rozumná délka. */
export function cleanName(name: unknown, fallback = ""): string {
  if (typeof name !== "string") return fallback;
  const clean = name
    .replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return clean || fallback;
}

interface PackageRef {
  appId: string;
  name: string;
  source: SourceId;
  packageId: string;
}

/** Patří balíček k aplikaci z katalogu? (její zdroj, nebo jazyková či jiná varianta) */
export function belongsToEntry(entry: CatalogEntry, source: SourceId, packageId: string): boolean {
  const id = packageId.toLowerCase();
  return entry.sources.some((s) => s.source === source && (s.packageId.toLowerCase() === id || !!s.variants?.some((v) => v.packageId.toLowerCase() === id)));
}

/**
 * Balíček pod svou skutečnou totožností: aplikace z katalogu, ke které patří, jinak „zdroj:id“
 * s id místo názvu. `bySource` = mapa „zdroj:id balíčku“ → aplikace (useSourceIndex).
 */
export function trustedRef<T extends PackageRef>(item: T, catalog: ReadonlyMap<string, CatalogEntry>, bySource: ReadonlyMap<string, CatalogEntry>): T {
  const key = `${item.source}:${item.packageId}`;
  const claimed = catalog.get(item.appId);
  const entry = claimed && belongsToEntry(claimed, item.source, item.packageId) ? claimed : bySource.get(key);
  return entry ? { ...item, appId: entry.id, name: entry.name } : { ...item, appId: key, name: item.packageId };
}

/** Seznam z odkazu, souboru nebo účtu pod skutečnou totožností, každá aplikace jednou. */
export function trustedRefs<T extends PackageRef>(items: T[], catalog: ReadonlyMap<string, CatalogEntry>, bySource: ReadonlyMap<string, CatalogEntry>): T[] {
  const byApp = new Map<string, T>();
  for (const item of items) {
    const trusted = trustedRef(item, catalog, bySource);
    if (!byApp.has(trusted.appId)) byApp.set(trusted.appId, trusted);
  }
  return [...byApp.values()];
}

/**
 * Zdroj, přes který aplikaci nainstalovat: zvolený, když je zapnutý a balíček k aplikaci v katalogu
 * opravdu patří, jinak jiný zapnutý zdroj z katalogu – jen když je doložené, že jde o stejného
 * vydavatele (PackageSource.unconfirmed). Jinak by jiný počítač sám nainstaloval cizí program.
 */
export function trustedSource(entry: CatalogEntry, source: SourceId, packageId: string, enabled: SourceId[]): { source: SourceId; packageId: string } | null {
  if (enabled.includes(source) && belongsToEntry(entry, source, packageId)) return { source, packageId };
  return anotherSource(entry, source, enabled);
}

/** Jiný zapnutý zdroj téže aplikace, na který smí HubGet přejít sám (první v pořadí `enabled`). */
export function anotherSource(entry: CatalogEntry, source: SourceId, enabled: SourceId[]): PackageSource | null {
  if (entry.sources.find((s) => s.source === source)?.unconfirmed) return null;
  return enabled.flatMap((id) => entry.sources.find((s) => s.source === id && !s.unconfirmed) ?? [])[0] ?? null;
}
