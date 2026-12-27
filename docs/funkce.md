# Všechny funkce HubGetu

To hlavní je v [README](../README.cs.md). [English](features.md)

## Obchod a detail aplikace

- **Dnes** – tipy ze stovek známých aplikací a každý den jiná Aplikace dne.
- **Kategorie, žebříčky a kolekce** – kolekce pro hráče, kreativce, studenty i vývojáře.
- **Hledání přes Ctrl+K** – prohledá katalog i živě správce balíčků; ověřené aplikace jsou první.
- **Detail aplikace** – pás v barvách ikony, galerie snímků s prohlížečem na celou obrazovku, co je
  nového, hodnocení a recenze, soukromí a odkazy na web, GitHub, dokumentaci a podporu.
- **Technické údaje** – SHA-256, typ instalátoru, systémové požadavky a závislosti.

## Instalace

- **Jedna aplikace, jedna stránka** – když je aplikace ve více správcích balíčků, její stránka ukáže
  všechny zdroje i s verzemi a vy si vyberete, odkud instalovat.
- **WinGet** – hledání, instalace, aktualizace, odinstalace i stažení instalátoru.
- **Chocolatey** – hledání, instalace, aktualizace a odinstalace; chybějící Chocolatey HubGet
  doinstaluje.
- **Scoop** – bez práv správce; chybějící Scoop, Git i buckety HubGet doplní sám.
- **Jedno procento za celou instalaci** – stahování i instalace v jednom pruhu se zbývajícím
  časem; průběh je vidět i na ikoně v hlavním panelu, pravým tlačítkem na ní rychlé akce (Dostupné
  aktualizace s počtem, Aktualizovat vše, Nainstalované, Hledat, Přehled počítače).
- **Nainstalovat později** – v noci, za hodinu nebo ve zvolený čas; do té doby počítač neusne.
- **Pozastavit stahování** – stahování instalátoru jde pozastavit a později navázat.
- **Limit rychlosti stahování** – instalátory nezahltí připojení.
- **Hlídání místa na disku** – instalace, na kterou by místo nestačilo, se nespustí a HubGet
  poradí úklid.
- **Aplikace v češtině** – aplikace s jazykovými verzemi v katalogu (Firefox, Firefox ESR,
  Thunderbird…) se nainstalují rovnou v jazyce HubGetu.
- **Předběžné verze** – u aplikací s Beta, Insiders či Nightly ve WinGetu je vyzkoušíte vedle
  stabilní (jako TestFlight).
- **Vyzkoušet ve Windows Sandboxu** – aplikaci nainstalujete do izolovaných Windows, která se po
  zavření zahodí; do počítače se nic nedostane.
- **Vyzkoušet na týden** – když aplikaci za týden ani jednou nespustíte, HubGet nabídne ji
  odinstalovat.
- **Offline balíček** – sada aplikací na USB i s instalátory a skriptem `install.cmd` pro počítač
  bez internetu.
- **Opravit aplikaci** – když aplikace nejde spustit nebo hlásí chyby, HubGet obnoví její soubory
  z instalátoru (pravé tlačítko na aplikaci → Opravit).
- **Převzít do správy** – program nainstalovaný z webu výrobce, který je i ve WinGetu, převezmete
  jedním kliknutím a HubGet mu začne nabízet aktualizace; program zůstane, kde je.

## Aktualizace

- **Všechny aplikace v jednom seznamu** – i programy instalované mimo WinGet, aplikace z Microsoft
  Storu a hry ze Steamu, Epic Games, EA app, GOG, Ubisoft Connect a Battle.net.
- **Zopakování s právy správce** – když operace selže kvůli oprávněním, HubGet ji sám zopakuje
  s právy správce.
- **Aktualizace pod kontrolou** – plán kontrol i instalací, minimální stáří aktualizací, výjimky
  pro baterii, hry a prezentace, instalace jen mimo práci, bod obnovení před hromadnou aktualizací
  a varování, když instalátor přijde z jiného serveru.
- **Přehled před Aktualizovat vše** – co se aktualizuje, z jaké na jakou verzi a kolik se stáhne;
  jednotlivé aplikace jde odškrtnout.
- **Víc aktualizací najednou** – souběžně až 4 operace (výchozí 3); instalace MSI se samy
  vystřídají, Chocolatey a Scoop po jedné.
- **Stahovat aktualizace předem** – instalátory čekajících aktualizací se stáhnou na pozadí a
  fronta si stahuje dvě další operace dopředu, takže se pak skoro jen instaluje.
- **Bezpečnostní aktualizace napřed** – aktualizace, které opravují bezpečnostní chybu, mají
  červený štítek, jsou v seznamu první a nečekají na minimální stáří; u balíčků pro vývojáře i
  známé zranitelnosti z OSV.dev.
- **Aktualizace s právy správce bez ptaní** – po jednom potvrzení dialogu Windows nainstaluje
  HubGet aktualizace z wingetu, které potřebují práva správce, sám i na pozadí (pomocník v Program
  Files spouštěný úlohou Plánovače úloh pod účtem Systém; přijme jen aktualizace podle id z
  oficiálního zdroje wingetu a jen u aplikací nainstalovaných pro všechny uživatele do složek,
  které mohou měnit jen správci – ostatní se dál ptají). Nastavení → Aktualizace balíčků → Práva
  správce.
- **Vrácení aktualizace** – když nová verze nefunguje, jedním kliknutím zpět na tu předchozí;
  vadnou verzi automatické aktualizace přeskočí.
- **Záloha nastavení před aktualizací** – když aktualizaci vrátíte, vrátí se i nastavení.
- **Kontrola po aktualizaci** – hlavní program musí být na místě a s platným podpisem, jinak
  varování s radou vrátit předchozí verzi.
- **Proč aktualizace selhala?** – průvodce najde, co ji zastavilo (programy držící soubory,
  služby, restart, místo, manifest), a jedním kliknutím ji opraví a zopakuje.
- **Zkusit neúspěšné znovu** – po dávce aktualizací jen ty, které selhaly.
- **Dokončit při příštím přihlášení** – než se spustí aplikace, které aktualizaci blokují.
- **Co je nového od vaší verze** – poznámky ke všem vydáním, která aktualizace přeskočí.
- **Významné aktualizace** – nové hlavní verze nainstalovaných aplikací na Domů.
- **Velké verze jen ručně** – nová hlavní verze (OBS 32 → 33) počká na kliknutí.
- **Spolehlivost verzí od komunity** – dobrovolně a anonymně; verzi, kterou ostatní vracejí,
  automatické aktualizace počkají.
- **Aplikace, které se aktualizují samy** (Chrome, Steam, Discord…) – jejich aktualizace se
  nepočítají; HubGet je nabídne, jen když se aplikace sama neaktualizuje.
- **Pozastavit automatické aktualizace** na 1, 3 nebo 7 dní (třeba před prezentací).
- **Aktualizace ze spánku** – Plánovač úloh Windows počítač v noci probudí, HubGet aktualizuje a
  zase ho uspí.
- **Po dokončení uspat nebo vypnout** – u Aktualizovat vše, s odpočtem, který jde zrušit.

## Odinstalace a úklid

- **Pokročilá odinstalace** – najde zbytky po odinstalaci (AppData, Program Files, nabídka Start,
  registr) a nabídne je smazat; se **sledováním instalace** smaže přesně to, co instalátor
  vytvořil.
- **Nepoužívané aplikace** – co jste měsíce nespustili (podle záznamů Windows), i s hromadnou
  odinstalací.
- **Velikost na disku** – řazení podle velikosti a kolik místa zabírají nepoužívané aplikace.
- **Uvolnit aplikaci** – odinstaluje ji, ale nastavení nechá; po opětovné instalaci se vrátí.
  Volitelně i automaticky u aplikací nespuštěných 3, 6 nebo 12 měsíců (jako na iPhonu).
- **Dříve nainstalované** – aplikace, které jste už měli (i na ostatních počítačích), mají místo
  Instalovat mráček; v Knihovně je najdete všechny a jde je skrýt.
- **Nevyžádané programy** – zkušební antiviry od výrobce, reklamní lišty a pochybné
  „optimalizátory“ v Přehledu počítače, s odinstalací (co chcete, jde ponechat).
- **Předinstalované aplikace Windows** – Candy Crush, Solitaire, Zprávy, Tipy a další odeberete
  jedním kliknutím v Přehledu počítače; vrátit je jde z Microsoft Storu.

## Hledání aplikací

- **Hledání podle účelu** – „stříhání videa“, „čtečka PDF“ nebo „rozbalit zip“ najdou správné
  aplikace.
- **Návrhy při psaní** – pod polem hledání aplikace s ikonou hned během psaní, nedávná hledání
  (jen v tomto počítači, jdou smazat) a právě oblíbené aplikace.
- **Filtry a oprava překlepů** – výsledky hledání jde zúžit podle kategorie, licence, hodnocení a
  ověření vydavatele; u překlepu („fierfox“) nabídne „Měli jste na mysli firefox?“.
- **Čím otevřu tento soubor?** – přetáhněte soubor do okna (nebo hledejte „.psd“) a HubGet nabídne
  aplikace, které ho otevřou.
- **Nově v katalogu** – aplikace, které do katalogu přibyly za posledních 7, 30 nebo 90 dní.
- **Nejinstalovanější v HubGetu** – žebříček podle skutečných instalací za 30, 90 a 365 dní
  (dobrovolné anonymní sdílení).
- **Doporučeno pro vás** – „Protože máte OBS…“ podle nainstalovaných aplikací, jen místně.
- **Porovnat aplikace** – až čtyři vedle sebe: hodnocení, licence, velikost, podpora ARM64, zdroje
  instalace.
- **Open-source alternativy** k uzavřeným aplikacím v detailu i v Přehledu počítače.
- **Stránka vývojáře** – všechny aplikace od stejného vydavatele a v detailu police „Další
  aplikace od…“.
- **Hlídání aplikací** – zpráva, až vyjde nová verze nebo až aplikace z webu výrobce půjde
  nainstalovat přes HubGet.
- **Opuštěné aplikace** – upozornění na aplikace, které se už nevyvíjejí, s náhradou.
- **Navržené aplikace a odpovědi vývojářů** – chybějící aplikaci navrhnete a ostatní hlasují;
  vývojáři odpovídají na recenze a vidí statistiky instalací.

## Nový počítač a víc počítačů

- **Nový počítač** – zaškrtněte aplikace po kategoriích a HubGet je nainstaluje najednou.
- **Sady balíčků a profily** – sdílitelná sada aplikací pro nový počítač, export pro WinGet i jako
  skript PowerShellu.
- **Nastavení aplikací na nový počítač** – v jednom souboru zašifrovaném heslem.
- **Obnova po přeinstalování Windows** – HubGet pozná počítač podle názvu a vrátí jeho aplikace.
- **Moje počítače** – aplikace a čekající aktualizace všech vašich počítačů; z jiného počítače sem
  nainstalujete, co tu chybí.
- **Nainstalovat na jiný počítač** – z nabídky u Instalovat; jakmile na tom počítači poběží
  HubGet, nabídne aplikaci k instalaci a stačí ji tam potvrdit.
- **Aktualizovat i ostatní počítače** – v Moje počítače „Aktualizovat tam“; druhý počítač to
  provede, jakmile na něm HubGet poběží.
- **Automaticky z ostatních počítačů** – co nainstalujete jinde, nainstaluje se i tady.

## Bezpečí a soukromí

- **Ověření podpisu instalátoru** – u instalátorů z WinGetu HubGet ukáže, kdo je podepsal.
  Když nová verze přijde od jiného vydavatele nebo bez podpisu, zastaví se a nejdřív se zeptá.
- **Kontrola instalátoru Defenderem** (volitelná) – stažený instalátor před spuštěním celý prověří
  Microsoft Defender; když něco najde, instalace se nespustí.
- **Konec podpory** – upozornění na Python, Node.js, .NET, Javu a další verze, které už
  nedostávají bezpečnostní opravy; i aplikace nainstalované dvakrát.
- **Soukromí aplikací** – vypnutí telemetrie Firefoxu, Chromu, Edge, VS Code, Office, .NET a
  dalších jejich oficiálními zásadami (Přehled počítače i detail aplikace).
- **Kamera, mikrofon a poloha** – které aplikace je naposledy použily (jako „Zpráva o soukromí
  aplikací“ v iPhonu), v Přehledu počítače i v detailu aplikace; záznam si vede Windows, HubGet ho
  jen čte.
- **Rodičovský zámek** – instalace a odinstalace jen s PINem (schválené aplikace bez něj).

## Péče o počítač

- **Přehled počítače** – kolik aplikací máte a kolik zabírají, největší z nich, aplikace spouštěné
  s Windows, které nepoužíváte, úklid mezipamětí správců balíčků a kontrola digitálních podpisů
  programů.
- **Po spuštění** – programy spouštěné po přihlášení do Windows na jednom místě, s vlivem na
  rychlost startu.
- **Aktualizace Windows** v Přehledu počítače – co Windows Update nabízí, instalace jedním
  kliknutím.
- **Ovladače z Windows Update** – přehled nabízených ovladačů v Přehledu počítače.
- **Diagnostika pro podporu** a **stav Windows** v Přehledu počítače (konec podpory, čekající
  restart, místo na disku, body obnovení).

## Recenze a komunita

- **Komunita** – přihlášení přes GitHub, hodnocení, recenze a aktuální snímky obrazovky od
  uživatelů; synchronizace oblíbených a předvoleb mezi počítači.
- **Výzva k hodnocení** – pár dní po instalaci hodnocení jedním kliknutím.
- **Řazení recenzí** – nejnovější, nejpříznivější nebo nejkritičtější; kliknutím na řádek grafu
  hodnocení se ukážou jen recenze s daným počtem hvězdiček.
- **Užitečné recenze** – „Byla tato recenze užitečná?“ a řazení „Nejužitečnější“.
- **Moje recenze** – všechna vaše hodnocení a recenze na jednom místě (menu účtu): úprava,
  smazání, kolika lidem recenze pomohla a odpovědi vývojářů.
- **Podpořit vývojáře** – odkazy na GitHub Sponsors, Open Collective, Ko-fi… u open-source
  aplikací.
- **Váš rok s HubGetem** – souhrn instalací, aktualizací a ušetřeného času.

## Vývojáři a firmy

- **Režim Vývojář** – npm, Bun, pip, Cargo, vcpkg, .NET Tool a PowerShell naostro a příkazy pro
  příkazovou řádku ke zkopírování; chybějící Node.js, Python či Rust doinstaluje přes WinGet.
- **Příkaz `hubget` v terminálu** – `hubget install vlc`, `hubget update`, `hubget search …` v
  příkazovém řádku i PowerShellu; průběh ukáže HubGet.
- **Export pro `winget configure`** – nový počítač (i ve firmě) jedním příkazem.
- **Nahlásit chybu v manifestu wingetu** – předvyplněné hlášení do winget-pkgs.
- **Odznak „Nainstalovat přes HubGet“** do README vývojářů (detail aplikace → Sdílet).
- **Firemní zásady** – zásady skupiny (šablona ADMX) i Intune: povolení správci a schválené
  aplikace, vynucené aktualizace, bez přihlášení.

## Okno a oznámení

- **Moderní okno** ve stylu Windows 11, světlý i tmavý motiv, sedm jazyků (čeština, angličtina,
  němčina, španělština, francouzština, portugalština, čínština); zavřete okno a instalace doběhnou
  na pozadí.
- **Win+Shift+H** otevře HubGet odkudkoli s kurzorem ve vyhledávání; jednou týdně souhrn, co se
  nainstalovalo a co čeká.
- **Tlačítka v oznámeních Windows** – Aktualizovat vše, Otevřít nově nainstalovanou aplikaci nebo
  Podrobnosti o chybě rovnou z oznámení.
- **Oznámení na telefon** přes ntfy (open source, zdarma, bez účtu) – chyby, dokončené
  aktualizace, nalezené aktualizace.
- **Přístupnost** – velikost textu podle Windows, omezení animací, podtržené odkazy, kontrastní
  motivy Windows a ovládání celé aplikace klávesnicí.
