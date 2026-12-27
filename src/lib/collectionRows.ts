/**
 * Řádky virtualizovaného seznamu aplikací (components/package/PackageCollection.tsx): aplikace
 * po `columns` v řádku; před aplikací, která má v `headings` nadpis, začíná nová skupina –
 * nadpis má vlastní řádek a poslední řádek předchozí skupiny zůstane neúplný.
 */
export type CollectionRow = { heading: string } | { from: number; to: number };

export function collectionRows(packages: readonly { id: string }[], columns: number, headings?: ReadonlyMap<string, unknown>): CollectionRow[] {
  const rows: CollectionRow[] = [];
  let from = 0;
  while (from < packages.length) {
    if (headings?.has(packages[from].id)) rows.push({ heading: packages[from].id });
    let to = from + 1;
    while (to < packages.length && to - from < columns && !headings?.has(packages[to].id)) to++;
    rows.push({ from, to });
    from = to;
  }
  return rows;
}
