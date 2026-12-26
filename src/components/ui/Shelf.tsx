import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { IconButton } from "./Button";

interface ShelfProps {
  title: string;
  /** Větší nadpis (sekce v detailu balíčku). */
  large?: boolean;
  /** Odkaz vedle šipek („Zobrazit vše“). */
  action?: ReactNode;
  children: ReactNode;
}

/**
 * Horizontální „police“ karet s tlačítky pro posun.
 * Šipky se zneaktivní na začátku / konci police.
 */
export function Shelf({ title, large, action, children }: ShelfProps) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const updateEdges = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Pozorovatel se ozve i hned po připojení, a to až po přepočtu rozvržení – měřit už tady by
    // u každé police vynutilo přepočet celé stránky zvlášť
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateEdges, children]);

  const scrollBy = (dir: 1 | -1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: "smooth" });
  };

  return (
    // 24 px + pb-4 posuvníku = 40 px jako mb-10 ostatních sekcí
    <section className="mb-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className={cn("font-display font-semibold", large ? "text-2xl" : "text-xl")}>{title}</h2>
        <div className="flex items-center gap-1">
          {action && <span className="mr-2">{action}</span>}
          <IconButton aria-label={t("home.scrollLeft")} disabled={edges.start} onClick={() => scrollBy(-1)}>
            <ChevronLeft className="size-5" />
          </IconButton>
          <IconButton aria-label={t("home.scrollRight")} disabled={edges.end} onClick={() => scrollBy(1)}>
            <ChevronRight className="size-5" />
          </IconButton>
        </div>
      </div>
      {/* Záporné okraje + padding: stíny karet se neořežou. scroll-px stejně velký jako padding –
          bez něj by přichycení posunulo polici o 8 px a karty by nelícovaly s nadpisem. */}
      <div
        ref={scroller}
        onScroll={updateEdges}
        className="no-scrollbar -mx-2 flex snap-x snap-mandatory scroll-px-2 gap-4 overflow-x-auto scroll-smooth px-2 pt-1 pb-4"
      >
        {children}
      </div>
    </section>
  );
}

/** Obal jedné karty v polici (pevná šířka + přichycení při posunu). */
export function ShelfItem({ children }: { children: ReactNode }) {
  return <div className="w-64 shrink-0 snap-start">{children}</div>;
}
