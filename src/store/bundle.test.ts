import { beforeEach, describe, expect, it } from "vitest";
import { useBundle } from "./bundle";

const item = (appId: string) => ({ appId, name: appId, source: "winget" as const, packageId: `X.${appId}` });

describe("název sady", () => {
  beforeEach(() => useBundle.getState().reset());

  it("zůstane, dokud v sadě něco je, a s poslední aplikací zmizí", () => {
    const { add, rename, remove } = useBundle.getState();
    add(item("a"));
    add(item("b"));
    rename("Práce");
    remove(["a"]);
    expect(useBundle.getState().name).toBe("Práce");
    remove(["b"]);
    expect(useBundle.getState()).toMatchObject({ name: "", items: [], selected: [] });
  });
});
