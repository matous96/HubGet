<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/titul-tmavy.webp">
  <img src="assets/readme/cs/titul-svetly.webp" width="100%" alt="HubGet. Jeden obchod pro všechny aplikace. WinGet, Chocolatey a Scoop v jednom okně.">
</picture></p>

HubGet instaluje, aktualizuje a odinstaluje aplikace ve Windows 10 a 11. Je jich přes 25 000
a všechny pocházejí z oficiálních repozitářů WinGet, Chocolatey a Scoop. Je zdarma, má otevřený
kód, žádné reklamy a funguje i bez účtu.

<a href="https://github.com/matous96/HubGet/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/tlacitko-tmavy.webp"><img src="assets/readme/cs/tlacitko-svetly.webp" height="48" alt="Stáhnout pro Windows"></picture></a>

HubGet má i [web](https://hubget.eu/) a tahle stránka [anglickou verzi](README.md).

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/dnes-tmavy.webp">
  <img src="assets/readme/cs/dnes-svetly.webp" width="100%" alt="Stránka Dnes v HubGetu s tipy na aplikace a bočním panelem s knihovnou a aktualizacemi">
</picture></p>

## Jedna stránka místo tří příkazů

Stejná aplikace bývá ve WinGetu, Chocolatey i Scoopu zároveň, pokaždé pod jiným názvem. HubGet je
spojí na jednu stránku a verze ukáže vedle sebe. Vy vyberete zdroj a HubGet spustí příkaz.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/zdroje-tmavy.webp">
  <img src="assets/readme/cs/zdroje-svetly.webp" width="100%" alt="Stránka Blenderu v HubGetu s výběrem ze tří zdrojů. Od každého vede čára k příkazu, který zastupuje: winget install, choco install a scoop install.">
</picture></p>

Když Chocolatey nebo Scoop v počítači ještě nemáte, HubGet je doinstaluje, až budou potřeba. Režim
Vývojář přidá npm, Bun, pip, Cargo, vcpkg, nástroje .NET a PowerShell Gallery.

## Aktualizace všeho najednou

HubGet najde i aplikace, které jste nainstalovali dřív, z webu nebo z Microsoft Storu, a hry ze
Steamu, Epic Games, EA app, GOG, Ubisoft Connect a Battle.net. **Aktualizovat vše** předem ukáže,
co se změní a kolik se stáhne. Aktualizace můžou běžet podle plánu, a když některá z HubGetu
nefunguje, vrátíte se k předchozí verzi.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/aktualizace-tmavy.webp">
  <img src="assets/readme/cs/aktualizace-svetly.webp" width="100%" alt="Stránka Aktualizace s pěti aplikacemi, jejich současnou a novou verzí a tlačítkem Aktualizovat vše">
</picture></p>

## Nový počítač

Zaškrtněte aplikace, které chcete, a HubGet je všechny nainstaluje, bez klikání
v instalátorech. Výběr jde uložit jako sadu a sdílet, nebo exportovat pro WinGet či jako skript
PowerShellu.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/cs/novy-pocitac-tmavy.webp">
  <img src="assets/readme/cs/novy-pocitac-svetly.webp" width="100%" alt="Stránka Nový počítač s aplikacemi podle kategorií, čtyřmi zaškrtnutými, a s tlačítkem Nainstalovat vybrané">
</picture></p>

## Co ještě umí

- **Uklidí po odinstalaci.** Najde zbylé složky a nabídne je smazat. Pokročilá odinstalace projde i registr.
- **Hledá podle účelu.** „Stříhání videa“ nebo „čtečka PDF“ najdou správné aplikace.
- **Hlídá starý software.** Upozorní na verze bez bezpečnostních oprav a na opuštěné aplikace.
- **Zná všechny vaše počítače.** Po přihlášení ukáže aplikace a čekající aktualizace na každém z nich.
- **Funguje i v terminálu.** `hubget install vlc` a `hubget update` udělají totéž co tlačítka.
- **Mluví sedmi jazyky.** Česky, anglicky, německy, španělsky, francouzsky, portugalsky a čínsky, ve světlém i tmavém motivu.

Všechny funkce podle témat jsou v [úplném seznamu](docs/funkce.md).

## Je to bezpečné?

Aplikace pocházejí jen z oficiálních repozitářů správců balíčků. U instalátorů z WinGetu HubGet
ověří kontrolní součet SHA-256 a ukáže, kdo je podepsal. Když nová verze přijde od jiného
vydavatele nebo bez podpisu, zastaví se a nejdřív se zeptá. Chocolatey a Scoop si stažené soubory
kontrolují samy.

HubGet nemá analytiku ani telemetrii. Seznam vašich aplikací zůstává jen v počítači, dokud se
nepřihlásíte a nepoužijete synchronizaci. Co a kam HubGet posílá, popisuje stránka
[o soukromí](https://hubget.eu/soukromi.html).

## Instalace

Nejnovější verzi stáhnete z [vydání](https://github.com/matous96/HubGet/releases/latest).
**EXE** instaluje pro váš účet bez práv správce, **MSI** se hodí pro nasazení ve firmách. Potřebujete
64bitová Windows 10 nebo 11 a WebView2, který je jejich součástí. HubGet se pak aktualizuje sám.

> [!NOTE]
> Instalátor zatím není digitálně podepsaný, takže Windows zobrazí varování. V Edgi zvolte
> **… → Ponechat → Zobrazit další → Přesto ponechat**, v okně SmartScreen
> **Další informace → Přesto spustit**.

Přes WinGet, který je součástí Windows:

```powershell
winget install HubGet.HubGet
```

Přes Chocolatey, v terminálu spuštěném jako správce:

```powershell
choco install hubget
```

Přes Scoop, v obyčejném terminálu:

```powershell
scoop bucket add hubget https://github.com/matous96/scoop-hubget
scoop install hubget
```

Se Scoopem vám HubGet o nové verzi řekne. Zavřete ho a spusťte `scoop update hubget`.

<details>
<summary>Ověření staženého souboru</summary>

<br>

U každého souboru ve [vydáních](https://github.com/matous96/HubGet/releases) je otisk SHA-256.
Ve složce se staženým souborem ho spočítáte takhle a oba se musí shodovat, na velikosti písmen
nezáleží:

```powershell
Get-FileHash .\HubGet_*
```

Vydání sestavuje GitHub Actions z tohoto repozitáře, kontroluje a zveřejňuje je
[matous96](https://github.com/matous96). Víc o [podpisu a ověření](https://hubget.eu/podpis-kodu.html).

</details>

## Zapojte se

Našli jste chybu, nebo tu nějaká aplikace chybí? [Napište do Issues](https://github.com/matous96/HubGet/issues).
Vítané jsou i pull requesty, třeba s [překladem](src/i18n/locales).

Aplikace je napsaná v Rustu (Tauri 2) a TypeScriptu (React 19). S Node.js 24 a pnpm 10 hned spustíte
webovou verzi s ukázkovými daty:

```bash
pnpm install
pnpm dev
```

Desktopovou aplikaci, testy, vydávání a web popisuje [dokumentace pro vývojáře](docs/vyvoj.md).

| Složka | Obsah |
|---|---|
| [`src/`](src) | rozhraní: stránky, komponenty a služby správců balíčků |
| [`src-tauri/`](src-tauri) | backend v Rustu: instalace, práva správce, aktualizace, instalátor |
| [`data-pipeline/`](data-pipeline) | každý den sestaví katalog z WinGetu, Chocolatey a Scoopu |
| [`supabase/migrations/`](supabase/migrations) | databáze pro hodnocení, recenze, snímky a synchronizaci |
| [`website/`](website) | hubget.eu česky a anglicky |
| [`.github/workflows/`](.github/workflows) | denní katalog, vydání a zálohy databáze |

## Licence

[MIT](LICENSE)
