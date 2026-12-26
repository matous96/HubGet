// ==========================================================================
// Odkazy webu na jednom místě – všechny prvky s data-link="…" se aktualizují samy.
// Prázdná hodnota = zástupný odkaz (zatím nikam nevede).
// ==========================================================================
const LINKS = {
  github: "https://github.com/matous96/HubGet",
  releases: "https://github.com/matous96/HubGet/releases",
  // Instalátory z vydání na GitHubu – verzi přepisuje `pnpm website:release` (scripts/website-release.mjs)
  downloadExe: "https://github.com/matous96/HubGet/releases/download/v0.3.8/HubGet_0.3.8_x64-setup.exe",
  downloadMsi: "https://github.com/matous96/HubGet/releases/download/v0.3.8/HubGet_0.3.8_x64_en-US.msi",
};

// Kontaktní formulář (stránka Kontakt): stejná služba a přístupový klíč jako formulář
// v aplikaci (src/config.ts – CONTACT_FORM_KEY). Klíč je veřejný a sdílí měsíční limit.
const CONTACT_FORM_KEY = "b43a3256-556d-4f08-a4e2-45d6b81e0c66";

// Texty, které vkládá skript – podle jazyka stránky (<html lang="…">). Upravují se v Pages CMS
// (website/content/texty/<jazyk>/spolecne.json → hlasky), přepisuje je scripts/website-texts.mjs.
const TEXTS = {
  cs: {
    placeholder: "Odkaz brzy doplníme",
    copy: "Kopírovat",
    copied: "Zkopírováno ✓",
    copyFailed: "Nelze kopírovat",
    menuOpen: "Otevřít menu",
    menuClose: "Zavřít menu",
    sending: "Odesílám…",
    contactOffline: "Zprávu se nepodařilo odeslat. Zkontrolujte připojení k internetu.",
    contactRateLimit: "Teď nejde odeslat další zprávu. Zkuste to prosím za chvíli.",
    contactFailed: "Zprávu se nepodařilo odeslat. Zkuste to prosím znovu, nebo problém nahlaste na GitHubu.",
    contactReason: "Důvod",
    tryInstall: "Instalovat",
    tryDownloading: "Stahuji",
    tryInstalling: "Instaluji…",
    tryOpen: "Otevřít",
    tryDone: "Hotovo: {app}. Jen nanečisto, v počítači se nic nezměnilo.",
    tryOpened: "Ve skutečném HubGetu by se teď otevřela aplikace {app}.",
    wayProgress: "Krok {n} ze 4: {step}",
    wayHandDone: "Ukázka hotová. Každý krok jste museli udělat sami.",
    wayAutoDone: "Ukázka hotová. Stačilo jedno kliknutí.",
    wayAgain: "Zkusit znovu",
  },
  en: {
    placeholder: "Link coming soon",
    copy: "Copy",
    copied: "Copied ✓",
    copyFailed: "Can’t copy",
    menuOpen: "Open menu",
    menuClose: "Close menu",
    sending: "Sending…",
    contactOffline: "The message couldn’t be sent. Check your internet connection.",
    contactRateLimit: "Another message can’t be sent right now. Please try again in a moment.",
    contactFailed: "The message couldn’t be sent. Please try again, or report the problem on GitHub.",
    contactReason: "Reason",
    tryInstall: "Install",
    tryDownloading: "Downloading",
    tryInstalling: "Installing…",
    tryOpen: "Open",
    tryDone: "Done: {app}. Only a demo, nothing changed on your computer.",
    tryOpened: "In the real HubGet, {app} would open now.",
    wayProgress: "Step {n} of 4: {step}",
    wayHandDone: "Demo finished. You had to do every step yourself.",
    wayAutoDone: "Demo finished. One click was enough.",
    wayAgain: "Try again",
  },
};
const T = TEXTS[document.documentElement.lang] || TEXTS.cs;

for (const el of document.querySelectorAll("[data-link]")) {
  const url = LINKS[el.dataset.link];
  if (url) {
    el.href = url;
    if (/^https?:/.test(url) && !url.endsWith(".exe") && !url.endsWith(".msi")) {
      el.target = "_blank";
      el.rel = "noopener";
    }
  } else {
    el.classList.add("is-placeholder");
    el.title = T.placeholder;
    el.addEventListener("click", (e) => e.preventDefault());
  }
}

// ---------- Otázky: varování nanečisto – klik na zvýrazněné tlačítko ukáže další krok ----------
for (const guide of document.querySelectorAll(".guide")) {
  const screens = [...guide.querySelectorAll("[data-screen]")];
  const steps = [...guide.querySelectorAll(".guide__steps li")];
  screens.forEach((screen, i) => {
    screen.querySelector("[data-next]").addEventListener("click", () => {
      const next = (i + 1) % screens.length;
      guide.classList.add("is-used");
      screens.forEach((el, n) => { el.hidden = n !== next; });
      steps.forEach((el, n) => {
        el.classList.toggle("is-done", n < next);
        if (n === next) el.setAttribute("aria-current", "step");
        else el.removeAttribute("aria-current");
      });
      screens[next].querySelector("[data-next]").focus({ preventScroll: true });
    });
  });
}

// ---------- Soukromí: rozbalit / sbalit celou skupinu ----------
for (const button of document.querySelectorAll(".data__all")) {
  const items = [...button.closest(".data").querySelectorAll("details")];
  const update = () => button.setAttribute("aria-expanded", String(items.every((el) => el.open)));
  button.addEventListener("click", () => {
    const open = button.getAttribute("aria-expanded") !== "true";
    for (const el of items) el.open = open;
  });
  for (const el of items) el.addEventListener("toggle", update);
}

// Odkaz přímo na otázku (#faq-…) ji rovnou rozbalí
const openLinked = () => {
  const target = document.getElementById(location.hash.slice(1));
  if (target instanceof HTMLDetailsElement) target.open = true;
};
addEventListener("hashchange", openLinked);
openLinked();

// ---------- Přepínač jazyka: zapamatovat volbu a zůstat na stejném místě stránky ----------
// Uložená volba má přednost před jazykem prohlížeče (viz skript v <head>).
for (const el of document.querySelectorAll("[data-lang-switch]")) {
  el.addEventListener("click", () => {
    try { localStorage.setItem("unibox-lang", el.hreflang); } catch {}
    if (location.hash) el.href = el.href.split("#")[0] + location.hash;
  });
}

// ---------- Otevřít v HubGetu (aplikace.html?id=…&name=…, odznak „Nainstalovat přes HubGet“) ----------
// Odkaz unibox://app/<id> otevře detail aplikace v HubGetu – nic se neinstaluje bez potvrzení.
const appLink = document.querySelector("[data-app-link]");
if (appLink) {
  const params = new URLSearchParams(location.search);
  const id = params.get("id") ?? "";
  // Jméno je z odkazu, může v něm být cokoli – bez řídicích znaků a znaků obracejících směr textu
  const name = (params.get("name") ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 100);
  // Id z katalogu („videolan-vlc“) nebo balíček se zdrojem („winget:VideoLAN.VLC“)
  if (/^[A-Za-z0-9][\w.+:\/-]{0,199}$/.test(id)) {
    appLink.href = `unibox://app/${encodeURIComponent(id)}`;
    const heading = document.querySelector("[data-app-name]");
    if (heading) {
      heading.textContent = name || id;
      // Místo obecné ikony první písmeno aplikace
      const tile = document.querySelector("[data-app-tile]");
      const letter = (name || id.replace(/^\w+:/, "")).match(/[\p{L}\p{N}]/u);
      if (tile && letter) tile.textContent = letter[0].toUpperCase();
      // Skutečné id vždy vedle jména – odkaz se nesmí vydávat za jinou aplikaci
      if (name) {
        const source = document.createElement("code");
        source.className = "app-open__id";
        source.textContent = id;
        heading.after(source);
      }
    }
    if (name) document.title = `${name} – HubGet`;
    // Jazyk přepnout i s aplikací
    for (const el of document.querySelectorAll("[data-lang-switch]")) el.href = el.href.split("?")[0] + location.search;
    // Rovnou zkusit otevřít (bez HubGetu prohlížeč nic neudělá – zůstanou tlačítka)
    if (!document.documentElement.hidden) setTimeout(() => { location.href = appLink.href; }, 300);
  }
}

// ---------- Motiv: světlý / tmavý ----------
const root = document.documentElement;
const media = matchMedia("(prefers-color-scheme: dark)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
document.getElementById("theme-toggle")?.addEventListener("click", () => {
  const current = root.dataset.theme || (media.matches ? "dark" : "light");
  const next = current === "dark" ? "light" : "dark";
  const apply = () => {
    // Když se volba shoduje se systémem, nic neukládat – web pak dál sleduje Windows
    if (next === (media.matches ? "dark" : "light")) {
      delete root.dataset.theme;
      try { localStorage.removeItem("unibox-theme"); } catch {}
    } else {
      root.dataset.theme = next;
      try { localStorage.setItem("unibox-theme", next); } catch {}
    }
  };
  // Jedno plynulé prolnutí celé stránky (View Transitions) – jinak se pozadí přebarví hned,
  // tlačítka za 0,15 s a snímky aplikace přeskočí. Vlastní přechody prvků během něj stojí
  // (theme-switching), ať se nic neanimuje dvakrát. Bez podpory nebo s omezeným pohybem hned.
  if (!document.startViewTransition || reducedMotion.matches) return apply();
  root.classList.add("theme-switching");
  // Přerušené prolnutí (změna velikosti okna) odmítne „ready“ – motiv se přepne i tak, jen bez animace
  const transition = document.startViewTransition(apply);
  transition.ready.catch(() => {});
  transition.finished.catch(() => {}).finally(() => root.classList.remove("theme-switching"));
});

// ---------- Snímky obrazovky: chybějící soubor nechá zástupnou pozici ----------
// Chybí-li světlá varianta, zobrazí se v obou motivech tmavá.
for (const img of document.querySelectorAll(".shot__img")) {
  const hide = () => {
    if (img.classList.contains("shot__img--light")) {
      img.parentElement.querySelector(".shot__img--dark")?.classList.remove("shot__img--dark");
    }
    img.remove();
  };
  if (img.complete && img.naturalWidth === 0) hide();
  else img.addEventListener("error", hide, { once: true });
}

// ---------- Navigace: oddělovač po posunu ----------
const nav = document.getElementById("nav");
const onScroll = () => nav.classList.toggle("is-scrolled", scrollY > 8);
addEventListener("scroll", onScroll, { passive: true });
onScroll();

// ---------- Mobilní menu ----------
// Na úzké obrazovce se odkazy hlavičky schovají za tlačítko. Hlavička je v každé
// stránce zvlášť, proto tlačítko vkládá skript (bez skriptu by menu stejně nešlo otevřít).
const menu = nav.querySelector(".nav__links");
if (menu) {
  menu.id = "menu";
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "icon-btn nav__toggle";
  toggle.setAttribute("aria-controls", "menu");
  toggle.innerHTML =
    '<svg class="i-menu" viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M4 7h16M4 12h16M4 17h16"/></svg>' +
    '<svg class="i-close" viewBox="0 0 24 24" aria-hidden="true"><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6 6l12 12M18 6 6 18"/></svg>';
  const actions = nav.querySelector(".nav__actions");
  actions.append(toggle);

  // Na telefonu se jazyk a motiv přesunou z hlavičky na konec menu – vedle loga,
  // Stáhnout a tlačítka menu by se nevešly. Přesouvají se samotné prvky (i s obsluhou).
  const tools = document.createElement("div");
  tools.className = "nav__menu-tools";
  menu.append(tools);
  const movable = [nav.querySelector(".lang-switch"), document.getElementById("theme-toggle")].filter(Boolean);
  const homes = movable.map((el) => el.nextElementSibling);
  const narrow = matchMedia("(max-width: 640px)");
  const place = () => {
    if (narrow.matches) tools.append(...movable);
    else for (let i = movable.length - 1; i >= 0; i--) actions.insertBefore(movable[i], homes[i]); // od konce: další prvek už musí být zpátky
  };
  narrow.addEventListener("change", place);
  place();

  const setOpen = (open) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? T.menuClose : T.menuOpen);
  };
  setOpen(false);
  toggle.addEventListener("click", () => setOpen(!nav.classList.contains("is-open")));
  // Zavřít po výběru odkazu, klávesou Esc, klepnutím mimo hlavičku a při rozšíření okna
  menu.addEventListener("click", (e) => e.target.closest("a") && setOpen(false));
  addEventListener("keydown", (e) => e.key === "Escape" && setOpen(false));
  document.addEventListener("click", (e) => !nav.contains(e.target) && setOpen(false));
  matchMedia("(min-width: 981px)").addEventListener("change", (e) => e.matches && setOpen(false));
}

// ---------- Pohyb: stěna ikon, sady a ukázky funkcí (vzhled je v styles.css, část Pohyb) ----------
const wall = document.querySelector(".wall");
if (wall && !reducedMotion.matches) {
  // Nekonečná smyčka: každý sloupec má ikony dvakrát za sebou
  for (const column of wall.querySelectorAll(".wall__col")) column.append(...[...column.children].map((icon) => icon.cloneNode()));
  wall.classList.add("is-looping");
  new IntersectionObserver(([entry]) => wall.classList.toggle("is-paused", !entry.isIntersecting)).observe(wall);
}
const sets = document.querySelectorAll(".set, .demo, .panel, .reason, .merge, .latest, .release, .rival, .versus, .plan, .done, .guide, .answer");
if (sets.length && !reducedMotion.matches) {
  const seen = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      if (!isIntersecting) continue;
      target.classList.add("is-playing");
      seen.unobserve(target);
    }
  }, { threshold: 0.4 });
  for (const set of sets) {
    set.classList.add("is-ready");
    seen.observe(set);
  }
}

// ---------- Hromadná instalace v HubGetu (unibox://import, src/lib/deepLink.ts) ----------
// HubGet otevře předvyplněný seznam, instalaci potvrdí uživatel tam. Mimo Windows odkaz
// nemá co otevřít – tlačítka vedou ke stažení.
const importLink = (ids, name) =>
  navigator.userAgent.includes("Windows")
    ? `unibox://import?apps=${ids.map(encodeURIComponent).join(",")}&name=${encodeURIComponent(name)}`
    : "#stahnout";
for (const link of document.querySelectorAll("[data-apps]")) link.href = importLink(link.dataset.apps.split(","), link.dataset.setName);

// ---------- Výběr aplikací na nový počítač (jen domovská stránka) ----------
const picker = document.getElementById("vyber");
if (picker) {
  const open = document.getElementById("picker-open");
  const chosen = picker.querySelector(".picker__chosen");
  const label = picker.querySelector(".picker__count");
  const [empty, one, few, many] = picker.dataset.count.split("|");
  const buttons = [...picker.querySelectorAll("[data-app]")];
  const update = () => {
    const on = buttons.filter((button) => button.getAttribute("aria-pressed") === "true");
    const n = on.length;
    label.textContent = n === 0 ? empty : `${n} ${n === 1 ? one : n < 5 ? few : many}`;
    chosen.replaceChildren(...on.map((button) => button.querySelector("img").cloneNode()));
    if (n === 0) {
      open.setAttribute("aria-disabled", "true");
      open.removeAttribute("href");
    } else {
      open.removeAttribute("aria-disabled");
      open.href = importLink(on.map((button) => button.dataset.app), picker.dataset.setName);
    }
  };
  /** Ikona přeletí z řádku seznamu na své místo mezi vybranými. */
  const fly = (button) => {
    const position = buttons.filter((b) => b.getAttribute("aria-pressed") === "true").indexOf(button);
    const target = chosen.children[position];
    const from = button.querySelector("img").getBoundingClientRect();
    const to = target.getBoundingClientRect();
    // Mimo obrazovku (telefon odrolovaný níž v seznamu) by let nebyl vidět
    if (to.bottom < 0 || to.top > innerHeight) return;
    target.animate(
      [
        { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" },
      ],
      { duration: 480, easing: "cubic-bezier(0.3, 1.1, 0.4, 1)" },
    );
  };
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const added = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(added));
      update();
      if (added && !reducedMotion.matches) fly(button);
    });
  }
  update();
}

// ---------- Obrazovky HubGetu (jen domovská stránka) ----------
const tour = document.querySelector(".tour__tabs");
if (tour) {
  const tabs = [...tour.children];
  /** Bílý jezdec pod vybranou položku. */
  const slide = () => {
    const tab = tabs.find((t) => t.getAttribute("aria-selected") === "true");
    tour.style.setProperty("--left", `${tab.offsetLeft}px`);
    tour.style.setProperty("--width", `${tab.offsetWidth}px`);
  };
  new ResizeObserver(slide).observe(tour);
  const select = (tab) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    }
    slide();
  };
  for (const tab of tabs) tab.addEventListener("click", () => select(tab));
  tour.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = tabs[(tabs.indexOf(document.activeElement) + step + tabs.length) % tabs.length];
    select(next);
    next.focus();
  });
}

// ---------- Ukázka HubGetu nanečisto (jen domovská stránka) – nic nestahuje ani neinstaluje ----------
const demo = document.querySelector(".try");
if (demo) {
  const home = demo.querySelector(".try__home");
  const detail = demo.querySelector(".try__detail");
  const search = demo.querySelector(".try__search");
  const status = demo.querySelector(".try__status");
  const none = demo.querySelector(".try__none");
  const part = (name) => detail.querySelector(`[data-try="${name}"]`);
  const more = detail.querySelector(".try__more");
  const detailGet = detail.querySelector(".try__get");
  const sourceButtons = [...detail.querySelectorAll("[data-source]")];
  // Bez diakritiky a velikosti písmen – „prehravac“ najde „Přehrávač“
  const plain = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const apps = [...demo.querySelectorAll(".try__app")].map((row) => {
    const name = row.querySelector(".try__name");
    return { row, open: name, name: name.textContent.trim(), get: row.querySelector(".try__get"), source: "winget", state: "none", percent: 0 };
  });
  let current = null;

  const paint = (app) => {
    const text = { none: T.tryInstall, downloading: `${T.tryDownloading} ${app.percent}${document.documentElement.lang === "en" ? "" : " "}%`, installing: T.tryInstalling, done: T.tryOpen }[app.state];
    for (const button of current === app ? [app.get, detailGet] : [app.get]) {
      button.textContent = text;
      // Čtečka neslyší každé procento, jen že se stahuje
      button.setAttribute("aria-label", `${app.state === "downloading" ? T.tryDownloading : text}: ${app.name}`);
      button.setAttribute("aria-disabled", String(app.state === "downloading" || app.state === "installing"));
      button.dataset.state = app.state;
      button.style.setProperty("--done", String(app.percent / 100));
    }
    if (current !== app) return;
    for (const b of sourceButtons) {
      b.setAttribute("aria-pressed", String(b.dataset.source === app.source));
      b.disabled = app.state !== "none";
    }
    part("package").textContent = app.row.dataset[app.source];
  };
  const say = (text, app) => { status.textContent = text.replace("{app}", () => app.name); };
  const run = (app) => {
    if (app.state === "done") return say(T.tryOpened, app);
    if (app.state !== "none") return;
    status.textContent = "";
    app.state = "downloading";
    const step = () => {
      app.percent = Math.min(100, app.percent + 4 + Math.round(Math.random() * 9));
      if (app.percent < 100) {
        paint(app);
        return setTimeout(step, 130);
      }
      app.state = "installing";
      paint(app);
      setTimeout(() => {
        app.state = "done";
        paint(app);
        say(T.tryDone, app);
      }, 1100);
    };
    paint(app);
    setTimeout(step, 200);
  };
  const show = (app) => {
    current = app;
    const { publisher, license } = app.row.dataset;
    part("icon").src = app.row.querySelector("img").src;
    part("name").textContent = app.name;
    part("kind").textContent = app.row.querySelector(".try__text span").textContent;
    part("about").textContent = app.row.querySelector(".try__about").textContent;
    part("publisher").textContent = publisher;
    part("license").textContent = license;
    // Tři následující aplikace ze seznamu, ať jde pokračovat bez návratu
    const at = apps.indexOf(app);
    more.replaceChildren(...[1, 2, 3].map((n) => {
      const next = apps[(at + n) % apps.length];
      const button = document.createElement("button");
      button.type = "button";
      const icon = next.row.querySelector("img").cloneNode();
      icon.removeAttribute("data-t");
      button.append(icon, next.name);
      button.addEventListener("click", () => show(next));
      return button;
    }));
    status.textContent = "";
    paint(app);
    home.hidden = true;
    detail.hidden = false;
    part("name").focus({ preventScroll: true });
    // Na telefonu je okno vyšší než obrazovka – začít od jeho začátku
    if (demo.getBoundingClientRect().top < 0) demo.scrollIntoView({ block: "start", behavior: "instant" });
  };
  for (const app of apps) {
    paint(app);
    app.open.addEventListener("click", () => show(app));
    app.get.addEventListener("click", () => run(app));
  }
  detailGet.addEventListener("click", () => run(current));
  for (const b of sourceButtons) {
    b.addEventListener("click", () => {
      current.source = b.dataset.source;
      paint(current);
    });
  }
  detail.querySelector(".try__back").addEventListener("click", () => {
    const app = current;
    current = null;
    status.textContent = "";
    detail.hidden = true;
    home.hidden = false;
    // Karta může být skrytá (hledáním nebo na menší obrazovce) – pak pokračovat od hledání
    (app.row.offsetHeight ? app.open : search).focus({ preventScroll: true });
    app.row.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
  search.addEventListener("input", () => {
    const words = plain(search.value).split(/\s+/).filter(Boolean);
    let found = 0;
    for (const app of apps) {
      const { publisher, winget, chocolatey } = app.row.dataset;
      const text = plain([app.row.querySelector(".try__text").textContent, app.row.querySelector(".try__about").textContent, publisher, winget, chocolatey].join(" "));
      // „vs code“ najde balíček vscode i bez mezery
      const on = words.every((w) => text.includes(w)) || text.includes(words.join(""));
      app.row.hidden = !on;
      if (on) found += 1;
    }
    none.hidden = found > 0;
    demo.classList.toggle("is-searching", words.length > 0);
  });
}

// ---------- Srovnání: jen rozdíly / celá tabulka ----------
const seg = document.querySelector(".seg");
if (seg) {
  const table = document.querySelector(".cmp");
  // Stejný řádek = oba nástroje to umí
  for (const row of table.tBodies[0].rows) row.classList.toggle("is-same", row.querySelectorAll(".mark--yes").length === 2);
  const show = (button) => {
    for (const b of seg.children) b.setAttribute("aria-pressed", String(b === button));
    table.classList.toggle("is-diff", button.dataset.rows === "diff");
  };
  for (const button of seg.children) button.addEventListener("click", () => show(button));
  seg.hidden = false;
  show(seg.children[0]);
}

// ---------- Odkud aplikaci nainstalovat (stránka Správci balíčků) ----------
const merge = document.querySelector(".merge");
if (merge) {
  const sources = [...merge.querySelectorAll("[data-run]")];
  const choose = (button) => {
    merge.dataset.source = button.dataset.source;
    for (const b of sources) b.setAttribute("aria-pressed", String(b === button));
    document.getElementById("merge-name").textContent = button.dataset.name;
    document.getElementById("merge-run").textContent = button.dataset.run;
  };
  for (const button of sources) button.addEventListener("click", () => choose(button));
  choose(sources[0]);
}

// ---------- Příkazy nástrojů pro vývojáře (stránka Správci balíčků) ----------
const tabs = [...document.querySelectorAll("[role=tab][data-cmd]")];
const cmd = document.getElementById("term-cmd");
const copyBtn = document.getElementById("term-copy");
if (cmd && copyBtn) {
  // Tabulátor dojde na vybraný nástroj, mezi nástroji se přechází šipkami
  for (const tab of tabs) {
    tab.tabIndex = tab.getAttribute("aria-selected") === "true" ? 0 : -1;
    tab.addEventListener("keydown", (e) => {
      const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      next.click();
      next.focus();
    });
    tab.addEventListener("click", () => {
      for (const t of tabs) {
        t.setAttribute("aria-selected", String(t === tab));
        t.tabIndex = t === tab ? 0 : -1;
      }
      cmd.textContent = tab.dataset.cmd;
      copyBtn.textContent = T.copy;
    });
  }
  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(cmd.textContent);
      copyBtn.textContent = T.copied;
    } catch {
      copyBtn.textContent = T.copyFailed;
    }
    setTimeout(() => (copyBtn.textContent = T.copy), 1800);
  });
}

// ---------- Kontaktní formulář (jen stránka Kontakt) ----------
// Web3Forms pošle zprávu e-mailem autorovi, „Odpovědět“ míří na e-mail odesílatele.
const contactForm = document.getElementById("contact-form");
const contactDone = document.getElementById("contact-done");
if (contactForm && contactDone) {
  const status = contactForm.querySelector(".contact-form__status");
  const submit = contactForm.querySelector("[type=submit]");
  const submitLabel = submit.querySelector("span");
  const sendLabel = submitLabel.textContent;
  // E-mail čte autor – téma vždy česky, bez ohledu na jazyk stránky
  const TOPICS = { question: "Dotaz", bug: "Chyba", idea: "Nápad", collaboration: "Spolupráce", other: "Jiné" };

  // Odkaz s tématem (kontakt.html#idea) ho rovnou vybere
  const linked = [...contactForm.elements.topic].find((el) => el.id === location.hash.slice(1));
  if (linked) linked.checked = true;

  // Vrátí text chyby, nebo null po úspěšném odeslání
  const send = async (body) => {
    let response;
    try {
      response = await fetch("https://api.web3forms.com/submit", {
        method: "POST",
        // JSON, ne formulář – na x-www-form-urlencoded služba odpoví přesměrováním (CORS chyba)
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      return T.contactOffline;
    }
    if (response.status === 429) return T.contactRateLimit;
    const result = await response.json().catch(() => null);
    if (response.ok && result?.success) return null;
    // Důvod odmítnutí od služby (např. podezření na spam) – anglicky, ale řekne víc než obecná chyba
    return result?.message ? `${T.contactFailed} ${T.contactReason}: ${result.message}` : T.contactFailed;
  };

  // Nejvýš jedna zpráva za půl minuty – klíč služby má společný měsíční limit s aplikací
  const SEND_PAUSE = 30000;
  let lastSent = -Infinity;

  contactForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (performance.now() - lastSent < SEND_PAUSE) {
      status.textContent = T.contactRateLimit;
      return;
    }
    const data = new FormData(contactForm);
    const topic = TOPICS[data.get("topic")] || TOPICS.other;
    const name = String(data.get("name") || "").trim();
    const email = String(data.get("email") || "").trim();
    status.textContent = "";
    submit.disabled = true;
    submitLabel.textContent = T.sending;
    const error = await send({
      access_key: CONTACT_FORM_KEY,
      subject: `HubGet (web): ${topic}${name ? ` – ${name}` : ""}`,
      from_name: "HubGet – web",
      name: name || "—",
      email,
      Téma: topic,
      message: String(data.get("message") || "").trim(),
      Odkud: `web hubget.eu (${document.documentElement.lang === "en" ? "anglicky" : "česky"})`,
      // Zaškrtnutá past = robot, Web3Forms zprávu zahodí
      ...(data.has("botcheck") && { botcheck: true }),
    });
    submit.disabled = false;
    submitLabel.textContent = sendLabel;
    if (error) {
      status.textContent = error;
      return;
    }
    lastSent = performance.now();
    contactDone.querySelector("[data-email]").textContent = email;
    contactForm.reset();
    contactForm.hidden = true;
    contactDone.hidden = false;
    contactDone.querySelector("h2").focus();
  });

  contactDone.querySelector("button").addEventListener("click", () => {
    contactDone.hidden = true;
    contactForm.hidden = false;
    contactForm.querySelector("textarea").focus();
  });
}

// Co je správce balíčků: stejná instalace dvakrát – ručně krok po kroku, se správcem na jedno kliknutí
for (const way of document.querySelectorAll(".way")) {
  const auto = way.dataset.way === "auto";
  const steps = [...way.querySelectorAll("li")];
  const last = steps.length - 1;
  const move = way.querySelector(".way__move");
  const note = way.querySelector(".way__note");
  const go = way.querySelector(".way__go");
  const idle = { note: note.textContent, go: go.textContent };
  let at = -1;
  const label = (i) => steps[i].querySelector("b").textContent;

  const place = () => {
    // Zastávka leží v levém horním rohu svého kroku
    const step = steps[Math.max(at, 0)];
    move.style.translate = `${step.offsetLeft}px ${step.offsetTop}px`;
  };
  const show = () => {
    steps.forEach((step, i) => {
      step.classList.toggle("is-done", i < at || at === last);
      step.classList.toggle("is-now", i === at);
    });
    way.classList.toggle("is-moving", at >= 0);
    way.classList.toggle("is-home", at === last);
    const running = (auto && at >= 0 && at < last) || at === last - 1;
    go.setAttribute("aria-disabled", String(running));
    if (at < 0) [note.textContent, go.textContent] = [idle.note, idle.go];
    else if (at === last) [note.textContent, go.textContent] = [auto ? T.wayAutoDone : T.wayHandDone, T.wayAgain];
    else {
      note.textContent = T.wayProgress.replace("{n}", at + 1).replace("{step}", () => label(at));
      // Ručně nese tlačítko vždy název dalšího kroku
      if (!auto && at < last - 1) go.textContent = label(at + 1);
    }
    place();
  };
  const next = () => {
    at += 1;
    show();
    // Za posledním krokem aplikace dojede do počítače sama
    if (at < last && (auto || at === last - 1)) setTimeout(next, 1100);
  };
  go.addEventListener("click", () => {
    if (go.getAttribute("aria-disabled") === "true") return;
    if (at === last) {
      at = -1;
      show();
    } else if (at < last - 1) next();
  });
  new ResizeObserver(place).observe(way);
}
