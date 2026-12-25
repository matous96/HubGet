import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { accentColors, contrast, hexToRgb, rgbToHex, rgbToHsl } from "./color";
import { LOGO_COLORS } from "./logo";

/** Barevné proměnné motivu přímo ze styles/index.css (:root = světlý, .dark = tmavý). */
function theme(selector: string): Record<string, string> {
  const css = readFileSync("src/styles/index.css", "utf8");
  const start = css.indexOf(`\n${selector} {`);
  const block = css.slice(start, css.indexOf("\n}", start));
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2]]));
}

/** `share` díl barvy `a` smíchaný s barvou `b` (průhledný podklad nebo najetí myší). */
function mix(a: string, b: string, share: number): string {
  const [x, y] = [hexToRgb(a)!, hexToRgb(b)!];
  return rgbToHex(x.map((v, i) => Math.round(v * share + y[i] * (1 - share))) as [number, number, number]);
}

const THEMES = [
  { name: "světlý", dark: false, colors: theme(":root") },
  { name: "tmavý", dark: true, colors: theme(".dark") },
];

describe.each(THEMES)("čitelnost barev – $name motiv", ({ dark, colors }) => {
  it("text na plném tlačítku má kontrast aspoň 4,5 : 1", () => {
    expect(contrast(colors["accent-fill"], colors["accent-fg"])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mix(colors["accent-fill"], "#000000", 0.9), colors["accent-fg"])).toBeGreaterThanOrEqual(4.5);
  });

  it("zvýraznění má barvu loga a plné tlačítko nesplyne s kartou", () => {
    const hue = (hex: string) => rgbToHsl(hexToRgb(hex)!)[0];
    for (const name of ["accent", "accent-fill"]) expect(Math.abs(hue(colors[name]) - hue(LOGO_COLORS.background)), name).toBeLessThanOrEqual(6);
    if (dark) expect(colors["accent-fill"]).toBe(LOGO_COLORS.background);
    expect(contrast(colors["accent-fill"], colors.surface)).toBeGreaterThanOrEqual(1.4);
  });

  it("tiché tlačítko (bg-fg/5, při najetí /8) je na kartě čitelné", () => {
    for (const share of [0.05, 0.08]) {
      expect(contrast(colors.accent, mix(colors.fg, colors.surface, share)), String(share)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it.each(["accent", "muted", "success", "warning", "danger"])("--%s je čitelný na pozadí, panelu i kartách", (name) => {
    for (const surface of ["app", "sidebar", "surface", "surface-2"]) {
      expect(contrast(colors[name], colors[surface]), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("označená položka (text-accent na bg-accent/12) je čitelná v panelu, na stránce i na kartě", () => {
    for (const surface of ["app", "sidebar", "surface", "surface-2"]) {
      expect(contrast(colors.accent, mix(colors["accent-fill"], colors[surface], 0.12)), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("nalezený text v Nastavení (podklad z 28 % --accent) je čitelný", () => {
    expect(contrast(colors.fg, mix(colors.accent, colors.surface, 0.28))).toBeGreaterThanOrEqual(4.5);
  });

  it("červené tlačítko (text-danger na bg-danger/10, při najetí /15) je čitelné", () => {
    for (const surface of ["app", "sidebar", "surface", "surface-2"]) {
      for (const share of [0.1, 0.15]) {
        expect(contrast(colors.danger, mix(colors.danger, colors[surface], share)), `${surface} ${share}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("štítek stavu (text-success a text-warning na 12% podkladu) je čitelný", () => {
    for (const surface of ["app", "surface", "surface-2"]) {
      for (const name of ["success", "warning"]) {
        expect(contrast(colors[name], mix(colors[name], colors[surface], 0.12)), `${name} ${surface}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("vydavatel v označeném návrhu hledání (text-fg/80 na bg-accent/12) je čitelný", () => {
    for (const surface of ["app", "surface"]) {
      const row = mix(colors["accent-fill"], colors[surface], 0.12);
      expect(contrast(mix(colors.fg, row, 0.8), row), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  // Přednastavené barvy a krajní případy vlastní barvy (bílá, černá, žlutá, bledě modrá, tmavě modrá)
  const accents = ["#7c3aed", "#2563eb", "#0d9488", "#16a34a", "#ea580c", "#db2777", "#dc2626"];
  it.each([...accents, "#ffffff", "#000000", "#c5f04a", "#facc15", "#93c5fd", "#1e3a8a"])("vlastní barva %s", (accent) => {
    const { text, fill, ink } = accentColors(accent, dark, colors["surface-3"])!;
    expect(contrast(fill, ink)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mix(fill, "#000000", 0.9), ink), "najetí myší").toBeGreaterThanOrEqual(4.5);
    expect(contrast(text, mix(colors.fg, colors.surface, 0.08)), "tiché tlačítko").toBeGreaterThanOrEqual(4.5);
    for (const surface of ["app", "sidebar", "surface", "surface-2"]) {
      expect(contrast(text, mix(fill, colors[surface], 0.12)), `označená položka ${surface}`).toBeGreaterThanOrEqual(4.5);
    }
    for (const surface of ["surface", "surface-2", "surface-3"]) expect(contrast(text, colors[surface]), surface).toBeGreaterThanOrEqual(4.5);
    // Tlačítko v tmavém motivu nesplyne s kartou
    if (dark) expect(contrast(fill, colors["surface-2"])).toBeGreaterThanOrEqual(2.4);
    else expect(contrast(fill, colors.surface)).toBeGreaterThanOrEqual(1.4);
  });
});

describe("vlastní barva zvýraznění", () => {
  it("čitelnou barvu nechá tak, jak si ji uživatel vybral", () => {
    expect(accentColors("#6d28d9", false, "#f1f2f6")).toEqual({ text: "#6d28d9", fill: "#6d28d9", ink: "#ffffff" });
  });
  it("rozumí i zkrácenému zápisu barvy z produkčního CSS", () => {
    expect(hexToRgb("#fff")).toEqual([255, 255, 255]);
    expect(accentColors("#7c3aed", false, "#fff")).toEqual(accentColors("#7c3aed", false, "#ffffff"));
  });
  it("neplatnou barvu odmítne (zůstane výchozí barva)", () => {
    expect(accentColors("modrá", false, "#f1f2f6")).toBeNull();
  });
});
