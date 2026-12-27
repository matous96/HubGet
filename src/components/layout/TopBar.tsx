import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { IconButton } from "@/components/ui/Button";
import { CommunityBar } from "./CommunityBar";
import { SearchSuggestions, useSearchSuggestions, type Suggestion } from "./SearchSuggestions";
import { overlayOpen } from "@/hooks/useOverlay";
import { catalogSearchIndex, useCatalog, useInstallableStats } from "@/hooks/usePackages";
import { getSource } from "@/services/managers";
import { isTauri } from "@/lib/tauri";
import { cn, formatAppCount, formatCompactCount } from "@/lib/utils";
import { useSearchHistory } from "@/store/searchHistory";
import { useSettings } from "@/store/settings";
import { useSourceScope } from "@/store/sourceLock";
import type { SourceId } from "@/types";

/**
 * Horní lišta: navigace zpět/vpřed a globální vyhledávání.
 * Psaní do pole průběžně přepisuje URL /search?q=…, výsledky se tak
 * zobrazují už během psaní. Ctrl+K nebo Ctrl+F pole aktivuje.
 * Pod polem návrhy (SearchSuggestions): nedávná hledání a aplikace – šipky vybírají,
 * Enter potvrdí, Escape zavře, Shift+Delete smaže nedávné hledání.
 */
export function TopBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const inputRef = useRef<HTMLInputElement>(null);
  const onSearchPage = location.pathname === "/search";
  const [value, setValue] = useState(onSearchPage ? (params.get("q") ?? "") : "");
  const language = useSettings((s) => s.language);
  const stats = useInstallableStats();
  const { data: catalog } = useCatalog();
  // Návrhy pod polem: otevřené při fokusu, `active` = vybraná položka (šipky)
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const { options, trending } = useSearchSuggestions(value, open);
  const history = useSearchHistory();
  const showList = open && options.length > 0;
  useEffect(() => setActive(-1), [value, open]);
  // Smazané nedávné hledání (Shift+Delete) – výběr nesmí ukazovat za konec seznamu
  useEffect(() => setActive((a) => Math.min(a, options.length - 1)), [options.length]);
  // Vybraná položka šipkami vždy viditelná (dlouhý seznam se posouvá)
  useEffect(() => {
    if (active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);
  // Přepnutí do jiného okna není dokončené hledání a návrat do okna nemá zavřený seznam znovu otevřít
  const leftWindow = useRef(false);

  // Zástupný text s počtem aplikací („Prohledat 15 650+ aplikací“)
  // a nápověda s rozpisem podle správců („winget 12 400 · Chocolatey 9 800 · …“).
  // Při zamčeném zdroji (levý panel) se hledá jen v něm (počet aplikací ukazuje lišta pod horní lištou)
  const { lock } = useSourceScope();
  const placeholder = lock
    ? t("search.placeholderSource", { source: getSource(lock).label })
    : stats.loaded
      ? t("search.placeholderCount", { count: stats.total, formatted: formatAppCount(stats.total, language) })
      : t("search.placeholder");
  const breakdown = (Object.entries(stats.bySource) as [SourceId, number][])
    .map(([id, n]) => `${getSource(id).label} ${formatCompactCount(n, language)}`)
    .join(" · ");

  // Pole odpovídá dotazu v adrese: hledání z odkazu (štítek, oblíbený balíček) ho vyplní,
  // po odchodu ze stránky vyhledávání se vyprázdní. Při psaní je dotaz v adrese stejný.
  const urlQuery = onSearchPage ? (params.get("q") ?? "") : "";
  useEffect(() => {
    setValue(urlQuery);
  }, [urlQuery]);

  // Klávesová zkratka pro vyhledávání.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Pod otevřeným dialogem ne – fokus by skončil ve skrytém poli a psaní by měnilo stránku pod ním
      if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "f") && !overlayOpen()) {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    // Klávesová zkratka Win+Shift+H odkudkoli (useDesktopIntegration)
    const focusSearch = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener("hubget:focus-search", focusSearch);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("hubget:focus-search", focusSearch);
    };
  }, []);

  const update = (next: string) => {
    setValue(next);
    // Na stránce hledání nahrazujeme historii, ať „Zpět“ neprochází každé písmeno. Podle adresy
    // v okamžiku stisku (HashRouter ji mění hned), ne podle posledního vykreslení – při rychlém
    // psaní by druhé písmeno přišlo dřív, než se lišta překreslí, a „Zpět“ by vedlo na „v“ místo
    // na stránku před hledáním
    const onSearchNow = window.location.hash.split("?")[0] === "#/search";
    // Úprava dotazu nechá filtry výsledků (kategorie, licence…); nové hledání odjinud začne bez nich
    const params = new URLSearchParams(onSearchNow ? (window.location.hash.split("?")[1] ?? "") : "");
    params.set("q", next);
    navigate(`/search?${params}`, { replace: onSearchNow });
  };

  /** Dotaz se uloží do nedávných hledání – po potvrzení, ne při každém písmenu. */
  const remember = () => history.add(value);

  const choose = (option: Suggestion) => {
    setOpen(false);
    if (option.kind === "recent") {
      history.add(option.query);
      update(option.query);
      return;
    }
    remember();
    inputRef.current?.blur();
    navigate(`/package/${encodeURIComponent(option.entry.id)}`);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // Psaní přes IME (čínština…) – Enter potvrzuje znak, ne návrh
    if (e.nativeEvent.isComposing) return;
    const count = options.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      if (!count) return;
      setActive((a) => (e.key === "ArrowDown" ? (a + 1) % count : a <= 0 ? count - 1 : a - 1));
      return;
    }
    if (e.key === "Enter") {
      if (showList && active >= 0 && options[active]) return choose(options[active]);
      remember();
      setOpen(false);
      return;
    }
    if (e.key === "Delete" && e.shiftKey && showList && options[active]?.kind === "recent") {
      e.preventDefault();
      history.remove((options[active] as Extract<Suggestion, { kind: "recent" }>).query);
      return;
    }
    if (e.key !== "Escape") return;
    // Escape nejdřív zavře návrhy, pak smaže dotaz; prázdné pole jen opustí – jinak by Escape
    // na jiné stránce (detail aplikace) přepnul na prázdnou stránku hledání
    if (showList) setOpen(false);
    else if (value) update("");
    else e.currentTarget.blur();
  };

  return (
    <header
      data-tauri-drag-region
      className={cn(
        "flex h-14 shrink-0 items-center gap-3 px-6",
        // Místo pro tlačítka okna (WindowButtons, 3 × 46 px); v úzkém okně (velké písmo) jsou nad lištou
        isTauri() && "pr-[150px] max-[900px]:h-22 max-[900px]:pt-8 max-[900px]:pr-6",
      )}
    >
      <div className="flex gap-1">
        <IconButton aria-label={t("common.back")} title={t("common.back")} onClick={() => navigate(-1)}>
          <ChevronLeft className="size-5" />
        </IconButton>
        <IconButton aria-label={t("common.forward")} title={t("common.forward")} onClick={() => navigate(1)}>
          <ChevronRight className="size-5" />
        </IconButton>
      </div>

      <div className="relative mx-auto w-full max-w-xl min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted" />
        <input
          ref={inputRef}
          type="search"
          value={value}
          onChange={(e) => {
            update(e.target.value);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          onMouseDown={() => setOpen(true)}
          // Index pro vyhledávání připravit hned při kliknutí do pole, ne až při prvním písmenu
          onFocus={() => {
            if (leftWindow.current) leftWindow.current = false;
            else setOpen(true);
            if (catalog) requestIdleCallback(() => catalogSearchIndex(catalog), { timeout: 300 });
          }}
          // Odchod z pole s dotazem (kliknutí na výsledek) = dokončené hledání
          onBlur={() => {
            if (!document.hasFocus()) {
              leftWindow.current = true;
              return;
            }
            setOpen(false);
            if (window.location.hash.split("?")[0] === "#/search") remember();
          }}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          placeholder={placeholder}
          title={breakdown}
          aria-label={t("search.placeholder")}
          spellCheck={false}
          className="h-10 w-full rounded-full border border-line bg-surface pr-20 pl-10 text-sm text-ellipsis shadow-sm outline-none transition-shadow placeholder:text-muted focus:border-accent/50 focus:ring-4 focus:ring-accent/15 [&::-webkit-search-cancel-button]:hidden"
        />
        <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
          {value ? (
            <IconButton aria-label={t("common.close")} className="size-7" onClick={() => update("")}>
              <X className="size-4" />
            </IconButton>
          ) : (
            <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 font-sans text-[11px] text-muted">
              Ctrl K
            </kbd>
          )}
        </div>
        {showList && (
          <SearchSuggestions
            id={listId}
            options={options}
            trending={trending}
            active={active}
            onChoose={choose}
            onRemove={history.remove}
            onClear={history.clear}
          />
        )}
      </div>

      {/* Vždy volný kus řady, za který jde okno chytit – v užším okně pole jinak zabere celou šířku
          (v úzkém je volný pruh nad ním) */}
      {isTauri() && <div data-tauri-drag-region className="w-7 shrink-0 self-stretch max-[900px]:hidden" />}

      {/* Oznámení, tmavý / světlý režim a účet */}
      <CommunityBar />
    </header>
  );
}
