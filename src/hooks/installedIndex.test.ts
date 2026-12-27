import { expect, it, vi } from "vitest";

// Balíček spárovaný s aplikací z katalogu jen podle názvu: hledání ho ukazuje jako vlastní kartu,
// tak musí být nainstalovaný i pod svým id.
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }),
    document: { hasFocus: () => true, documentElement: {}, addEventListener: () => undefined },
  });
});

import { QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { queryClient, queryKeys } from "@/app/queryClient";
import { mergeRepoResults, useComputedInstalledIndex } from "@/hooks/usePackages";
import { activeSources, useSettings } from "@/store/settings";
import type { InstalledPackage, RepoSearchResult } from "@/types";

function installedIndex(installed: Partial<InstalledPackage>[]): ReadonlyMap<string, InstalledPackage> {
  const entry = { id: "foo-app", name: "Foo App", tags: [], categories: ["utilities"], description: "", publisher: "Vendor", popularity: 1, sources: [{ source: "winget", packageId: "Vendor.FooApp", version: "2.0" }] };
  queryClient.setQueryData(queryKeys.catalog, { catalog: { packages: [entry] }, source: "bundled" });
  const { enabledSources, userMode } = useSettings.getInitialState();
  queryClient.setQueryData([...queryKeys.installed, activeSources(enabledSources, userMode)], installed);
  let index: ReadonlyMap<string, InstalledPackage> = new Map();
  const Probe = () => {
    index = useComputedInstalledIndex();
    return null;
  };
  renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, createElement(Probe)));
  return index;
}

it("balíček se stejným názvem je nainstalovaný i na své kartě", () => {
  const [card] = mergeRepoResults([{ source: "chocolatey", packageId: "foo-app", name: "Foo App", version: "2.0" } as RepoSearchResult]);
  const index = installedIndex([{ source: "chocolatey", packageId: "foo-app", name: "Foo App", installedVersion: "2.0", availableVersion: null, origin: "chocolatey" }]);
  expect(index.has(card.id)).toBe(true);
});

it("balíček z katalogu je v seznamu jen jednou", () => {
  const index = installedIndex([{ source: "winget", packageId: "Vendor.FooApp", name: "Foo App", installedVersion: "2.0", availableVersion: null, origin: "winget" }]);
  expect([...index.keys()]).toEqual(["foo-app"]);
});

it("se startovním katalogem zůstane stejně pojmenovaný balíček jiného správce na vlastní kartě", () => {
  const results = [
    { source: "winget", packageId: "Vendor.App", name: "Foo App", version: "2.0" },
    { source: "chocolatey", packageId: "foo-app", name: "Foo App", version: "2.0" },
  ] as RepoSearchResult[];
  expect(mergeRepoResults(results)).toHaveLength(1);
  const cards = mergeRepoResults(results, true);
  expect(cards.map((c) => c.sources.map((s) => `${s.source}:${s.packageId}`))).toEqual([["winget:Vendor.App"], ["chocolatey:foo-app"]]);
});
