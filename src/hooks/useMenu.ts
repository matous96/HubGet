import { useEffect, type RefObject } from "react";
import { nextIndex } from "@/lib/menuKeys";
import { useDismiss } from "./useDismiss";

/**
 * Chování nabídky (`role="menu"` uvnitř `root` vedle tlačítka s `aria-haspopup`): zavření kliknutím
 * mimo a klávesou Esc, šipky nahoru / dolů, Home a End mezi položkami, odchod klávesou Tab nabídku
 * zavře. Po otevření má fokus první položka, po zavření zase tlačítko.
 */
export function useMenu(root: RefObject<HTMLElement | null>, open: boolean, onClose: () => void) {
  useDismiss(root, open, onClose);

  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    menuItems(element)[0]?.focus({ preventScroll: true });
    return () => {
      // Zavřeno klávesou nebo výběrem: fokus je v (zanikající) nabídce, nebo spadl na <body>.
      // Kliknutí či Tab jinam už fokus přesunuly – ty zůstanou.
      const active = document.activeElement;
      const menu = element.querySelector('[role="menu"]');
      if (!active || active === document.body || menu?.contains(active)) {
        element.querySelector<HTMLElement>("[aria-haspopup]")?.focus({ preventScroll: true });
      }
    };
  }, [root, open]);

  useEffect(() => {
    const element = root.current;
    if (!open || !element) return;
    const onKey = (e: KeyboardEvent) => {
      const items = menuItems(element);
      const next = nextIndex(e.key, items.indexOf(document.activeElement as HTMLElement), items.length);
      if (next === null) return;
      e.preventDefault();
      items[next].focus();
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget instanceof Node && !element.contains(e.relatedTarget)) onClose();
    };
    element.addEventListener("keydown", onKey);
    element.addEventListener("focusout", onFocusOut);
    return () => {
      element.removeEventListener("keydown", onKey);
      element.removeEventListener("focusout", onFocusOut);
    };
  }, [root, open, onClose]);
}

const menuItems = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]:not(:disabled)')];
