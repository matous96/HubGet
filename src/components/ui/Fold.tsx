import { ChevronDown, type LucideIcon } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Sbalená sekce stránky: řádek s ikonou a nadpisem, kliknutím se rozbalí. Obsah se vykreslí
 * až po rozbalení. `summary` = krátký údaj vpravo ve sbaleném řádku.
 */
export function Fold({ icon: Icon, title, summary, children }: { icon: LucideIcon; title: string; summary?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="border-b border-line">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="group flex w-full cursor-pointer items-center gap-3 py-4 text-left"
        >
          <Icon className="size-5 shrink-0 text-muted" />
          <span className="min-w-0 font-semibold wrap-anywhere">{title}</span>
          {summary && !open && <span className="min-w-0 flex-1 basis-0 truncate text-sm text-muted">{summary}</span>}
          <ChevronDown className={cn("ml-auto size-5 shrink-0 text-muted transition-[rotate,color] duration-200 group-hover:text-fg", open && "rotate-180")} />
        </button>
      </h2>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="overflow-hidden"
          >
            <div className="pt-1 pb-6">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
