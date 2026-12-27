/**
 * Řádek bočního panelu – stejný pro stránky i zdroje balíčků: jedna výška, ikona v 18px sloupci
 * a za ní text, ať všechny názvy začínají pod sebou. `--row-pad` řádky ve vysokém okně roztáhne.
 */
export const SIDEBAR_ROW =
  "flex items-center gap-3 rounded-xl border px-3 py-[calc(0.375rem+var(--row-pad,0px))] text-sm font-medium transition-colors";

/** Číslo na konci řádku – v jednom sloupci u pravého okraje. */
export const SIDEBAR_NUMBER = "text-xs font-normal tabular-nums";

/** Nadpis sekce (Objevovat, Knihovna, Zdroje balíčků). */
export const SIDEBAR_HEADING = "px-3 pb-2 text-xs font-medium text-muted";
