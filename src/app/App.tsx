import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useParams } from "react-router";
import { Layout } from "./Layout";
import {
  AboutPage,
  BundlesPage,
  CategoriesPage,
  CategoryPage,
  CommandsPage,
  ComparePage,
  EditorsChoicePage,
  FavoritesPage,
  HelpPage,
  HomePage,
  InstalledPage,
  LogsPage,
  MyReviewsPage,
  NewPage,
  NewPcPage,
  OpenWithPage,
  OverviewPage,
  PackageDetailPage,
  PreviousPage,
  PublishPage,
  PublishWingetPage,
  PublisherPage,
  RecentPage,
  RequestsPage,
  SearchPage,
  SettingsPage,
  SharedBundlePage,
  StartupPage,
  TopChartsPage,
  YearPage,
  preloadPages,
} from "./pages";
import { queryClient } from "./queryClient";

/** Přesměrování sdíleného odkazu na detail aplikace. */
function SharedAppRedirect() {
  const { packageId = "" } = useParams();
  return <Navigate to={`/package/${encodeURIComponent(packageId)}`} replace />;
}

/**
 * Kořen aplikace. HashRouter je zvolen kvůli Tauri – adresy typu
 * index.html#/installed fungují bez jakékoli konfigurace serveru.
 */
export function App() {
  useEffect(() => void preloadPages(), []);
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<HomePage />} />
            <Route path="categories" element={<CategoriesPage />} />
            <Route path="categories/:categoryId" element={<CategoryPage />} />
            <Route path="package/:packageId" element={<PackageDetailPage />} />
            {/* Sdílené odkazy (unibox://app/<id>, web …/app/<id>) vedou na detail aplikace */}
            <Route path="app/:packageId" element={<SharedAppRedirect />} />
            <Route path="top" element={<TopChartsPage />} />
            <Route path="new" element={<NewPage />} />
            <Route path="previous" element={<PreviousPage />} />
            <Route path="publisher/:name" element={<PublisherPage />} />
            <Route path="editors-choice" element={<EditorsChoicePage />} />
            <Route path="my-reviews" element={<MyReviewsPage />} />
            <Route path="new-pc" element={<NewPcPage />} />
            <Route path="year" element={<YearPage />} />
            <Route path="requests" element={<RequestsPage />} />
            <Route path="recent" element={<RecentPage />} />
            <Route path="installed" element={<InstalledPage />} />
            <Route path="overview" element={<OverviewPage />} />
            <Route path="favorites" element={<FavoritesPage />} />
            <Route path="bundles" element={<BundlesPage />} />
            {/* Sdílená sada z odkazu (…/bundles/shared?d=…) a seznam aplikací z webu (unibox://import?apps=…) */}
            <Route path="bundles/shared" element={<SharedBundlePage />} />
            <Route path="import" element={<SharedBundlePage />} />
            <Route path="startup" element={<StartupPage />} />
            <Route path="search" element={<SearchPage />} />
            {/* Čím otevřu tento soubor? (přetažení souboru na okno, hledání „.psd“) */}
            <Route path="open-with" element={<OpenWithPage />} />
            <Route path="compare" element={<ComparePage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="publish" element={<PublishPage />} />
            <Route path="publish/winget" element={<PublishWingetPage />} />
            <Route path="about" element={<AboutPage />} />
            {/* Historie operací je sekcí Nastavení – starší odkazy (oznámení, nápověda) vedou tam */}
            <Route path="history" element={<Navigate to="/settings?section=history" replace />} />
            <Route path="logs" element={<LogsPage />} />
            <Route path="help" element={<HelpPage />} />
            <Route path="commands" element={<CommandsPage />} />
            {/* Neznámá adresa (zastaralý odkaz, odkaz z novější verze) – bez ní by okno zůstalo
                prázdné i bez titulkové lišty a postranního panelu */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    </QueryClientProvider>
  );
}
