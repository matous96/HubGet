/**
 * Stránky aplikace. Domů je součástí hlavního souboru, ostatní se načtou až při otevření –
 * start nečte kód stránek, které uživatel neotevře. Dokud se nová stránka načítá, zůstává
 * vidět ta předchozí (Suspense v Layout.tsx a přechody React Routeru).
 */
import { createElement, lazy, type ComponentType } from "react";
import { whenQuiet } from "@/lib/quiet";

const loaders: (() => Promise<unknown>)[] = [];
/** Stránky, jejichž kód se nepodařilo načíst – React.lazy si neúspěch pamatuje napořád. */
const failed = new Set<() => void>();

function page<K extends string>(name: K, load: () => Promise<Record<K, ComponentType>>) {
  loaders.push(load);
  const create = () =>
    lazy(async () => {
      try {
        return { default: (await load())[name] };
      } catch (error) {
        failed.add(renew);
        throw error;
      }
    });
  let current = create();
  const renew = () => {
    current = create();
  };
  return () => createElement(current);
}

/** „Zkusit znovu“ na spadlé stránce: kód, který se nenačetl, se stáhne znovu. */
export function retryFailedPages() {
  for (const renew of failed) renew();
  failed.clear();
}

export { HomePage } from "@/pages/HomePage";
export const PackageDetailPage = page("PackageDetailPage", () => import("@/pages/PackageDetailPage"));
export const SearchPage = page("SearchPage", () => import("@/pages/SearchPage"));
export const InstalledPage = page("InstalledPage", () => import("@/pages/InstalledPage"));
export const SettingsPage = page("SettingsPage", () => import("@/pages/SettingsPage"));
export const CategoriesPage = page("CategoriesPage", () => import("@/pages/CategoriesPage"));
export const CategoryPage = page("CategoryPage", () => import("@/pages/CategoryPage"));
export const TopChartsPage = page("TopChartsPage", () => import("@/pages/TopChartsPage"));
export const NewPage = page("NewPage", () => import("@/pages/NewPage"));
export const PreviousPage = page("PreviousPage", () => import("@/pages/PreviousPage"));
export const PublisherPage = page("PublisherPage", () => import("@/pages/PublisherPage"));
export const EditorsChoicePage = page("EditorsChoicePage", () => import("@/pages/EditorsChoicePage"));
export const MyReviewsPage = page("MyReviewsPage", () => import("@/pages/MyReviewsPage"));
export const NewPcPage = page("NewPcPage", () => import("@/pages/NewPcPage"));
export const YearPage = page("YearPage", () => import("@/pages/YearPage"));
export const RequestsPage = page("RequestsPage", () => import("@/pages/RequestsPage"));
export const RecentPage = page("RecentPage", () => import("@/pages/RecentPage"));
export const OverviewPage = page("OverviewPage", () => import("@/pages/OverviewPage"));
export const FavoritesPage = page("FavoritesPage", () => import("@/pages/FavoritesPage"));
export const BundlesPage = page("BundlesPage", () => import("@/pages/BundlesPage"));
export const SharedBundlePage = page("SharedBundlePage", () => import("@/pages/SharedBundlePage"));
export const StartupPage = page("StartupPage", () => import("@/pages/StartupPage"));
export const OpenWithPage = page("OpenWithPage", () => import("@/pages/OpenWithPage"));
export const ComparePage = page("ComparePage", () => import("@/pages/ComparePage"));
export const PublishPage = page("PublishPage", () => import("@/pages/PublishPage"));
export const PublishWingetPage = page("PublishWingetPage", () => import("@/pages/PublishWingetPage"));
export const AboutPage = page("AboutPage", () => import("@/pages/AboutPage"));
export const LogsPage = page("LogsPage", () => import("@/pages/LogsPage"));
export const HelpPage = page("HelpPage", () => import("@/pages/HelpPage"));
export const CommandsPage = page("CommandsPage", () => import("@/pages/CommandsPage"));

/** Načte ostatní stránky dopředu, až uživatel chvíli nic nedělá – první otevření pak nečeká. */
export async function preloadPages() {
  await whenQuiet();
  for (const load of loaders) await load().catch(() => undefined);
}
