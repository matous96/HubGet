# Datová pipeline Uniboxu

Sestaví `catalog.json` – katalog aplikací, ze kterého Unibox zobrazuje obchod –
ze skutečných dat správců balíčků:

| Zdroj | Odkud | Co dává |
|---|---|---|
| **winget** | CDN Microsoftu (`cdn.winget.microsoft.com/cache`) – stejný index, jaký používá samotný winget | ~15 000 balíčků; u nejpopulárnějších manifest: popis, vydavatel, licence, ikona, SHA-256, typ instalátoru, rozsah (User/Machine), minimální Windows, závislosti, poznámky k vydání |
| **Chocolatey** | API Chocolatey Community Repository (NuGet v2 / OData) | ~12 000 balíčků, počty stažení (popularita), ikony, odkazy na zdrojový kód a dokumentaci |
| **Scoop** | buckety Main, Extras, Games a Nonportable z GitHubu (archivy tar.gz) | ~4 700 aplikací, popis, licence, architektury, SHA-256 |
| registry pro vývojáře | npm, crates.io, NuGet, PowerShell Gallery, vcpkg (GitHub) | jen počty balíčků do statistik |
| **UniGetUI** | komunitní databáze ikon a screenshotů (`Devolutions/UniGetUI`, `WebBasedData/screenshot-database-v2.json`) | screenshoty ~1 400 aplikací |

Balíčky npm, pip, Cargo… v katalogu nejsou – je jich miliony a Unibox je hledá
živě přímo u správců.

## Spuštění

```bash
pnpm pipeline --local
```

Výsledek je v `data-pipeline/out/catalog.json` (výpis z běhu v `out/report.json`,
viz Nasazení). S `--local` se zkopíruje i do
`public/catalog.json`, odkud ho při `pnpm dev` načte aplikace místo ukázkového
katalogu (v Nastavení → Katalog je pak zdroj „Místní (pnpm pipeline)“).

| Parametr | Výchozí | Význam |
|---|---|---|
| `--details N` / `--details all` | 2500 | kolika nejpopulárnějším aplikacím vzít z manifestu wingetu podrobnosti (SHA-256, licence…); popis, štítky, vydavatele a ikonu mají všechny |
| `--sizes N` | 300 | kolika z nich zjistit velikost instalátoru (požadavek HEAD na server vydavatele) |
| `--limit N` | – | omezit katalog na N nejpopulárnějších aplikací (testování) |
| `--local` | – | zkopírovat výsledek do `public/catalog.json` |
| `--skip-choco`, `--skip-scoop` | – | vynechat zdroj |
| `--pretty` | – | čitelně formátovaný JSON |

Proměnné prostředí: `GITHUB_TOKEN` (vyšší limit GitHub API), `PYPI_COUNT`
(počet balíčků na PyPI – PyPI ho neposkytuje jednoduchým API, jinak se použije odhad),
pro zvětšení malých ikon `REALESRGAN`, `MAGICK`, `CWEBP`, `UPSCALE_MINUTES` a
`HUBGET_ICONS_URL` (viz [Zvětšení malých ikon](#zvětšení-malých-ikon)).

Pomocné skripty:

- `node data-pipeline/scripts/inspect-catalog.ts [id…]` – statistiky, nejpopulárnější aplikace, vybrané karty,
- `node data-pipeline/scripts/check-ids.ts` – jestli aplikace z redakčního obsahu v katalogu existují,
- `node data-pipeline/scripts/show-manifest.ts <id wingetu> [pole…]` – surová data z manifestu wingetu,
- `node data-pipeline/scripts/icon-report.ts [katalog.json] [--list]` – rozlišení ikon podle zdroje,
- `node data-pipeline/scripts/probe-icon.ts <url…>` – rozměry obrázků na zadaných adresách,
- `node data-pipeline/scripts/probe-web-icons.ts <url…>` – ikony, které deklaruje web aplikace.

## Mezipaměť a limity serverů

Vše stažené se ukládá do `data-pipeline/.cache/http`:

- **index wingetu, buckety Scoopu** se pokaždé ověří podmíněným požadavkem (ETag) –
  stáhnou se jen při změně,
- **manifesty wingetu** mají v adrese hash obsahu, stahují se jen jednou,
- **Chocolatey** – stránky API platí ~20 hodin; prochází se po jedné stránce s pauzou,
  protože server při rychlém dotazování vrací 429,
- při **429 / 5xx** se požadavek opakuje s rostoucí pauzou (u 429 podle `Retry-After`),
- když je server **nedostupný**, použije se starší uložená kopie (pipeline běží i offline).

První běh trvá ~5 minut (hlavně Chocolatey), další s mezipamětí ~40 sekund.

## Párování do jedné karty aplikace

Základem je winget. Balíček z Chocolatey / Scoopu se k němu přiřadí podle signálů
s různou váhou (`src/build/match.ts`):

| Signál | Váha | Příklad |
|---|---|---|
| shoda s monikerem wingetu | 100 | Chocolatey `vlc` = winget moniker `vlc` |
| stejný název | 85 | „Mozilla Firefox“ = „Mozilla Firefox (en-US)“ |
| shoda s celým id wingetu | 75 | `googlechrome` = `Google.Chrome` |
| stejný název bez přívěsků | 70 | „Signal Desktop“ = „Signal“, „Zoom Client“ = „Zoom“ |
| shoda s poslední částí id | 60 | `git` = `Git.Git` |

Název ani moniker nestačí – „mc“ je MinIO Client i Midnight Commander a kdokoli může nahrát
balíček, který se jmenuje jako známá aplikace. Spojení proto potřebuje stejného **vlastníka**
(`sameOwner`): společný účet na GitHubu, projekt na SourceForge nebo doménu (weby a instalátory
z manifestu wingetu, web a repozitář z Chocolatey, web a stahované soubory ze Scoopu), jinak
stejného vydavatele nebo autora. Jméno shodné s názvem aplikace vlastníka nedokládá, weby, které
o něm nic neřeknou (Discord, PyPI, Softpedia…), se nepočítají. „+“ se v názvech počítá
(„Notepad++“ ≠ „Notepad--“). Bez doloženého vlastníka:

- projde jen stejné vydání (hlavní a vedlejší číslo verze, u běžných verzí jako 1.0 i třetí)
  a zdroj dostane v katalogu `unconfirmed: true` – aplikace na něj nesmí přejít sama,
- u oficiálních vydavatelů (`src/lib/official.ts`) neprojde nic; tam nestačí ani stejné jméno,
  protože „Microsoft“ si do autorů napíše kdokoli,
- neprojde balíček wingetu, který katalog zná méně než 90 dní, ani balíček Chocolatey s méně než
  tisícem stažení.

Nový balíček wingetu (do 90 dní) se spojí, jen když se od vlastníka protějšku stahují **všechny**
jeho instalátory; stejný web ani předpona id nestačí. Vedle zavedeného balíčku s doloženým
vlastníkem nesoutěží vůbec, leda že zavedený je pro jinou řadu verzí („python3“ 3.15 přejde na
nový `Python.Python.3.15`, ne na 3.14). Potvrzený Scoop se musí stahovat odtud co winget (nebo
z webu oficiálního vydavatele), na kartě z Chocolatey odtud, kam vede ona; jinak má
`unconfirmed: true` – domovskou stránku si opíše kdokoli.

Za vlastníkův se počítá jen soubor, který nemohl nahrát někdo jiný (`isOwnersFile`): na GitHubu
a podobných službách vydání, větev nebo značka, ne příloha hlášení, pull request ani samotný
commit (ten může být z forku). Účty se porovnávají celé i s pomlčkou a jen na téže službě
(`shark-dp` není `sharkdp`).

Weby a autory si balíček píše sám, napodobenina je tedy může opsat. Mezi balíčky wingetu má proto
přednost ten, který vlastníka dokládá i odkud se stahuje nebo předponou id; mezi balíčky
Chocolatey nesmí zavedený balíček předběhnout žádný se zlomkem jeho stažení a balíček s méně než
tisícem stažení má `unconfirmed: true` i s doloženým vlastníkem, také na kartě ze Scoopu.
Co pravidlo nerozliší (f.lux × Flux CD), rozdělí `notSameAs` v `curated.json`. Radši dvě karty
než cizí program na jedné.

Přiřazuje se od nejsilnějších shod; každý balíček wingetu má nejvýš jeden protějšek
z každého správce. Chocolatey a Scoop bez wingetu se párují podle id, názvu (i bez
přívěsků) a webu aplikace – u GitHubu včetně repozitáře (`github.com/sharkdp/bat`); vlastník
nebo vydání musí sedět i tam. Dvojice Chocolatey `app.install` / `app.portable` se sloučí.
Co se nespáruje, je samostatná karta.

**Opuštěné balíčky Chocolatey** – název ani moniker neřeknou, jestli balíček někdo udržuje:
`obs` skončil v roce 2020, `libreoffice` v roce 2018. Když k aplikaci existuje balíček vydaný
aspoň o půl roku později s vyšší verzí, nahradí ho (`obs-studio`, `libreoffice-fresh`,
`replaceOutdated` v `match.ts`). Náhrada musí patřit vlastníkovi balíčku wingetu, být s ním
spárovaná nebo mít prodloužený název (`clink-maintained`) a verzí být blízko wingetu (Chocolatey
smí být o vydání pozadu, `catchesUp`); edice (`-oss`, `-community`, `-beta`…) náhradou nejsou.
Stejně ustoupí opuštěný základní balíček své variantě `.install` / `.portable`. Stará kopie téže
aplikace kartu nedostane, jiný program se stejným jménem ano. Kde udržovaný balíček neexistuje,
zůstává ten starý.

**Varianty wingetu** – jazykové (`Mozilla.Firefox.cs`, `Mozilla.Firefox.en-GB`) a s jiným
typem instalátoru (`Google.Chrome.EXE`, `Mozilla.Firefox.MSIX`, `KDE.Kate.appx`) – nemají
vlastní kartu, ale v katalogu zůstávají: zdroj winget karty základního balíčku má pole
`variants` (`{ packageId, code }`) a aplikace je nabídne ve volbách instalace („Varianta
balíčku“). Katalog tak obsahuje všechny balíčky wingetu (statistika `bySource.winget`
je jejich celkový počet). Krátké přípony, které jazykem nejsou (`.dev`, `.cli`, `.pro`…),
jsou samostatné balíčky – pravidlo je společné s aplikací (`src/lib/wingetVariant.ts`).
Id `Google.Chrome.cs` si ale zaregistruje kdokoli: varianta se připojí, jen když se stahuje odtud
co základní balíček, nebo má stejného vydavatele a není nová. Jinak má vlastní kartu, i když se
její manifest nenačetl. Když nejsou manifesty vůbec (výpadek CDN), rozhodne u zavedených jen id a nové zůstanou zvlášť.

**Ověření (modrá fajfka)** – pole `verified` u aplikací od vydavatelů ze seznamu oficiálních
firem, nadací a projektů (`src/lib/official.ts`, u každého i jeho weby). Jméno nestačí: s balíčkem
wingetu musí přesně sedět předpona id, nebo být z webu vydavatele všechny instalátory. Bez wingetu
musí být na webu vydavatele domovská stránka nebo repozitář a balíček mít aspoň 10 000 stažení
z Chocolatey (údaje píše ten, kdo ho nahrál). Soubory uživatelů na doménách vydavatelů (NuGet,
OneDrive, Azure DevOps, přílohy Discordu a Bugzilly) se nepočítají. `verified: false` = známé jméno bez
dokladu (CodeBuddy „od Microsoftu“). Aplikace fajfku ukáže jen podle tohoto pole.

**Id karet** jsou jedinečná: když dva balíčky vyjdou po převodu stejně (`ncrunch.vs2013`
a `ncrunch-vs2013`), id si nechá ten, který katalog zná déle, jinak populárnější, a druhý dostane
příponu `-2` (`uniqueIds`). Nový balíček tak nevezme id ani oblíbené zavedené aplikaci.

## Ikony

Kandidáti v pořadí podle důvěryhodnosti zdroje:

1. ikona z manifestu wingetu (`cdn.winget.microsoft.com/icons/…`, PNG má přednost před ICO) –
   kromě výchozí ikony instalátoru, kterou sdílí čtyři a víc vydavatelů (MSI, Electron,
   Java, „složka s obláčkem“ u Microsoft Teams),
2. ikona z komunitní databáze UniGetUI (~6 000 balíčků) – klíče nemají vydavatele
   (`Devolutions.Launcher` → `launcher`), sdílený klíč proto dostane jen aplikace, které
   obrázek prokazatelně patří (balíček Chocolatey, vlastník v adrese obrázku, přesný název
   a výrazně vyšší popularita; ručně `unigetKeys` v `curated.json`),
3. ikona balíčku Chocolatey (odkazy na zaniklá CDN rawgit.com a cdn.staticaly.com se
   přepíšou na jsDelivr, viz `src/lib/images.ts`) – kromě obecného obrázku, který galerie
   vrací za balíček bez vlastní ikony (modrá krabička s bublinami, pozná se podle obsahu
   souboru – `PLACEHOLDERS` v `src/build/icons.ts`; v listopadu 2026 ho mělo 140 aplikací
   a existoval ve dvou souborech: server Chocolatey posílá jiný než starší kopie
   v mezipaměti Cloudflare – nová varianta se jen doplní do seznamu otisků; otisk obsahu
   má v mezipaměti každý změřený obrázek, takže platí hned bez nového měření),
4. ikony deklarované na webu aplikace – `<link rel="icon" sizes>`, apple-touch-icon,
   ikony z web manifestu, bez nich `/apple-touch-icon.png` a `/favicon.ico` v kořeni
   webu (jen když předchozí nejsou ostré; weby služeb jako GitHub, Steam nebo
   SourceForge se přeskočí a stejně tak web, na kterém mají stránku tři a víc
   aplikací z katalogu – apps.kde.org – nebo ikona, kterou sdílí tři a víc
   aplikací: je to logo webu nebo vydavatele, ne aplikace). Odhadnuté ikony
   z kořene webu se použijí, jen když se je podařilo změřit. Stránka se čte až po `</head>` (odkazy na ikony bývají
   za stovkami kB vložených stylů). Weby, které neodpoví, se ještě v témže běhu
   zkusí znovu pomaleji a pak zase příští den; neexistující doména nebo vadný
   certifikát je trvalá odpověď. První prohledání ~3 700 webů trvá kolem 25 minut,
   výsledek platí 30 dní.

**Jen ostré ikony** (`src/build/icons.ts`): rozlišení každého kandidáta se zjistí
z hlavičky obrázku (stačí začátek souboru; PNG, ICO, JPEG, GIF, WebP, SVG –
`src/lib/imageSize.ts`) a vybere se první s aspoň 128 px nebo vektor, jinak
největší s aspoň 48 px (aplikace ji nezvětší víc než 2×, v detailu je tedy
o kousek menší, ale ostrá). Menší ikony (favicony 16–32 px) by byly rozmazané
všude – aplikace bez použitelné ikony nemá `iconUrl` a Unibox vykreslí avatar
s iniciálami (v desktopové aplikaci má přednost skutečná ikona nainstalovaného
programu – viz [docs/vyvoj.md](../docs/vyvoj.md)). Stejnou mez hlídá i aplikace u ikon, které se
změnily po sestavení katalogu. Ikonu, kterou kvůli výpadku serveru nešlo změřit,
pipeline nezahodí (zkusí ji znovu příští den) a dříve ověřený rozměr výpadek
nepřepíše. Výjimkou je galerie Chocolatey: nezměřený obrázek z ní může být obecná
krabička, takže se nepoužije. Změřené rozměry jsou
v `.cache/icon-sizes.json`, ikony webů v `.cache/web-icons.json` (platí 30 dní).

**Obecné obrázky podle obsahu** (`sharedContent`): stejný soubor na aspoň 8 různých
adresách u aspoň 5 vydavatelů (u ikon webů 5 různých webů) není ikona aplikace, ale obecný
obrázek serveru – výchozí obrázek galerie balíčků, favicon šablony webu – a vyřadí se.
Pozná tak i varianty, které v `PLACEHOLDERS` nejsou. Stejná adresa u více aplikací (logo
Node.js) se počítá jednou a verze jedné aplikace (Electron 34–44) mají jednoho vydavatele.
Otisk SHA-256 se ukládá u každého měření; záznamy z doby před otisky ho dostanou postupně,
nejvýš 3 000 za běh (`HASH_BACKFILL`), a do té doby se do pravidla nepočítají. Nalezené
skupiny jsou ve výpisu z běhu (`metrics.icons.sharedImages`).

Přehled podle zdrojů: `node data-pipeline/scripts/icon-report.ts [katalog.json] [--list]`
(s `--list` i nejpopulárnější aplikace s malou ikonou).

Náhledy z Wikimedia Commons (ikony i screenshoty) existují jen ve standardních
šířkách (120, 250, 330, 500, 960, 1280, 1920 px); jiná šířka („512px-…“) vrací
chybu 400, proto se zaokrouhlí na nejbližší standardní (`fixWikimediaThumb`).

### Zvětšení malých ikon

Ikony 48–127 px by byly v dlaždici detailu malé (aplikace je zvětší nejvýš 2×, víc by
byly rozmazané). `src/build/upscale.ts` je zvětší čtyřikrát modelem
`realesrgan-x4plus-anime` ([Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN), BSD-3),
zmenší na nejvýš 256 px a uloží jako WebP do `out/icons`; workflow Katalog je zveřejní
s katalogem na `https://hubget.eu/icons/` a `iconUrl` aplikace na ně odkáže.

- Název souboru je otisk obsahu původní ikony a nastavení zvětšení – stejná ikona se
  nezvětšuje znovu. Hotové jsou v `.cache/upscaled`; když mezipaměť chybí, stáhnou se
  ze zveřejněného webu.
- Nástroje dodá workflow: `REALESRGAN` (cesta k `realesrgan-ncnn-vulkan`, stažený s ověřeným
  SHA-256), `MAGICK` (`convert` z ImageMagicku) a `CWEBP`. Na běžci bez grafické karty běží
  přes softwarový Vulkan (Mesa lavapipe), proto má každý běh limit `UPSCALE_MINUTES`
  (ve workflow 25) – zbytek dorovnají další běhy a do té doby zůstane původní ikona.
- Bez nástrojů (místní běh) se použijí jen hotové zvětšeniny. Na Windows se nic nespouští –
  `convert` je tam převod disku, proto se příkazy berou jen z proměnných prostředí.
- Nasazení jen změny webu (bez pipeline) zvětšeniny zveřejněného katalogu stáhne
  ze stávajícího webu (`scripts/published-icons.mjs`), jinak by je Pages smazal.

## Repozitář aplikace

Odkazy na repozitář si mezi správci často odporují: Chocolatey mívá zastaralý zdroj
(OBS Studio → `jp9000/OBS` místo `obsproject/obs-studio`), winget repozitář
s instalátory (`vim/vim-win32-installer`) a komunitní balíčky repozitář samotného
balíčku (`…/chocolatey-packages`). Pole `repositoryUrl` proto vybírá
`src/build/repository.ts` hlasováním ze všech odkazů:

- každý odkaz dá repozitáři body podle spolehlivosti pole – winget (web balíčku,
  poznámky k vydání, podpora) víc než metadata Chocolatey, která se léta neaktualizují,
- pomocné repozitáře (instalátory, buildy pro Windows, web, dokumentace, hlášení
  chyb) dostanou čtvrtinu bodů; má-li stejný vlastník hlavní repozitář, připadnou jemu,
- repozitáře balíčků správců body nedostanou, vyhrají jen bez jiné možnosti,
- poznámky k vydání zavedou jen hlavní repozitář a web ze spárovaného balíčku
  Chocolatey / Scoopu jen přidá body (párování se může splést – „warp“ u Cloudflare WARP).

## Hvězdičky na GitHubu

U aplikací s repozitářem na GitHubu (odkaz na zdrojový kód, web nebo hlášení chyb)
doplní pipeline pole `githubStars` (`src/sources/github.ts`, mezipaměť
`.cache/github-stars.json` na 24 h). S osobním tokenem bez oprávnění v proměnné
`GITHUB_TOKEN` jde o aktuální čísla z GraphQL API GitHubu (100 repozitářů na dotaz),
bez něj o čísla z deps.dev (veřejné API bez klíče, 500 repozitářů na dotaz, staré
pár dní). Repozitáře, které deps.dev nezná, zůstanou bez čísla – aplikace si ho
načte až v detailu.

## Screenshoty

Manifesty wingetu ani Scoopu screenshoty nemají. Pipeline je proto skládá ze dvou
komunitních zdrojů (nejvýš 8 na aplikaci, bez duplicit, pole `screenshots`
a `screenshotSources`):

1. **databáze UniGetUI** (`src/sources/unigetui.ts`) – klíčem je zjednodušené id
   (`vlc`, `firefox`, `obs-studio`, `notepadplusplus`); aplikace se hledá podle id
   z Chocolatey, názvu ze Scoopu, id wingetu bez vydavatele a názvu aplikace,
2. **obrázky z popisu balíčku v Chocolatey** – Markdown `![…](…)` a `<img>`; odznaky,
   loga, ikony a bannery se vynechají (`descriptionImages` v `src/lib/images.ts`).

Adresy se převedou na HTTPS (aplikace jiné obrázky nenačte) a zaniklá CDN na jsDelivr.
Výsledek: screenshoty u ~2 500 aplikací (~5 700 obrázků). Obrázky, které se nepodaří
načíst, galerie v aplikaci tiše vynechá.

## Ručně spravované údaje

`curated.json` doplňuje to, co ve zdrojích není: doporučené aplikace (Aplikace dne),
barvu banneru, kategorie, alternativy a volitelné části instalátoru (PATH, zástupci).
`iconUrl` nahradí ikonu ze zdrojů – když mají zastaralé logo nebo malé rozlišení
(např. Audacity 4: oficiální ikona z `audacity/audacity`, `share/icons/AppIcon`; Windows Terminal
z `microsoft/terminal`; WinRAR – současná ikona v 256 px z balíčku Chocolatey).
`notSameAs` vyjmenuje stejně pojmenované balíčky jiných programů, které na kartu nesmí
(`"chocolatey:flux"`, `"scoop:main/flux"`), a u každého česky proč; zápis v jiném tvaru nebo bez
vysvětlení pipeline vynechá s upozorněním.

`web-only.json` – aplikace, které výrobce dává ke stažení jen na svém webu a žádný správce
balíčků je nemá (DaVinci Resolve). Katalog je nese mimo `packages` v poli `webOnly` (HubGet
do 0.1.19 počítá u každé aplikace se zdrojem): aplikace je ukáže s odkazem `downloadUrl`
na oficiální stránku ke stažení a nainstalované pozná podle názvu v registru a otevře –
neinstaluje, neaktualizuje ani neodinstaluje je. Verzi a datum vydání produktů Blackmagic
Design (`blackmagic`: id produktu) doplní jejich veřejný seznam stažení, jinak platí ručně
uvedená `latestVersion`; bez ní aplikace verzi neukazuje (zastaralá by mátla). Program, který se
v registru jmenuje jinak než aplikace, spáruje `installedNames` – regulární výrazy názvů
(„^VMware Workstation$“ u VMware Workstation Pro); názvy s verzí nebo architekturou
(„Cisco Packet Tracer 9.0 64Bit“, „Houdini 21.0.440“) se spárují samy.

## Popularita a „Nové“

Popularita 0–100 = počet stažení z Chocolatey (logaritmicky) + počet zdrojů + moniker
wingetu (mají ho známé aplikace). Kdy se aplikace v katalogu objevila poprvé, si
pipeline pamatuje v `.cache/first-seen.json` – při úplně prvním běhu je datum neznámé.
Záznam mají i jednotlivé balíčky (`winget:google.chrome`): id karty nestačí, `Google.Chrome_` má
stejné, a známý balíček na nové kartě (rozdělené spojení) není nová aplikace. Když soubor chybí
nebo je starší a balíčky nezná, doplní se ze zveřejněného katalogu (`PAGES_CATALOG_URL`) – balíčky, které na
kartě přibyly později, v něm mají vlastní `addedAt`. Nejde-li
načíst ani ten, běh skončí chybou a zůstane dosavadní katalog: napodobeniny by jinak napořád
platily za zavedené. Jen úplně první katalog se spouští s `HUBGET_FIRST_CATALOG=1`.

## Nasazení

Workflow `.github/workflows/catalog.yml` spouští pipeline každý den na GitHub Actions
(mezipaměť `.cache` se přenáší mezi běhy přes mezipaměť Actions) a katalog po kontrole
(`scripts/check-catalog.mjs`) zveřejní na GitHub Pages – výchozí adresa katalogu
v sestavené aplikaci. Aplikace si poslední staženou kopii drží v mezipaměti a funguje
i offline. Podrobnosti v [docs/vyvoj.md](../docs/vyvoj.md) (Vzdálený katalog).

Kontrola porovná nový katalog se zveřejněným: pokles aplikací (celkem i z wingetu,
Chocolatey a Scoopu) nebo aplikací s ikonou o 10 % a víc katalog nezveřejní – běh skončí
chybou a na webu zůstane dosavadní; pokles o 2 % a víc (i u snímků) ohlásí jako upozornění.
Záměrnou změnu pustí ruční spuštění workflow se zaškrtnutým „povolit_pokles“
(`CATALOG_ALLOW_DROP=1`).

**Výpis z běhu** (`out/report.json`, `src/lib/report.ts`): počty z katalogu, ikony (ostré,
z webu, bez ikony, vyřazené obecné obrázky), HTTP, upozornění, celý průběh bez průběžných
počítadel a porovnání se zveřejněným katalogem. Workflow ho zveřejní na
https://hubget.eu/catalog-report.json – logy GitHub Actions vidí jen přihlášení, takže
podle výpisu jde zjistit, co se s katalogem stalo. Zastavený běh výpis nezveřejní
(na webu zůstane výpis z posledního zveřejněného katalogu).
