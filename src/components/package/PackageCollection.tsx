import { useVirtualizer } from "@tanstack/react-virtual";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scrollRestore, useScrollContainer } from "@/hooks/useScrollContainer";
import { collectionRows } from "@/lib/collectionRows";
import { cn } from "@/lib/utils";
import { useSettings } from "@/store/settings";
import type { CatalogEntry } from "@/types";
import { PackageCard, type NoteTone } from "./PackageCard";
import { PackageRow } from "./PackageRow";

interface PackageCollectionProps {
  packages: CatalogEntry[];
  /** Koš na kartě; „hover“ = až po najetí myší. */
  showUninstall?: boolean | "hover";
  /** Bez popisu aplikace (Nainstalované) – místo popisu jen případná poznámka. */
  hideDescription?: boolean;
  /** Poznámky místo popisu podle id aplikace (Nepoužívané). */
  notes?: ReadonlyMap<string, string>;
  noteTone?: NoteTone;
  /** Jiný vzhled poznámky u jednotlivých aplikací (bezpečnostní aktualizace červeně). */
  noteTones?: ReadonlyMap<string, NoteTone>;
  /** Tlačítko navíc vedle hlavní akce (Dříve nainstalované: Skrýt) – stabilní funkce (useCallback), řádky jsou memo. */
  extra?: (entry: CatalogEntry) => ReactNode;
  /** Nadpisy skupin podle id první aplikace skupiny (Nově v katalogu: den přidání). */
  headings?: ReadonlyMap<string, CollectionHeading>;
}

export interface CollectionHeading {
  title: string;
  /** Tichý údaj za nadpisem (počet aplikací). */
  detail?: string;
}

/** Mřížka: nejmenší šířka karty a mezera – sloupce přibývají se šířkou okna (jako auto-fill). */
const CARD_MIN = 240;
const CARD_GAP = 16;
/** Seznam: mezera mezi řádky. */
const ROW_GAP = 2;
/** Odhad výšky řádku do změření – skutečnou výšku měří virtualizér, odhad jen ladí posuvník. */
const ESTIMATE = { grid: 241, list: 65, heading: 52 };
/** Kolik řádků vykreslit navíc nad a pod viditelnou částí – při rychlém scrollu nebliká prázdno. */
const OVERSCAN = { grid: 3, list: 12 };

/**
 * Šířka seznamu z posledního měření. Nový seznam (jiná stránka, nové připojení)
 * z ní vychází hned v prvním snímku – bez ní by první snímek byl prázdný, stránka
 * by se na okamžik zkrátila a prohlížeč by posunul pozici scrollu nahoru.
 */
let lastWidth = 0;

/**
 * Seznam balíčků v aktuálně zvoleném zobrazení (mřížka / seznam).
 *
 * Virtualizovaný: v DOM jsou jen řádky ve výhledu posuvné oblasti okna (a pár
 * navíc) – katalog má desítky tisíc aplikací a s plným DOM by scrollování
 * i filtrování zpomalovalo. Mřížka se dělí na řádky karet podle šířky; výšku
 * každého řádku virtualizér změří (karty s delším popisem jsou vyšší).
 * Seznam leží uvnitř stránky – obsah nad ním (záhlaví, filtry) je scrollMargin.
 */
export function PackageCollection({ packages, showUninstall, hideDescription, notes, noteTone, noteTones, extra, headings }: PackageCollectionProps) {
  const mode = useSettings((s) => s.viewMode) === "list" ? "list" : "grid";
  const scroller = useScrollContainer();
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => lastWidth);
  const [offset, setOffset] = useState(0);

  // Šířka seznamu (počet sloupců) a jeho vzdálenost od začátku posuvné oblasti
  useLayoutEffect(() => {
    const el = container.current;
    const scrollEl = scroller?.current;
    if (!el || !scrollEl) return;
    const measure = () => {
      lastWidth = el.clientWidth;
      setWidth(el.clientWidth);
      setOffset(Math.round(el.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // Obsah nad seznamem (načtený banner, filtry, druhý seznam ve vyhledávání) ho posouvá – sleduje se celá stránka
    if (scrollEl.firstElementChild) observer.observe(scrollEl.firstElementChild);
    return () => observer.disconnect();
  }, [scroller]);

  const columns = mode === "list" ? 1 : Math.max(1, Math.floor((width + CARD_GAP) / (CARD_MIN + CARD_GAP)));
  // Bez známé šířky (první seznam od spuštění) nic – jinak by se na okamžik vykreslil jeden sloupec
  const measured = width > 0;
  const rows = useMemo(() => (measured ? collectionRows(packages, columns, headings) : []), [measured, packages, columns, headings]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller?.current ?? null,
    estimateSize: (i) => ESTIMATE["heading" in rows[i] ? "heading" : mode],
    gap: mode === "list" ? ROW_GAP : CARD_GAP,
    overscan: OVERSCAN[mode],
    scrollMargin: offset,
    // Při připojení virtualizér posune stránku na svou výchozí pozici – převzít obnovovaný posun (Zpět) nebo současný,
    // jinak by návrat Zpět (obnovený posun) i připojení do posunuté stránky skočily nahoru
    initialOffset: () => scrollRestore.target ?? scroller?.current?.scrollTop ?? 0,
    // Změřená výška patří řádku s danými aplikacemi a počtem sloupců (jiný filtr či šířka = jiný řádek)
    getItemKey: (i) => {
      const row = rows[i];
      return "heading" in row ? `${mode}:heading:${row.heading}` : `${mode}:${columns}:${packages[row.from].id}`;
    },
  });

  return (
    <div ref={container} className="relative" style={{ height: virtualizer.getTotalSize() }}>
      {virtualizer.getVirtualItems().map((item) => {
        const row = rows[item.index];
        const top = item.start - virtualizer.options.scrollMargin;
        if ("heading" in row) {
          const { title, detail } = headings!.get(row.heading)!;
          return (
            // Nad další skupinou větší mezera než mezi kartami; pod nadpisem v seznamu, kde jsou řádky těsně u sebe
            <div key={item.key} data-index={item.index} ref={virtualizer.measureElement} className={cn("absolute inset-x-0 flex items-baseline gap-2.5", item.index > 0 && "pt-6", mode === "list" && "pb-2")} style={{ top }}>
              <h2 className="font-display text-lg font-semibold">{title}</h2>
              {detail && <span className="text-sm text-muted">{detail}</span>}
            </div>
          );
        }
        return (
          <div
            key={item.key}
            data-index={item.index}
            ref={virtualizer.measureElement}
            // top místo transform – transform by z každého řádku udělal vrstvu a překryl by nabídky karet nad ním
            className={mode === "list" ? "absolute inset-x-0" : "absolute inset-x-0 grid gap-4"}
            style={{
              top,
              gridTemplateColumns: mode === "grid" ? `repeat(${columns}, minmax(0, 1fr))` : undefined,
            }}
          >
            {mode === "list" ? (
              <PackageRow entry={packages[row.from]} showUninstall={showUninstall} hideDescription={hideDescription} note={notes?.get(packages[row.from].id)} noteTone={noteTones?.get(packages[row.from].id) ?? noteTone} extra={extra} />
            ) : (
              // Karty bez vlastních animací – při přeskládání mřížky (filtr, šířka okna) nepřejíždějí do strany
              packages.slice(row.from, row.to).map((p) => <PackageCard key={p.id} entry={p} showUninstall={showUninstall} hideDescription={hideDescription} note={notes?.get(p.id)} noteTone={noteTones?.get(p.id) ?? noteTone} extra={extra} />)
            )}
          </div>
        );
      })}
    </div>
  );
}
