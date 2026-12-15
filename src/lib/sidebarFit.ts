/** Rozbalovací část postranního panelu (výšky v pixelech). */
export interface SidebarGroup {
  id: string;
  /** Kolik místa navíc zabere rozbalená – oproti sbalené. */
  need: number;
  /** Kolik místa navíc zabírá právě teď. */
  used: number;
  /** Rozbalená bez ohledu na místo (otevřel ji uživatel nebo je v ní otevřená stránka). */
  pinned?: boolean;
}

export interface SidebarFit {
  fits: Record<string, boolean>;
  /** Kolik místa zbude, až se rozbalí všechno, co se vejde (záporné = obsah se posouvá). */
  left: number;
}

/**
 * Které části panelu se vejdou rozbalené, aby pod nimi nezůstalo prázdné místo. Dřívější v pořadí
 * mají přednost: otevření pozdější části dřívější nesbalí (panel se raději posune). `free` je právě
 * volná výška panelu (záporná = obsah se posouvá). Výsledek nezávisí na tom, co je rozbalené teď,
 * takže se panel po přeměření nepřeklápí tam a zpět.
 */
export function fitGroups(free: number, groups: readonly SidebarGroup[]): SidebarFit {
  let left = free + groups.reduce((sum, g) => sum + g.used, 0);
  const fits: Record<string, boolean> = {};
  for (const g of groups) {
    fits[g.id] = g.need <= left;
    if (fits[g.id] || g.pinned) left -= g.need;
  }
  return { fits, left };
}

/** Nejvýš o kolik se řádek panelu zvětší nahoře i dole (z 34 na 44 px). */
const MAX_PAD = 5;

/** Ve vysokém okně se zbylé místo rozdělí mezi řádky: odsazení nahoře i dole navíc (po půl pixelu). */
export function rowPadding(left: number, rows: number): number {
  if (rows <= 0) return 0;
  // Malý kousek navíc, ať výsledek na hranici kroku nekolísá podle zaokrouhlení měření
  return Math.min(MAX_PAD, Math.max(0, Math.floor(left / rows + 0.01) / 2));
}
