import { expect, it, vi } from "vitest";

vi.mock("@/services/supabase", () => ({ supabase: null }));
vi.hoisted(() => {
  Object.assign(globalThis, {
    window: Object.assign(globalThis, { addEventListener: () => undefined, removeEventListener: () => undefined }),
    document: { hasFocus: () => true, documentElement: {}, addEventListener: () => undefined },
  });
});

import { pickSource } from "@/hooks/usePackages";
import type { CatalogEntry, SourceId } from "@/types";

const entry = {
  id: "foo",
  sources: [
    { source: "winget", packageId: "Vendor.Foo", version: "2.0" },
    { source: "chocolatey", packageId: "foo", version: "2.0", unconfirmed: true },
  ],
} as unknown as CatalogEntry;
const both: SourceId[] = ["winget", "chocolatey"];

it("zdroj bez doloženého vydavatele HubGet sám nevybere, i když je jeho správce upřednostněný", () => {
  expect(pickSource(entry, both, "chocolatey")?.source).toBe("winget");
  // Zvolil-li ho uživatel nebo jiný zdroj není zapnutý, platí
  expect(pickSource(entry, both, "winget", "chocolatey")?.source).toBe("chocolatey");
  expect(pickSource(entry, ["chocolatey"], "chocolatey")?.source).toBe("chocolatey");
});

it("doložený zdroj podle priority", () => {
  const confirmed = { ...entry, sources: entry.sources.map((s) => ({ ...s, unconfirmed: undefined })) };
  expect(pickSource(confirmed, both, "chocolatey")?.source).toBe("chocolatey");
  expect(pickSource(confirmed, both, "winget")?.source).toBe("winget");
  expect(pickSource({ ...entry, sources: [] }, both, "winget")).toBeUndefined();
});
