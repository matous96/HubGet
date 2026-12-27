import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn((..._args: unknown[]) => Promise.resolve()));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import { accentColors } from "./color";
import { syncWindowIcon } from "./windowIcon";

const purple = accentColors("#7c3aed", false, "#e3e6ee")!;
const teal = accentColors("#0d9488", false, "#e3e6ee")!;

describe("ikona na hlavním panelu", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    invoke.mockClear();
    vi.stubGlobal("window", { __TAURI_INTERNALS__: {} });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("dostane stejné barvy jako logo v okně", () => {
    syncWindowIcon(purple);
    vi.runAllTimers();
    expect(invoke.mock.calls).toEqual([["set_window_icon", { colors: { background: purple.fill, glyph: purple.ink } }]]);
  });

  it("při rychlých změnách se překreslí jednou, poslední barvou", () => {
    for (const colors of [purple, null, teal]) {
      syncWindowIcon(colors);
      vi.advanceTimersByTime(50);
    }
    vi.runAllTimers();
    expect(invoke.mock.calls).toEqual([["set_window_icon", { colors: { background: teal.fill, glyph: teal.ink } }]]);
  });

  it("výchozí barva vrátí ikonu programu", () => {
    syncWindowIcon(null);
    vi.runAllTimers();
    expect(invoke.mock.calls).toEqual([["set_window_icon", { colors: null }]]);
  });

  it("ve webové verzi se nic nevolá", () => {
    vi.stubGlobal("window", {});
    syncWindowIcon(purple);
    vi.runAllTimers();
    expect(invoke).not.toHaveBeenCalled();
  });
});
