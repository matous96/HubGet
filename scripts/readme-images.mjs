// Obrázky pro README a náhled odkazu na GitHub i na web, česky i anglicky, pro světlý i tmavý motiv.
// Snímky jsou ze skutečného rozhraní: webová verze s ukázkovými daty (jako `pnpm dev`) a aktuální
// katalog z hubget.eu. Běží v odděleném profilu Edge, nainstalovaného HubGetu ani účtu se netýkají.
//
//   pnpm readme:images             – všechno do assets/readme/, assets/social-preview.png a náhledy webu
//   pnpm readme:images zdroje      – jen jeden obrázek (titul, zdroje, dnes, aktualizace, novy-pocitac, tlacitko,
//                                    nahled – GitHub i web, ikona – web na ploše iPhonu)
//
// Spouštějte po každé změně vzhledu aplikace, ať snímky nezastarají.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer } from "vite";

const ROOT = resolve(import.meta.dirname, "..");
const APPS = join(ROOT, "website/img/apps");
const APP_URL = "http://localhost:1420/";
const CATALOG_URL = "https://hubget.eu/catalog.json";
const only = process.argv[2];
const wanted = (name) => !only || only === name;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

const TEXTS = {
  en: {
    folder: "assets/readme",
    headline: "One store for every<br>app on Windows",
    lead: "WinGet, Chocolatey and Scoop in one window",
    download: "Download for Windows",
  },
  cs: {
    folder: "assets/readme/cs",
    headline: "Jeden obchod pro<br>všechny aplikace",
    lead: "WinGet, Chocolatey a Scoop v jednom okně",
    download: "Stáhnout pro Windows",
  },
};
const THEMES = { light: "svetly", dark: "tmavy" };

// ---------------------------------------------------------------------------------------------
// Prohlížeč

const EDGE = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles]
  .filter(Boolean)
  .map((dir) => join(dir, "Microsoft/Edge/Application/msedge.exe"))
  .find(existsSync);
if (!EDGE) throw new Error("Nenašel jsem Microsoft Edge.");

async function openBrowser(profile) {
  const child = spawn(EDGE, ["--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--remote-debugging-port=9381", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  let page;
  for (let i = 0; i < 60 && !page; i++) {
    await wait(250);
    page = await fetch("http://127.0.0.1:9381/json").then((r) => r.json()).then((tabs) => tabs.find((t) => t.type === "page")).catch(() => undefined);
  }
  if (!page) {
    child.kill();
    throw new Error("Edge se nespustil.");
  }
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => (socket.onopen = done));
  const pending = new Map();
  let lastId = 0;
  let respond;
  const send = (method, params = {}) => new Promise((done, fail) => {
    const id = ++lastId;
    const timer = setTimeout(() => (pending.delete(id), fail(new Error(`${method}: Edge neodpověděl do 30 s.`))), 30_000);
    pending.set(id, (m) => {
      clearTimeout(timer);
      pending.delete(id);
      if (m.error) fail(new Error(`${method}: ${m.error.message}`));
      else done(m.result);
    });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) pending.get(message.id)?.(message);
    else if (message.method === "Fetch.requestPaused") {
      const { requestId, request } = message.params;
      void send("Fetch.fulfillRequest", { requestId, responseCode: 200, ...respond(request.url) }).catch(() => {});
    }
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return {
    send,
    /** Odpovědi na vybrané adresy místo sítě. */
    intercept: (urls, handler) => ((respond = handler), send("Fetch.enable", { patterns: urls.map((urlPattern) => ({ urlPattern })) })),
    size: (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false }),
    async run(expression) {
      const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    async shot(format, clip) {
      const { data } = await send("Page.captureScreenshot", { format, ...(format === "webp" && { quality: 90 }), ...(clip && { clip: { ...clip, scale: 1 } }) });
      return Buffer.from(data, "base64");
    },
    async close() {
      await Promise.race([send("Browser.close").catch(() => {}), wait(2000)]);
      child.kill();
      await wait(500);
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Podklady

const MIME = { webp: "image/webp", svg: "image/svg+xml" };
const iconFiles = new Map(readdirSync(APPS).map((file) => [file.replace(/\.\w+$/, ""), file]));
const dataUri = (type, buffer) => `data:${type};base64,${buffer.toString("base64")}`;
const icon = (id) => dataUri(MIME[iconFiles.get(id).split(".").pop()], readFileSync(join(APPS, iconFiles.get(id))));
const font = (file) => dataUri("font/woff2", readFileSync(join(ROOT, "website/assets/fonts", file)));
const MARK = readFileSync(join(ROOT, "website/assets/unibox-logo.svg"), "utf8").match(/ d="([^"]+)"/)[1];

/** Barvy webu (website/styles.css). */
const COLORS = {
  light: { paper: "#f5f5f7", ink: "#1d1d1f", muted: "#66666b", line: "#dcdce1", on: "#ffffff" },
  dark: { paper: "#000000", ink: "#f5f5f7", muted: "#a1a1a8", line: "#38383b", on: "#000000" },
};
/** Pořadí ikon ve stěně, po sloupcích. */
const WALL = [
  ["spotify-spotify", "notion-notion", "brave-brave", "microsoft-powertoys", "dropbox-dropbox"],
  ["microsoft-windowsterminal", "telegram-telegramdesktop", "videolan-vlc", "openjs-nodejs-lts", "ubisoft-connect"],
  ["blenderfoundation-blender", "mozilla-firefox", "gimp-gimp", "slacktechnologies-slack", "epicgames-epicgameslauncher"],
  ["vivaldi-vivaldi", "obsproject-obsstudio", "microsoft-visualstudiocode", "sharex-sharex", "zoom-zoom"],
  ["inkscape-inkscape", "bitwarden-bitwarden", "obsidian-obsidian", "gog-galaxy", "audacity-audacity"],
  ["valve-steam", "docker-dockerdesktop", "discord-discord", "thedocumentfoundation-libreoffice", "7zip-7zip"],
];

const page = (style, body) => `<!doctype html><meta charset="utf-8"><style>
  @font-face { font-family: Inter; font-weight: 100 900; src: url("${font("inter-latin-ext.woff2")}"); unicode-range: U+100-2BA, U+1E00-1EFF; }
  @font-face { font-family: Inter; font-weight: 100 900; src: url("${font("inter-latin.woff2")}"); unicode-range: U+0-FF, U+2000-206F; }
  * { box-sizing: border-box; margin: 0; }
  body { font-family: Inter, sans-serif; background: transparent; }
  ${style}
</style>${body}`;

function banner(lang, theme, { width, height, headline, tile, radius, wallFrom }) {
  const c = COLORS[theme];
  const t = TEXTS[lang];
  const wall = WALL.map((column) => `<div>${column.map((id) => `<img src="${icon(id)}" alt="">`).join("")}</div>`).join("");
  return page(`
    .banner { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; border-radius: ${radius}px; background: ${c.paper}; color: ${c.ink}; }
    .copy { position: absolute; z-index: 1; left: ${headline * 0.85}px; top: 50%; translate: 0 -50%; }
    .name { display: flex; align-items: center; gap: ${headline * 0.22}px; font-size: ${headline * 0.48}px; font-weight: 700; letter-spacing: -0.03em; }
    .name svg { width: ${headline * 0.86}px; }
    h1 { margin-top: ${headline * 0.48}px; font-size: ${headline}px; line-height: 1.04; font-weight: 700; letter-spacing: -0.045em; white-space: nowrap; }
    p { margin-top: ${headline * 0.36}px; color: ${c.muted}; font-size: ${headline * 0.33}px; letter-spacing: -0.01em; }
    .wall { position: absolute; inset: 0 0 0 ${wallFrom}%; mask-image: linear-gradient(90deg, transparent, #000 34%); }
    .tilt { position: absolute; left: 4%; top: -${tile * 0.95}px; display: flex; gap: ${tile * 0.2}px; rotate: 8deg; transform-origin: 40% 40%; }
    .tilt div { display: grid; align-content: start; gap: ${tile * 0.2}px; }
    .tilt div:nth-child(even) { margin-top: -${tile * 0.5}px; }
    .tilt img { width: ${tile}px; height: ${tile}px; padding: ${tile * 0.18}px; border-radius: ${tile * 0.23}px; background: #fff; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.06), 0 8px 22px rgb(0 0 0 / 0.08); object-fit: contain; }
  `, `<div class="banner"><div class="wall"><div class="tilt">${wall}</div></div><div class="copy">
    <div class="name"><svg viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="${c.ink}"/><path fill="${c.on}" d="${MARK}"/></svg>HubGet</div>
    <h1>${t.headline}</h1><p>${t.lead}</p></div></div>`);
}

const button = (lang, theme) => page(`
  div { display: inline-flex; align-items: center; gap: 11px; height: 48px; padding: 0 26px; border-radius: 24px; background: ${COLORS[theme].ink}; color: ${COLORS[theme].on}; font-size: 17px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; }
`, `<div><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M0 2.3 6.6 1.4v6.2H0zM7.4 1.3 16 0v7.6H7.4zM0 8.4h6.6v6.2L0 13.7zM7.4 8.4H16V16l-8.6-1.3z"/></svg>${TEXTS[lang].download}</div>`);

/** Ikona webu na ploše iPhonu a v náhledech Applu: přes celou plochu, rohy zaoblí systém. */
const appleIcon = () => page(`svg { display: block; }`, `<svg viewBox="0 0 64 64" width="180" height="180"><rect width="64" height="64" fill="#0a0a0a"/><path fill="#ffffff" transform="translate(32 32) scale(.9) translate(-32 -32)" d="${MARK}"/></svg>`);

const framed = (image, radius, line) => page(`
  div { position: relative; overflow: hidden; border-radius: ${radius}px; } img { display: block; width: 100%; }
  div::after { content: ""; position: absolute; inset: 0; border: 1px solid ${line}; border-radius: inherit; }
`, `<div><img src="${dataUri("image/png", image)}" alt=""></div>`);

// ---------------------------------------------------------------------------------------------
// Úpravy stránky aplikace před snímkem

/** Tlačítka okna, která v prohlížeči chybí (WindowButtons.tsx), a místo pro ně v horní liště. */
const WINDOW_BUTTONS = `(() => {
  const style = document.createElement("style");
  style.textContent = "header.h-14 { padding-right: 150px !important }";
  const buttons = document.createElement("div");
  buttons.style.cssText = "position:fixed;top:0;right:0;z-index:20;display:flex;font:10px 'Segoe Fluent Icons'";
  for (const glyph of ["\\uE921", "\\uE922", "\\uE8BB"]) {
    const el = document.createElement("span");
    el.textContent = glyph;
    el.style.cssText = "display:grid;place-items:center;width:46px;height:32px";
    buttons.append(el);
  }
  document.head.append(style);
  document.body.append(buttons);
})()`;

/** Od každého zdroje čára k příkazu, který za uživatele HubGet spustí. Vrací výřez snímku. */
const SOURCE_COMMANDS = (muted, ink) => `(() => {
  const commands = ["winget install -e --id BlenderFoundation.Blender", "choco install blender -y", "scoop install extras/blender"];
  const pills = ["WinGet", "Chocolatey", "Scoop"].map((name) => [...document.querySelectorAll("main button")].find((el) => new RegExp("^" + name + "\\\\s*[\\\\d.]+$").test(el.textContent.trim())));
  const row = pills[0].getBoundingClientRect();
  for (const el of document.querySelectorAll("main *")) {
    const box = el.getBoundingClientRect();
    if (box.height && box.top >= row.bottom + 2) el.style.visibility = "hidden";
  }
  const gap = 34, first = row.bottom + 34;
  const layer = document.createElement("div");
  layer.style.cssText = "position:fixed;inset:0;z-index:30;pointer-events:none;font:13px 'Cascadia Mono',Consolas,monospace;color:${ink}";
  let svg = "";
  pills.forEach((pill, i) => {
    const box = pill.getBoundingClientRect();
    const x = Math.round(box.left + 22) + 0.5, y = Math.round(first + (pills.length - 1 - i) * gap) + 0.5;
    svg += '<path d="M' + x + " " + (box.bottom + 5) + "V" + (y - 8) + "q0 8 8 8h10" + '" fill="none" stroke="${muted}" stroke-width="1.25"/>';
    const text = document.createElement("div");
    text.textContent = commands[i];
    text.style.cssText = "position:absolute;white-space:pre;line-height:20px;left:" + (x + 27) + "px;top:" + (y - 10) + "px";
    layer.append(text);
  });
  layer.insertAdjacentHTML("afterbegin", '<svg style="position:absolute;inset:0;width:100%;height:100%">' + svg + "</svg>");
  document.body.append(layer);
  const icon = [...document.querySelectorAll("main img")].map((el) => el.getBoundingClientRect()).find((box) => box.top > 300 && box.width > 90);
  const right = Math.max(...[...layer.querySelectorAll("div")].map((el) => el.getBoundingClientRect().right), document.querySelector("main h1").closest("section, header, div").getBoundingClientRect().right);
  return { x: 256, y: 296, width: 864, height: Math.round(first + (pills.length - 1) * gap + 40 - 296), right, icon: !!icon };
})()`;

// ---------------------------------------------------------------------------------------------

const needsApp = ["zdroje", "dnes", "aktualizace", "novy-pocitac"].some(wanted);
const catalog = needsApp ? await fetch(CATALOG_URL).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`Katalog: ${r.status}`)))) : "";
/** Adresa ikony v katalogu → aplikace, jejíž ikonu má web. WinGet posílá ikony s typem, který prohlížeč odmítne. */
const icons = new Map(needsApp ? JSON.parse(catalog).packages.filter((p) => p.iconUrl && iconFiles.has(p.id)).map((p) => [p.iconUrl, p.id]) : []);

const running = !needsApp || (await fetch(APP_URL).then((r) => r.ok).catch(() => false));
const profile = mkdtempSync(join(tmpdir(), "hubget-readme-"));
let server;
let browser;

const save = (path, buffer) => {
  writeFileSync(join(ROOT, path), buffer);
  console.log(`${path} (${Math.round(buffer.length / 1024)} kB)`);
};
const html = async (markup, width, height) => {
  await browser.size(width, height);
  const { frameTree } = await browser.send("Page.getFrameTree");
  await browser.send("Page.setDocumentContent", { frameId: frameTree.frame.id, html: markup });
  await browser.run("document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))).then(() => 1)");
  await wait(150);
};

try {
  if (!running) server = await (await createServer({ root: ROOT, logLevel: "error" })).listen();
  browser = await openBrowser(profile);
  await browser.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });

  const shots = [];
  if (needsApp) {
    await browser.intercept(["*/catalog.json", ...icons.keys()], (url) => {
      const type = icons.has(url) ? MIME[iconFiles.get(icons.get(url)).split(".").pop()] : "application/json";
      const body = icons.has(url) ? readFileSync(join(APPS, iconFiles.get(icons.get(url)))) : Buffer.from(catalog);
      return { body: body.toString("base64"), responseHeaders: [{ name: "content-type", value: type }, { name: "access-control-allow-origin", value: "*" }] };
    });
    await browser.size(1120, 740);
    for (const lang of Object.keys(TEXTS)) for (const theme of Object.keys(THEMES)) {
      const dark = theme === "dark";
      await browser.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: theme }, { name: "prefers-reduced-motion", value: "reduce" }] });
      // Černobílá barva rozhraní jako na webu
      const settings = JSON.stringify({ state: { language: lang, theme, accentColor: dark ? "#ffffff" : "#0a0a0a" }, version: 0 });
      const { identifier } = await browser.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.port === "1420") localStorage.setItem("unibox-settings", ${JSON.stringify(settings)})` });
      const open = async (hash, ready) => {
        await browser.send("Page.navigate", { url: "about:blank" });
        await browser.send("Page.navigate", { url: `${APP_URL}#${hash}` });
        let loaded = false;
        for (let i = 0; i < 80 && !loaded; i++) {
          await wait(250);
          loaded = await browser.run(`!!(${ready})`).catch(() => false);
        }
        if (!loaded) throw new Error(`Stránka ${hash} se nenačetla (${lang}, ${theme}).`);
        await wait(2500);
      };
      const add = async (name, clip) => shots.push({ name, lang, theme, clip, image: await browser.shot("png", clip) });

      for (const [name, hash] of [["dnes", "/"], ["aktualizace", "/installed?filter=updates"], ["novy-pocitac", "/new-pc"]]) {
        if (!wanted(name)) continue;
        await open(hash, `document.querySelector("main h1") && document.querySelectorAll("main img").length > 3`);
        if (name === "novy-pocitac") {
          await browser.run(`[...document.querySelectorAll("main input[type=checkbox]:not(:disabled)")].filter((el, i) => [0, 1, 5, 8].includes(i)).forEach((el) => el.click())`);
          await wait(400);
        }
        await browser.run(WINDOW_BUTTONS);
        await wait(300);
        await add(name);
      }
      if (wanted("zdroje")) {
        await open("/package/blenderfoundation-blender", `[...document.querySelectorAll("main button")].some((el) => /^(More install options|Další volby instalace)/.test(el.textContent.trim()))`);
        await browser.run(`[...document.querySelectorAll("main button")].find((el) => /^(More install options|Další volby instalace)/.test(el.textContent.trim())).click()`);
        await wait(900);
        const clip = await browser.run(SOURCE_COMMANDS(COLORS[theme].muted, COLORS[theme].ink));
        await add("zdroje", { x: clip.x, y: clip.y, width: clip.width, height: clip.height });
      }
      await browser.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    }
    await browser.send("Fetch.disable");
  }

  await browser.send("Page.navigate", { url: "about:blank" });
  await wait(300);
  for (const lang of Object.keys(TEXTS)) mkdirSync(join(ROOT, TEXTS[lang].folder), { recursive: true });
  for (const { name, lang, theme, clip, image } of shots) {
    const width = clip?.width ?? 1120;
    const height = clip?.height ?? 740;
    await html(framed(image, clip ? 16 : 10, COLORS[theme].line), width, height);
    save(`${TEXTS[lang].folder}/${name}-${THEMES[theme]}.webp`, await browser.shot("webp"));
  }
  for (const lang of Object.keys(TEXTS)) for (const theme of Object.keys(THEMES)) {
    if (wanted("titul")) {
      await html(banner(lang, theme, { width: 1280, height: 440, headline: 70, tile: 124, radius: 28, wallFrom: 50 }), 1280, 440);
      save(`${TEXTS[lang].folder}/titul-${THEMES[theme]}.webp`, await browser.shot("webp"));
    }
    if (wanted("tlacitko")) {
      await html(button(lang, theme), 400, 48);
      const width = await browser.run(`Math.ceil(document.querySelector("div").getBoundingClientRect().width)`);
      save(`${TEXTS[lang].folder}/tlacitko-${THEMES[theme]}.webp`, await browser.shot("webp", { x: 0, y: 0, width, height: 48 }));
    }
  }
  /** PNG v přesné velikosti (ostatní obrázky jsou dvojnásobné pro jemné displeje). */
  const exact = async (path, markup, width, height) => {
    await html(markup, width, height);
    await browser.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    save(path, await browser.shot("png"));
  };
  if (wanted("nahled")) {
    // GitHub bere obrázek náhledu do 1 MB, doporučuje 1280 × 640. Nahrává se ručně v nastavení repozitáře.
    await exact("assets/social-preview.png", banner("en", "dark", { width: 1280, height: 640, headline: 78, tile: 150, radius: 0, wallFrom: 55 }), 1280, 640);
    // Web: og:image ve stránkách website/. Bez něj si aplikace na zprávy vezmou první ikonu ze stránky (Firefox).
    mkdirSync(join(ROOT, "website/img/share"), { recursive: true });
    for (const lang of Object.keys(TEXTS)) await exact(`website/img/share/${lang}.png`, banner(lang, "dark", { width: 1200, height: 630, headline: 74, tile: 146, radius: 0, wallFrom: 55 }), 1200, 630);
  }
  if (wanted("ikona")) await exact("website/apple-touch-icon.png", appleIcon(), 180, 180);
} finally {
  await browser?.close();
  await server?.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
