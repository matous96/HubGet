/**
 * Sekce „Hodnocení a recenze“ v detailu balíčku (styl App Store):
 * průměr + počet, histogram (kliknutím filtr podle hvězdiček), police recenzí s řazením
 * (nejnovější – vlastní první, nejužitečnější, nejpříznivější, nejkritičtější – lib/reviewSort),
 * hlas „Užitečná recenze“ (jen s migrací review_helpful – bez ní se hlasování neukáže),
 * hodnocení kliknutím, napsání / úprava / smazání vlastní recenze,
 * nahlášení cizí recenze a odkaz na podporu.
 */
import { useMutation, useQuery } from "@tanstack/react-query";
import { CircleHelp, Flag, FlaskConical, SquarePen, Star, ThumbsUp, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { queryClient, queryKeys } from "@/app/queryClient";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Shelf } from "@/components/ui/Shelf";
import { StarInput, Stars } from "@/components/ui/Stars";
import { REVIEW_SORTS, sortReviews, type ReviewSort } from "@/lib/reviewSort";
import { cn, formatRelative } from "@/lib/utils";
import { publicName } from "@/services/auth";
import { reviews, type Helpful, type RatingSummary, type ReportReason, type Review, type ReviewDraft } from "@/services/reviews";
import { useAuth } from "@/store/auth";
import { useSettings } from "@/store/settings";
import { useToasts } from "@/store/toasts";
import type { CatalogEntry } from "@/types";
import { MaintainerLink, ReplyBlock, useReviewReplies } from "./DeveloperReplies";

/** Ve vývojovém režimu jde sekci s ukázkovými daty zapnout (vyzkoušení rozhraní bez Supabase). */
function devSampleReviews(): boolean {
  try {
    return import.meta.env.DEV && localStorage.getItem("unibox-dev-sample-reviews") === "1";
  } catch {
    return false;
  }
}

/** Zobrazovat hodnocení? Jen se skutečnými daty (Supabase), ne s ukázkovými. */
export const ratingsEnabled = !reviews.isSample || devSampleReviews();

const REPORT_REASONS: ReportReason[] = ["spam", "offensive", "offtopic", "other"];
const PROVIDER_LABEL = { github: "GitHub", microsoft: "Microsoft", google: "Google" } as const;

/** Souhrn hodnocení balíčku (sdílí ho i pruh s údaji v hlavičce). */
export function useRatingSummary(entry: CatalogEntry) {
  return useQuery({
    queryKey: queryKeys.ratingSummary(entry.id),
    queryFn: () => reviews.getSummary(entry.id, entry.popularity),
    enabled: ratingsEnabled,
  });
}

const NO_SUMMARIES = new Map<string, RatingSummary>();

/** Souhrny všech hodnocených aplikací – jeden požadavek pro všechny karty. */
export function useRatingSummaries(): Map<string, RatingSummary> {
  const { data } = useQuery({
    queryKey: queryKeys.ratingSummaries,
    queryFn: () => reviews.getAllSummaries(),
    enabled: ratingsEnabled,
    staleTime: 5 * 60_000,
  });
  return data ?? NO_SUMMARIES;
}

/** Formátování průměru („4,8“) a počtu („22 tis.“) podle jazyka. */
export function useRatingFormat() {
  const language = useSettings((s) => s.language);
  return {
    average: (n: number) => n.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    count: (n: number) => new Intl.NumberFormat(language, { notation: "compact" }).format(n),
  };
}

export function RatingsSection({ entry }: { entry: CatalogEntry }) {
  const { t } = useTranslation();
  const fmt = useRatingFormat();
  const toast = useToasts((s) => s.push);
  const requireAuth = useAuth((s) => s.requireAuth);
  const userId = useAuth((s) => s.user?.id);
  const [writing, setWriting] = useState(false);
  /** Kliknuto na Napsat recenzi – formulář se otevře, až se načte dosavadní. */
  const [wantsToWrite, setWantsToWrite] = useState(false);
  // Odkaz „Napsat recenzi“ z výzvy k hodnocení na Domů (?review=write) – rovnou otevřít psaní
  const [params, setParams] = useSearchParams();
  const section = useRef<HTMLElement>(null);
  const [reading, setReading] = useState<Review | null>(null);
  const withText = reviews.supportsText;
  // Řazení a filtr podle hvězdiček (kliknutí na řádek histogramu)
  const [sort, setSort] = useState<ReviewSort>("recent");
  const [stars, setStars] = useState<number | null>(null);

  const { data: summary, isError: summaryFailed, refetch: retrySummary, isFetching: retrying } = useRatingSummary(entry);
  const { data: list } = useQuery({
    queryKey: queryKeys.reviews(entry.id),
    queryFn: () => reviews.getReviews(entry.id),
    enabled: withText,
  });
  // Hlasy „Užitečná“ (migrace review_helpful); chyba = služba je nemá → bez hlasování a řazení podle nich
  const helpfulKey = ["review-helpful", entry.id, userId ?? null] as const;
  const { data: helpful } = useQuery({
    queryKey: helpfulKey,
    queryFn: () => reviews.getHelpful(entry.id),
    enabled: withText,
    retry: false,
    staleTime: 60_000,
  });
  const sorts = REVIEW_SORTS.filter((v) => v !== "helpful" || helpful);
  // „Nejužitečnější“ ze všech recenzí, ne jen z posledních načtených
  const { data: helpfulList } = useQuery({
    // Pod klíčem recenzí – obnoví se se všemi recenzemi aplikace (nová, smazaná, nahlášená)
    queryKey: [...queryKeys.reviews(entry.id), "helpful", userId ?? null],
    queryFn: () => reviews.getHelpfulReviews(entry.id),
    enabled: withText && !!helpful && sort === "helpful",
    retry: false,
  });
  const source = sort === "helpful" && helpfulList ? helpfulList : list;
  const shown = useMemo(() => sortReviews(source ?? [], sort, stars, helpful), [source, sort, stars, helpful]);
  const { data: mine, isFetching: mineLoading, isError: mineFailed, refetch: retryMine } = useQuery({
    queryKey: queryKeys.myReview(entry.id, userId),
    queryFn: () => reviews.getMine(entry.id),
  });
  const startWriting = useCallback(() => requireAuth(() => setWantsToWrite(true), "review"), [requireAuth]);
  // Psaní otevřít až s načtenou dosavadní recenzí – formulář si text převezme jen při otevření
  // (hned po přihlášení nebo z Mých recenzí by byl prázdný a odesláním by ji přepsal)
  useEffect(() => {
    if (!wantsToWrite || (userId && mineLoading)) return;
    setWantsToWrite(false);
    // Mezitím se odhlásil
    if (!userId) return;
    if (!mineFailed) return setWriting(true);
    toast("error", t("reviews.loadFailed"));
    void retryMine();
  }, [wantsToWrite, userId, mineLoading, mineFailed, retryMine, toast, t]);
  useEffect(() => {
    if (params.get("review") !== "write" || !reviews.supportsText) return;
    setParams((p) => {
      p.delete("review");
      return p;
    }, { replace: true });
    section.current?.scrollIntoView({ block: "start" });
    startWriting();
  }, [params, setParams, startWriting]);
  // Odpovědi vývojářů u recenzí (Supabase – bez migrace komunity se nenačtou a nic se neukáže)
  const { data: replies } = useReviewReplies(entry.id, withText && !reviews.isSample);

  const saved = (message: string) => {
    toast("success", message);
    for (const key of [queryKeys.ratingSummary(entry.id), queryKeys.ratingSummaries, queryKeys.reviews(entry.id), ["my-review", entry.id], ["my-reviews"], ["my-review-status"], ["review-helpful", entry.id]]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
  const saveFailed = (error: unknown) => {
    console.error("Hodnocení se nepodařilo uložit:", error);
    toast("error", t("reviews.failed"));
  };
  const submit = useMutation({
    mutationFn: (draft: ReviewDraft) => reviews.submit(entry.id, draft),
    // Prázdný nadpis u dřívější recenze = smazání textu
    onSuccess: (_, draft) => saved(t(!draft.title && mine?.title ? "reviews.deleted" : "reviews.thanks")),
    onError: saveFailed,
  });
  // Hodnocení kliknutím: text dřívější recenze zůstane (i když se po přihlášení ještě nenačetla)
  const rate = useMutation({
    mutationFn: (rating: ReviewDraft["rating"]) => reviews.rate(entry.id, rating),
    onSuccess: () => saved(t("reviews.thanks")),
    onError: saveFailed,
  });

  const report = useMutation({
    mutationFn: ({ review, reason }: { review: Review; reason: ReportReason }) => reviews.report(review.id, reason),
    onSuccess: (_, { review }) => {
      toast("success", t("reviews.reportThanks"));
      setReading((current) => (current?.id === review.id ? { ...current, reported: true } : current));
      void queryClient.invalidateQueries({ queryKey: queryKeys.reviews(entry.id) });
    },
    onError: (error) => {
      console.error("Recenzi se nepodařilo nahlásit:", error);
      toast("error", t("reviews.reportFailed"));
    },
  });

  const vote = useMutation({
    mutationFn: (review: Review) => reviews.toggleHelpful(review.id),
    onSuccess: (voted, review) => {
      // Hned v UI, pak skutečné počty ze serveru
      queryClient.setQueryData<Map<string, Helpful>>(helpfulKey, (old) => {
        const next = new Map(old);
        const current = next.get(review.id) ?? { count: 0, voted: false };
        next.set(review.id, { count: Math.max(0, current.count + (voted === current.voted ? 0 : voted ? 1 : -1)), voted });
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["review-helpful", entry.id] });
    },
    onError: (error) => {
      console.error("Hlas se nepodařilo uložit:", error);
      toast("error", t("reviews.helpfulFailed"));
    },
  });

  return (
    <section ref={section} className="scroll-mt-6 border-t border-line pt-6">
      <div className="flex items-center gap-3">
        <h2 className="font-display text-2xl font-semibold">{t(withText ? "reviews.title" : "reviews.titleRatings")}</h2>
        {reviews.isSample && (
          <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">
            <FlaskConical className="size-3" />
            {t("reviews.sample")}
          </span>
        )}
      </div>

      {/* Průměr a histogram */}
      <div className="mt-3 mb-8 flex flex-wrap items-end justify-between gap-8">
        {!summary && summaryFailed ? (
          // Bez internetu nebo výpadek služby – ne věčné načítání ani „zatím bez hodnocení“
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-muted">{t("reviews.loadFailed")}</span>
            <Button variant="secondary" size="sm" disabled={retrying} onClick={() => void retrySummary()}>
              {t("reviews.retry")}
            </Button>
          </div>
        ) : !summary ? (
          // Načítání – místo velkého čísla jen obrys, ať se sekce neposkočí
          <span className="h-[75px] w-40 animate-pulse rounded-2xl bg-surface-2" />
        ) : summary.count > 0 ? (
          <div className="flex items-end gap-4">
            <span className="font-display text-[88px] leading-[0.85] font-semibold tracking-tight">{fmt.average(summary.average)}</span>
            <span className="pb-1 text-lg text-muted">{t("reviews.ratingsCount", { formatted: fmt.count(summary.count) })}</span>
          </div>
        ) : (
          // Bez hodnocení prázdné hvězdičky – pomlčka v písmu 88 px vypadala jako bílý obdélník
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Stars value={0} size={30} className="gap-1 text-fg" />
            <span className="text-lg text-muted">{t("reviews.noRatings")}</span>
          </div>
        )}
        {summary && summary.count > 0 && (
          <Histogram
            summary={summary}
            selected={withText && list && list.length > 0 ? stars : null}
            onSelect={withText && list && list.length > 0 ? (n) => setStars(stars === n ? null : n) : undefined}
          />
        )}
      </div>

      {/* Nejužitečnější recenze; bez hodnocení stačí výzva výše, druhé „buďte první“ by se opakovalo */}
      {withText &&
        (list && list.length > 0 ? (
          <Shelf
            title={stars === null ? t("reviews.listTitle") : t("reviews.listTitleStars", { count: stars })}
            action={
              <span className="flex items-center gap-2">
                {stars !== null && (
                  <button type="button" onClick={() => setStars(null)} className="text-sm font-semibold text-accent hover:underline">
                    {t("reviews.showAll")}
                  </button>
                )}
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as ReviewSort)}
                  aria-label={t("reviews.sortLabel")}
                  className="h-8 cursor-pointer rounded-full border border-line bg-surface-2 px-3 text-sm outline-none focus:border-accent/50"
                >
                  {sorts.map((v) => (
                    <option key={v} value={v}>
                      {t(`reviews.sort.${v}`)}
                    </option>
                  ))}
                </select>
              </span>
            }
          >
            {shown.length > 0 ? (
              shown.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  replied={!!replies?.has(review.id)}
                  helpful={helpful?.get(review.id)?.count ?? 0}
                  onOpen={() => setReading(review)}
                />
              ))
            ) : (
              <p className="py-6 text-sm text-muted">{t("reviews.noneWithStars", { count: stars ?? 0 })}</p>
            )}
          </Shelf>
        ) : (
          list && !!summary?.count && <p className="mb-8 text-sm text-muted">{t("reviews.noReviews")}</p>
        ))}

      {/* Hodnocení kliknutím + akce */}
      <div className="mb-10 flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex items-center gap-4">
          {/* Po hlasování „Vaše hodnocení“ – kliknutím jde hlas změnit */}
          <span className="text-sm font-semibold">{mine ? t("reviews.yourRating") : t("reviews.rateByClick")}</span>
          <StarInput
            value={mine?.rating ?? 0}
            // Hodnotit mohou jen přihlášení – po přihlášení se hodnocení rovnou uloží
            onChange={(n) => requireAuth(() => rate.mutate(n), "review")}
            label={(n) => t("reviews.starLabel", { count: n })}
          />
        </div>
        <div className="ml-auto flex flex-wrap justify-end gap-3">
          {withText && (
            <Button variant="secondary" size="lg" className="min-w-52" onClick={startWriting}>
              <SquarePen className="size-4" />
              {mine?.title ? t("reviews.edit") : t("reviews.write")}
            </Button>
          )}
          {entry.supportUrl && (
            <a
              href={entry.supportUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-11 min-w-52 items-center justify-center gap-2 rounded-full border border-line bg-surface-2 px-6 text-sm font-semibold transition-colors hover:bg-surface-3"
            >
              <CircleHelp className="size-4" />
              {t("reviews.support")}
            </a>
          )}
        </div>
        {/* Vývojář aplikace může po schválení odpovídat na recenze */}
        {withText && !reviews.isSample && (
          <div className="w-full">
            <MaintainerLink entry={entry} />
          </div>
        )}
      </div>

      <WriteReviewDialog
        open={writing}
        initial={mine ?? null}
        appName={entry.name}
        onClose={() => setWriting(false)}
        onSubmit={(draft) => {
          submit.mutate(draft);
          setWriting(false);
        }}
      />

      <Modal
        open={reading !== null}
        onClose={() => setReading(null)}
        title={reading?.title || t("reviews.title")}
        className="max-w-xl"
        footer={
          reading &&
          !reading.mine && (
            <ReportReview
              key={reading.id}
              review={reading}
              pending={report.isPending}
              onReport={(reason) => requireAuth(() => report.mutate({ review: reading, reason }), "review")}
            />
          )
        }
      >
        {reading && (
          <>
            <ReviewMeta review={reading} />
            <p className="mt-3 text-sm leading-7 whitespace-pre-line select-text">{reading.body}</p>
            {!reviews.isSample && <ReplyBlock key={reading.id} appId={entry.id} reviewId={reading.id} reply={replies?.get(reading.id)} />}
            {helpful && (
              <HelpfulVote
                review={reading}
                helpful={helpful.get(reading.id) ?? { count: 0, voted: false }}
                pending={vote.isPending}
                onVote={() => requireAuth(() => vote.mutate(reading), "review")}
              />
            )}
          </>
        )}
      </Modal>
    </section>
  );
}

/** Pruhy s počty hodnocení 5 → 1 hvězdička. */
/**
 * Histogram hodnocení. S `onSelect` je každý řádek tlačítko – filtr recenzí podle počtu
 * hvězdiček (opětovné kliknutí filtr zruší).
 */
function Histogram({ summary, selected, onSelect }: { summary: RatingSummary; selected: number | null; onSelect?: (stars: number) => void }) {
  const { t } = useTranslation();
  const max = Math.max(...summary.histogram, 1);
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5" aria-hidden={!onSelect} role={onSelect ? "group" : undefined} aria-label={onSelect ? t("reviews.filterLabel") : undefined}>
      {summary.histogram.map((n, i) => {
        const starsHere = 5 - i;
        const row = (
          <>
            {/* Jen vyplněné hvězdičky, zarovnané doprava */}
            <span className="flex w-16 justify-end gap-px text-fg/70">
              {Array.from({ length: 5 - i }, (_, k) => (
                <Star key={k} className="size-2.5" fill="currentColor" strokeWidth={0} />
              ))}
            </span>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-surface-3">
              <span className={cn("block h-full rounded-full", selected === starsHere ? "bg-(--accent)" : "bg-fg/70")} style={{ width: `${(n / max) * 100}%` }} />
            </span>
          </>
        );
        return onSelect ? (
          <button
            key={i}
            type="button"
            aria-pressed={selected === starsHere}
            aria-label={t("reviews.filterStars", { count: starsHere, ratings: t("reviews.ratingsN", { count: n }) })}
            onClick={() => onSelect(starsHere)}
            className={cn("-mx-1.5 flex items-center gap-3 rounded-md px-1.5 py-0.5 hover:bg-surface-2", selected === starsHere && "bg-surface-2")}
          >
            {row}
          </button>
        ) : (
          <div key={i} className="flex items-center gap-3">
            {row}
          </div>
        );
      })}
    </div>
  );
}

function ReviewMeta({ review }: { review: Review }) {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  // U vlastní recenze jméno přihlášeného uživatele
  const user = useAuth((s) => s.user);
  return (
    <div className="flex items-center gap-2 text-sm text-muted">
      <Stars value={review.rating} size={13} className="text-fg/80" />
      <span>
        {formatRelative(review.date, language)} · {review.mine ? (user ? publicName(user) : t("reviews.you")) : review.author}
      </span>
    </div>
  );
}

function ReviewCard({ review, replied, helpful, onOpen }: { review: Review; replied: boolean; helpful: number; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex h-56 w-[380px] shrink-0 cursor-pointer snap-start flex-col rounded-2xl bg-surface-2 p-5 text-left transition-colors hover:bg-surface-3",
        review.mine && "ring-2 ring-accent/40",
      )}
    >
      <p className="truncate text-base font-semibold">{review.title || "—"}</p>
      <div className="mt-1.5">
        <ReviewMeta review={review} />
      </div>
      <p className="mt-2 line-clamp-5 text-sm leading-6 text-muted">{review.body}</p>
      {(replied || helpful > 0) && (
        <p className="mt-auto flex items-center gap-3 pt-2 text-xs">
          {helpful > 0 && (
            <span className="inline-flex items-center gap-1 text-muted">
              <ThumbsUp className="size-3" aria-hidden />
              {t("reviews.helpfulCount", { count: helpful })}
            </span>
          )}
          {replied && <span className="font-semibold text-accent">{t("devReplies.hasReply")}</span>}
        </p>
      )}
    </button>
  );
}

/** „Byla tato recenze užitečná?“ – u cizí recenze hlas (druhé kliknutí ho vezme zpět), u vlastní jen počet. */
function HelpfulVote({ review, helpful, pending, onVote }: { review: Review; helpful: Helpful; pending: boolean; onVote: () => void }) {
  const { t } = useTranslation();
  if (review.mine) {
    return helpful.count > 0 ? (
      <p className="mt-4 flex items-center gap-1.5 border-t border-line pt-3 text-sm text-muted">
        <ThumbsUp className="size-3.5" aria-hidden />
        {t("reviews.helpfulMine", { count: helpful.count })}
      </p>
    ) : null;
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
      <span className="text-muted">{t("reviews.helpfulAsk")}</span>
      <Button variant={helpful.voted ? "primary" : "secondary"} size="sm" aria-pressed={helpful.voted} disabled={pending} onClick={onVote}>
        <ThumbsUp className="size-3.5" />
        {t("reviews.helpfulYes")}
        {helpful.count > 0 && <span className="tabular-nums opacity-80">· {helpful.count}</span>}
      </Button>
    </div>
  );
}

/** Nahlášení cizí recenze: tlačítko, po kliknutí výběr důvodu. */
function ReportReview({ review, pending, onReport }: { review: Review; pending: boolean; onReport: (reason: ReportReason) => void }) {
  const { t } = useTranslation();
  const [choosing, setChoosing] = useState(false);

  if (review.reported) {
    return (
      <span className="mr-auto inline-flex items-center gap-1.5 text-sm text-muted">
        <Flag className="size-3.5" />
        {t("reviews.reported")}
      </span>
    );
  }
  if (!choosing) {
    return (
      <Button variant="ghost" size="sm" className="mr-auto" onClick={() => setChoosing(true)}>
        <Flag className="size-3.5" />
        {t("reviews.report")}
      </Button>
    );
  }
  return (
    <div className="mr-auto flex flex-col gap-2">
      <p className="text-sm font-medium">{t("reviews.reportWhy")}</p>
      <div className="flex flex-wrap gap-1.5">
        {REPORT_REASONS.map((reason) => (
          <Button key={reason} variant="secondary" size="sm" disabled={pending} onClick={() => onReport(reason)}>
            {t(`reviews.reason.${reason}`)}
          </Button>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setChoosing(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}

interface WriteReviewDialogProps {
  open: boolean;
  initial: ReviewDraft | null;
  appName: string;
  onClose: () => void;
  onSubmit: (draft: ReviewDraft) => void;
}

/** Dialog pro napsání / úpravu vlastní recenze. */
function WriteReviewDialog({ open, initial, appName, onClose, onSubmit }: WriteReviewDialogProps) {
  const { t } = useTranslation();
  const user = useAuth((s) => s.user);
  const [rating, setRating] = useState<number>(initial?.rating ?? 0);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [body, setBody] = useState(initial?.body ?? "");
  const [lastOpen, setLastOpen] = useState(open);

  // Při každém otevření načíst aktuální hodnoty (bez efektu – úprava stavu během renderu).
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setRating(initial?.rating ?? 0);
      setTitle(initial?.title ?? "");
      setBody(initial?.body ?? "");
    }
  }

  const valid = rating > 0 && title.trim().length > 0;
  const inputClass =
    "w-full rounded-xl border border-line bg-surface-2 px-3.5 py-2.5 text-sm outline-none transition-shadow placeholder:text-muted focus:border-accent/50 focus:ring-4 focus:ring-accent/15";

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${t("reviews.write")} – ${appName}`}
      footer={
        <>
          {/* Smazat jde jen text – hvězdičky zůstanou */}
          {initial?.title && (
            <Button variant="ghost" className="mr-auto text-danger" onClick={() => onSubmit({ rating: initial.rating, title: "", body: "" })}>
              <Trash2 className="size-4" />
              {t("reviews.delete")}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            {t("package.cancel")}
          </Button>
          <Button
            disabled={!valid}
            onClick={() => onSubmit({ rating: rating as ReviewDraft["rating"], title: title.trim(), body: body.trim() })}
          >
            {t("reviews.submit")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex justify-center py-2">
          <StarInput value={rating} onChange={setRating} size={34} label={(n) => t("reviews.starLabel", { count: n })} />
        </div>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t("reviews.formTitle")}
          maxLength={80}
          className={inputClass}
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={t("reviews.formBody")}
          rows={6}
          maxLength={2000}
          className={cn(inputClass, "resize-none select-text")}
        />
        {user && (
          <p className="text-xs text-muted">{t("reviews.publicName", { name: publicName(user), provider: PROVIDER_LABEL[user.provider] })}</p>
        )}
      </div>
    </Modal>
  );
}
