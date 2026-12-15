/** Velikost okna, pro kterou je rozhraní navržené (výchozí okno v tauri.conf.json) – měřítko 100 %. */
const DESIGN = { width: 1440, height: 920 };
/** Jakou částí růstu okna roste i rozhraní; zbytek připadne na víc obsahu (další sloupce karet). */
const SHARE = 0.7;
const MAX_SCALE = 1.5;
const STEP = 0.05;
/** Menší zvětšení nemá smysl – okno o chlup větší než výchozí zůstane na 100 %. */
const MIN_SCALE = 1.1;

/**
 * Měřítko rozhraní pro velké okno (logické pixely): maximalizované okno na velkém monitoru ukáže
 * větší písmo, karty i ikony místo drobného rozhraní v prázdné ploše. Menší okno než výchozí
 * rozhraní nezmenšuje. Po krocích, ať se při tažení za okraj nemění s každým pixelem.
 */
export function windowScale(width: number, height: number): number {
  const ratio = Math.min(width / DESIGN.width, height / DESIGN.height);
  const scale = Math.min(MAX_SCALE, 1 + (ratio - 1) * SHARE);
  // + malý kousek kvůli zaokrouhlení: 1,15 / 0,05 vyjde 22,999…
  const stepped = Math.round(Math.floor(scale / STEP + 1e-6) * STEP * 100) / 100;
  return stepped < MIN_SCALE ? 1 : stepped;
}
