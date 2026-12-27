/**
 * Poznámky k vydání (zobrazují se v aplikaci, fungují i bez internetu).
 * Nové vydání přidejte na začátek pole – `pnpm release` z něj zároveň
 * aktualizuje domovskou stránku webu (scripts/website-release.mjs).
 */
import type { Localized } from "./editorial";

/** Karta „To nejlepší z verze“ na domovské stránce webu. */
export interface FeaturedNews {
  title: Localized;
  text: Localized;
  /**
   * Odkaz karty na domovské stránce: kotva domovské stránky ("#stahnout") nebo podstránka,
   * která má v každém jazyce jiný soubor ({ cs: "funkce.html#po-spusteni", en: "features.html#po-spusteni" });
   * bez odkazu vede karta na záznam verze v Novinkách.
   */
  href?: string | Localized;
}

export interface Release {
  version: string;
  /** Datum vydání (YYYY-MM-DD). */
  date: string;
  highlights: Localized[];
  /** Dvě největší novinky pro web; bez nich se karty složí z prvních dvou bodů `highlights`. */
  featured?: FeaturedNews[];
}

export const CHANGELOG: Release[] = [
  {
    version: "0.3.9",
    date: "2026-12-27",
    highlights: [
      {
        cs: "Popisy 300 oblíbených aplikací jsou v jazyce, ve kterém HubGet používáte. Dřív byly většinou anglicky.",
        en: "Descriptions of 300 popular apps are now in the language you use HubGet in. Most of them used to be in English only.",
      },
      {
        cs: "Nový instalátor: vypadá jako stránka aplikace, má méně kroků a zhruba poloviční velikost. Celý katalog se stáhne po prvním spuštění.",
        en: "A new installer: it looks like an app page, has fewer steps and is about half the size. The full catalog downloads after the first start.",
      },
      {
        cs: "Klidnější detail aplikace: vpravo nahoře zůstaly Oblíbené a Sdílet, méně časté akce jsou v nabídce ⋯.",
        en: "A calmer app page: Favorites and Share stay at the top right, less common actions moved to the ⋯ menu.",
      },
      {
        cs: "Rychlejší start. Logo, vyhledávání a tlačítka okna jsou v jedné řadě nahoře a ikona na hlavním panelu má stejnou barvu jako rozhraní.",
        en: "Faster startup. The logo, search and window buttons share one row at the top, and the taskbar icon matches the color of the interface.",
      },
      {
        cs: "Bezpečnější instalace: správci balíčků pracují s právy správce v chráněné dočasné složce. Když zdroj nejde ověřit, HubGet na něj sám nepřejde a v detailu aplikace na to upozorní.",
        en: "Safer installs: package managers with administrator rights work in a protected temporary folder. HubGet no longer switches to a source it can’t verify on its own and warns you on the app page.",
      },
      {
        cs: "Uvolněné aplikace: starší záloha nepřepíše novější nastavení, přerušené uvolnění se po startu dokončí a když se záloha nepovede, aplikace zůstane nainstalovaná.",
        en: "Offloaded apps: an older backup no longer overwrites newer settings, an interrupted offload finishes after the next start, and if the backup fails, the app stays installed.",
      },
      {
        cs: "Přesnější hledání a Nově v katalogu rozdělené po dnech. Aplikace z Chocolatey nezmizí ze seznamu, když winget neodpoví.",
        en: "More accurate search, and New in the catalog is grouped by day. Chocolatey apps no longer disappear from the list when winget doesn’t respond.",
      },
      {
        cs: "Stránku Výběr redakce jsme odebrali.",
        en: "The Editors’ choice page is gone.",
      },
    ],
    featured: [
      {
        title: { cs: "Popisy ve vašem jazyce", en: "Descriptions in your language" },
        text: {
          cs: "U 300 oblíbených aplikací si přečtete česky, k čemu jsou.",
          en: "300 popular apps are described in the language you use HubGet in.",
        },
      },
      {
        title: { cs: "Menší instalátor", en: "A smaller installer" },
        text: {
          cs: "Poloviční velikost, méně kroků a vzhled jako stránka aplikace.",
          en: "Half the size, fewer steps and the look of an app page.",
        },
        href: "#stahnout",
      },
    ],
  },
  {
    version: "0.3.8",
    date: "2026-12-25",
    highlights: [
      {
        cs: "Nové logo: písmeno H se šipkou stahování. Tlačítka a aktivní prvky mají stejnou barvu jako logo a barvu si vyberete sami (Nastavení → Vzhled) – logo v aplikaci se přebarví s nimi.",
        en: "A new logo: the letter H with a download arrow. Buttons and active elements share the logo’s color, and you can pick your own (Settings → Appearance) – the logo in the app changes with them.",
      },
      {
        cs: "Klidnější vzhled v celé aplikaci: výrazné je jen hlavní tlačítko, ostatní jsou tichá, bez záře a nápisů velkými písmeny.",
        en: "A calmer look across the whole app: only the main button stands out, the others stay quiet, with no glow and no all-caps labels.",
      },
      {
        cs: "Bezpečnější úklid po odinstalaci: HubGet nabídne jen data odinstalované aplikace. Složky podobně pojmenovaných programů, jiných aplikací stejného vydavatele i společné složky .NET a PowerShellu nechá být – a když máte aplikaci nainstalovanou dvakrát, nesáhne na data druhé kopie.",
        en: "Safer cleanup after uninstalling: HubGet only offers data of the app you removed. Folders of similarly named programs, other apps by the same publisher and the shared .NET and PowerShell folders are left alone, and if you have an app installed twice, the other copy keeps its data.",
      },
      {
        cs: "Víc účtů v jednom počítači: oblíbené, sada balíčků, seznam počítačů a vzhled aplikací se mezi účty nemíchají. Po přihlášení jiného účtu se odloží a po návratu se zase objeví.",
        en: "Several accounts on one PC: favorites, the bundle, the list of PCs and app looks no longer mix between accounts. They are set aside when another account signs in and come back when you return.",
      },
      {
        cs: "Opakování po chybě zopakuje přesně stejnou operaci: uvolnění aplikace zůstane uvolněním a nastavení nechá, vrácená vadná verze se znovu nenainstaluje.",
        en: "Retrying after an error repeats exactly the same operation: offloading an app stays an offload and keeps its settings, and a faulty version you rolled back is not installed again.",
      },
      {
        cs: "Hodnocení hvězdičkami už nepřepíše text vaší dřívější recenze.",
        en: "Rating with stars no longer overwrites the text of your earlier review.",
      },
    ],
    featured: [
      {
        title: { cs: "Nové logo, vaše barva", en: "A new logo in your color" },
        text: {
          cs: "Logo a celé rozhraní mají jednu barvu. Vyberete si ji v Nastavení.",
          en: "The logo and the whole interface share one color. Pick it in Settings.",
        },
      },
      {
        title: { cs: "Bezpečnější úklid", en: "Safer cleanup" },
        text: {
          cs: "Po odinstalaci se nabídnou jen data aplikace, kterou jste odebrali.",
          en: "After uninstalling, you are only offered data of the app you removed.",
        },
      },
    ],
  },
  {
    version: "0.3.7",
    date: "2026-12-15",
    highlights: [
      {
        cs: "Čistší rozhraní: míň pruhů a štítků, jedna hlavní věc na obrazovce a zbytek v nabídkách. Boční panel se přizpůsobí výšce okna a v maximalizovaném okně se celé rozhraní samo zvětší (Nastavení → Vzhled → Přístupnost).",
        en: "A cleaner interface: fewer banners and badges, one main thing per screen and the rest in menus. The sidebar adapts to the window height, and in a maximized window the whole interface grows on its own (Settings → Appearance → Accessibility).",
      },
      {
        cs: "Lepší ochrana: přísnější kontrola toho, co HubGet spouští s právy správce, ochrana proti podstrčeným knihovnám, potvrzení instalací poslaných z jiného počítače a varování v přehledu před Aktualizovat vše, když se instalátor stahuje z jiného serveru.",
        en: "Better protection: stricter checks of what HubGet runs as administrator, protection against planted libraries, confirmation of installs sent from another PC, and a warning in the overview before Update all when an installer comes from a different host.",
      },
      {
        cs: "Aktualizace s právy správce bez ptaní (výchozí vypnuto): po jednom potvrzení je HubGet nainstaluje sám i na pozadí – jen aktualizace z oficiálního zdroje wingetu. Nastavení → Aktualizace balíčků → Práva správce.",
        en: "Administrator updates without asking (off by default): after one confirmation HubGet installs them on its own, even in the background – only updates from the official winget source. Settings → Package updates → Administrator rights.",
      },
      {
        cs: "Hledání jako v obchodech: návrhy aplikací při psaní, oprava překlepů („Měli jste na mysli…“) a filtry podle kategorie, licence, hodnocení a ověřeného vydavatele.",
        en: "Search like in app stores: app suggestions as you type, typo correction (“Did you mean…”) and filters by category, license, rating and verified publisher.",
      },
      {
        cs: "Výběr redakce s krátkým zdůvodněním, stránka vývojáře se všemi jeho aplikacemi, řazení recenzí a Moje recenze na jednom místě.",
        en: "Editors’ choice with a short reason, a developer page with all their apps, review sorting, and My reviews in one place.",
      },
      {
        cs: "Kamera, mikrofon a poloha: které aplikace je naposledy použily – v Přehledu počítače i v detailu aplikace.",
        en: "Camera, microphone and location: which apps used them last – in the PC overview and on the app page.",
      },
      {
        cs: "HubGet umí nepoužívané aplikace sám uvolnit po 3, 6 nebo 12 měsících, podobně jako iPhone – nastavení a data zůstanou (výchozí vypnuto).",
        en: "HubGet can offload unused apps on its own after 3, 6 or 12 months, much like iPhone – settings and data stay (off by default).",
      },
    ],
    featured: [
      {
        title: { cs: "Čistší a přehlednější", en: "Cleaner and clearer" },
        text: {
          cs: "Míň informací najednou a rozhraní, které se přizpůsobí velikosti okna.",
          en: "Less information at once and an interface that adapts to the window size.",
        },
      },
      {
        title: { cs: "Lepší ochrana", en: "Better protection" },
        text: {
          cs: "Přísnější kontrola všeho, co se spouští s právy správce.",
          en: "Stricter checks of everything that runs as administrator.",
        },
      },
    ],
  },
  {
    version: "0.3.6",
    date: "2026-12-09",
    highlights: [
      {
        cs: "Víc aktualizací najednou: souběžně až 4 operace (výchozí 3, v Nastavení → Aktualizace balíčků). Instalace MSI se samy vystřídají, Chocolatey a Scoop běží po jedné, dialogy se nepřekrývají.",
        en: "Several updates at once: up to 4 operations in parallel (3 by default, in Settings → Package updates). MSI installs take turns on their own, Chocolatey and Scoop run one at a time, dialogs don’t overlap.",
      },
      {
        cs: "Aktualizace ze spánku: Plánovač úloh Windows počítač v noci probudí, HubGet aktualizuje a zase ho uspí – jen počítač, který spal, a na baterii ho nebudí.",
        en: "Updates from sleep: Windows Task Scheduler wakes the PC at night, HubGet updates and puts it back to sleep – only a PC that was asleep, and never on battery.",
      },
      {
        cs: "Aplikace v češtině: Firefox, Firefox ESR a Thunderbird se nainstalují rovnou v jazyce HubGetu.",
        en: "Apps in your language: Firefox, Firefox ESR and Thunderbird install right away in HubGet’s language.",
      },
      {
        cs: "Oznámení na telefon přes ntfy (open source, zdarma, bez účtu) – chyby, dokončené aktualizace a nalezené aktualizace.",
        en: "Phone notifications via ntfy (open source, free, no account) – failures, finished updates and updates found.",
      },
      {
        cs: "Přehled počítače: aktualizace Windows s instalací jedním kliknutím a nevyžádané programy (předinstalované zkušební antiviry, reklamní lišty, pochybné optimalizátory).",
        en: "PC overview: Windows updates installed in one click, and unwanted programs (preinstalled trial antiviruses, ad toolbars, dubious optimizers).",
      },
      {
        cs: "Rodičovský zámek: instalace a odinstalace jen s PINem, schválené aplikace bez něj – pro dětský nebo sdílený počítač.",
        en: "Parental lock: installs and uninstalls only with a PIN, approved apps without it – for a child’s or shared PC.",
      },
    ],
    featured: [
      {
        title: { cs: "Víc aktualizací najednou", en: "Several updates at once" },
        text: {
          cs: "Až čtyři instalace a aktualizace souběžně – dávka doběhne rychleji.",
          en: "Up to four installs and updates in parallel – a batch finishes sooner.",
        },
      },
      {
        title: { cs: "Aktualizace v noci", en: "Updates at night" },
        text: {
          cs: "HubGet počítač probudí, aktualizuje a zase uspí.",
          en: "HubGet wakes the PC, updates and puts it back to sleep.",
        },
      },
    ],
  },
  {
    version: "0.3.5",
    date: "2026-11-24",
    highlights: [
      {
        cs: "Kontrola instalátoru Microsoft Defenderem je výchozí vypnutá – u velkých instalátorů (třeba ChatGPT) zdržela instalaci i o několik minut. Zapnout jde v Nastavení → Aktualizace balíčků; Defender instalátor prověřuje při spuštění i bez ní.",
        en: "The Microsoft Defender installer scan is now off by default – for large installers (like ChatGPT) it delayed the install by several minutes. Turn it on in Settings → Package updates; Defender checks the installer when it runs even without it.",
      },
      {
        cs: "Zapnutou kontrolu Defenderem jde zrušit tlačítkem Zrušit – dřív se čekalo, až sken doběhne.",
        en: "A running Defender scan can be cancelled with the Cancel button – before, you had to wait for the scan to finish.",
      },
    ],
    featured: [
      {
        title: { cs: "Rychlejší instalace velkých aplikací", en: "Faster installs of large apps" },
        text: {
          cs: "Úplný sken instalátoru Defenderem už instalaci nezdržuje – je volitelný.",
          en: "A full Defender scan of the installer no longer slows the install – it’s optional.",
        },
      },
      {
        title: { cs: "Sken jde zrušit", en: "The scan can be cancelled" },
        text: {
          cs: "Když kontrolu Defenderem zapnete, jde ji kdykoli zrušit.",
          en: "If you turn the Defender scan on, you can cancel it any time.",
        },
      },
    ],
  },
  {
    version: "0.3.4",
    date: "2026-11-24",
    highlights: [
      {
        cs: "Aktualizovat jde každá aplikace: programy a služby, které drží její soubory (virtuální kamera, grafické doplňky, nástroje výrobce počítače), HubGet během aktualizace zavře a hlídá, aby se nespustily znovu. Aplikace MSIX čekající na zavření (ChatGPT) dokončí hned.",
        en: "Every app can be updated: programs and services holding its files (virtual camera, graphics overlays, PC maker tools) are closed during the update and kept from starting again. MSIX apps waiting to close (ChatGPT) are finished right away.",
      },
      {
        cs: "Proč aktualizace selhala? – průvodce najde příčinu a jedním kliknutím ji opraví. K tomu Zkusit neúspěšné znovu, Po dokončení uspat nebo vypnout, Dokončit při příštím přihlášení a předvyplněné hlášení chyby v manifestu wingetu.",
        en: "Why did the update fail? – a guide finds the cause and fixes it in one click. Plus Retry failed, Sleep or shut down when done, Finish at next sign-in and a prefilled report of a winget manifest problem.",
      },
      {
        cs: "Aktualizace pod kontrolou: pozastavení automatických aktualizací na 1–7 dní, velké verze jen ručně, přehled před Aktualizovat vše (verze, velikost, novinky), stahování předem, kontrola po aktualizaci a limit rychlosti stahování.",
        en: "Updates under control: pause automatic updates for 1–7 days, major versions manually only, an overview before Update all (versions, size, what’s new), downloading ahead, a post-update check and a download speed limit.",
      },
      {
        cs: "Moje počítače: Aktualizovat tam, Nainstalovat na jiný počítač a automatická instalace aplikací přidaných na ostatních počítačích – provede se, jakmile tam HubGet poběží. Po přeinstalování Windows HubGet nabídne vrátit aplikace počítače.",
        en: "My computers: Update there, Install on another PC and automatic install of apps added on your other PCs – done as soon as HubGet runs there. After reinstalling Windows, HubGet offers to bring the PC’s apps back.",
      },
      {
        cs: "Nainstalovat později (v noci, za hodinu, ve zvolený čas – počítač do té doby neusne) a Vyzkoušet na týden: nespuštěnou aplikaci HubGet po týdnu nabídne odinstalovat.",
        en: "Install later (tonight, in an hour, at a chosen time – the PC won’t sleep until then) and Try for a week: if you never open the app, HubGet offers to uninstall it after a week.",
      },
      {
        cs: "Soukromí aplikací: vypnutí telemetrie Firefoxu, Chromu, Edge, Brave, VS Code, Office, .NET a dalších jejich oficiálními zásadami. Stažené instalátory před spuštěním prověří Microsoft Defender.",
        en: "App privacy: turn off telemetry in Firefox, Chrome, Edge, Brave, VS Code, Office, .NET and more using their official policies. Downloaded installers are scanned by Microsoft Defender before they run.",
      },
      {
        cs: "Jako v App Storu: průběh instalace zůstane vidět i při posunu detailu, stahování jde pozastavit a navázat, dřív nainstalované aplikace mají ikonu mráčku (i vlastní stránku) a aplikaci jde uvolnit – odinstalovat a nechat si nastavení.",
        en: "Like the App Store: install progress stays visible while you scroll the details, downloads can be paused and resumed, previously installed apps get a cloud icon (and their own page) and an app can be offloaded – uninstalled while keeping its settings.",
      },
      {
        cs: "Domů: významné aktualizace nainstalovaných aplikací, Doporučeno pro vás podle toho, co máte, a výzva k hodnocení pár dní po instalaci.",
        en: "Home: major updates of installed apps, Recommended for you based on what you have, and a rating prompt a few days after installing.",
      },
      {
        cs: "Předběžné verze (Beta, Insiders, Nightly) vedle stabilní, odkazy na podporu vývojářů open-source aplikací a rychlé akce na ikoně s počtem aktualizací, Nainstalovanými a Hledáním.",
        en: "Preview versions (Beta, Insiders, Nightly) next to the stable one, links to support developers of open-source apps, and taskbar quick actions with the update count, Installed and Search.",
      },
    ],
    featured: [
      {
        title: { cs: "Aktualizovat jde cokoli", en: "Anything can be updated" },
        text: {
          cs: "Programy, které drží soubory aplikace, HubGet zavře a aktualizaci dokončí.",
          en: "Programs holding the app’s files are closed and the update finishes.",
        },
      },
      {
        title: { cs: "Všechny vaše počítače", en: "All your PCs" },
        text: {
          cs: "Aktualizujte a instalujte i na ostatních počítačích na účtu.",
          en: "Update and install on your other PCs on the account too.",
        },
      },
    ],
  },
  {
    version: "0.3.3",
    date: "2026-11-21",
    highlights: [
      {
        cs: "Aktualizace aplikací MSIX s vlastní službou Windows (nový ChatGPT s Codexem) se zopakuje s právy správce – dřív skončila chybou 0x80073D28.",
        en: "Updates of MSIX apps with their own Windows service (the new ChatGPT with Codex) are retried with administrator rights – before, they failed with error 0x80073D28.",
      },
      {
        cs: "Když soubory aplikace drží jiný program (třeba virtuální kameru OBS prohlížeč nebo videohovor), HubGet napíše který a nabídne ho zavřít – dřív hlásil, že běží aplikace sama.",
        en: "When another program holds the app’s files (for example a browser or video call using the OBS virtual camera), HubGet names it and offers to close it – before, it said the app itself was running.",
      },
    ],
    featured: [
      {
        title: { cs: "Aktualizace, které potřebují správce", en: "Updates that need an administrator" },
        text: {
          cs: "Aplikace MSIX s vlastní službou (nový ChatGPT) se aktualizují s právy správce.",
          en: "MSIX apps with their own service (the new ChatGPT) update with administrator rights.",
        },
      },
      {
        title: { cs: "Kdo blokuje aktualizaci", en: "What blocks an update" },
        text: {
          cs: "Když aktualizaci brání jiný program, HubGet napíše který a nabídne ho zavřít.",
          en: "When another program blocks an update, HubGet names it and offers to close it.",
        },
      },
    ],
  },
  {
    version: "0.3.2",
    date: "2026-11-21",
    highlights: [
      {
        cs: "Hry ze všech obchodů: kromě Steamu teď Knihovna ukáže i hry z Epic Games, EA app, GOG Galaxy, Ubisoft Connect a Battle.net – s ikonou, velikostí a spuštěním přes jejich obchod.",
        en: "Games from every store: besides Steam, the Library now shows games from Epic Games, EA app, GOG Galaxy, Ubisoft Connect and Battle.net – with icon, size and launching through their store.",
      },
      {
        cs: "Kontrola podpisu instalátoru: před instalací a aktualizací HubGet ověří digitální podpis staženého instalátoru. Neplatný podpis nebo nový vydavatel instalaci zastaví a vysvětlí proč.",
        en: "Installer signature check: before installing or updating, HubGet verifies the digital signature of the downloaded installer. An invalid signature or a new publisher stops the installation and explains why.",
      },
      {
        cs: "Opravit aplikaci: v nabídce nainstalované aplikace spustí opravu přes winget, pokud ji instalátor podporuje.",
        en: "Repair app: in the menu of an installed app, runs a repair through winget when the installer supports it.",
      },
      {
        cs: "Převzít do správy: aplikace nainstalované mimo HubGet, které jsou v katalogu, můžete jedním klikem převzít – HubGet pak hlídá jejich aktualizace.",
        en: "Take over: apps installed outside HubGet that are in the catalog can be taken over with one click – HubGet then watches their updates.",
      },
      {
        cs: "Aplikace, které se aktualizují samy (Chrome, Firefox, Discord…), dostanou na vlastní aktualizaci 14 dní (bezpečnostní opravu 3 dny), než ji nabídne HubGet.",
        en: "Apps that update themselves (Chrome, Firefox, Discord…) get 14 days to update on their own (3 days for a security fix) before HubGet offers the update.",
      },
      {
        cs: "Porovnat aplikace: až čtyři aplikace vedle sebe – hodnocení, velikost, licence, poslední vydání, podporované správce. Nově v katalogu: co přibylo za 7, 30 nebo 90 dní.",
        en: "Compare apps: up to four apps side by side – rating, size, license, last release, supported managers. New in the catalog: what was added in the last 7, 30 or 90 days.",
      },
      {
        cs: "Nový počítač: vyberte aplikace po skupinách (prohlížeč, kancelář, komunikace, multimédia…) a nainstalujte je najednou. Hledání podle účelu česky – „střih videa“, „hesla“, „pdf“.",
        en: "New PC: pick apps by group (browser, office, chat, media…) and install them all at once. Search by purpose – “video editing”, “passwords”, “pdf”.",
      },
      {
        cs: "Přehled počítače: úklid předinstalovaných aplikací Windows (dají se vrátit z Microsoft Store) a volitelné aktualizace ovladačů z Windows Update.",
        en: "PC overview: clean up apps preinstalled with Windows (they can be restored from the Microsoft Store) and optional driver updates from Windows Update.",
      },
      {
        cs: "Upozornění na opuštěné aplikace (projekt archivovaný nebo roky bez změn), Nedávno aktualizováno v Knihovně a Váš rok s HubGetem – kolik jste instalovali, aktualizovali a kolik času ušetřili.",
        en: "Warnings about abandoned apps (archived project or years without changes), Recently updated in the Library and Your year with HubGet – how much you installed, updated and how much time you saved.",
      },
      {
        cs: "Komunita: návrhy aplikací do katalogu s hlasováním, odpovědi vývojářů na recenze, žebříček podle instalací v HubGetu (30, 90, 365 dní; sdílení je dobrovolné) a statistiky instalací pro vývojáře.",
        en: "Community: suggest apps for the catalog and vote, developer replies to reviews, a chart by installs in HubGet (30, 90, 365 days; sharing is opt-in) and install statistics for developers.",
      },
      {
        cs: "Přístupnost: velikost textu (nebo podle Windows), omezení animací, podtržené odkazy, odkaz Přeskočit na obsah a lepší podpora režimu vysokého kontrastu.",
        en: "Accessibility: text size (or follow Windows), reduced motion, underlined links, a Skip to content link and better support for high contrast mode.",
      },
    ],
    featured: [
      {
        title: { cs: "Hry ze všech obchodů", en: "Games from every store" },
        text: {
          cs: "Steam, Epic, EA, GOG, Ubisoft i Battle.net v jedné Knihovně.",
          en: "Steam, Epic, EA, GOG, Ubisoft and Battle.net in one Library.",
        },
      },
      {
        title: { cs: "Kontrola podpisu instalátoru", en: "Installer signature check" },
        text: {
          cs: "Neplatný podpis nebo nový vydavatel instalaci zastaví dřív, než se spustí.",
          en: "An invalid signature or a new publisher stops the installation before it runs.",
        },
      },
    ],
  },
  {
    version: "0.3.1",
    date: "2026-11-19",
    highlights: [
      {
        cs: "Bezpečnostní aktualizace napřed: aktualizace, které opravují bezpečnostní chybu, mají červený štítek, jsou v seznamu první a nečekají na minimální stáří. U balíčků pro vývojáře volitelně i známé zranitelnosti z OSV.dev.",
        en: "Security updates first: updates that fix a security issue get a red badge, come first in the list and don't wait for the minimum age. Developer packages can optionally be checked for known vulnerabilities on OSV.dev.",
      },
      {
        cs: "Jedno procento za stahování i instalaci se zbývajícím časem, průběh na ikoně v hlavním panelu a rychlé akce po kliknutí pravým tlačítkem na ikonu (Dostupné aktualizace, Aktualizovat vše, Přehled počítače).",
        en: "One percentage for download and install with time remaining, progress on the taskbar icon and quick actions when you right-click the icon (Available updates, Update all, PC overview).",
      },
      {
        cs: "Čím otevřu tento soubor? Přetáhněte soubor do okna HubGetu (nebo hledejte „.psd“) a HubGet nabídne aplikace, které ho otevřou.",
        en: "What opens this file? Drop a file onto the HubGet window (or search for “.psd”) and HubGet offers apps that open it.",
      },
      {
        cs: "Vyzkoušet ve Windows Sandboxu (nabídka u Instalovat): aplikace se nainstaluje do izolovaných Windows, která se po zavření zahodí.",
        en: "Try in Windows Sandbox (in the Install menu): the app installs into isolated Windows that are thrown away when closed.",
      },
      {
        cs: "Nastavení aplikací: záloha před aktualizací (při vrácení aktualizace se vrátí i nastavení) a přenos na nový počítač v jednom souboru zašifrovaném heslem.",
        en: "App settings: a backup before each update (rolling back restores the settings too) and moving them to a new PC in one password-encrypted file.",
      },
      {
        cs: "Sady balíčků: offline balíček s instalátory a skriptem install.cmd pro počítač bez internetu a export pro winget configure.",
        en: "Bundles: an offline package with installers and an install.cmd script for a PC without internet, and an export for winget configure.",
      },
      {
        cs: "Přehled počítače: stav Windows (konec podpory, čekající restart, místo na disku, body obnovení) a open-source náhrady za uzavřené aplikace.",
        en: "PC overview: Windows status (end of support, pending restart, disk space, restore points) and open-source replacements for closed-source apps.",
      },
      {
        cs: "U aktualizace přes víc verzí poznámky ke všem vydáním, která přeskočí; instalace, na kterou by nestačilo místo na disku, se nespustí.",
        en: "For an update that skips several versions, release notes for all of them; an installation that wouldn't fit on the disk doesn't start.",
      },
      {
        cs: "Tlačítka v oznámeních Windows: Aktualizovat vše, Otevřít nově nainstalovanou aplikaci, Podrobnosti o chybě.",
        en: "Buttons in Windows notifications: Update all, Open a newly installed app, error Details.",
      },
      {
        cs: "Pro firmy zásady skupiny (šablona ADMX, Intune): povolení správci a schválené aplikace, vynucené aktualizace, bez přihlášení. Volitelně spolehlivost verzí od komunity a diagnostika pro podporu.",
        en: "For companies, Group Policy (ADMX template, Intune): allowed package managers and approved apps, required updates, no sign-in. Optional version reliability from the community and diagnostics for support.",
      },
    ],
    featured: [
      {
        title: { cs: "Bezpečnostní aktualizace napřed", en: "Security updates first" },
        text: {
          cs: "Aktualizace, které opravují bezpečnostní chybu, jsou vidět první a nečekají.",
          en: "Updates that fix a security issue show first and don't wait.",
        },
      },
      {
        title: { cs: "Čím otevřu tento soubor?", en: "What opens this file?" },
        text: {
          cs: "Přetáhněte soubor do okna a HubGet nabídne aplikace, které ho otevřou.",
          en: "Drop a file onto the window and HubGet offers apps that open it.",
        },
      },
    ],
  },
  {
    version: "0.3.0",
    date: "2026-11-19",
    highlights: [
      {
        cs: "Přehled počítače (v postranním panelu pod Knihovnou): kolik aplikací máte a kolik zabírají, největší z nich, aplikace spouštěné s Windows, které nepoužíváte, úklid mezipamětí správců balíčků a kontrola digitálních podpisů programů.",
        en: "PC overview (in the sidebar under Library): how many apps you have and how much space they take, the largest ones, apps that start with Windows but you don't use, cleaning up package manager caches and checking program signatures.",
      },
      {
        cs: "Příkaz hubget v terminálu: hubget install vlc, hubget update, hubget search … v příkazovém řádku i PowerShellu – průběh ukáže HubGet.",
        en: "The hubget command in the terminal: hubget install vlc, hubget update, hubget search … in Command Prompt and PowerShell – HubGet shows the progress.",
      },
      {
        cs: "Vrácení aktualizace: když nová verze nefunguje, jedním kliknutím zpět na tu předchozí – vadnou verzi automatické aktualizace přeskočí. Ze Starších verzí jde nainstalovat i verzi starší, než máte.",
        en: "Roll back an update: if a new version doesn't work, go back to the previous one in one click – automatic updates then skip the faulty version. Older versions can now be installed over a newer one too.",
      },
      {
        cs: "Běžící aplikace se před aktualizací zavírají bez dialogu. Když se aplikace ptá na uložení práce (Word, grafické editory), HubGet počká, až ji zavřete.",
        en: "Running apps are closed before an update without a dialog. If an app asks you to save your work (Word, graphics editors), HubGet waits until you close it.",
      },
      {
        cs: "Nainstalované: nová záložka Nepoužívané (aplikace, které jste 90 dní nespustili, i s hromadnou odinstalací), řazení podle velikosti, upozornění na programy bez bezpečnostních oprav a na aplikace nainstalované dvakrát, u aktualizací Co je nového.",
        en: "Installed: a new Unused tab (apps you haven't opened for 90 days, with bulk uninstall), sorting by size, warnings about programs without security updates and apps installed twice, and What's new for updates.",
      },
      {
        cs: "Hlídání aplikací: zvonek v detailu aplikace – HubGet dá vědět, až vyjde nová verze nebo až aplikaci z webu výrobce půjde nainstalovat přes HubGet.",
        en: "Watch apps: the bell on an app's page – HubGet lets you know when a new version comes out or when an app from the developer's website can be installed through HubGet.",
      },
      {
        cs: "Moje počítače (Nastavení): aplikace a čekající aktualizace všech vašich počítačů; co tu chybí, sem nainstalujete jedním kliknutím.",
        en: "My PCs (Settings): apps and pending updates on all your PCs; install what's missing here in one click.",
      },
      {
        cs: "Ohleduplnější automatické aktualizace: ne během hry, filmu přes celou obrazovku ani prezentace, volitelně jen když u počítače nepracujete, a bod obnovení systému před hromadnou aktualizací.",
        en: "More considerate automatic updates: not while you play, watch full-screen video or present, optionally only while you're away from the PC, and a system restore point before updating all.",
      },
      {
        cs: "Win+Shift+H otevře HubGet odkudkoli s kurzorem ve vyhledávání, Ctrl+K najde i akce a stránky, jednou týdně souhrn aktualizací a u instalátoru odkaz na kontrolu ve VirusTotalu.",
        en: "Win+Shift+H opens HubGet from anywhere with the cursor in search, Ctrl+K finds actions and pages too, a weekly summary of updates, and a VirusTotal link for installers.",
      },
      {
        cs: "Opraveno: dvojité položky v Nainstalovaných, některé ikony ve formátu ICO a tlačítko Zpět po hledání.",
        en: "Fixed: duplicate entries in Installed, some ICO icons and the Back button after a search.",
      },
    ],
    featured: [
      {
        title: { cs: "Přehled počítače", en: "PC overview" },
        text: {
          cs: "Co zabírá místo, co se zbytečně spouští s Windows, úklid mezipamětí a kontrola podpisů programů.",
          en: "What takes up space, what starts with Windows for nothing, cache cleanup and program signature checks.",
        },
      },
      {
        title: { cs: "Vrácení aktualizace", en: "Roll back an update" },
        text: {
          cs: "Nová verze nefunguje? Jedním kliknutím zpět na tu předchozí.",
          en: "New version not working? Go back to the previous one in one click.",
        },
      },
    ],
  },
  {
    version: "0.2.1",
    date: "2026-11-05",
    highlights: [
      {
        cs: "Vlastní vzhled aplikací: v detailu aplikace tlačítkem s paletou v rohu banneru nastavíte barvu banneru a karet a vlastní ikonu z obrázku (PNG, JPG, SVG, ICO…). Vidíte ho jen vy – a po přihlášení na všech svých počítačích.",
        en: "Custom app looks: on an app's page, the palette button in the corner of the banner lets you set the banner and card color and your own icon from an image (PNG, JPG, SVG, ICO…). Only you see it – on all your PCs once you're signed in.",
      },
      {
        cs: "Barevnější tmavé téma: bannery a karty mají sytější barvy, všechny stejně světlé – fialová ani modrá už nejsou tmavší než tyrkysová. Symboly ve vzorku jsou lépe vidět.",
        en: "A more colorful dark theme: banners and cards have richer colors that are all equally light – purple and blue are no longer darker than teal. The pattern symbols are easier to see.",
      },
      {
        cs: "Aplikace z Chocolatey s obecnou ikonou (modrá krabice) mají místo ní dlaždici své kategorie.",
        en: "Chocolatey apps with the generic icon (the blue box) now show their category tile instead.",
      },
      {
        cs: "Synchronizace stahuje jen to, co se od minula změnilo, a chyba jedné části nezastaví ostatní.",
        en: "Sync downloads only what changed since last time, and a problem with one part no longer stops the rest.",
      },
      {
        cs: "Opraveno: v žebříčku Nejstahovanější se ve dvou sloupcích zkracovaly názvy aplikací („7…“, „G…“).",
        en: "Fixed: app names in Top Charts were cut short in the two-column layout (“7…”, “G…”).",
      },
      {
        cs: "Opraveno: instalace zrušená během přípravy se i tak spustila a nečekaná chyba mohla zastavit frontu operací až do restartu.",
        en: "Fixed: an installation canceled while it was being prepared still ran, and an unexpected error could stop the operation queue until a restart.",
      },
      {
        cs: "Opraveno: Escape ve vyhledávání na jiné stránce otevřel prázdné hledání, přepnutí motivu při změně velikosti okna hlásilo chybu a šipky na kartách kolekcí zakrývaly ikony.",
        en: "Fixed: Escape in search on another page opened an empty search, switching the theme while resizing the window reported an error, and the arrows on collection cards covered the icons.",
      },
    ],
    featured: [
      {
        title: { cs: "Vlastní vzhled aplikací", en: "Custom app looks" },
        text: {
          cs: "Barva banneru a vlastní ikona u každé aplikace – jen pro vás a na všech vašich počítačích.",
          en: "A banner color and your own icon for any app – just for you, on all your PCs.",
        },
      },
      {
        title: { cs: "Barevnější tmavé téma", en: "A more colorful dark theme" },
        text: {
          cs: "Bannery a karty v sytých barvách, které jsou všechny stejně světlé.",
          en: "Banners and cards in rich colors that are all equally light.",
        },
      },
    ],
  },
  {
    version: "0.2.0",
    date: "2026-11-03",
    highlights: [
      {
        cs: "Nový vzhled ikon: tvar jako na iOS a všechny ikony ve stejné bílé dlaždici s jemným nádechem své barvy a stínem pod logem. Aplikace bez ikony mají symbol kategorie v její barvě.",
        en: "A new look for icons: an iOS-style shape, with every icon in the same white tile, a subtle hint of its color and a soft shadow under the logo. Apps without an icon show their category symbol in its color.",
      },
      {
        cs: "Bannery v detailu aplikace a karty na domovské stránce mají odstín barvy aplikace – ve světlém tématu světlý, v tmavém tmavý. Aplikace dne se řídí tématem.",
        en: "App banners and home page cards take on the app's color – light in the light theme, dark in the dark theme. App of the Day follows the theme.",
      },
      {
        cs: "Hledání v Nastavení (i Ctrl+F): najde volbu ve všech sekcích, zvýrazní shodu a přepínače fungují přímo ve výsledcích. Diakritika nerozhoduje.",
        en: "Search in Settings (also Ctrl+F): finds an option in every section, highlights the match, and toggles work right in the results. Accents don't matter.",
      },
      {
        cs: "Historie operací je nově v Nastavení a starší záznamy se načítají po stovkách.",
        en: "Operation history now lives in Settings, and older entries load a hundred at a time.",
      },
      {
        cs: "Plynulejší práce: nový katalog stažený za běhu se zpracuje, až chvíli nic neděláte, a výsledky hledání nezdržují psaní. HubGet si bere méně paměti.",
        en: "Smoother to use: a new catalog downloaded in the background is applied once you pause for a moment, and search results never hold up typing. HubGet uses less memory.",
      },
      {
        cs: "Chyba instalace ukazuje skutečnou příčinu od správce balíčků (třeba kód chyby instalátoru), ne jen „podrobnosti v protokolu“.",
        en: "Installation errors show the actual cause from the package manager (such as the installer's error code), not just “see the log for details”.",
      },
      {
        cs: "Opraveno: aktualizace ChatGPT se nabízela pořád dokola – HubGet teď oznámí, že se dokončí po restartu počítače, a do té doby ji nenabízí.",
        en: "Fixed: the ChatGPT update kept being offered over and over – HubGet now says it will finish after a restart and stops offering it until then.",
      },
      {
        cs: "Opraveno: snímky obrazovky některých aplikací (třeba KiCad) se nenačetly a ikona v banneru občas zůstala zástupnou dlaždicí.",
        en: "Fixed: screenshots of some apps (such as KiCad) didn't load, and the banner icon sometimes stayed a placeholder tile.",
      },
    ],
    featured: [
      {
        title: { cs: "Nový vzhled ikon", en: "A new look for icons" },
        text: {
          cs: "Jednotné dlaždice jako na iOS a bannery v barvě aplikace – ve světlém i tmavém tématu.",
          en: "Consistent iOS-style tiles and banners in the app's color – in both light and dark themes.",
        },
      },
      {
        title: { cs: "Hledání v Nastavení", en: "Search in Settings" },
        text: {
          cs: "Ctrl+F najde jakoukoli volbu ze všech sekcí – i historii operací, která je nově v Nastavení.",
          en: "Ctrl+F finds any option across all sections – including operation history, now part of Settings.",
        },
      },
    ],
  },
  {
    version: "0.1.23",
    date: "2026-11-03",
    highlights: [
      {
        cs: "Katalog aplikací se obnovuje i za běhu: HubGet, který zůstane v oznamovací oblasti, si novější katalog stáhne každých šest hodin – když se k oknu vrátíte, nebo na pozadí.",
        en: "The app catalog now refreshes while HubGet runs: when it stays in the notification area, it fetches a newer catalog every six hours – when you return to the window, or in the background.",
      },
      {
        cs: "Odznaky Bezpečné, Jednoduché a Vše pod kontrolou v sekci Dnes i štítek Open source ukážou po najetí myší krátké vysvětlení a kliknutím podrobnosti.",
        en: "The Safe, Simple and In control badges in the Today section and the Open source label show a short explanation on hover and the details on click.",
      },
      {
        cs: "Popisky tlačítek v celé aplikaci mají stejný vzhled jako ostatní bubliny – i při ovládání klávesnicí a u okraje okna.",
        en: "Button tooltips across the app share the look of the other bubbles – with the keyboard too and at the edge of the window.",
      },
      {
        cs: "Ikony aplikací se poprvé načtou zhruba čtyřikrát rychleji. Během stahování je místo bílého okénka vidět dlaždice kategorie a ikona se přes ni plynule prolne.",
        en: "App icons load about four times faster the first time. While they download, a category tile shows instead of a blank square and the icon fades in over it.",
      },
      {
        cs: "Plynulejší posouvání dlouhých seznamů, třeba Nainstalovaných. Číslo verze HubGetu je v postranním panelu vedle Nastavení.",
        en: "Smoother scrolling in long lists such as Installed. The HubGet version number now sits next to Settings in the sidebar.",
      },
      {
        cs: "V katalogu přes 2 000 nových ikon, zaostřené malé ikony a správně oddělené různé aplikace stejného jména (ChatGPT, ZAP…).",
        en: "Over 2,000 new icons in the catalog, sharper small icons, and different apps with the same name (ChatGPT, ZAP…) kept apart.",
      },
      {
        cs: "Aktualizace HubGetu mají záložní adresu na hubget.eu – pro případ, že GitHub neodpoví.",
        en: "HubGet updates have a backup address on hubget.eu, in case GitHub doesn't respond.",
      },
      {
        cs: "Opraveno: aplikace MSIX (např. Affinity) se po aktualizaci dál nabízely k aktualizaci a další pokus skončil chybou.",
        en: "Fixed: MSIX apps (such as Affinity) kept being offered for update after updating, and the next attempt failed.",
      },
    ],
    featured: [
      {
        title: { cs: "Vždy čerstvý katalog", en: "Always a fresh catalog" },
        text: {
          cs: "HubGet v oznamovací oblasti si nové aplikace a ikony stáhne sám – bez restartu.",
          en: "HubGet in the notification area picks up new apps and icons on its own – no restart needed.",
        },
      },
      {
        title: { cs: "Rychlejší ikony", en: "Faster icons" },
        text: {
          cs: "Ikony se poprvé načtou zhruba čtyřikrát rychleji a během stahování nebliká bílé okénko.",
          en: "Icons load about four times faster the first time, with no blank square flashing while they download.",
        },
      },
    ],
  },
  {
    version: "0.1.22",
    date: "2026-11-02",
    highlights: [
      {
        cs: "Rychlejší první spuštění: na novém počítači se sekce Dnes ukáže hned i s ikonami a karty v prvních sekundách nepřeskakují.",
        en: "Faster first launch: on a new PC, the Today section appears right away with its icons, and the cards no longer jump around in the first seconds.",
      },
      {
        cs: "Ikony aplikací se stahují rychleji – až 12 najednou.",
        en: "App icons download faster – up to 12 at once.",
      },
      {
        cs: "Přepnutí světlého a tmavého motivu jedním plynulým prolnutím celého okna.",
        en: "Switching between light and dark theme is one smooth cross-fade of the whole window.",
      },
      {
        cs: "Bez internetu detail aplikace řekne, že hodnocení a snímky teď nejde načíst – místo „zatím bez hodnocení“ a „žádné snímky“.",
        en: "Offline, an app's page now says ratings and screenshots can't be loaded right now – instead of “no ratings yet” and “no screenshots”.",
      },
      {
        cs: "Když některý správce balíčků nevrátí seznam nainstalovaných, stránka Nainstalované na to upozorní a nabídne Zkusit znovu.",
        en: "When a package manager doesn't return its list of installed apps, the Installed page says so and offers Try again.",
      },
      {
        cs: "Opraveno: ikona, která se při výpadku sítě nenačetla, se už nevyřazuje natrvalo.",
        en: "Fixed: an icon that failed to load during a network outage is no longer left out for good.",
      },
    ],
    featured: [
      {
        title: { cs: "Okamžitý start", en: "Instant first launch" },
        text: {
          cs: "Na novém počítači se sekce Dnes ukáže hned i s ikonami – bez čekání na internet.",
          en: "On a new PC, the Today section appears instantly, icons included – no waiting for the internet.",
        },
      },
      {
        title: { cs: "Plynulý motiv", en: "Smooth theme switch" },
        text: {
          cs: "Světlý a tmavý motiv se přepnou jedním plynulým prolnutím celého okna.",
          en: "Light and dark themes switch with one smooth cross-fade of the whole window.",
        },
      },
    ],
  },
  {
    version: "0.1.21",
    date: "2026-11-01",
    highlights: [
      {
        cs: "Opraveno: náhled snímku obrazovky v kontaktním formuláři a u Přidat snímek v detailu aplikace zůstával prázdný.",
        en: "Fixed: the screenshot preview in the contact form and in Add screenshot on an app's page stayed empty.",
      },
    ],
    // Opravná verze – na webu dál karty hlavních novinek z 0.1.20 (0.1.21 je obsahuje také)
    featured: [
      {
        title: { cs: "Nové kategorie", en: "New categories" },
        text: {
          cs: "Umělá inteligence, Hudba a zvuk, Vzdělávání, Finance, Cloud, Internet a síť a Přizpůsobení – a přesnější zařazení aplikací.",
          en: "AI, Music & Audio, Education, Finance, Cloud, Internet & Network, and Personalization – with far more accurate sorting.",
        },
      },
      {
        title: { cs: "Aplikace z webu výrobce", en: "Apps from the vendor's website" },
        text: {
          cs: "DaVinci Resolve, VMware Workstation Pro a další – stažení z oficiálního webu, po instalaci je HubGet pozná a otevře.",
          en: "DaVinci Resolve, VMware Workstation Pro and more – download from the official website, then HubGet recognizes and opens them.",
        },
      },
    ],
  },
  {
    version: "0.1.20",
    date: "2026-11-01",
    highlights: [
      {
        cs: "Nové kategorie Umělá inteligence, Hudba a zvuk, Vzdělávání a věda, Finance, Cloud a úložiště, Internet a síť a Přizpůsobení. Aplikace jsou zařazené mnohem přesněji – hudební přehrávače a editory najdete v Hudbě a v Ostatních zůstalo jen to, co jinam opravdu nepatří.",
        en: "New categories: AI, Music & Audio, Education & Science, Finance, Cloud & Storage, Internet & Network, and Personalization. Apps are sorted much more accurately – music players and editors are in Music, and Other holds only what truly fits nowhere else.",
      },
      {
        cs: "Aplikace, které výrobce dává jen na svém webu: DaVinci Resolve, VMware Workstation Pro, Cisco Packet Tracer, Houdini a další. Tlačítko Stáhnout z webu otevře oficiální stránku a nainstalovanou aplikaci HubGet pozná a otevře.",
        en: "Apps the vendor offers only on its own website: DaVinci Resolve, VMware Workstation Pro, Cisco Packet Tracer, Houdini and more. Get from website opens the official page, and HubGet recognizes and opens the app once it's installed.",
      },
      {
        cs: "Tlačítko Otevřít u všech nainstalovaných aplikací – i u programů mimo správce balíčků. Když program spustit nejde, otevře se aspoň jeho složka.",
        en: "An Open button for every installed app – including programs outside package managers. If a program can't be started, its folder opens instead.",
      },
      {
        cs: "Kontaktní formulář v Nastavení → Kontakt (a pod ikonou obálky v horní liště): napište nám dotaz, nápad nebo chybu, i se snímky obrazovky.",
        en: "A contact form in Settings → Contact (and under the envelope icon in the top bar): send us a question, an idea or a bug, screenshots included.",
      },
      {
        cs: "Nainstalované jde seřadit podle toho, co jste nainstalovali naposledy.",
        en: "Installed apps can be sorted by what you installed most recently.",
      },
      {
        cs: "Přenosné aplikace na ploše (Tor Browser) HubGet pozná, aktualizuje i odinstaluje. Aplikace bez ikony mají dlaždici se symbolem kategorie a banner tmavého loga má jeho barvu.",
        en: "HubGet recognizes, updates and uninstalls portable apps on the desktop (Tor Browser). Apps without an icon get a tile with their category's symbol, and a dark logo gets a banner in its own color.",
      },
    ],
    featured: [
      {
        title: { cs: "Nové kategorie", en: "New categories" },
        text: {
          cs: "Umělá inteligence, Hudba a zvuk, Vzdělávání, Finance, Cloud, Internet a síť a Přizpůsobení – a přesnější zařazení aplikací.",
          en: "AI, Music & Audio, Education, Finance, Cloud, Internet & Network, and Personalization – with far more accurate sorting.",
        },
      },
      {
        title: { cs: "Aplikace z webu výrobce", en: "Apps from the vendor's website" },
        text: {
          cs: "DaVinci Resolve, VMware Workstation Pro a další – stažení z oficiálního webu, po instalaci je HubGet pozná a otevře.",
          en: "DaVinci Resolve, VMware Workstation Pro and more – download from the official website, then HubGet recognizes and opens them.",
        },
      },
    ],
  },
  {
    version: "0.1.19",
    date: "2026-10-30",
    highlights: [
      {
        cs: "Unibox se teď jmenuje HubGet a web najdete na hubget.eu. Aktualizace převede instalaci sama – nastavení, oblíbené, sady, přihlášení i historie zůstanou, stejně jako zástupci a připnutí na hlavním panelu.",
        en: "Unibox is now called HubGet, and its website lives at hubget.eu. The update moves your installation over by itself – settings, favorites, collections, sign-in and history stay, as do your shortcuts and taskbar pin.",
      },
      {
        cs: "Klidné automatické aktualizace: běžící aplikace počkají, až je zavřete, nepovedená aktualizace se zkusí příště a na pozadí nikdy nevyskočí dialog UAC. Co potřebuje práva správce, čeká v Dostupných aktualizacích – potvrdíte to všechno jedním dialogem Windows.",
        en: "Calm automatic updates: running apps wait until you close them, a failed update is retried next time, and no UAC dialog ever pops up in the background. Anything that needs administrator rights waits in Updates available – confirm it all with a single Windows dialog.",
      },
      {
        cs: "Filtr platformy x64 / ARM64 / x86 v hledání, kategoriích a Nejstahovanějších – verze pro jiné procesory výsledky nezahltí.",
        en: "A platform filter (x64 / ARM64 / x86) in search, categories and Top charts – versions for other processors no longer flood the results.",
      },
      {
        cs: "Procenta u instalace a aktualizace a oranžová tečka na ikoně u hodin, když jsou k dispozici aktualizace (vypnete v Nastavení → Obecné).",
        en: "Percentages while installing and updating, and an orange dot on the icon by the clock when updates are available (turn it off in Settings → General).",
      },
      {
        cs: "Méně chyb při aktualizacích: aplikace a moduly PowerShellu pro všechny uživatele se aktualizují rovnou jako správce, aktualizace MSI pro všechny uživatele projdou a Scoop si před kontrolou obnoví buckety.",
        en: "Fewer update errors: apps and PowerShell modules installed for all users update as administrator right away, MSI updates for all users go through, and Scoop refreshes its buckets before checking.",
      },
      {
        cs: "Nová volba v Nastavení → Obecné: běžící aplikaci před aktualizací nebo odinstalací ukončit natvrdo bez dotazu.",
        en: "A new option in Settings → General: force-close a running app before updating or uninstalling it, without asking.",
      },
    ],
    featured: [
      {
        title: { cs: "Nový název: HubGet", en: "A new name: HubGet" },
        text: {
          cs: "Unibox je teď HubGet na hubget.eu. Aktualizace převede instalaci sama – nastavení i historie zůstanou.",
          en: "Unibox is now HubGet at hubget.eu. The update moves your installation over by itself – settings and history stay.",
        },
      },
      {
        title: { cs: "Klidné aktualizace", en: "Calm updates" },
        text: {
          cs: "Běžící aplikace počkají a na pozadí nevyskočí dialog UAC – co potřebuje správce, potvrdíte jedním dialogem.",
          en: "Running apps wait and no UAC dialog pops up in the background – confirm admin updates with one dialog.",
        },
      },
    ],
  },
  {
    version: "0.1.18",
    date: "2026-10-29",
    highlights: [
      {
        cs: "Sedm jazyků: k češtině a angličtině přibyla němčina, španělština, francouzština, portugalština a čínština. Nový uživatel dostane jazyk podle Windows; přepnete ho v horní liště nebo v Nastavení → Vzhled.",
        en: "Seven languages: German, Spanish, French, Portuguese and Chinese join Czech and English. New users get the language of their Windows; switch it in the top bar or in Settings → Appearance.",
      },
      {
        cs: "Příkazy pro terminál: přehled příkazů pro WinGet, Chocolatey, Scoop i správce pro vývojáře – hledání, instalace, aktualizace, záloha a údržba, každý s vysvětlením a tlačítkem Kopírovat. Najdete je v Nápovědě, v Nastavení a u každé aplikace.",
        en: "Terminal commands: an overview of commands for WinGet, Chocolatey, Scoop and developer package managers – search, install, update, backup and maintenance, each with an explanation and a Copy button. Find them in Help, in Settings and on every app's page.",
      },
      {
        cs: "Hry ze Steamu mají svou skutečnou ikonu a HubGet pozná i hry z EA app – mají vlastní filtr mezi nainstalovanými.",
        en: "Steam games show their real icon and HubGet now recognizes EA app games too – with their own filter among installed apps.",
      },
      {
        cs: "Na kartách a v seznamech je vidět kategorie aplikace (prohlížeč, grafika…), takže hned víte, k čemu neznámá aplikace slouží.",
        en: "Cards and lists show the app's category (browser, graphics…), so you know right away what an unfamiliar app is for.",
      },
      {
        cs: "Zpět vrátí stránku tam, kde jste byli: posun i filtry na Nainstalovaných, v Nejstahovanějších a v kategoriích zůstanou.",
        en: "Back returns you to where you were: the scroll position and filters on Installed, Top charts and categories stay put.",
      },
      {
        cs: "Nové logo s tenkým nápisem „unibox“ v krabici a v Nastavení → Obecné nenápadná možnost podpořit vývoj.",
        en: "A new logo with a thin “unibox” lettering on the box, and an unobtrusive way to support development in Settings → General.",
      },
    ],
    featured: [
      {
        title: { cs: "Sedm jazyků", en: "Seven languages" },
        text: {
          cs: "Němčina, španělština, francouzština, portugalština a čínština k češtině a angličtině. Jazyk se nastaví podle Windows.",
          en: "German, Spanish, French, Portuguese and Chinese alongside Czech and English. The language follows your Windows.",
        },
      },
      {
        title: { cs: "Příkazy pro terminál", en: "Terminal commands" },
        text: {
          cs: "Přehled příkazů pro všechny správce balíčků s vysvětlením – zkopírujete je jedním kliknutím.",
          en: "An overview of commands for every package manager with explanations – copy them with one click.",
        },
        href: { cs: "spravci.html", en: "package-managers.html" },
      },
    ],
  },
  {
    version: "0.1.17",
    date: "2026-10-28",
    highlights: [
      {
        cs: "Rychlejší start: HubGet ukáže katalog hned z uložené kopie a čerstvý stáhne na pozadí – už nečeká na stažení celého katalogu (na pomalém připojení až 15 sekund).",
        en: "Faster startup: HubGet shows the catalog right away from its saved copy and downloads the fresh one in the background – no more waiting for the whole catalog (up to 15 seconds on a slow connection).",
      },
      {
        cs: "Úvodní průvodce představí i hodnocení a recenze – kde je najdete a jak přidat vlastní.",
        en: "The welcome tour now introduces ratings and reviews too – where to find them and how to add your own.",
      },
      {
        cs: "U recenzí a snímků od uživatelů se ukazuje jen křestní jméno (bez něj přezdívka z GitHubu), ne celé jméno.",
        en: "Reviews and user screenshots show only the first name (or the GitHub username without one), not the full name.",
      },
      {
        cs: "Aplikace bez hodnocení ukáže prázdné hvězdičky a jednu výzvu místo nejasné pomlčky.",
        en: "An app without ratings shows empty stars and a single prompt instead of an unclear dash.",
      },
    ],
    featured: [
      {
        title: { cs: "Rychlejší start", en: "Faster startup" },
        text: {
          cs: "Katalog se ukáže hned z uložené kopie a čerstvý se stáhne na pozadí – start nečeká na internet.",
          en: "The catalog appears right away from the saved copy and the fresh one downloads in the background – startup doesn't wait for the internet.",
        },
      },
      {
        title: { cs: "Recenze jen s křestním jménem", en: "Reviews with first names only" },
        text: {
          cs: "U recenzí a snímků od uživatelů se ukazuje jen křestní jméno nebo přezdívka. Průvodce teď představí i hodnocení.",
          en: "Reviews and user screenshots show only a first name or username. The welcome tour now introduces ratings too.",
        },
        href: { cs: "funkce.html#hodnoceni", en: "features.html#hodnoceni" },
      },
    ],
  },
  {
    version: "0.1.16",
    date: "2026-10-28",
    highlights: [
      {
        cs: "Po spuštění ukáže i aplikace ze Storu (Teams, WhatsApp, Terminál, iCloud…) s názvem, vydavatelem a ikonou. Vypnete je jedním kliknutím jako ve Správci úloh, bez práv správce – a aplikace si spouštění sama znovu nezapne.",
        en: "Startup apps now include Store apps (Teams, WhatsApp, Terminal, iCloud…) with their name, publisher and icon. Turn them off with one click like in Task Manager, no admin rights needed – and the app can't turn startup back on by itself.",
      },
      {
        cs: "Nejstahovanější po svém: řazení podle popularity, hodnocení od uživatelů nebo Skokani týdne – aplikace, kterým nejrychleji roste počet stažení.",
        en: "Top charts your way: sort by popularity, user ratings or This week's movers – the apps whose downloads are growing fastest.",
      },
      {
        cs: "Aplikace, které se aktualizují samy (Discord): když se po aktualizaci vrátí na verzi ze svého serveru, HubGet ji označí „aktualizuje se sama“ a přestane aktualizaci nabízet dokola.",
        en: "Apps that update themselves (Discord): when an app reverts to its own server's version after an update, HubGet marks it as “updates itself” and stops offering the update over and over.",
      },
      {
        cs: "Když instalátor spadne (GeForce NOW), HubGet to řekne srozumitelně a nabídne jiný zdroj – instalaci zbytečně neopakuje jako správce.",
        en: "When an installer crashes (GeForce NOW), HubGet says so clearly and offers another source – no pointless retry as administrator.",
      },
      {
        cs: "Detail aplikace na širokém okně využívá i místo vpravo, takže informace nejsou tak nahuštěné.",
        en: "On a wide window, the app detail uses the space on the right too, so the information isn't so cramped.",
      },
      {
        cs: "Opravy: aplikace nainstalovaná dvěma správci má dvě vlastní karty, ikony programů se po přechodné chybě načtou znovu, Trendy / Populární na Domů přepíná bez skoku nahoru, Esc v dialogu zavře jen horní okno a dialog aktualizace HubGetu ukáže, proč se aktualizace nepodařila.",
        en: "Fixes: an app installed by two package managers gets its own card for each, program icons load again after a temporary error, Trending / Popular on Home switches without jumping to the top, Esc in a dialog closes only the topmost window and the HubGet update dialog shows why an update failed.",
      },
    ],
    featured: [
      {
        title: { cs: "Aplikace ze Storu po spuštění", en: "Store apps at startup" },
        text: {
          cs: "Teams, WhatsApp, iCloud i další aplikace ze Storu vypnete po spuštění jedním kliknutím – a samy si spouštění znovu nezapnou.",
          en: "Turn off Teams, WhatsApp, iCloud and other Store apps at startup with one click – and they won't turn it back on by themselves.",
        },
        href: { cs: "funkce.html#po-spusteni", en: "features.html#po-spusteni" },
      },
      {
        title: { cs: "Nejstahovanější po svém", en: "Top charts your way" },
        text: {
          cs: "Řazení podle popularity, hodnocení od uživatelů nebo Skokani týdne – aplikace, kterým nejrychleji roste počet stažení.",
          en: "Sort by popularity, user ratings or This week's movers – the apps whose downloads are growing fastest.",
        },
      },
    ],
  },
  {
    version: "0.1.15",
    date: "2026-10-28",
    highlights: [
      {
        cs: "Plynulé seznamy i s tisíci aplikací: kategorie, hledání, nainstalované a oblíbené vykreslují jen to, co je vidět – scrollování zůstává svižné až na konec seznamu, bez tlačítka „Zobrazit další“.",
        en: "Smooth lists even with thousands of apps: categories, search, installed apps and favorites render only what's visible – scrolling stays snappy all the way to the end, with no “Show more” button.",
      },
      {
        cs: "Bez připojení k internetu nic nezamrzne: nainstalované aplikace, Po spuštění a nastavení fungují dál a lišta nahoře řekne, co počká na připojení. Po jeho návratu se data načtou znovu.",
        en: "Nothing freezes without an internet connection: installed apps, startup apps and settings keep working, and a bar at the top says what waits for the connection. Data reloads once it's back.",
      },
      {
        cs: "Svižnější okno: čtení přihlášení a údajů o systému běží na pozadí, ne ve vlákně okna.",
        en: "A snappier window: reading your sign-in and system details runs in the background, not on the window thread.",
      },
      {
        cs: "Zastaralý nebo neznámý odkaz otevře Domů místo prázdného okna.",
        en: "An outdated or unknown link opens Home instead of an empty window.",
      },
    ],
    featured: [
      {
        title: { cs: "Plynulé seznamy i s tisíci aplikací", en: "Smooth lists, even with thousands of apps" },
        text: {
          cs: "Kategorie, hledání i nainstalované aplikace vykreslují jen to, co je vidět – scrollování zůstává svižné až na konec seznamu.",
          en: "Categories, search and installed apps render only what's visible – scrolling stays snappy all the way to the end of the list.",
        },
      },
      {
        title: { cs: "Bez připojení nic nezamrzne", en: "No connection, no freeze" },
        text: {
          cs: "Nainstalované aplikace a nastavení fungují i offline. HubGet řekne, co počká na připojení, a po jeho návratu data načte znovu.",
          en: "Installed apps and settings work offline too. HubGet tells you what waits for the connection and reloads the data once it's back.",
        },
      },
    ],
  },
  {
    version: "0.1.14",
    date: "2026-10-28",
    highlights: [
      {
        cs: "Přihlášení přes GitHub: hodnocení hvězdičkami a recenze pod jménem z účtu – vlastní recenzi jde upravit i smazat, nevhodnou nahlásit.",
        en: "Sign in with GitHub: star ratings and reviews under your account name – edit or delete your own review, report inappropriate ones.",
      },
      {
        cs: "Snímky obrazovky od uživatelů: přihlášení mohou k aplikaci přidat aktuální snímky (výběrem, přetažením nebo Ctrl+V) – HubGet je zmenší do WebP bez metadat a po schválení je uvidí všichni.",
        en: "Screenshots from users: signed-in users can add current screenshots to an app (pick, drag or Ctrl+V) – HubGet downscales them to WebP without metadata and everyone sees them once approved.",
      },
      {
        cs: "Synchronizace mezi počítači: oblíbené, sada balíčků, předvolby vzhledu a jazyka i oznámení – každou oblast jde vypnout a data z účtu smazat.",
        en: "Sync between computers: favorites, the package bundle, appearance and language preferences and notifications – turn off any area and delete the data from your account.",
      },
      {
        cs: "Katalog aplikací je každý den čerstvý – nainstalovaný HubGet si ho stahuje z GitHubu, kde se denně generuje.",
        en: "The app catalog is fresh every day – the installed HubGet downloads it from GitHub, where it's generated daily.",
      },
      {
        cs: "Jen ostré ikony aplikací: katalog u každé aplikace vybírá nejostřejší ikonu ze všech zdrojů (i z webu aplikace) a malé favicony, které by se rozmazaly, nahradí avatar s iniciálami. Ikony se po načtení už nemění; Audacity, WinRAR a Windows Terminal mají aktuální ikony.",
        en: "Only sharp app icons: the catalog picks the sharpest icon for each app from all sources (including the app's website), and small favicons that would look blurry are replaced by an initials avatar. Icons no longer switch after loading; Audacity, WinRAR and Windows Terminal have their current icons.",
      },
      {
        cs: "Ve výsledcích hledání jsou ověřené aplikace (s fajkou) nahoře – „terminal“ ukáže nejdřív Windows Terminal.",
        en: "Verified apps (with the check mark) come first in search results – “terminal” shows Windows Terminal first.",
      },
      {
        cs: "Karty kolekcí v sekci Dnes mají barvu, která u jejich ikon převládá – výběr modrých aplikací je modrý.",
        en: "Collection cards in Today take the color that prevails in their icons – a set of blue apps is blue.",
      },
      {
        cs: "Pro vývojáře: průvodce publikováním ve WinGetu (Publikovat) – z adresy instalátoru zjistí SHA-256, typ a údaje, připraví manifest a ověří ho příkazem winget validate.",
        en: "For developers: a WinGet publishing wizard (Publish) – reads the SHA-256, type and details from the installer URL, prepares the manifest and checks it with winget validate.",
      },
      {
        cs: "Instalátor před instalací ukáže zásady ochrany soukromí a licenci. Favicony webů aplikací se už nehledají přes služby Googlu a DuckDuckGo.",
        en: "The installer shows the privacy policy and license before installing. App website favicons are no longer looked up through Google and DuckDuckGo services.",
      },
      {
        cs: "Zdrojový kód je veřejně na GitHubu (github.com/matous96/HubGet, licence MIT) a aktualizace HubGetu se stahují z GitHub Releases.",
        en: "The source code is public on GitHub (github.com/matous96/HubGet, MIT license) and HubGet updates are downloaded from GitHub Releases.",
      },
    ],
    featured: [
      {
        title: { cs: "Hodnocení, recenze a snímky od komunity", en: "Ratings, reviews and community screenshots" },
        text: {
          cs: "Přihlášení přes GitHub: hvězdičky a recenze pod vaším jménem a aktuální snímky obrazovky od uživatelů – zmenšené, bez metadat a po schválení.",
          en: "Sign in with GitHub: stars and reviews under your name and current screenshots from users – downscaled, without metadata and after approval.",
        },
      },
      {
        title: { cs: "Synchronizace mezi počítači", en: "Sync between computers" },
        text: {
          cs: "Oblíbené, sada balíčků a předvolby na všech vašich počítačích. Každou oblast jde vypnout a data z účtu kdykoli smazat.",
          en: "Favorites, your package bundle and preferences on all your computers. Turn off any area and delete the data from your account at any time.",
        },
      },
    ],
  },
  {
    version: "0.1.13",
    date: "2026-10-27",
    highlights: [
      {
        cs: "Správci pro vývojáře naostro: npm, Bun, pip, Cargo, vcpkg, .NET Tool, PowerShell 7 i 5.1 – hledání, instalace, aktualizace i odinstalace v režimu Vývojář.",
        en: "Developer package managers for real: npm, Bun, pip, Cargo, vcpkg, .NET Tool, PowerShell 7 and 5.1 – search, install, update and uninstall in Developer mode.",
      },
      {
        cs: "Chybějící nástroj (Node.js, Python, Rust, .NET SDK, PowerShell 7) nainstaluje HubGet jedním kliknutím přes WinGet.",
        en: "A missing tool (Node.js, Python, Rust, .NET SDK, PowerShell 7) is installed in one click via WinGet.",
      },
      {
        cs: "Filtr i pro vývojáře: klik na npm, pip, Cargo… v levém panelu ukáže přehled správce – nainstalované balíčky, hledání jen v jeho registru a oblíbené nástroje.",
        en: "A filter for developers too: click npm, pip, Cargo… in the sidebar to see the manager’s overview – installed packages, search in its registry only and popular tools.",
      },
      {
        cs: "Aktualizace jako v UniGetUI: kontrola i instalace v intervalu nebo v daný čas a dny, zmeškané termíny, minimální stáří aktualizací, výjimka pro úsporu baterie a neprojevené aktualizace se přestanou nabízet.",
        en: "Updates like in UniGetUI: checks and installs at an interval or at a set time and days, missed schedules, a minimum age for updates, a battery saver exception, and updates that never apply stop being offered.",
      },
      {
        cs: "Varování, když se instalátor nové verze (WinGet) stahuje z jiného serveru než u nainstalované verze – aktualizace se označí oranžově a automaticky se nenainstaluje.",
        en: "A warning when the new version’s installer (WinGet) comes from a different host than the installed version’s – the update is marked orange and isn’t installed automatically.",
      },
      {
        cs: "Dostupné aktualizace i u Chocolatey – v přehledu aktualizací, v počtech, v hromadné i automatické aktualizaci.",
        en: "Available updates for Chocolatey too – in the update list, the counts, and bulk and automatic updates.",
      },
      {
        cs: "Úvodní průvodce pro nové uživatele: v pěti krocích představí katalog, filtr zdrojů, pokročilou odinstalaci, Po spuštění a zálohy. Znovu ho spustíte v Nastavení → Obecné.",
        en: "A welcome tour for new users: five steps on the catalog, the source filter, advanced uninstall, startup apps and backups. Replay it in Settings → General.",
      },
      {
        cs: "Sekce Dnes vybírá ze stovek známých aplikací celého katalogu – tipy dne, výběry z kategorií a aplikace dne se už neopakují po pár dnech. Šipkami na kartách listujete dalšími výběry.",
        en: "The Today section picks from hundreds of well-known apps across the catalog – daily tips, category picks and the app of the day no longer repeat after a few days. Browse more picks with the arrows on the cards.",
      },
      {
        cs: "Stabilnější a plynulejší: chyba na jedné stránce už neshodí celé okno, selhání správce balíčků HubGet oznámí a scrollování seznamů běží bez zasekávání.",
        en: "More stable and smoother: an error on one page no longer takes down the whole window, HubGet reports when a package manager fails, and lists scroll without stutter.",
      },
      {
        cs: "Uložené volby instalace (jako správce, parametry, složka…) platí i pro aktualizace; nově i odinstalace předchozí verze a vlastní parametry jen pro aktualizace.",
        en: "Saved install options (as administrator, arguments, folder…) apply to updates too; new: uninstall the previous version and custom arguments just for updates.",
      },
    ],
    featured: [
      {
        title: { cs: "Správci pro vývojáře naostro", en: "Developer package managers for real" },
        text: {
          cs: "npm, Bun, pip, Cargo, vcpkg, .NET Tool a PowerShell – hledání, instalace, aktualizace i odinstalace knihoven a nástrojů přímo v HubGetu.",
          en: "npm, Bun, pip, Cargo, vcpkg, .NET Tool and PowerShell – search, install, update and uninstall libraries and tools right in HubGet.",
        },
        href: { cs: "spravci.html#vyvojari", en: "package-managers.html#vyvojari" },
      },
      {
        title: { cs: "Aktualizace pod kontrolou", en: "Updates under control" },
        text: {
          cs: "Kontrola i instalace v daný čas a dny, minimální stáří aktualizací, výjimky pro baterii a měřené připojení a uložené volby i pro aktualizace.",
          en: "Checks and installs at a set time and days, a minimum age for updates, battery and metered-connection exceptions, and saved options for updates too.",
        },
      },
    ],
  },
  {
    version: "0.1.12",
    date: "2026-10-27",
    highlights: [
      {
        cs: "Nový instalátor ve stylu HubGetu – logo ve vysokém rozlišení, písmo Segoe UI, ostrá grafika i na displejích s vysokým rozlišením a jazyk podle Windows.",
        en: "A new installer in HubGet style – a high-resolution logo, the Segoe UI font, sharp graphics on high-DPI displays and the language of your Windows.",
      },
      {
        cs: "Novinky v Nastavení: okno Co je nového jde kdykoli znovu otevřít a je tam i historie všech verzí.",
        en: "What’s new in Settings: reopen the What’s new window any time and browse the history of every version.",
      },
    ],
    featured: [
      {
        title: { cs: "Nový instalátor", en: "A new installer" },
        text: {
          cs: "Úvodní a závěrečná obrazovka s logem HubGetu ve vysokém rozlišení, písmo Segoe UI a ostrá grafika i na displejích s vysokým rozlišením.",
          en: "Welcome and finish screens with a high-resolution HubGet logo, the Segoe UI font and sharp graphics even on high-DPI displays.",
        },
        href: "#stahnout",
      },
      {
        title: { cs: "Novinky v Nastavení", en: "What’s new in Settings" },
        text: {
          cs: "Okno Co je nového jde kdykoli znovu otevřít – třeba když ho po aktualizaci omylem zavřete. Je tam i historie všech verzí.",
          en: "Reopen the What’s new window any time – for example if you closed it by accident after an update. The history of every version is there too.",
        },
      },
    ],
  },
  {
    version: "0.1.11",
    date: "2026-10-26",
    highlights: [
      {
        cs: "Chocolatey a Scoop naostro – hledání, instalace, aktualizace i odinstalace; chybějící správce se nainstaluje jedním kliknutím.",
        en: "Chocolatey and Scoop for real – search, install, update and uninstall; a missing package manager is installed in one click.",
      },
      {
        cs: "Režim jednoho zdroje: klik na WinGet, Chocolatey nebo Scoop v levém panelu ukáže jen aplikace z něj a instaluje jen odtud.",
        en: "Single-source mode: click WinGet, Chocolatey or Scoop in the sidebar to see only its apps and install only from it.",
      },
      {
        cs: "Automatická kontrola a instalace aktualizací na pozadí, centrum oznámení se zvonečkem a předvolby oznámení.",
        en: "Automatic background update checks and installs, a notification center with a bell and notification preferences.",
      },
      {
        cs: "Když instalace selže (nefunkční odkaz, běžící jiná instalace…), HubGet nabídne jiný zdroj – Chocolatey nebo Scoop.",
        en: "When an install fails (broken link, another install running…), HubGet offers another source – Chocolatey or Scoop.",
      },
      {
        cs: "Odkazy unibox:// – kolekce a aplikace z webu se otevřou rovnou v HubGetu.",
        en: "unibox:// links – collections and apps from the web open right in HubGet.",
      },
      {
        cs: "Spolehlivější rozpoznání nainstalovaných aplikací na každém počítači – ověří spustitelný soubor (zbytky v registru už nesvítí jako „Nainstalováno“), najde aplikace v profilu uživatele a funguje i bez modulu WinGetu.",
        en: "More reliable detection of installed apps on any PC – it checks the executable (registry leftovers no longer show as installed), finds apps in the user profile and works even without the WinGet module.",
      },
      {
        cs: "Běžící aplikace už instalaci nezablokuje: proces na pozadí (třeba OBS u hodin) HubGet před instalací, aktualizací či odinstalací sám ukončí, otevřenou aplikaci nabídne zavřít jedním kliknutím.",
        en: "A running app no longer blocks an install: HubGet ends a background process (such as OBS in the tray) before an install, update or uninstall, and offers to close an open app in one click.",
      },
      {
        cs: "Pokročilá odinstalace (v Nastavení): po odinstalaci najde zbytky v Program Files, ProgramData, zástupcích i registru a nabídne je smazat – nebo je smaže automaticky. Registr se před smazáním zálohuje.",
        en: "Advanced uninstall (in Settings): after an uninstall it finds leftovers in Program Files, ProgramData, shortcuts and the registry and offers to delete them – or deletes them automatically. The registry is backed up first.",
      },
      {
        cs: "Nová sekce Po spuštění: programy spouštěné po přihlášení (registr, složka Po spuštění, plánovač úloh) – zapnout, vypnout nebo odstranit jedním kliknutím, i s vlivem na rychlost startu.",
        en: "New Startup apps section: programs that start at sign-in (registry, Startup folder, Task Scheduler) – enable, disable or remove them in one click, with their startup impact.",
      },
      {
        cs: "Sledování instalace: snímek disku a registru před instalací a po ní – po odinstalaci HubGet nabídne smazat vše, co instalátor vytvořil.",
        en: "Install monitoring: a disk and registry snapshot before and after an install – after an uninstall, HubGet offers to remove everything the installer created.",
      },
      {
        cs: "Ignorovat aktualizace u kterékoli aplikace nebo je odložit o den, týden či měsíc; přehled a zrušení v Nastavení.",
        en: "Ignore updates for any app or postpone them for a day, a week or a month; review and undo them in Settings.",
      },
      {
        cs: "Export profilu do JSON i do přehledné stránky HTML, i s nastavením aktualizací; po importu nainstalujete chybějící aplikace jedním kliknutím.",
        en: "Export your profile as JSON or as a readable HTML page, update settings included; after an import, install the missing apps in one click.",
      },
      {
        cs: "Po aktualizaci HubGet jednou ukáže okno „Co je nového“ s novinkami všech vydání, která jste přeskočili.",
        en: "After an update, HubGet shows a “What’s new” window once, covering every release you skipped.",
      },
      {
        cs: "Celý katalog WinGetu (15 776 balíčků), hvězdičky z GitHubu na kartách, ověřené aplikace a vlastní barva zvýraznění.",
        en: "The full WinGet catalog (15,776 packages), GitHub stars on cards, verified apps and a custom accent color.",
      },
      {
        cs: "Rychlejší hledání a plynulá odezva během instalací; nastavení oprávnění správce a nebezpečných voleb.",
        en: "Faster search and a smooth UI during installs; administrator rights and dangerous settings.",
      },
    ],
  },
  {
    version: "0.1.10",
    date: "2026-10-23",
    highlights: [
      {
        cs: "Nefunkční odkaz na stažení ve WinGetu (chyba 404)? HubGet zkusí Chocolatey nebo Scoop.",
        en: "A broken download link in WinGet (error 404)? HubGet tries Chocolatey or Scoop.",
      },
      { cs: "Velké karty na domovské stránce jsou klikatelné celé.", en: "The large home page cards are clickable everywhere." },
    ],
  },
  {
    version: "0.1.9",
    date: "2026-10-23",
    highlights: [
      {
        cs: "Detail kolekce přes celou obrazovku jako v App Storu – popis, seznam aplikací a instalace všech najednou.",
        en: "An App Store-style full-screen collection page – a description, the list of apps and installing them all at once.",
      },
    ],
  },
  {
    version: "0.1.8",
    date: "2026-10-23",
    highlights: [
      {
        cs: "Stav aplikace se po instalaci a odinstalaci změní okamžitě, včetně tlačítka Otevřít; rychlejší odezva a hledání.",
        en: "An app’s state changes right after install and uninstall, Open button included; faster response and search.",
      },
      { cs: "Spouštění při startu Windows (Nastavení).", en: "Start with Windows (Settings)." },
    ],
  },
  {
    version: "0.1.7",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Správný název WinGet v celé aplikaci; aplikace z Microsoft Storu jako „WinGet (Microsoft Store)“.",
        en: "The correct WinGet name throughout the app; Microsoft Store apps shown as “WinGet (Microsoft Store)”.",
      },
    ],
  },
  {
    version: "0.1.6",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Barva banneru podle ikony, kterou aplikace opravdu zobrazuje, a čitelné popisky.",
        en: "Banner color from the icon the app actually shows, with readable labels.",
      },
    ],
  },
  {
    version: "0.1.5",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Volby instalace v detailu schované pod odkazem, změněné volby ve stručném souhrnu.",
        en: "Install options in the app detail tucked behind a link, with a short summary of changes.",
      },
    ],
  },
  {
    version: "0.1.4",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Tichá instalace, spuštění jako správce a instalace pro všechny uživatele; indikátor ověření SHA-256.",
        en: "Silent install, run as administrator and install for all users; a SHA-256 verification indicator.",
      },
    ],
  },
  {
    version: "0.1.3",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Hromadná instalace, export a import aplikací, přeskakování a zamykání verzí, úklid po odinstalaci.",
        en: "Bulk install, app export and import, skipping and pinning versions, cleanup after uninstall.",
      },
      { cs: "Počet hvězdiček z GitHubu v detailu open-source aplikací.", en: "GitHub star counts in open-source app details." },
    ],
  },
  {
    version: "0.1.2",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Lepší rozpoznání nainstalovaných aplikací (např. Google Chrome) a spolehlivější ikony.",
        en: "Better detection of installed apps (e.g. Google Chrome) and more reliable icons.",
      },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-10-22",
    highlights: [
      {
        cs: "Okno ve stylu Windows 11 a běh na pozadí u hodin – instalace doběhnou i po zavření okna.",
        en: "A Windows 11-style window and background mode in the tray – installs finish even after closing the window.",
      },
      {
        cs: "Tlačítko Otevřít, snímky obrazovky v detailu, průběh stahování v procentech a přepínač motivu.",
        en: "An Open button, screenshots in app details, download progress in percent and a theme toggle.",
      },
      {
        cs: "Spolehlivé aktualizace a odinstalace, ikony i pro aplikace bez ikony v manifestu.",
        en: "Reliable updates and uninstalls, icons even for apps without one in the manifest.",
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-10-21",
    highlights: [
      {
        cs: "Jeden obchod pro winget, Chocolatey a Scoop – aplikace dostupná ve více zdrojích má jeden profil.",
        en: "One store for winget, Chocolatey and Scoop – an app available in several sources has a single profile.",
      },
      {
        cs: "Správci pro vývojáře: npm, Bun, pip, Cargo, vcpkg, .NET Tool a PowerShell 7 i 5.",
        en: "Developer package managers: npm, Bun, pip, Cargo, vcpkg, .NET Tool and PowerShell 7 and 5.",
      },
      {
        cs: "Sekce Dnes, žebříček nejstahovanějších, kategorie s filtrem správců a naposledy zobrazené aplikace.",
        en: "Today section, top charts, categories with a source filter and recently viewed apps.",
      },
      {
        cs: "Profil aplikace s bannerem, technickými údaji, ochranou soukromí, architekturami a staršími verzemi.",
        en: "App profiles with a banner, technical details, privacy labels, architectures and older versions.",
      },
      {
        cs: "Sady balíčků: hromadná instalace, uložení do souboru .ubundle a vytvoření skriptu PowerShellu.",
        en: "Package bundles: bulk install, save as a .ubundle file and create a PowerShell script.",
      },
      {
        cs: "Rychlé akce na kartách – kopírování příkazu, oblíbené a přidání do sady bez otevření profilu.",
        en: "Quick actions on cards – copy the command, favorite or add to a bundle without opening the profile.",
      },
      {
        cs: "Historie operací a protokoly správců balíčků pro snadné řešení potíží.",
        en: "Operation history and package manager logs for easy troubleshooting.",
      },
    ],
  },
];
