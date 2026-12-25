import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HubGetLogo } from "@/components/ui/Logo";
import { accentColors, accentVariables } from "./color";
import { LOGO_COLORS, LOGO_MARK_PATH, LOGO_PATH, LOGO_RADIUS, LOGO_TEST_COLORS } from "./logo";

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");

/** Web a odznaky do README mají logo bez barvy. */
const WEB_COLORS = { background: "#0a0a0a", glyph: "#ffffff" };
const WEB_DARK_COLORS = { background: "#f5f5f5", glyph: "#0a0a0a" };

describe("logo", () => {
  it.each([
    ["assets/unibox-logo.svg", LOGO_PATH, LOGO_COLORS],
    ["assets/unibox-mark.svg", LOGO_MARK_PATH, LOGO_COLORS],
    ["assets/unibox-test.svg", LOGO_PATH, LOGO_TEST_COLORS],
    ["public/favicon.svg", LOGO_MARK_PATH, LOGO_COLORS],
    ["website/assets/unibox-logo.svg", LOGO_PATH, WEB_COLORS],
    ["website/assets/unibox-mark.svg", LOGO_MARK_PATH, WEB_COLORS],
    ["website/img/badge/hubget-cs-light.svg", LOGO_PATH, WEB_COLORS],
    ["website/img/badge/hubget-en-light.svg", LOGO_PATH, WEB_COLORS],
    ["website/img/badge/hubget-cs-dark.svg", LOGO_PATH, WEB_DARK_COLORS],
    ["website/img/badge/hubget-en-dark.svg", LOGO_PATH, WEB_DARK_COLORS],
  ])("%s má stejnou kresbu jako logo v aplikaci", (file, path, colors) => {
    const svg = read(file);
    expect(svg).toContain(`rx="${LOGO_RADIUS}" fill="${colors.background}"`);
    expect(svg).toContain(`fill="${colors.glyph}" d="${path}"`);
    // Dvojitá pomlčka v poznámce je v XML chyba – prohlížeč by místo loga ukázal rozbitý obrázek
    for (const [, note] of svg.matchAll(/<!--([\s\S]*?)-->/g)) expect(note).not.toContain("--");
  });

  it.each(["tray-icon.svg", "tray-icon-dark.svg"])("ukázka ikony u hodin na webu (%s) odpovídá aplikaci", (name) => {
    const drawing = (file: string) => read(file).match(/<path[^>]+>/)?.[0];
    expect(drawing(`website/assets/${name}`)).toBeTruthy();
    expect(drawing(`website/assets/${name}`)).toBe(drawing(`assets/${name}`));
  });

  it("logo v aplikaci přebírá vlastní barvu, bez ní zůstává limetkové", () => {
    const svg = renderToStaticMarkup(createElement(HubGetLogo));
    expect(svg).toContain(`fill="var(--logo-fill, ${LOGO_COLORS.background})"`);
    expect(svg).toContain(`fill="var(--logo-fg, ${LOGO_COLORS.glyph})"`);
    const purple = accentVariables(accentColors("#7c3aed", false, "#e3e6ee"));
    expect(purple["--logo-fill"]).toBe(purple["--accent-fill"]);
    expect(purple["--logo-fg"]).toBe("#ffffff");
    // Návrat na výchozí barvu musí odebrat všechny proměnné, které vlastní barva nastavila
    expect(Object.keys(accentVariables(null))).toEqual(Object.keys(purple));
    expect(Object.values(accentVariables(null)).every((value) => value === undefined)).toBe(true);
  });

  it("web je bez barvy značky a logo se v tmavém motivu převrátí", () => {
    const css = read("website/styles.css");
    const values = (name: string) => [...css.matchAll(new RegExp(`--${name}:\\s*([^;]+);`, "g"))].map((m) => m[1]);
    // Jediná hodnota pro oba motivy – odvozená od barvy písma
    expect(values("brand")).toEqual(["var(--ink)"]);
    expect(values("link")).toEqual(["var(--ink)"]);
    // Světlý, tmavý podle systému a ručně zvolený tmavý
    expect(values("logo-filter")).toEqual(["none", "invert(1)", "invert(1)"]);
    for (const name of ["unibox-logo", "unibox-mark"]) expect(css).toMatch(new RegExp(`img\\[src\\$="/${name}\\.svg"\\][^{]*\\{ filter: var\\(--logo-filter\\); \\}`));
  });
});
