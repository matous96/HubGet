/**
 * Řazení a filtr recenzí v detailu aplikace (jako App Store: „Nejnovější / Nejpříznivější /
 * Nejkritičtější“, Google Play: filtr podle počtu hvězdiček kliknutím na histogram a řazení
 * „Nejužitečnější“ podle hlasů).
 * Server vrací vlastní recenzi první a pak od nejnovější – výchozí pořadí ho zachová.
 */
import type { Review } from "@/services/reviews";

export const REVIEW_SORTS = ["recent", "helpful", "favorable", "critical"] as const;
export type ReviewSort = (typeof REVIEW_SORTS)[number];

const time = (r: Review) => Date.parse(r.date) || 0;

/**
 * Recenze seřazené a případně jen s `stars` hvězdičkami (null = všechny).
 * `helpful` = počty hlasů „Užitečná“ podle id recenze (řazení „Nejužitečnější“).
 */
export function sortReviews(list: readonly Review[], sort: ReviewSort, stars: number | null, helpful?: ReadonlyMap<string, { count: number }>): Review[] {
  const shown = stars === null ? [...list] : list.filter((r) => r.rating === stars);
  if (sort === "recent") return shown;
  if (sort === "helpful") {
    const votes = (r: Review) => helpful?.get(r.id)?.count ?? 0;
    return shown.sort((a, b) => votes(b) - votes(a) || time(b) - time(a));
  }
  const dir = sort === "favorable" ? -1 : 1;
  return shown.sort((a, b) => dir * (a.rating - b.rating) || time(b) - time(a));
}
