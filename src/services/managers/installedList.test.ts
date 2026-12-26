import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/services/supabase", () => ({ supabase: null }));

import type { InstalledPackage } from "@/types";
import { useInstalledVia } from "@/store/installedVia";
import { getAllInstalled, managers } from ".";

const pkg = (source: "winget" | "chocolatey", packageId: string, name: string, extra: Partial<InstalledPackage> = {}): InstalledPackage => ({
  source,
  packageId,
  name,
  installedVersion: "1.0",
  availableVersion: null,
  origin: source,
  ...extra,
});
const vlc = pkg("chocolatey", "vlc", "VLC", { installer: true });
const jq = pkg("chocolatey", "jq", "jq", { installer: false });

const original = { ...managers };
const listed = (list: () => Promise<InstalledPackage[]>, of: "winget" | "chocolatey") => {
  managers[of] = new Proxy(original[of], { get: (target, key) => (key === "getInstalled" ? list : Reflect.get(target, key)) });
};
const ids = async (...enabled: ("winget" | "chocolatey")[]) => (await getAllInstalled(enabled)).map((p) => `${p.source}:${p.packageId}`);

describe("seznam nainstalovaných: Chocolatey a winget", () => {
  beforeEach(() => {
    useInstalledVia.setState({ keys: [] });
    listed(async () => [vlc, jq], "chocolatey");
  });

  it("bez seznamu wingetu (vypnutý, selhal) aplikace z Chocolatey nezmizí", async () => {
    expect(await ids("chocolatey")).toEqual(["chocolatey:vlc", "chocolatey:jq"]);
    listed(async () => Promise.reject(new Error("timeout")), "winget");
    expect(await ids("winget", "chocolatey")).toEqual(["chocolatey:vlc", "chocolatey:jq"]);
  });

  it("program, který winget nevidí, byl odinstalován jinak – starý záznam Chocolatey se vynechá", async () => {
    listed(async () => [], "winget");
    expect(await ids("winget", "chocolatey")).toEqual(["chocolatey:jq"]);
  });

  it("stejný program jen jednou", async () => {
    listed(async () => [pkg("winget", "VideoLAN.VLC", "VLC media player")], "winget");
    expect(await ids("winget", "chocolatey")).toEqual(["winget:VideoLAN.VLC", "chocolatey:jq"]);
    listed(async () => [pkg("winget", "ARP\\Machine\\X64\\VLC", "VLC media player", { origin: "local" })], "winget");
    expect(await ids("winget", "chocolatey")).toEqual(["chocolatey:vlc", "chocolatey:jq"]);
  });
});
