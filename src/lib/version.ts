/**
 * Porovná čísla verzí po částech jako čísla („0.1.11“ je novější než „0.1.9“).
 * Záporné = a je starší, 0 = stejné, kladné = a je novější.
 */
export function compareVersions(a: string, b: string): number {
  const parse = (version: string) => version.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const diff = (x[i] ?? 0) - (y[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * Totéž číslo verze jen jinak zapsané („3.0.24“ a „3.0.24.0“, „v2.1“ a „2.1“)? Na rozdíl od
 * compareVersions přesně – „1.2-beta1“ a „1.2-beta2“ stejné nejsou.
 */
export const sameVersion = (a: string, b: string): boolean => plain(a) === plain(b);
const plain = (version: string) => version.trim().replace(/^v(?=\d)/i, "").replace(/(\.0+)+$/, "");
