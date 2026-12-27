import { beforeEach, describe, expect, it, vi } from "vitest";

// Karta samotného HubGetu: kdo ji vidí, HubGet už má – nikde se nenabízí k instalaci.
vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }),
    document: { hasFocus: () => true, documentElement: {}, addEventListener: () => undefined },
  });
});

import { QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { queryClient } from "@/app/queryClient";
import { InstallMenuItems } from "@/components/package/InstallMenu";
import { PackageAction } from "@/components/package/PackageAction";
import { deviceMissingApps } from "@/components/settings/DevicesSection";
import { useCollectionInstall } from "@/hooks/useCollectionInstall";
import { mergeRepoResults } from "@/hooks/usePackages";
import { useInstallActions } from "@/hooks/useInstallActions";
import i18n from "@/i18n";
import { isOwnApp, isOwnPackage } from "@/lib/ownPackage";
import { useJobs } from "@/store/jobs";
import type { DeviceRecord } from "@/store/devices";
import { useToasts } from "@/store/toasts";
import type { CatalogEntry, RepoSearchResult, SourceId } from "@/types";

const card = (source: SourceId, packageId: string): CatalogEntry =>
  mergeRepoResults([{ source, packageId, name: packageId, version: "0.3.9" } as RepoSearchResult])[0];
const render = (node: ReactNode) => renderToStaticMarkup(createElement(QueryClientProvider, { client: queryClient }, node));

const hubget = card("chocolatey", "hubget");
const other = card("chocolatey", "hubget-tools");

beforeEach(async () => {
  await i18n.changeLanguage("cs");
  useJobs.setState({ jobs: {} });
});

describe("samotný HubGet v katalogu a hledání", () => {
  it("pozná se u všech tří správců, podobně pojmenovaný balíček ne", () => {
    expect([card("winget", "HubGet.HubGet"), hubget, card("scoop", "hubget/hubget")].map(isOwnApp)).toEqual([true, true, true]);
    expect([other, card("winget", "HubGet.HubGet.Beta"), card("npm", "hubget")].map(isOwnApp)).toEqual([false, false, false]);
    expect(isOwnPackage({ source: "winget", packageId: "ARP\\User\\X64\\HubGet" })).toBe(false);
  });

  it.each(["sm", "lg"] as const)("místo Instalovat je Už máte (%s)", (size) => {
    const own = render(createElement(PackageAction, { entry: hubget, size }));
    expect(own).toContain("Už máte");
    expect(own).not.toContain("<button");
    expect(render(createElement(PackageAction, { entry: other, size }))).toContain("Instalovat");
  });

  it("nabídka karty má jen Podrobnosti, u jiného balíčku i instalaci", () => {
    const menu = (entry: CatalogEntry) => render(createElement(MemoryRouter, null, createElement(InstallMenuItems, { entry, onClose: () => undefined })));
    expect(menu(hubget).match(/role="(menuitem|separator)"/g)).toEqual(['role="menuitem"']);
    expect(menu(hubget)).toContain(i18n.t("installMenu.details"));
    expect(menu(other)).toContain(i18n.t("installMenu.install"));
  });

  it("v přehledu jiného počítače nechybí", () => {
    const device = { apps: [["chocolatey", "hubget", "HubGet"], ["chocolatey", "hubget-tools", "Tools"]] } as unknown as DeviceRecord;
    expect(deviceMissingApps(device, new Map(), new Map([[other.id, other]]), new Map()).map((a) => a.packageId)).toEqual(["hubget-tools"]);
  });

  it("nejde opravit ani uvolnit a hromadná instalace ho vynechá", () => {
    let actions: ReturnType<typeof useInstallActions> | undefined;
    let pending: CatalogEntry[] = [];
    const Probe = () => {
      actions = useInstallActions(hubget);
      pending = useCollectionInstall([hubget, other]).pending;
      return null;
    };
    render(createElement(Probe));
    expect(actions).toMatchObject({ own: true, status: "installed", canRepair: false, canOffload: false });
    expect(pending.map((e) => e.id)).toEqual([other.id]);
  });

  it("fronta ho nepustí ani odjinud, jen to oznámí", () => {
    const push = vi.spyOn(useToasts.getState(), "push");
    useJobs.getState().enqueue({ appId: hubget.id, appName: "HubGet", source: "chocolatey", packageId: "hubget", kind: "install" });
    expect(useJobs.getState().jobs).toEqual({});
    expect(push).toHaveBeenCalledWith("info", i18n.t("appUpdate.own"));
  });
});
