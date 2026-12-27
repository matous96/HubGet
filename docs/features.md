# All HubGet features

The short version is in the [README](../README.md). [Česky](funkce.md)

## Store and app pages

- **Today** – tips from hundreds of well-known apps and a new App of the Day every day.
- **Categories, charts and collections** – collections for gamers, creators, students and
  developers.
- **Search with Ctrl+K** – covers the catalog and searches package managers live; verified apps
  come first.
- **App page** – a banner in the colors of the app’s icon, a screenshot gallery with a full-screen
  viewer, what’s new, ratings and reviews, privacy details and links to the website, GitHub,
  documentation and support.
- **Technical details** – SHA-256, installer type, system requirements and dependencies.

## Installing

- **One app, one page** – when an app is in several package managers, its page shows every source
  with its version and you choose where to install it from.
- **WinGet** – search, install, update, uninstall and download installers.
- **Chocolatey** – search, install, update and uninstall; HubGet installs Chocolatey itself if it’s
  missing.
- **Scoop** – no administrator rights needed; HubGet adds a missing Scoop, Git and buckets.
- **One progress bar per install** – download and install in a single bar with the time left; also
  on the taskbar icon, with quick actions in its right-click menu.
- **Install later** – tonight, in an hour or at a chosen time; the PC won’t sleep until then.
- **Pause downloads** – pause an installer download and resume it later.
- **Download speed limit** – installers won’t saturate your connection.
- **Disk space check** – an install that wouldn’t fit doesn’t start, and HubGet suggests a
  cleanup.
- **Apps in your language** – apps with language editions in the catalog (Firefox, Firefox ESR,
  Thunderbird…) install right away in HubGet’s language.
- **Pre-releases** – try Beta, Insiders or Nightly builds from WinGet next to the stable app (like
  TestFlight).
- **Try it in Windows Sandbox** – the app installs into an isolated Windows that is thrown away
  when you close it; nothing reaches your PC.
- **Try for a week** – if you don’t open the app once within a week, HubGet offers to uninstall
  it.
- **Offline package** – put a bundle of apps on a USB drive with installers and an `install.cmd`
  script for a PC without internet.
- **Repair an app** – when an app won’t start or shows errors, HubGet restores its files from the
  installer (right-click the app → Repair).
- **Manage with WinGet** – a program installed from the developer’s website that WinGet also has
  gets HubGet updates after one click; the program stays where it is.

## Updates

- **All apps in one list** – including programs installed outside WinGet, Microsoft Store apps and
  games from Steam, Epic Games, EA app, GOG, Ubisoft Connect and Battle.net.
- **Retry as administrator** – when an operation fails because of permissions, HubGet retries it
  with administrator rights.
- **Updates under control** – schedules for checks and installs, a minimum age for updates,
  exceptions for battery, games and presentations, installs only outside working hours, a restore
  point before a bulk update and a warning when an installer comes from a different host.
- **Overview before Update all** – what gets updated, from which version to which and how much is
  downloaded; untick individual apps.
- **Several updates at once** – up to 4 operations in parallel (3 by default); MSI installs take
  turns on their own, Chocolatey and Scoop one at a time.
- **Download updates in advance** – installers for pending updates download in the background and
  the queue fetches the next two operations ahead, so it mostly just installs.
- **Security updates first** – updates that fix a security issue get a red badge, come first and
  skip the minimum update age; developer packages are also checked against OSV.dev.
- **Admin updates without asking** – after one Windows confirmation, HubGet installs winget
  updates that need administrator rights on its own, in the background too (a helper in Program
  Files started by a Task Scheduler task under the System account; it only accepts updates by id
  from the official winget source, and only for apps installed for all users into folders that
  only administrators can change – everything else still asks). Settings → Package updates →
  Administrator rights.
- **Undo an update** – when a new version doesn’t work, one click takes you back to the previous
  one; automatic updates then skip the faulty version.
- **Settings backup before an update** – when you undo the update, the settings come back too.
- **Post-update check** – the main program must be in place with a valid signature, otherwise a
  warning suggests rolling back.
- **Why did the update fail?** – a guide finds what stopped it (programs holding files, services,
  pending restart, disk space, manifest) and fixes and retries it in one click.
- **Retry failed** – after a batch of updates, only the ones that failed.
- **Finish at next sign-in** – before the apps that block the update start.
- **What’s new since your version** – release notes for every version an update skips.
- **Major updates** – new major versions of your installed apps on Home.
- **Major versions manually only** – a new major version (OBS 32 → 33) waits for a click.
- **Version reliability from the community** – opt-in and anonymous; automatic updates wait on a
  version that others roll back.
- **Self-updating apps** (Chrome, Steam, Discord…) – their updates aren’t counted; HubGet only
  offers them when the app doesn’t update itself.
- **Pause automatic updates** for 1, 3 or 7 days (before a presentation, say).
- **Updates from sleep** – Windows Task Scheduler wakes the PC at night, HubGet updates and puts
  it back to sleep.
- **Sleep or shut down when done** – next to Update all, with a countdown you can cancel.

## Uninstalling and cleaning up

- **Advanced uninstall** – finds what uninstallers leave behind (AppData, Program Files, the Start
  menu, the registry) and offers to delete it; with **install tracking** it removes exactly what
  the installer created.
- **Unused apps** – apps you haven’t opened in months (from Windows records), with bulk uninstall.
- **Size on disk** – sort by size and see how much space unused apps take up.
- **Offload app** – uninstalls an app but keeps its settings; they come back when you reinstall.
  Optionally automatic for apps not opened for 3, 6 or 12 months (like on iPhone).
- **Previously installed** – apps you’ve had before (on any of your PCs) show a cloud instead of
  Install; find them all in the Library and hide the ones you don’t want.
- **Unwanted programs** – PC maker trial antiviruses, ad toolbars and dubious “optimizers” in the
  PC overview, with uninstall.
- **Preinstalled Windows apps** – remove Candy Crush, Solitaire, News, Tips and more in one click
  in PC overview; restore them any time from the Microsoft Store.

## Finding apps

- **Search by purpose** – “video editing”, “PDF reader” or “unzip” in Czech find the right apps.
- **Suggestions as you type** – apps with icons right below the search box while you type, recent
  searches (kept only on this PC, easy to clear) and popular apps.
- **Filters and typo fixes** – narrow search results by category, license, rating and verified
  publisher; a typo (“fierfox”) offers “Did you mean firefox?”.
- **What opens this file?** – drop a file onto the window (or search “.psd”) and HubGet offers
  apps that open it.
- **New in catalog** – apps added to the catalog in the last 7, 30 or 90 days.
- **Most installed in HubGet** – a chart of real installs over 30, 90 and 365 days (opt-in,
  anonymous).
- **Recommended for you** – “Because you have OBS…” based on your installed apps, computed
  locally.
- **Compare apps** – up to four side by side: ratings, license, size, ARM64 support, install
  sources.
- **Open-source alternatives** to proprietary apps, on app pages and in PC overview.
- **Developer page** – every app from the same publisher, plus a “More apps by…” shelf on app
  pages.
- **Watch an app** – a message when a new version comes out, or when an app from its developer’s
  website becomes available in HubGet.
- **Abandoned apps** – a heads-up about apps that are no longer developed, with replacements.
- **Suggested apps and developer replies** – suggest a missing app and others vote; developers
  reply to reviews and see install statistics.

## New PC and more computers

- **New PC** – tick apps by category and HubGet installs them all at once.
- **Package bundles and profiles** – a shareable set of apps for a new PC, export for WinGet or as
  a PowerShell script.
- **App settings to a new PC** – in one file encrypted with your password.
- **Restore after reinstalling Windows** – HubGet recognizes the PC by name and brings its apps
  back.
- **My computers** – apps and pending updates on all your PCs; install here what another one
  already has.
- **Install on another PC** – from the menu next to Install; as soon as HubGet runs on that PC, it
  offers the app and you just confirm it there.
- **Update your other PCs** – “Update there” in My computers; the other PC does it as soon as
  HubGet runs on it.
- **Automatically from other PCs** – what you install elsewhere gets installed here too.

## Safety and privacy

- **Installer signature check** – for WinGet installers, HubGet shows who signed them. When
  a new version comes from a different publisher or without a signature, it stops and asks you
  first.
- **Defender installer scan** (optional) – Microsoft Defender fully scans a downloaded installer
  before it runs; if it finds something, the install doesn’t start.
- **End of support** – a warning about versions of Python, Node.js, .NET, Java and others that no
  longer get security fixes, and about apps installed twice.
- **App privacy** – turn off telemetry in Firefox, Chrome, Edge, VS Code, Office, .NET and more
  using their official policies (PC overview and app details).
- **Camera, microphone and location** – which apps used them last (like iPhone’s App Privacy
  Report), in PC overview and on app pages; Windows keeps the record, HubGet only reads it.
- **Parental lock** – installs and uninstalls only with a PIN (approved apps without it).

## Looking after the PC

- **PC overview** – how many apps you have and how much space they take, the largest ones, apps
  that start with Windows but you don’t use, package manager cache cleanup and a check of digital
  signatures.
- **Startup apps** – programs that start when you sign in to Windows, in one place, with their
  impact on startup speed.
- **Windows updates** in the PC overview – what Windows Update offers, installed in one click.
- **Drivers from Windows Update** – offered drivers in PC overview.
- **Diagnostics for support** and **Windows status** in PC overview (end of support, pending
  restart, disk space, restore points).

## Reviews and community

- **Community** – sign in with GitHub, ratings, reviews and current screenshots from users; sync
  your favorites and preferences between computers.
- **Rating prompt** – a one-click rating a few days after installing.
- **Review sorting** – most recent, most favorable or most critical; click a row of the rating
  chart to see only reviews with that many stars.
- **Helpful reviews** – “Was this review helpful?” and a “Most helpful” sort.
- **My reviews** – all your ratings and reviews in one place (account menu): edit, delete, how
  many people a review helped and developer replies.
- **Support the developers** – GitHub Sponsors, Open Collective, Ko-fi… links for open-source
  apps.
- **Your year with HubGet** – a summary of installs, updates and time saved.

## Developers and companies

- **Developer mode** – npm, Bun, pip, Cargo, vcpkg, .NET Tool and PowerShell for real, plus
  command-line commands ready to copy; a missing Node.js, Python or Rust is installed via WinGet.
- **The `hubget` command** – `hubget install vlc`, `hubget update` and `hubget search …` in
  Command Prompt and PowerShell; HubGet shows the progress.
- **Export for `winget configure`** – set up a new PC, at home or at work, with one command.
- **Report a winget manifest problem** – a prefilled report for winget-pkgs.
- **“Install with HubGet” badge** for developers’ READMEs (app details → Share).
- **Company policies** – Group Policy (ADMX template) and Intune: allowed package managers and
  approved apps, required updates, no sign-in.

## Window and notifications

- **A modern window** in the Windows 11 style, light and dark theme, seven languages (English,
  Czech, German, Spanish, French, Portuguese, Chinese); close the window and installs finish in
  the background.
- **Win+Shift+H** opens HubGet from anywhere with the cursor in the search box; once a week you
  get a summary of what was installed and what is waiting.
- **Buttons in Windows notifications** – Update all, Open a newly installed app or see error
  Details.
- **Phone notifications** via ntfy (open source, free, no account) – failures, finished updates,
  updates found.
- **Accessibility** – text size that follows Windows, reduced motion, underlined links, Windows
  contrast themes and full keyboard control.
