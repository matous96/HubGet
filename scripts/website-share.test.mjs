// Náhled odkazu na web: bez vlastního obrázku si ho aplikace na zprávy vyberou ze stránky samy
// (u úvodu to byla ikona Firefoxu).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../website/", import.meta.url);
const pages = ["", "en/"].flatMap((dir) => readdirSync(new URL(`./${dir}`, root)).filter((f) => f.endsWith(".html")).map((f) => dir + f));
const read = (file) => readFileSync(new URL(file, root));
/** Rozměry PNG z hlavičky IHDR. */
const size = (file) => [read(file).readUInt32BE(16), read(file).readUInt32BE(20)];

describe("náhled odkazu na web", () => {
  it.each(pages)("%s má obrázek ve svém jazyce a ikonu pro Apple", (name) => {
    const html = read(name).toString();
    const en = name.startsWith("en/");
    const meta = (key) => html.match(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)">`))?.[1];
    const image = `img/share/${en ? "en" : "cs"}.png`;
    // Adresa musí být celá i s doménou, jinak ji náhledy nenačtou
    expect(meta("og:image")).toBe(`https://hubget.eu/${image}`);
    expect([Number(meta("og:image:width")), Number(meta("og:image:height"))]).toEqual(size(image));
    expect(meta("og:image:alt")).toContain("HubGet");
    expect(meta("twitter:card")).toBe("summary_large_image");
    const icon = html.match(/<link rel="apple-touch-icon" href="([^"]+)">/)?.[1];
    expect(existsSync(new URL(icon, new URL(name, root)))).toBe(true);
  });

  it("ikona pro Apple má 180 × 180 bodů a obrázky jsou dost malé i pro WhatsApp", () => {
    expect(size("apple-touch-icon.png")).toEqual([180, 180]);
    for (const lang of ["cs", "en"]) expect(read(`img/share/${lang}.png`).length).toBeLessThan(300_000);
  });
});
