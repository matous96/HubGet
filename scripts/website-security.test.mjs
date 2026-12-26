// Útoky na web, které musí zastavit scripts/website-security.mjs (pnpm test).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkFile, checkPage, isSafeHref, policy, securePage } from "./website-security.mjs";

const page = readFileSync(new URL("../website/kontakt.html", import.meta.url), "utf8");
const inject = (code) => page.replace("</main>", `${code}</main>`);

describe("stránky webu", () => {
  const root = new URL("../website/", import.meta.url);
  const pages = ["", "en/"].flatMap((dir) => readdirSync(new URL(`./${dir}`, root)).filter((f) => f.endsWith(".html")).map((f) => dir + f));

  it.each(pages)("%s nemá neschválený kód", (name) => {
    expect(checkPage(readFileSync(new URL(name, root), "utf8"), name)).toEqual([]);
  });

  it("odesílat data smí jen kontaktní formulář", () => {
    expect(policy("kontakt.html")).toContain("https://api.web3forms.com");
    expect(policy("index.html")).not.toContain("web3forms");
  });

  it("opakované zapsání pravidel stránku nezmění", () => {
    expect(securePage(page, "kontakt.html")).toBe(page);
  });
});

describe("vložený kód zveřejnění zastaví", () => {
  it.each([
    "<script>alert(1)</script>",
    "<ScRiPt>alert(1)</sCrIpT >",
    '<script src="https://evil.example/x.js"></script>',
    '<script src="//evil.example/main.js"></script>',
    "<script src=https://evil.example/x.js>",
    "<!--><script>alert(1)</script>-->",
    '<!-- <script src=main.js> --><meta http-equiv="refresh" content="0;url=https://evil.example"><!-- </script> -->',
    '<b title="<script src=main.js>"></b><meta http-equiv="refresh" content="0;url=https://evil.example"><b title="</script>"></b>',
    '<meta a=b"c="d http-equiv=refresh content=0;url=https://evil.example e=z"f">',
    '<script data-x=" src=main.js" src="img/x.js"></script>',
    "<script/src=https://evil.example/x.js></script>",
    "<!-- <script src=main.js> --><iframe src=//e></iframe><!-- </script> -->",
    '<img src="x" onerror="alert(1)">',
    "<img src=x onerror=alert(1)>",
    "<svg/onload=alert(1)>",
    '<img src="x"onerror="alert(1)">',
    '<a title=">" onclick="alert(1)">x</a>',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="JaVaScRiPt:alert(1)">x</a>',
    "<a href=javascript:alert(1)>x</a>",
    '<a href="javascript&#58;alert(1)">x</a>',
    '<a href="javascript&#58alert(1)">x</a>',
    '<a href="java&Tab;script:alert(1)">x</a>',
    '<iframe src="https://evil.example"></iframe>',
    '<base href="https://evil.example/">',
    '<meta http-equiv="refresh" content="0;url=https://evil.example">',
    '<form action="https://evil.example"></form><p style="position:fixed">x</p>',
  ])("%s", (code) => {
    expect(checkPage(inject(code), "kontakt.html")).not.toEqual([]);
  });

  it("oslabená nebo chybějící pravidla", () => {
    expect(checkPage(page.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'"), "kontakt.html")).not.toEqual([]);
    expect(checkPage(page.replace(/.*Content-Security-Policy.*\n/, ""), "kontakt.html")).not.toEqual([]);
  });
});

describe("ostatní soubory webu", () => {
  const svg = (code) => checkFile("img/x.svg", () => `<svg xmlns="http://www.w3.org/2000/svg">${code}</svg>`);
  it.each(["img/x.js", "img/x.html", "img/x.xhtml", "en/sub/x.html", "img/x.xml", "x.mjs", "img/x"])("odmítne %s", (file) => {
    expect(checkFile(file, () => "")).not.toEqual([]);
  });
  it.each(["<script>alert(1)</script>", "<svg:script>1</svg:script>", "<path onload='alert(1)'/>", "<a href='javascript:alert(1)'/>", "<foreignObject/>"])("odmítne SVG s %s", (code) => {
    expect(svg(code)).not.toEqual([]);
  });
  it("písmo jen z vlastní složky a jen skutečné WOFF2", () => {
    expect(checkFile("assets/fonts/inter-latin.woff2", () => "wOF2…")).toEqual([]);
    expect(checkFile("assets/fonts/x.woff2", () => "<script>alert(1)</script>")).not.toEqual([]);
    expect(checkFile("img/x.woff2", () => "wOF2")).not.toEqual([]);
    expect(checkFile("assets/fonts/x.txt", () => "")).not.toEqual([]);
    expect(policy("index.html")).not.toMatch(/google|gstatic/);
  });
  it("pustí obrázky", () => {
    expect(svg('<path d="M0 0h1"/>')).toEqual([]);
    expect(checkFile("img/screens/domov.webp", () => "")).toEqual([]);
  });
});

describe("odkazy v textech z Pages CMS", () => {
  it.each(["otazky.html#faq-edge", "../index.html", "#top", "https://osv.dev", "mailto:a@b.cz", "a.html?x=1&amp;y=2", "a.html?x=1&y=2"])("povolí %s", (href) => {
    expect(isSafeHref(href)).toBe(true);
  });
  it.each(["javascript:alert(1)", "\u0001javascript:alert(1)", "data:text/html,x", "vbscript:x", "//evil.example", "\\\\evil.example", "javascript&colon;alert(1)", "unibox://app/x"])("odmítne %j", (href) => {
    expect(isSafeHref(href)).toBe(false);
  });
});
