/**
 * Moje recenze (jako „Hodnocení a recenze“ v profilu Google Play): všechna hodnocení a recenze
 * přihlášeného uživatele na jednom místě – úprava (detail aplikace s otevřeným psaním),
 * smazání, kolika lidem recenze pomohla (migrace review_helpful) a odpovědi vývojářů
 * (migrace komunity). Bez těch migrací se dané údaje jen neukážou.
 */
import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import { BadgeCheck, EyeOff, MessageSquareText, SquarePen, ThumbsUp, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { queryClient, queryKeys } from "@/app/queryClient";
import { PackageIcon } from "@/components/package/PackageIcon";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { EmptyState, PageHeader, Spinner } from "@/components/ui/States";
import { Stars } from "@/components/ui/Stars";
import { parseSourceKey, useCatalogIndex } from "@/hooks/usePackages";
import { formatRelative } from "@/lib/utils";
import { communityAvailable, reviewReplies } from "@/services/community";
import { reviews, type MyReview } from "@/services/reviews";
import { useAuth } from "@/store/auth";
import { useSettings } from "@/store/settings";
import { useToasts } from "@/store/toasts";

/** Pro kolik aplikací se ptát na odpovědi vývojářů (každá aplikace = jeden dotaz). */
const REPLIES_LIMIT = 30;

const detailUrl = (appId: string) => `/package/${encodeURIComponent(appId)}`;

export function MyReviewsPage() {
  const { t } = useTranslation();
  const language = useSettings((s) => s.language);
  const user = useAuth((s) => s.user);
  const requireAuth = useAuth((s) => s.requireAuth);
  const toast = useToasts((s) => s.push);
  const navigate = useNavigate();
  const catalog = useCatalogIndex();
  const [deleting, setDeleting] = useState<MyReview | null>(null);

  // Vždy čerstvě – recenze se mění i v detailu aplikace a ve výzvě k hodnocení na Domů
  const { data: list, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-reviews", user?.id ?? null],
    queryFn: () => reviews.getAllMine(),
    enabled: !!user,
    staleTime: 0,
  });
  // Hlasy a skrytí po nahlášeních (migrace review_helpful; bez ní jen skrytí správcem)
  const { data: status } = useQuery({
    queryKey: ["my-review-status", user?.id ?? null],
    queryFn: () => reviews.getMyStatus(),
    enabled: !!user && !!list?.some((r) => r.title),
    staleTime: 0,
    retry: false,
  });
  // Odpovědi vývojářů – stejný klíč jako v detailu aplikace (DeveloperReplies)
  const replyApps = useMemo(() => [...new Set((list ?? []).filter((r) => r.title).map((r) => r.appId))].slice(0, REPLIES_LIMIT), [list]);
  const replies = useQueries({
    queries: replyApps.map((appId) => ({
      queryKey: ["review-replies", appId],
      queryFn: () => reviewReplies(appId),
      enabled: !reviews.isSample && communityAvailable(),
      staleTime: 5 * 60_000,
      retry: false,
    })),
    combine: (results) => new Map(results.flatMap((r) => [...(r.data ?? new Map()).entries()])),
  });

  const remove = useMutation({
    mutationFn: (review: MyReview) => reviews.remove(review.appId),
    onSuccess: (_, review) => {
      toast("success", t("myReviews.deleted"));
      for (const key of [["my-reviews"], ["my-review-status"], queryKeys.ratingSummary(review.appId), queryKeys.ratingSummaries, queryKeys.reviews(review.appId), ["my-review", review.appId], ["review-helpful", review.appId]]) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
    onError: (error) => {
      console.error("Hodnocení se nepodařilo smazat:", error);
      toast("error", t("myReviews.deleteFailed"));
    },
  });

  // Úprava v detailu aplikace: formulář hned s dosavadním textem (detail ho jinak teprve načítá)
  const edit = (review: MyReview) => {
    queryClient.setQueryData(queryKeys.myReview(review.appId, user?.id), { rating: review.rating, title: review.title, body: review.body });
    navigate(`${detailUrl(review.appId)}?review=write`);
  };

  const appName = (appId: string) => catalog.get(appId)?.name ?? parseSourceKey(appId)?.packageId ?? appId;
  const withText = (list ?? []).filter((r) => r.title).length;

  return (
    <>
      <PageHeader
        title={t("myReviews.title")}
        subtitle={list?.length ? t("myReviews.subtitle", { count: list.length, reviews: t("myReviews.reviewsN", { count: withText }) }) : t("myReviews.intro")}
      />
      {!user ? (
        <EmptyState
          icon={MessageSquareText}
          message={t("myReviews.signIn")}
          action={<Button onClick={() => requireAuth(() => undefined, "review")}>{t("auth.signIn")}</Button>}
        />
      ) : isLoading ? (
        <div className="flex justify-center py-20">
          <Spinner />
        </div>
      ) : isError ? (
        <EmptyState
          icon={MessageSquareText}
          message={t("myReviews.loadFailed")}
          action={
            <Button variant="secondary" onClick={() => void refetch()}>
              {t("reviews.retry")}
            </Button>
          }
        />
      ) : !list?.length ? (
        <EmptyState icon={MessageSquareText} message={t("myReviews.empty")} />
      ) : (
        <ul className="flex max-w-3xl flex-col gap-4">
          {list.map((review) => {
            const entry = catalog.get(review.appId);
            const reply = replies.get(review.id);
            const votes = status?.get(review.id)?.helpful ?? 0;
            const hidden = status?.get(review.id)?.hidden ?? review.hidden;
            return (
              <li key={review.id} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <div className="flex flex-wrap items-start gap-3">
                  <Link to={detailUrl(review.appId)} className="shrink-0" tabIndex={-1} aria-hidden>
                    <PackageIcon id={review.appId} name={appName(review.appId)} iconUrl={entry?.iconUrl ?? null} size={44} />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <Link to={detailUrl(review.appId)} className="block truncate font-semibold hover:underline">
                      {appName(review.appId)}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                      <Stars value={review.rating} size={13} className="text-fg/80" />
                      <span>{formatRelative(review.date, language)}</span>
                      {hidden && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          <EyeOff className="size-3" aria-hidden />
                          {t("myReviews.hidden")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="secondary" size="sm" onClick={() => edit(review)}>
                      <SquarePen className="size-3.5" />
                      {t(review.title ? "myReviews.edit" : "myReviews.addText")}
                    </Button>
                    <Button variant="ghost" size="sm" aria-label={t("myReviews.deleteOf", { name: appName(review.appId) })} onClick={() => setDeleting(review)}>
                      <Trash2 className="size-3.5" />
                      {t("myReviews.delete")}
                    </Button>
                  </div>
                </div>
                {review.title && (
                  <div className="mt-3">
                    <p className="font-semibold">{review.title}</p>
                    {review.body && <p className="mt-1 text-sm leading-6 whitespace-pre-line text-muted select-text">{review.body}</p>}
                  </div>
                )}
                {votes > 0 && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-muted">
                    <ThumbsUp className="size-3" aria-hidden />
                    {t("reviews.helpfulMine", { count: votes })}
                  </p>
                )}
                {reply && (
                  <div className="mt-3 rounded-xl border border-line bg-surface-2 p-3">
                    <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold">
                      <BadgeCheck className="size-3.5 text-accent" aria-hidden />
                      {t("devReplies.title", { author: reply.author })}
                      <span className="font-normal text-muted">· {formatRelative(reply.updatedAt, language)}</span>
                    </p>
                    <p className="text-sm leading-6 whitespace-pre-line select-text">{reply.body}</p>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Modal
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t("myReviews.confirmTitle")}
        className="max-w-md"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={remove.isPending}
              onClick={() => {
                if (deleting) remove.mutate(deleting);
                setDeleting(null);
              }}
            >
              <Trash2 className="size-4" />
              {t("myReviews.delete")}
            </Button>
          </>
        }
      >
        {deleting && <p className="text-sm">{t(deleting.title ? "myReviews.confirmText" : "myReviews.confirmRating", { name: appName(deleting.appId) })}</p>}
      </Modal>
    </>
  );
}
