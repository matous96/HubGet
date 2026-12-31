<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/titul-tmavy.webp">
  <img src="assets/readme/titul-svetly.webp" width="100%" alt="HubGet. One store for every app on Windows. WinGet, Chocolatey and Scoop in one window.">
</picture></p>

HubGet installs, updates and uninstalls apps on Windows 10 and 11. It has more than 25,000 of
them, all from the official WinGet, Chocolatey and Scoop repositories. It’s free and open
source, has no ads, and works without an account.

<a href="https://github.com/matous96/HubGet/releases/latest"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/readme/tlacitko-tmavy.webp"><img src="assets/readme/tlacitko-svetly.webp" height="48" alt="Download for Windows"></picture></a>

There is also a [website](https://hubget.eu/en/index.html) and a [Czech version of this page](README.cs.md).

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/dnes-tmavy.webp">
  <img src="assets/readme/dnes-svetly.webp" width="100%" alt="The Today page in HubGet with app tips and a sidebar with the library and updates">
</picture></p>

## One page instead of three commands

The same app is often in WinGet, Chocolatey and Scoop at once, each time under a different name.
HubGet puts them together on one page with the versions side by side. You pick the source and
HubGet runs the command.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/zdroje-tmavy.webp">
  <img src="assets/readme/zdroje-svetly.webp" width="100%" alt="The Blender page in HubGet with three sources to choose from. Each source is connected to the command it stands for: winget install, choco install and scoop install.">
</picture></p>

If Chocolatey or Scoop isn’t on your PC yet, HubGet sets it up when you first need it. Developer
mode adds npm, Bun, pip, Cargo, vcpkg, .NET tools and the PowerShell Gallery.

## Update everything at once

HubGet also finds the apps you installed before it, from a website or the Microsoft Store, and
games from Steam, Epic Games, EA app, GOG, Ubisoft Connect and Battle.net. **Update all** shows
what will change and how much it will download. Updates can run on a schedule, and if one from
HubGet doesn’t work, you can go back to the previous version.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/aktualizace-tmavy.webp">
  <img src="assets/readme/aktualizace-svetly.webp" width="100%" alt="The Updates page with five apps, their current and new versions, and the Update all button">
</picture></p>

## Set up a new PC

Tick the apps you want and HubGet installs them all, with no installers to click through. You can
save the selection as a bundle and share it, or export it for WinGet or as a PowerShell script.

<p><picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/readme/novy-pocitac-tmavy.webp">
  <img src="assets/readme/novy-pocitac-svetly.webp" width="100%" alt="The New PC page with apps by category, four of them ticked, and the Install selected button">
</picture></p>

## What else it does

- **Cleans up after uninstalls.** Finds leftover folders and offers to delete them. Advanced uninstall checks the registry too.
- **Forgives typos.** Search for “fierfox” and HubGet asks if you meant Firefox.
- **Watches for old software.** Warns about versions that no longer get security fixes and about abandoned apps.
- **Keeps several PCs in step.** Shows apps and pending updates on all your computers once you sign in.
- **Works from the terminal.** `hubget install vlc` and `hubget update` do the same as the buttons.
- **Speaks seven languages.** English, Czech, German, Spanish, French, Portuguese and Chinese, in a light or dark theme.

The [full list of features](docs/features.md) has all of them, sorted by topic.

## Is it safe?

Apps come only from the official repositories of the package managers. HubGet checks WinGet
installers against their SHA-256 checksum and shows who signed them. If a new version comes from
a different publisher or has no signature, HubGet stops and asks you first. Chocolatey and Scoop
check their downloads themselves.

HubGet has no analytics or telemetry. Your list of apps stays on your computer unless you sign in
and use sync. The [privacy page](https://hubget.eu/en/privacy.html) lists everything HubGet
sends and where.

## Install

Download the latest version from [Releases](https://github.com/matous96/HubGet/releases/latest).
The **EXE** installs for your account without administrator rights, the **MSI** suits company
deployments. You need 64-bit Windows 10 or 11 with WebView2, which is already part of Windows.
HubGet then keeps itself up to date.

> [!NOTE]
> The installer isn’t digitally signed yet, so Windows shows a warning. In Edge choose
> **… → Keep → Show more → Keep anyway**, and in the SmartScreen window
> **More info → Run anyway**.

With WinGet, which is part of Windows:

```powershell
winget install HubGet.HubGet
```

With Chocolatey, in a terminal running as administrator:

```powershell
choco install hubget
```

With Scoop, in a regular terminal:

```powershell
scoop bucket add hubget https://github.com/matous96/scoop-hubget
scoop install hubget
```

With Scoop, HubGet tells you about a new version. Close it and run `scoop update hubget`.

<details>
<summary>Verify the downloaded file</summary>

<br>

Every file in [Releases](https://github.com/matous96/HubGet/releases) has its SHA-256 hash next to
it. Compute the hash in the folder with the download. The two must match, letter case doesn’t
matter:

```powershell
Get-FileHash .\HubGet_*
```

GitHub Actions builds the releases from this repository, [matous96](https://github.com/matous96)
checks and publishes them. More about [signing and verification](https://hubget.eu/en/code-signing.html).

</details>

## Contribute

Found a bug, or is an app missing? [Open an issue](https://github.com/matous96/HubGet/issues). Pull
requests are welcome too, including [translations](src/i18n/locales).

The app is written in Rust (Tauri 2) and TypeScript (React 19). With Node.js 24 and pnpm 10 you can
run the web version with sample data right away:

```bash
pnpm install
pnpm dev
```

The [development guide](docs/development.md) covers the desktop app, tests and code signing.

| Folder | Contents |
|---|---|
| [`src/`](src) | the interface: pages, components and package manager services |
| [`src-tauri/`](src-tauri) | the Rust backend: installs, administrator rights, updater, installer |
| [`data-pipeline/`](data-pipeline) | builds the catalog from WinGet, Chocolatey and Scoop every day |
| [`supabase/migrations/`](supabase/migrations) | the database for ratings, reviews, screenshots and sync |
| [`website/`](website) | hubget.eu in Czech and English |
| [`.github/workflows/`](.github/workflows) | the daily catalog, releases and database backups |

## License

[MIT](LICENSE)
