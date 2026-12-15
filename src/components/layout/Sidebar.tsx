import {
  Award,
  ChevronDown,
  CloudDownload,
  Gauge,
  Download,
  Heart,
  History,
  Home,
  LayoutGrid,
  MonitorDown,
  PackagePlus,
  Power,
  RefreshCw,
  Settings,
  Sparkles,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Children, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { HubGetLogo } from "@/components/ui/Logo";
import { AppMenu } from "./AppMenu";
import { SourcesPanel } from "./SourcesPanel";
import { useInstalledItems } from "@/hooks/useInstalledItems";
import { isTauri, isTestBuild } from "@/lib/tauri";
import { fitGroups, rowPadding } from "@/lib/sidebarFit";
import { readFlag, writeFlag } from "@/lib/uiFlags";
import { cn } from "@/lib/utils";
import { useJobs } from "@/store/jobs";

/**
 * Levý navigační panel: sekce Objevovat a Knihovna, pod nimi zdroje balíčků, úplně dole nastavení.
 * Méně časté stránky a zdroje se ukážou samy, když je na ně v okně místo; jinak zůstanou sbalené
 * („Další“). Ve vysokém okně se řádky roztáhnou. Kategorie jsou na stránce Kategorie.
 */
export function Sidebar() {
  const { t } = useTranslation();
  const { data: installed } = useInstalledItems();
  const updates = installed?.filter((p) => p.availableVersion).length ?? 0;
  const activeJobs = useJobs((s) => Object.keys(s.jobs).length);
  const { refs, fits, pad } = useSidebarFit();

  return (
    <aside ref={refs.panel} style={{ "--row-pad": `${pad}px` } as CSSProperties} className="theme-transition flex w-64 shrink-0 flex-col border-r border-line bg-sidebar">
      {/* Logo – stejná výška (h-16) a svislý střed jako horní lišta, ať leží v jedné rovině s vyhledáváním */}
      <div className="flex h-16 shrink-0 items-center gap-2.5 px-5">
        <Link
          to="/"
          aria-label={t("nav.home")}
          className={cn(
            "shrink-0 rounded-[9px] shadow-lg transition-transform hover:scale-105",
            isTestBuild() ? "shadow-orange-500/30" : "shadow-accent/30",
          )}
        >
          <HubGetLogo size={38} />
        </Link>
        <div className="leading-tight">
          <span className="block font-display text-lg font-bold tracking-tight">{t("app.name")}</span>
        </div>
      </div>

      <nav ref={refs.nav} className="min-h-0 shrink overflow-y-auto px-3 pb-3">
        <Section title={t("nav.discover")}>
          <NavItem to="/" icon={Home} label={t("nav.home")} exact />
          <NavItem to="/categories" icon={LayoutGrid} label={t("nav.categories")} />
          <NavItem to="/top" icon={TrendingUp} label={t("nav.top")} />
          <NavItem to="/new" icon={Sparkles} label={t("nav.new")} />
          <MoreItems id="discover" fits={fits.discover} paths={["/editors-choice", "/recent"]}>
            <NavItem to="/editors-choice" icon={Award} label={t("nav.editorsChoice")} />
            <NavItem to="/recent" icon={History} label={t("nav.recent")} />
          </MoreItems>
        </Section>

        <Section title={t("nav.library")}>
          <NavItem
            to="/installed"
            icon={Download}
            label={t("nav.installed")}
            badge={activeJobs > 0 && <span className="size-2 animate-pulse rounded-full bg-accent" />}
          />
          {/* Jediné číslo v panelu: co na uživatele čeká */}
          <NavItem
            to="/installed?filter=updates"
            icon={RefreshCw}
            label={t("nav.updates")}
            badge={updates > 0 && <Count>{updates}</Count>}
          />
          <NavItem to="/favorites" icon={Heart} label={t("nav.favorites")} />
          {/* Přehled počítače: statistiky, úklid mezipamětí, podpisy (jen desktop) */}
          {isTauri() && <NavItem to="/overview" icon={Gauge} label={t("nav.overview")} />}
          <MoreItems id="library" fits={fits.library} paths={["/previous", "/bundles", "/new-pc", "/startup"]}>
            {/* Aplikace, které tu (nebo na jiném počítači na účtu) dřív byly – jako Zakoupené v App Storu */}
            <NavItem to="/previous" icon={CloudDownload} label={t("nav.previous")} />
            <NavItem to="/bundles" icon={PackagePlus} label={t("nav.bundles")} />
            {/* Výběr oblíbených aplikací po kategoriích a instalace najednou (jako Ninite) */}
            <NavItem to="/new-pc" icon={MonitorDown} label={t("nav.newPc")} />
            {/* Programy spouštěné po přihlášení (jen desktop) */}
            {isTauri() && <NavItem to="/startup" icon={Power} label={t("nav.startup")} />}
          </MoreItems>
        </Section>
      </nav>

      {/* Zdroje balíčků + „Přidat zdroj“ hned pod Knihovnou; případné volné místo je až nad Nastavením */}
      <SourcesPanel fits={fits.sources} bodyRef={refs.sources} />
      <div ref={refs.spacer} className="flex-1" />
      <div className="flex shrink-0 items-center gap-1 border-t border-line px-3 pt-2 pb-3 [--row-pad:0px]">
        <div className="min-w-0 flex-1">
          <NavItem to="/settings" icon={Settings} label={t("nav.settings")} />
        </div>
        {/* Protokoly, historie, verze, nápověda… */}
        <AppMenu />
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-4 first:mt-0">
      <p className="px-3 pb-2 text-[11px] font-semibold tracking-[0.14em] text-muted uppercase">{title}</p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

/** Mezera mezi položkami panelu (gap-0.5). */
const ROW_GAP = 2;

/** Přeměří panel (výška okna, rozbalené části, velikost textu): které části se vejdou rozbalené a o kolik roztáhnout řádky. */
function useSidebarFit() {
  const panel = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const sources = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const [{ fits, pad }, setLayout] = useState<{ fits: Record<string, boolean>; pad: number }>({ fits: {}, pad: 0 });
  const shownPad = useRef(0);
  useLayoutEffect(() => {
    shownPad.current = pad;
  }, [pad]);
  // Otevřená stránka mění, co musí být rozbalené, i když se velikost ničeho nezmění
  const { pathname } = useLocation();

  useLayoutEffect(() => {
    const navEl = nav.current;
    const body = sources.current;
    if (!panel.current || !navEl || !body || !spacer.current) return;
    const measure = () => {
      // Výšky se přepočítají na neroztažené řádky – výsledek pak nezávisí na tom, co je vidět teď
      const stretch = 2 * shownPad.current;
      const row = heightOf(navEl.querySelector("a")) - stretch + ROW_GAP;
      const navRows = navEl.querySelectorAll("a, button").length;
      const bodyRows = body.querySelectorAll("[data-row]").length;
      const more = (id: string) => {
        const group = navEl.querySelector<HTMLElement>(`[data-more="${id}"]`);
        // Sbalená skupina je jeden řádek („Další“), rozbalená má řádek pro každou položku
        const extra = Number(group?.dataset.count ?? 1) - 1;
        const shown = (group?.childElementCount ?? 1) - 1;
        return { id, need: extra * row, used: shown * row, pinned: group?.dataset.pinned === "true", extra, shown };
      };
      const choice = body.dataset.choice;
      const height = heightOf(body) - stretch * bodyRows;
      const open = body.dataset.open === "true";
      const library = more("library");
      const discover = more("discover");
      // Zdroje, které uživatel sám otevřel, mají přednost; které sám sbalil, se nerozbalují
      const list = { id: "sources", need: choice === "closed" ? Infinity : height, used: open ? height : 0, pinned: choice === "open" };
      const stretched = stretch * (navRows + 1 + (open ? bodyRows : 0));
      const next = fitGroups(
        heightOf(spacer.current) + navEl.clientHeight - navEl.scrollHeight + stretched,
        choice === "open" ? [list, library, discover] : [library, list, discover],
      );
      // Řádky po rozbalení všeho, co se vejde (+ 1 = nadpis Zdroje balíčků)
      const grown = [library, discover].reduce((sum, g) => sum - g.shown + (next.fits[g.id] ? g.extra : 0), 0);
      const rows = navRows + grown + 1 + (choice === "open" || next.fits.sources ? bodyRows : 0);
      const nextPad = rowPadding(next.left, rows);
      setLayout((current) =>
        current.pad === nextPad && Object.keys(next.fits).every((id) => next.fits[id] === current.fits[id]) ? current : { fits: next.fits, pad: nextPad },
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const element of [panel.current, navEl, ...navEl.children, body, spacer.current]) observer.observe(element);
    return () => observer.disconnect();
  }, [pathname]);

  return { refs: { panel, nav, sources, spacer }, fits, pad };
}

/** Přesná výška (offsetHeight zaokrouhluje a chyba by se sečetla přes všechny řádky). */
const heightOf = (element: Element | null) => element?.getBoundingClientRect().height ?? 0;

/**
 * Méně časté položky sekce: když je na ně místo, jsou vidět rovnou (`fits`), jinak pod tlačítkem
 * „Další“ – stav se pamatuje. Otevřená stránka ze skupiny ji rozbalí, ať je v panelu vidět, kde
 * uživatel je.
 */
function MoreItems({ id, fits = false, paths, children }: { id: string; fits?: boolean; paths: string[]; children: ReactNode }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const key = `unibox-nav-more-${id}`;
  const [open, setOpen] = useState(() => readFlag(key));
  const inside = paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const shown = fits || open || inside;
  return (
    <div data-more={id} data-count={Children.toArray(children).length} data-pinned={open || inside} className="contents">
      {shown && children}
      {!inside && !fits && (
        <button
          type="button"
          aria-expanded={shown}
          onClick={() => {
            setOpen(!open);
            writeFlag(key, !open);
          }}
          className="flex cursor-pointer items-center gap-3 rounded-xl border border-transparent px-3 py-[calc(0.375rem+var(--row-pad,0px))] text-sm font-medium text-muted transition-colors hover:bg-surface/60 hover:text-fg"
        >
          <ChevronDown className={cn("size-[18px] shrink-0 transition-transform", shown && "rotate-180")} />
          {t(shown ? "nav.less" : "nav.more")}
        </button>
      )}
    </div>
  );
}

interface NavItemProps {
  /** Cesta, případně i s parametry (?filter=updates). */
  to: string;
  icon: LucideIcon;
  label: string;
  badge?: ReactNode;
  /** Aktivní jen při přesné shodě cesty (ne pro podstránky). */
  exact?: boolean;
}

/**
 * Položka navigace. Aktivní stav se počítá ručně, protože NavLink
 * nerozlišuje parametry v URL (Nainstalované vs. Aktualizace).
 */
function NavItem({ to, icon: Icon, label, badge, exact }: NavItemProps) {
  const location = useLocation();
  const [path, query = ""] = to.split("?");
  const currentQuery = location.search.replace(/^\?/, "");
  const pathMatches = exact ? location.pathname === path : location.pathname === path || location.pathname.startsWith(`${path}/`);
  // Položka bez parametrů svítí i na záložkách stránky (Nepoužívané); jen Aktualizace mají vlastní položku
  const active = pathMatches && (query ? currentQuery === query : new URLSearchParams(currentQuery).get("filter") !== "updates");

  return (
    <Link
      to={to}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-[calc(0.375rem+var(--row-pad,0px))] text-sm font-medium transition-colors",
        active
          ? "border-accent/25 bg-accent/12 text-accent"
          : "border-transparent text-fg/85 hover:bg-surface/60 hover:text-fg",
      )}
    >
      <Icon className={cn("size-[18px] shrink-0", active ? "text-accent" : "text-muted")} />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {badge}
    </Link>
  );
}

/** Počet vpravo u položky (dostupné aktualizace). */
function Count({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-accent px-1.5 text-[11px] leading-5 font-bold text-accent-fg tabular-nums">{children}</span>;
}
