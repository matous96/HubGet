/**
 * Karty sekce „Dnes“ ve stylu App Store:
 *  - AppStoryCard: příběh o jedné aplikaci (grafika z barvy značky, lišta „Zobrazit“),
 *  - AppOfTheDayCard: vodorovná karta „Aplikace dne“,
 *  - CollectionCard: tematická kolekce s řadou ikon a tlačítkem „Instalovat vše“,
 *    kliknutím se otevře detail kolekce (CollectionModal).
 * S `paging` mají příběh a kolekce v rohu šipky ‹ › pro listování dalšími
 * výběry; aplikace dne je jedna na celý den.
 */
import { Check, ChevronLeft, ChevronRight, Download, Star } from "lucide-react";
import type { CSSProperties, MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Doodles } from "@/components/package/Doodles";
import { PackageAction } from "@/components/package/PackageAction";
import { PackageIcon } from "@/components/package/PackageIcon";
import { NameWithBadge, VerifiedBadge } from "@/components/package/VerifiedBadge";
import { appDescription } from "@/lib/appDescription";
import { isVerified } from "@/lib/verified";
import { localize, type AppStory, type CollectionStory } from "@/data/editorial";
import { useBrandPalette } from "@/hooks/useBrandPalette";
import { useCollectionInstall } from "@/hooks/useCollectionInstall";
import { useCollectionPalette } from "@/hooks/useCollectionPalette";
import { COLOR_TRANSITION } from "@/lib/color";
import { tintOf } from "@/lib/iconTile";
import { cn } from "@/lib/utils";
import { useCollectionModal } from "@/store/collectionModal";
import { useSettings } from "@/store/settings";
import type { CatalogEntry } from "@/types";

/** Poloprůhledná barva textu karty (pro „sklo“ lišt a tlačítek). */
const glass = (ink: string, percent: number) => `color-mix(in srgb, ${ink} ${percent}%, transparent)`;

/** Listování v kartě (předchozí / další výběr). */
export interface CardPaging {
  onPrev: () => void;
  onNext: () => void;
}

/** Šipky ‹ › v pravém horním rohu karty – listují výběrem; klik na ně kartu neotevře. */
function CardPager({ onPrev, onNext, ink }: CardPaging & { ink: string }) {
  const { t } = useTranslation();
  const button = (label: string, action: () => void, Icon: typeof ChevronLeft) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        action();
      }}
      className="flex size-9 cursor-pointer items-center justify-center rounded-full backdrop-blur-md transition-[opacity,scale] hover:opacity-80 active:scale-95"
      style={{ background: glass(ink, 16), color: ink }}
    >
      <Icon className="size-5" />
    </button>
  );
  return (
    <div className="absolute top-4 right-4 z-20 flex gap-1.5 opacity-80 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      {button(t("home.pagerPrev"), onPrev, ChevronLeft)}
      {button(t("home.pagerNext"), onNext, ChevronRight)}
    </div>
  );
}

const detailUrl = (id: string) => `/package/${encodeURIComponent(id)}`;

/**
 * Celá karta aplikace jako jeden klikatelný prvek: klik kamkoli (i na grafiku
 * a dekorace) otevře detail aplikace. Odkazy a tlačítka uvnitř karty mají
 * vlastní akci – jejich klik karta nechá být (jinak by se navigovalo dvakrát).
 */
function useCardClick(id: string) {
  const navigate = useNavigate();
  return (event: MouseEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest("a, button")) return;
    navigate(detailUrl(id));
  };
}

/** Společný nadpis karty: malý nadtitulek, velký titulek, podtitulek. */
function StoryText({ eyebrow, title, subtitle, ink, large }: { eyebrow: string; title: string; subtitle: string; ink: string; large?: boolean }) {
  return (
    <div style={{ color: ink }}>
      <p className="text-sm font-medium opacity-80">{eyebrow}</p>
      <h2 className={cn("mt-1 font-display leading-[1.1] font-semibold tracking-tight", large ? "text-3xl" : "text-2xl")}>
        {title}
      </h2>
      <p className="mt-2 text-sm opacity-80">{subtitle}</p>
    </div>
  );
}

// ── Příběh o aplikaci ─────────────────────────────────────────────────────

export function AppStoryCard({ story, entry, className, paging }: { story: AppStory; entry: CatalogEntry; className?: string; paging?: CardPaging }) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const { color } = useBrandPalette(entry);
  // Odstín barvy ikony podle tématu – stejný jako banner v detailu
  const { style: tint, to: shade, ink, pattern } = tintOf(color);
  const openDetail = useCardClick(entry.id);

  return (
    <article
      onClick={openDetail}
      className={cn(
        "tint-surface group relative flex min-h-[440px] cursor-pointer flex-col justify-end overflow-hidden rounded-3xl shadow-card transition-[box-shadow,transform] duration-300 hover:shadow-card-hover active:scale-[0.995]",
        className,
      )}
      style={{ ...tint, transition: `${COLOR_TRANSITION}, box-shadow 300ms, transform 300ms` }}
    >
      <Doodles seedKey={story.id} category={entry.categories[0]} ink={pattern} cols={8} rows={4} opacity={0.12} />
      {paging && <CardPager {...paging} ink={ink} />}

      {/* Přechod do barvy tlumí vzorek pod textem; je za ikonou, ať její spodek nevybledne */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-3/5"
        style={{ background: `linear-gradient(to top, ${shade} 40%, transparent)` }}
      />

      {/* Grafika: velká natočená ikona aplikace (dekorace – klik patří kartě). Zabírá místo nad textem,
          delší text kartu prodlouží – ikona ho nikdy nepřekryje. */}
      <div aria-hidden className="pointer-events-none relative flex flex-1 items-center justify-center px-7 pt-8 pb-6">
        <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={180} className="icon-lifted -rotate-6" />
      </div>

      {/* Nadpis jako odkaz – pro klávesnici a čtečky obrazovky; myší se klikne kamkoli na kartu */}
      <div className="relative px-7 pb-5">
        <Link to={detailUrl(entry.id)} className="block rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-black/20">
          <StoryText
            eyebrow={localize(story.eyebrow, language)}
            title={localize(story.title, language)}
            subtitle={localize(story.subtitle, language)}
            ink={ink}
            large
          />
        </Link>
      </div>

      {/* Spodní lišta: aplikace + Zobrazit */}
      <div
        className="relative flex items-center gap-4 px-7 py-4 backdrop-blur-sm"
        style={{ background: glass(ink, 10), borderTop: `1px solid ${glass(ink, 12)}`, color: ink }}
      >
        <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={48} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <span className="truncate">{entry.name}</span>
            {isVerified(entry) && <VerifiedBadge size={15} />}
          </p>
          <p className="truncate text-xs opacity-75">{appDescription(entry) || entry.publisher}</p>
        </div>
        <Link
          to={detailUrl(entry.id)}
          className="relative z-10 shrink-0 rounded-full px-4 py-1.5 text-sm font-semibold transition-opacity hover:opacity-80"
          style={{ background: glass(ink, 18) }}
        >
          {t("home.view")}
        </Link>
      </div>
    </article>
  );
}

// ── Aplikace dne ──────────────────────────────────────────────────────────

/**
 * Vodorovná karta „Aplikace dne“ podle tématu: ve světlém světlý odstín barvy značky
 * jako ostatní karty (tintOf), v tmavém tmavé pozadí jemně zabarvené barvou značky;
 * v pozadí vzorek symbolů podle kategorie aplikace, vlevo hvězdička, název a popis
 * s akcemi, vpravo velká ikona (v úzké kartě menší nad názvem, ať se vejde celá).
 */
export function AppOfTheDayCard({ entry, className }: { entry: CatalogEntry; className?: string }) {
  const { t } = useTranslation();
  const { color } = useBrandPalette(entry);
  const { style: tint, ink } = tintOf(color);
  const base = `color-mix(in srgb, ${color} 22%, #0a1530)`;
  const openDetail = useCardClick(entry.id);

  return (
    <article
      onClick={openDetail}
      className={cn(
        "@container tint-surface group relative flex min-h-[440px] cursor-pointer items-center overflow-hidden rounded-3xl text-(--ink) shadow-card transition-[box-shadow,transform] duration-300 hover:shadow-card-hover active:scale-[0.995] dark:text-white",
        className,
      )}
      style={{ ...tint, "--ink": ink } as CSSProperties}
    >
      {/* Tmavé téma: tmavé pozadí s nádechem barvy značky */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{ background: `linear-gradient(135deg, ${base}, color-mix(in srgb, ${base} 70%, black))` }}
      />

      {/* Symboly toho, co aplikace dělá (kategorie) – jako na ostatních kartách; v tmavém tématu
          leží na vlastním tmavém pozadí, proto barva značky (--tint-lit), ne skoro bílý vzorek */}
      <Doodles seedKey={entry.id} category={entry.categories[0]} ink="var(--tint-lit)" cols={8} rows={4} opacity={0.12} />

      <div className="relative grid w-full items-center gap-8 p-7 @xl:grid-cols-[1fr_auto] @xl:p-10">
        <div className="max-w-md">
          <p className="flex items-center gap-2 text-lg font-medium">
            <Star className="size-5 fill-current text-amber-500 dark:text-amber-300" />
            {t("home.appOfDay")}
          </p>
          <h2 className="mt-4 font-display text-4xl leading-[1.05] font-semibold tracking-tight @xl:mt-8 @xl:text-5xl">
            <Link
              to={detailUrl(entry.id)}
              className="rounded-lg outline-none focus-visible:ring-4 focus-visible:ring-black/20 dark:focus-visible:ring-white/40"
            >
              <NameWithBadge name={entry.name} verified={isVerified(entry)} size={32} />
            </Link>
          </h2>
          <p className="mt-3 text-lg opacity-80">{appDescription(entry)}</p>
          <div className="relative z-10 mt-8 flex items-center gap-3 [&_button]:bg-(--ink) [&_button]:text-white [&_button:hover]:bg-(--ink)/90 [&_button:hover]:text-white [&>span]:text-(--ink) dark:[&_button]:bg-white dark:[&_button:hover]:bg-white/90 dark:[&_button]:text-slate-900 dark:[&_button:hover]:text-slate-900 dark:[&>span]:text-white">
            <PackageAction entry={entry} size="lg" />
            <Link
              to={detailUrl(entry.id)}
              className="rounded-full bg-black/6 px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-black/10 dark:bg-white/12 dark:hover:bg-white/20"
            >
              {t("home.view")}
            </Link>
          </div>
        </div>

        {/* V úzké kartě (malé okno) by se velká ikona vedle názvu nevešla – je menší nad ním */}
        <div aria-hidden className="pointer-events-none order-first @xl:hidden">
          <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={96} className="icon-lifted rotate-3" />
        </div>
        <div aria-hidden className="pointer-events-none hidden @xl:block">
          <PackageIcon id={entry.id} name={entry.name} iconUrl={entry.iconUrl} size={200} className="icon-lifted rotate-3" />
        </div>
      </div>
    </article>
  );
}

// ── Kolekce ───────────────────────────────────────────────────────────────

/** Kolik ikon se vejde do spodní lišty kolekce vedle tlačítka (v úzké kartě méně). */
const MAX_ICONS = 4;
const NARROW_ICONS = 2;

/**
 * Rozmístění natočených ikon v horní části karty kolekce. Prostřední ikona je nahoře – v úzké
 * kartě (třetina šířky okna) se posune doleva, ať nezajede pod šipky listování v pravém rohu
 * (2 × 36 px + mezera + okraj 16 px + natočení); v ještě užší (malé okno) by zakryla první ikonu,
 * tam se nezobrazí (narrowHidden).
 */
const FLOATING: { left: string; top: string; size: number; rotate: number; narrowHidden?: boolean }[] = [
  { left: "8%", top: "16%", size: 104, rotate: -10 },
  { left: "min(42%, 100% - 196px)", top: "5%", size: 92, rotate: 8, narrowHidden: true },
  { left: "58%", top: "42%", size: 84, rotate: -4 },
];

/**
 * Karta kolekce: kliknutím kamkoli se otevře celoobrazovkový detail kolekce
 * (CollectionModal). Výjimky, které mají vlastní akci a klik dál nepouštějí:
 * „Instalovat vše“ (rovnou instaluje) a malé ikony ve spodní liště (detail aplikace).
 */
export function CollectionCard({
  story,
  entries,
  className,
  paging,
}: {
  story: CollectionStory;
  entries: CatalogEntry[];
  className?: string;
  paging?: CardPaging;
}) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const openCollection = useCollectionModal((s) => s.open);
  const { pending, installAll } = useCollectionInstall(entries);
  // Barva podle ikon v sadě (převládající odstín), u pestré sady barva kolekce
  const { color } = useCollectionPalette(entries, story.color);
  // Odstín barvy podle tématu (ve světlém jako dlaždice ikon)
  const { style: tint, to: shade, ink, pattern } = tintOf(color);
  const title = localize(story.title, language);

  return (
    <article
      // Detail kolekce ve stejné barvě jako karta
      onClick={() => openCollection({ ...story, color })}
      className={cn(
        "tint-surface group relative flex min-h-[440px] cursor-pointer flex-col justify-end overflow-hidden rounded-3xl shadow-card transition-[box-shadow,transform] duration-300 hover:shadow-card-hover active:scale-[0.99]",
        className,
      )}
      style={{ ...tint, transition: `${COLOR_TRANSITION}, box-shadow 300ms, transform 300ms` }}
    >
      <Doodles seedKey={story.id} category={entries[0]?.categories[0]} ink={pattern} cols={5} rows={4} opacity={0.12} />
      {paging && <CardPager {...paging} ink={ink} />}

      {/* Tlumí vzorek pod textem, za ikonami – barva pozadí s maskou, ať se barva mění plynule spolu s kartou */}
      <div
        aria-hidden
        className="absolute inset-x-0 bottom-0 h-3/5"
        style={{ backgroundColor: shade, maskImage: "linear-gradient(to top, black 45%, transparent)", transition: COLOR_TRANSITION }}
      />

      {/* Grafika: tři ikony z kolekce (klik otevře detail kolekce jako zbytek karty). Zabírá místo nad
          textem, delší text kartu prodlouží – ikony ho nikdy nepřekryjí. */}
      <div aria-hidden className="@container relative min-h-56 flex-1">
        {entries.slice(0, FLOATING.length).map((e, i) => {
          const pos = FLOATING[i];
          return (
            <div
              key={e.id}
              className={cn("absolute", pos.narrowHidden && "@max-[17.75rem]:hidden")}
              style={{ left: pos.left, top: pos.top, transform: `rotate(${pos.rotate}deg)` }}
            >
              <PackageIcon id={e.id} name={e.name} iconUrl={e.iconUrl} size={pos.size} className="icon-lifted" />
            </div>
          );
        })}
      </div>

      {/* Nadpis je tlačítko kvůli klávesnici a čtečkám obrazovky; myší se klikne kamkoli na kartu */}
      <div className="relative px-6 pb-5">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={t("collection.open", { name: title })}
          className="cursor-pointer rounded-xl text-left outline-none focus-visible:ring-4 focus-visible:ring-black/20"
        >
          <StoryText eyebrow={localize(story.eyebrow, language)} title={title} subtitle={localize(story.subtitle, language)} ink={ink} />
        </button>
      </div>

      {/* Spodní lišta: ikony aplikací + Instalovat vše. Počet ikon podle šířky lišty (container
          query) – čtyři, v užší kartě dvě a v nejužší žádná, ať tlačítko vždy pojme celý text. */}
      <div
        className="@container relative flex items-center gap-3 px-5 py-4 backdrop-blur-sm"
        style={{ background: glass(ink, 10), borderTop: `1px solid ${glass(ink, 12)}`, color: ink }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 @max-[15rem]:hidden">
          {entries.slice(0, MAX_ICONS).map((e, i) => (
            <Link
              key={e.id}
              to={detailUrl(e.id)}
              title={e.name}
              onClick={(event) => event.stopPropagation()}
              className={cn("shrink-0 rounded-lg transition-opacity hover:opacity-80", i >= NARROW_ICONS && "@max-[19rem]:hidden")}
            >
              <PackageIcon id={e.id} name={e.name} iconUrl={e.iconUrl} size={28} />
            </Link>
          ))}
          <MoreIcons entries={entries} shown={MAX_ICONS} className="@max-[19rem]:hidden" />
          <MoreIcons entries={entries} shown={NARROW_ICONS} className="@min-[19rem]:hidden" />
        </div>
        {pending.length > 0 ? (
          <button
            type="button"
            onClick={(event) => {
              // Instaluje rovnou – detail kolekce se neotevře
              event.stopPropagation();
              installAll();
            }}
            className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold whitespace-nowrap transition-opacity hover:opacity-80"
            style={{ background: glass(ink, 18) }}
          >
            <Download className="size-3.5 shrink-0" />
            {t("home.installAll", { count: pending.length })}
          </button>
        ) : (
          <span className="ml-auto inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold whitespace-nowrap opacity-80">
            <Check className="size-4" />
            {t("home.allInstalled")}
          </span>
        )}
      </div>
    </article>
  );
}

/** „+N“ za ikonami kolekce – kolik aplikací se do lišty nevešlo. */
function MoreIcons({ entries, shown, className }: { entries: CatalogEntry[]; shown: number; className?: string }) {
  if (entries.length <= shown) return null;
  return (
    <span title={entries.slice(shown).map((e) => e.name).join(", ")} className={cn("ml-1 shrink-0 text-xs font-semibold tabular-nums opacity-80", className)}>
      +{entries.length - shown}
    </span>
  );
}
