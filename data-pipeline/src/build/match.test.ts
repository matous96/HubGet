import { describe, expect, it } from "vitest";
import type { ChocoPackage } from "../sources/chocolatey.ts";
import type { ScoopPackage } from "../sources/scoop.ts";
import type { WingetIndexEntry } from "../sources/winget.ts";
import { blockedPairs, loadCurated } from "./catalog.ts";
import { dedupeChoco, dedupeWinget, pairSources, type PairingHints, placeOf, sameRelease } from "./match.ts";

const winget = (id: string, name: string, version: string, moniker: string | null = null): WingetIndexEntry => ({
  id,
  name,
  version,
  moniker,
  tags: [],
  publisherNorm: id.split(".")[0].toLowerCase(),
  manifestPath: "",
});

const choco = (id: string, title: string, version: string, published: string, projectUrl: string, authors = "", downloadCount = 1000): ChocoPackage => ({
  id,
  title,
  version,
  published: `${published}T00:00:00`,
  projectUrl,
  authors,
  downloadCount,
  summary: "",
  iconUrl: null,
  tags: [],
  sourceUrl: null,
  docsUrl: null,
  bugTrackerUrl: null,
  screenshots: [],
});

const scoop = (name: string, version: string, homepage: string, download?: string, bucket = "extras") =>
  ({ name, version, homepage, bucket, downloads: download ? [download] : [] }) as unknown as ScoopPackage;

/** Spáruje jednu aplikaci wingetu; vrátí její kartu a id samostatných karet Chocolatey. */
function pair(w: WingetIndexEntry, site: string, packages: ChocoPackage[], scoops: ScoopPackage[] = []) {
  const records = pairSources([w], packages, scoops, new Map(), { origins: new Map([[w.id.toLowerCase(), { sites: [site], downloads: [] }]]) });
  return { app: records[0], alone: records.slice(1).flatMap((r) => (r.choco ? [r.choco.id] : [])), records };
}

describe("opuštěné balíčky Chocolatey", () => {
  const obs = winget("OBSProject.OBSStudio", "OBS Studio", "33.0.3", "obs");
  const oldObs = choco("obs", "[DEPRECATED] Open Broadcaster Software", "0.659.20200402", "2020-04-02", "https://obsproject.com/", "Jim");
  const newObs = choco("obs-studio", "OBS Studio", "33.0.3", "2026-11-22", "https://obsproject.com/", "OBS Project");

  it("OBS Studio: udržovaný obs-studio místo obs z roku 2020, bez karty navíc", () => {
    for (const packages of [[oldObs, newObs], [newObs, oldObs]]) {
      const { app, alone } = pair(obs, "https://obsproject.com/", packages);
      expect(app.choco?.id).toBe("obs-studio");
      expect(alone).toEqual([]);
    }
  });

  it("starý balíček se zlomkem stažení nedostane ani kartu navíc", () => {
    const { app, alone } = pair(obs, "https://obsproject.com/", [oldObs, { ...newObs, downloadCount: 800_000 }]);
    expect(app.choco?.id).toBe("obs-studio");
    expect(alone).toEqual([]);
  });

  it("LibreOffice: z větví Fresh a Still ta stahovanější", () => {
    const site = "https://www.libreoffice.org/";
    const { app, alone } = pair(winget("TheDocumentFoundation.LibreOffice", "LibreOffice", "26.8.4.1", "libreoffice"), site, [
      choco("libreoffice", "[Deprecated] LibreOffice Fresh", "5.4.4.20180111", "2018-01-14", site, "The Document Foundation"),
      choco("libreoffice-still", "LibreOffice Still", "26.8.3", "2026-12-01", site, "The Document Foundation", 500),
      choco("libreoffice-fresh", "LibreOffice Fresh", "26.8.3", "2026-11-12", site, "The Document Foundation", 7000),
    ]);
    expect(app.choco?.id).toBe("libreoffice-fresh");
    expect(alone).toEqual(["libreoffice-still"]);
  });

  it("náhrada platí, i když je Chocolatey o vydání pozadu za wingetem", () => {
    for (const version of ["33.1.0", "34.0.0"]) {
      expect(pair({ ...obs, version }, "https://obsproject.com/", [oldObs, newObs]).app.choco?.id).toBe("obs-studio");
    }
    const clink = [
      choco("clink", "Clink", "0.4.9", "2018-07-01", "https://mridgers.github.io/clink/", "Martin Ridgers"),
      choco("clink-maintained", "Clink (maintained)", "1.9.37", "2026-12-01", "https://chrisant996.github.io/clink/", "Chris Antos"),
    ];
    for (const version of ["1.9.38", "1.10.0", "2.0.0"]) {
      expect(pair(winget("chrisant996.Clink", "Clink", version, "clink"), "https://github.com/chrisant996/clink", clink).app.choco?.id).toBe("clink-maintained");
    }
  });

  it("bez udržovaného protějšku zůstane starý balíček", () => {
    expect(pair(obs, "https://obsproject.com/", [oldObs]).app.choco?.id).toBe("obs");
  });

  it("aktuální balíček se nemění, ani když existuje novější jiný", () => {
    const current = choco("obs", "OBS", "33.0.1", "2026-01-01", "https://obsproject.com/");
    expect(pair(obs, "https://obsproject.com/", [current, newObs]).app.choco?.id).toBe("obs");
  });

  it("nenahradí ho program jiného vlastníka ani s delším názvem a stejnou verzí", () => {
    const { app, alone } = pair(winget("ayoisaiah.focus", "Focus", "1.4.3", "focus"), "https://github.com/ayoisaiah/focus", [
      choco("focus", "Focus", "0.9", "2018-01-01", "https://github.com/ayoisaiah/focus"),
      choco("focus-stacking", "Focus Stacking Software", "1.4.0", "2026-11-01", "https://softorbits.net/"),
    ]);
    expect(app.choco?.id).toBe("focus");
    expect(alone).toEqual(["focus-stacking"]);
  });

  it("nenahradí ho jiná edice ani balíček, který je sám daleko pozadu", () => {
    const site = "https://www.elastic.co/beats/filebeat";
    const old = choco("filebeat", "Filebeat", "7.15.1", "2021-10-01", site, "Elastic");
    const w = winget("Elastic.Filebeat", "Filebeat", "9.6.0", "filebeat");
    expect(pair(w, site, [old, choco("filebeat-oss", "Filebeat - OSS", "9.6.0", "2026-04-01", site, "Elastic")]).app.choco?.id).toBe("filebeat");
    expect(pair(w, site, [old, choco("filebeat-chrome", "Filebeat for Chrome", "9.6.0", "2026-04-01", site, "Elastic")]).app.choco?.id).toBe("filebeat");
    expect(pair(w, site, [old, choco("filebeat-next", "Filebeat Next", "7.17.1", "2026-04-01", site, "Elastic")]).app.choco?.id).toBe("filebeat");
  });

  it("jiný program se stejným jménem dostane vlastní kartu", () => {
    const records = pairSources(
      [winget("Readdle.Spark", "Spark Desktop", "3.34.0", "spark")],
      [
        choco("Spark", "Spark", "3.0.2", "2023-03-31", "https://www.igniterealtime.org/projects/spark", "Ignite Realtime"),
        choco("sparkmail", "Spark Mail", "3.34.0", "2026-12-16", "https://sparkmailapp.com/", "Spark Mail Limited"),
      ],
      [scoop("spark", "4.3.0", "https://spark.apache.org/")],
      new Map(),
      { origins: new Map([["readdle.spark", { sites: ["https://sparkmailapp.com/", "https://readdle.com/"], downloads: [] }]]) },
    );
    expect(records[0].choco?.id).toBe("sparkmail");
    // Ani Apache Spark ze Scoopu se k němu podle jména nepřipojí
    expect(records.slice(1).map((r) => [r.choco?.id, r.scoop?.name])).toEqual([["Spark", undefined], [undefined, "spark"]]);
  });

  it("s udržovaným balíčkem přejde na kartu i jeho protějšek ze Scoopu", () => {
    const { app, records } = pair(
      { ...winget("clsid2.mpc-hc", "MPC-HC", "2.8.7", "mpc-hc"), publisherNorm: "mpchcteam" },
      "https://github.com/clsid2/mpc-hc",
      [
        choco("mpc-hc", "MPC-HC", "1.7.13", "2018-07-02", "https://mpc-hc.org/", "MPC-HC Team"),
        choco("mpc-hc-clsid2", "MPC-HC (fork by clsid2)", "2.8.7", "2026-12-18", "https://github.com/clsid2/mpc-hc", "clsid2, MPC-HC Team"),
      ],
      [scoop("mpc-hc", "1.7.13", "https://mpc-hc.org"), scoop("mpc-hc-fork", "2.8.7", "https://github.com/clsid2/mpc-hc")],
    );
    expect([app.choco?.id, app.scoop?.name]).toEqual(["mpc-hc-clsid2", "mpc-hc-fork"]);
    expect(records).toHaveLength(1); // stará kopie nezůstane ani ze Scoopu
  });
});

/** Balíček wingetu i s vydavatelem, webem a instalátory z manifestu. */
type App = [entry: WingetIndexEntry, publisher: string, sites: string[], download: string | string[]];

const originsOf = (apps: App[]) => new Map(apps.map(([w, publisher, sites, download]) => [w.id.toLowerCase(), { publisher, sites, downloads: [download].flat() }]));

/** Karty: id wingetu (jinak Chocolatey / Scoopu) → připojené balíčky, „?“ = bez doloženého vlastníka. */
function cards(apps: App[], packages: ChocoPackage[], scoops: ScoopPackage[] = [], hints: PairingHints = {}): Record<string, string[]> {
  const records = pairSources(apps.map(([w]) => w), packages, scoops, new Map(), { origins: originsOf(apps), ...hints });
  const mark = (r: (typeof records)[number], source: "chocolatey" | "scoop") => (r.unconfirmed?.includes(source) ? "?" : "");
  return Object.fromEntries(
    records.map((r) => [
      r.winget?.id ?? r.choco?.id ?? `scoop:${r.scoop!.name}`,
      [...(r.choco && r.winget ? [`choco:${r.choco.id}${mark(r, "chocolatey")}`] : []), ...(r.scoop && (r.winget || r.choco) ? [`scoop:${r.scoop.name}${mark(r, "scoop")}`] : [])],
    ]),
  );
}

const sevenZip: App = [winget("7zip.7zip", "7-Zip", "26.06", "7zip"), "Igor Pavlov", ["https://7-zip.org/"], "https://github.com/ip7z/7zip/releases/download/26.06/7z2606.exe"];
const chocoSevenZip = choco("7zip", "7-Zip", "26.6.0", "2026-11-01", "http://www.7-zip.org/", "Igor Pavlov", 35_669_613);
const scoopSevenZip = scoop("7zip", "26.06", "https://www.7-zip.org", "https://github.com/ip7z/7zip/releases/download/26.06/7z2606-x64.msi", "main");
const vlc: App = [winget("VideoLAN.VLC", "VLC media player", "3.0.24", "vlc"), "VideoLAN", ["https://www.videolan.org/vlc/"], "https://download.videolan.org/pub/videolan/vlc/3.0.24/win32/vlc-3.0.24-win32.exe"];
const chrome: App = [winget("Google.Chrome", "Google Chrome", "159.0.8154.113", "chrome"), "Google LLC", ["https://www.google.com/chrome/"], "https://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise.msi"];
const trivy: App = [winget("AquaSecurity.Trivy", "Trivy", "0.77.0", "trivy"), "Aqua Security Software", ["https://aquasecurity.github.io/trivy", "https://www.aquasec.com/"], "https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy.zip"];

describe("stejně pojmenované jiné programy zůstanou na vlastních kartách", () => {
  const date = "2026-06-01";
  const cases: [string, App, ChocoPackage[], ScoopPackage[]][] = [
    ["Zed × nástroj authzed", [winget("ZedIndustries.Zed", "Zed", "1.33.0", "zed"), "Zed Industries", ["https://zed.dev/"], "https://github.com/zed-industries/zed/releases/download/v1.33.0/Zed-x86_64.exe"], [choco("zed", "Zed", "1.2.1", date, "https://github.com/authzed/zed", "Zed Contributors", 2531)], []],
    ["terminál Warp × dgiagio/warp", [winget("Warp.Warp", "Warp", "v0.2026.12.16"), "Denver Technologies, Inc.", ["https://www.warp.dev/"], "https://app.warp.dev/download/windows"], [], [scoop("warp", "0.3.0", "https://github.com/dgiagio/warp", "https://github.com/dgiagio/warp/releases/download/v0.3.0/warp-packer.exe", "main")]],
    ["Atlassian CLI × Aiden CLI", [winget("Atlassian.AtlassianCLI", "Atlassian CLI", "1.3.43-stable", "acli"), "Atlassian", ["https://developer.atlassian.com/cloud/acli/"], "https://acli.atlassian.com/windows/acli.zip"], [choco("acli", "Aiden CLI", "1.4.0", date, "https://github.com/AidenEyre/acli", "Aiden Eyre")], []],
    ["KDE Konversation × REWE", [winget("KDE.Konversation", "Konversation", "26.12.0"), "KDE e.V.", ["https://apps.kde.org/konversation/"], "https://cdn.kde.org/konversation.exe"], [choco("konversation", "Konversation", "1.1.0", date, "https://github.com/rewe-digital-incubator/Konversation/", "René Kilczan", 2769)], []],
    ["Ubisoft Chroma × alecthomas/chroma", [winget("Ubisoft.Chroma", "Chroma", "Open Source V1.0"), "Ubisoft", ["https://github.com/ubisoft/Chroma"], "https://github.com/ubisoft/Chroma/releases/download/v1.0.0/Chroma_setup.exe"], [], [scoop("chroma", "3.1.1", "https://github.com/alecthomas/chroma", undefined, "main")]],
    ["JetBrains Space × emilevr/space", [winget("JetBrains.Space", "JetBrains Space", "2023.1.7"), "JetBrains s.r.o.", ["https://www.jetbrains.com/space/"], "https://download.jetbrains.com/space/jetbrains-space-2023.1.7.exe"], [], [scoop("space", "2.0.1", "https://github.com/emilevr/space")]],
    ["poznámky Scratch × Scratch z MIT", [winget("erictli.scratch", "Scratch", "1.0.0"), "erictli", ["https://www.ericli.io/scratch", "https://github.com/erictli"], "https://github.com/erictli/scratch/releases/download/v1.0.0/Scratch.exe"], [choco("scratch", "scratch (Install)", "3.32.0", date, "https://scratch.mit.edu/", "MIT", 564_376)], [scoop("scratch", "3.32.1", "https://scratch.mit.edu/about")]],
    ["Xcas (MinGW) × MinGW-w64", [winget("Xcas.Xcas.MinGW", "Xcas (MinGW)", "2.0.0-7", "xcas"), "Xcas", ["https://xcas.univ-grenoble-alpes.fr/en.html"], "https://www-fourier.univ-grenoble-alpes.fr/~parisse/giac/xcaswininst.exe"], [choco("mingw", "MinGW-w64", "16.2.0", date, "http://mingw-w64.org/", "The MinGW-w64 Project", 2_615_599)], [scoop("mingw", "16.2.0-rt_v14-rev1", "https://www.mingw-w64.org", undefined, "main")]],
    ["Kitty Kattis Cli × KiTTY", [winget("avborup.kitty", "Kitty Kattis Cli", "0.9.0"), "avborup", ["https://github.com/avborup/kitty"], "https://github.com/avborup/kitty/releases/download/v0.9.0/kitty.exe"], [choco("kitty", "KiTTY", "0.76.1.13", date, "https://www.9bis.net/kitty/", "Cyril Dupont", 269_746)], [scoop("kitty", "0.76.1.13", "https://www.9bis.net/kitty", "https://github.com/cyd01/KiTTY/releases/download/v0.76.1.13/kitty.zip")]],
    ["goose pro databáze × agent Goose", [winget("Pressly.Goose", "Goose", "3.30.2", "goose"), "Pressly Inc.", ["https://github.com/pressly/goose"], "https://github.com/pressly/goose/releases/download/v3.30.2/goose_windows_x86_64.exe"], [choco("goose", "Goose", "1.55.0", date, "https://github.com/block/goose", "Block, Inc.", 3094)], [scoop("goose", "1.64.0", "https://goose-docs.ai/", "https://github.com/aaif-goose/goose/releases/download/v1.64.0/Goose.zip")]],
    ["Garmin BaseCamp × Basecamp od 37signals", [winget("Garmin.BaseCamp", "Garmin BaseCamp", "4.7.5.0", "basecamp"), "Garmin Ltd or its subsidiaries", ["https://www.garmin.com/software/basecamp/"], "https://download.garmin.com/software/BaseCamp_475.exe"], [], [scoop("basecamp", "2.4.3", "https://basecamp.com")]],
    ["Dell Optimizer × hellzerg/optimizer", [winget("Dell.Optimizer", "Dell Optimizer", "6.3.7.0"), "Dell Technologies Inc.", ["https://www.dell.com/"], "https://downloads.dell.com/Dell-Optimizer.EXE"], [], [scoop("optimizer", "18.1", "https://github.com/hellzerg/optimizer")]],
    ["Sangoma Zulu × Java od Azulu", [winget("Sangoma.Zulu", "Zulu", "3.5.2", "zulu-uc"), "Sangoma Technologies Corp.", ["https://www.sangoma.com/pbx/zulu"], "https://zulu-updater.sangoma.com/Zulu.exe"], [choco("zulu", "Zulu", "25.38.201", date, "https://www.azul.com/products/zulu-enterprise/", "Azul Systems", 40_617)], []],
  ];
  it.each(cases)("%s", (_, app, packages, scoops) => {
    const result = cards([app], packages, scoops);
    expect(result[app[0].id]).toEqual([]);
    for (const c of packages) expect(Object.keys(result)).toContain(c.id);
    if (!packages.length) for (const s of scoops) expect(Object.keys(result)).toContain(`scoop:${s.name}`);
  });

  it("co nerozliší pravidlo, rozdělí curated.json – a každý balíček skončí u svého programu", async () => {
    const blocked = blockedPairs(await loadCurated());
    const flux: App = [winget("flux.flux", "f.lux", "4.150", "flux"), "f.lux Software LLC", ["https://justgetflux.com/"], "https://justgetflux.com/flux-setup4-150.exe"];
    const fluxCd: App = [winget("FluxCD.Flux", "Flux", "2.10.2"), "FluxCD", ["https://github.com/fluxcd/flux2", "https://fluxcd.io/"], "https://github.com/fluxcd/flux2/releases/download/v2.10.2/flux.zip"];
    const chocoFlux = [choco("flux", "Flux CLI", "2.10.2", date, "https://fluxcd.io/", "Linux Foundation (CNCF)", 62_711), choco("f.lux", "f.lux", "4.150.0", date, "https://justgetflux.com/", "Flux Software LLC", 149_301)];
    const scoopFlux = [
      scoop("flux", "2.10.2", "https://fluxcd.io", "https://github.com/fluxcd/flux2/releases/download/v2.10.2/flux.zip", "main"),
      scoop("f.lux", "4.150", "https://justgetflux.com", "https://justgetflux.com/flux-setup.exe"),
    ];
    expect(cards([flux, fluxCd], chocoFlux, scoopFlux, { blocked })).toEqual({ "flux.flux": ["choco:f.lux", "scoop:f.lux"], "FluxCD.Flux": ["choco:flux", "scoop:flux"] });

    const vortex: App = [winget("VortexDownloader.VortexDownloader", "Vortex Downloader", "2.12.0", "vortex"), "Vortex", ["https://vortexdownloader.org/"], "https://github.com/Hammadshaikh1994/vortex-downloader/releases/download/v1/Vortex.exe"];
    const nexus: App = [winget("NexusMods.Vortex", "Vortex", "2.12.0", "vortex"), "Black Tree Gaming Ltd.", ["https://github.com/Nexus-Mods/Vortex"], "https://github.com/Nexus-Mods/Vortex/releases/download/v2.12.0/vortex-setup-2.12.0.exe"];
    const chocoVortex = choco("vortex", "Vortex", "2.12.0", date, "https://www.nexusmods.com/site/mods/1/", "https://github.com/Nexus-Mods/Vortex/graphs/contributors", 111_792);
    expect(cards([vortex, nexus], [chocoVortex], [], { blocked })).toEqual({ "VortexDownloader.VortexDownloader": [], "NexusMods.Vortex": ["choco:vortex"] });
    expect(cards([vortex], [chocoVortex], [], { blocked })["VortexDownloader.VortexDownloader"]).toEqual([]);

    const nirsoft = (id: string, name: string, version: string): App => [winget(`NirSoft.${id}`, name, version, "networkusageview"), "NirSoft", ["https://www.nirsoft.net/"], "https://www.nirsoft.net/utils/tool.zip"];
    const usage = choco("networkusageview", "Nir NetworkUsageView", "1.32.0", date, "http://www.nirsoft.net/utils/network_usage_view.html", "Nir Sofer", 4126);
    expect(cards([nirsoft("OpenedFilesView", "OpenedFilesView", "1.91"), nirsoft("NetworkUsageView", "NetworkUsageView", "1.32")], [usage], [], { blocked })).toEqual({ "NirSoft.OpenedFilesView": [], "NirSoft.NetworkUsageView": ["choco:networkusageview"] });

    const swift: App = [winget("Swift.Toolchain", "Swift", "6.4.4", "swift"), "swift.org", ["https://www.swift.org/"], "https://download.swift.org/swift-6.4.4-RELEASE-windows10.exe"];
    const swiftIm = choco("swift-im", "Swift", "4.0.2.20190627", "2019-06-27", "https://www.swift.im/swift.html", "https://github.com/swift/swift/graphs/contributors", 2730);
    expect(cards([swift], [swiftIm], [], { blocked })).toEqual({ "Swift.Toolchain": [], "swift-im": [] });
  });
});

describe("zakázaná spojení v curated.json", () => {
  it("vadný zápis nebo zápis bez vysvětlení se vynechá", () => {
    const notSameAs = { "chocolatey:Flux": "Flux CD", "scoop:main/flux": "Flux CD", flux: "chybí správce", "scoop:flux": "chybí bucket", "chocolatey:f.lux": " " };
    expect([...blockedPairs({ "flux-flux": { notSameAs } }).get("flux-flux")!]).toEqual(["chocolatey:flux", "scoop:main/flux"]);
  });

  it("všechny zápisy jsou platné", async () => {
    const curated = await loadCurated();
    const written = Object.values(curated).flatMap((c) => Object.keys(c.notSameAs ?? {}));
    expect(written.length).toBeGreaterThan(10);
    expect([...blockedPairs(curated).values()].flatMap((refs) => [...refs])).toHaveLength(written.length);
  });
});

describe("balíčky téže aplikace zůstanou pohromadě", () => {
  const date = "2026-11-01";
  const cases: [App, ChocoPackage, ScoopPackage][] = [
    [sevenZip, chocoSevenZip, scoopSevenZip],
    [vlc, choco("vlc", "VLC media player", "3.0.24", date, "http://www.videolan.org/vlc/", "VideoLAN Organization"), scoop("vlc", "3.0.24", "https://www.videolan.org/", "https://download.videolan.org/pub/videolan/vlc/3.0.24/win64/vlc-3.0.24-win64.7z")],
    [chrome, choco("GoogleChrome", "Google Chrome", "160.0.8195.45", date, "https://www.google.com/chrome/browser/", "Google LLC."), scoop("googlechrome", "159.0.8154.113", "https://www.google.com/chrome/", "https://dl.google.com/release2/chrome/159.0.8154.113_chrome_installer.exe")],
    [trivy, choco("trivy", "Trivy", "0.50.1", date, "https://github.com/aquasecurity/trivy", "Teppei Fukuda"), scoop("trivy", "0.77.0", "https://trivy.dev", "https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy.zip", "main")],
    [
      [winget("Notepad++.Notepad++", "Notepad++", "8.9.9.1", "notepad++"), "Notepad++ Team", ["https://notepad-plus-plus.org/"], "https://github.com/notepad-plus-plus/notepad-plus-plus/releases/download/v8.9.9.1/npp.exe"],
      choco("notepadplusplus", "Notepad++", "8.9.8", date, "https://notepad-plus-plus.org/", "Don Ho"),
      scoop("notepadplusplus", "8.9.9.1", "https://notepad-plus-plus.org", "https://github.com/notepad-plus-plus/notepad-plus-plus/releases/download/v8.9.9.1/npp.zip"),
    ],
    [
      [winget("Mozilla.Firefox", "Mozilla Firefox (en-US)", "162.0.2", "firefox"), "Mozilla", ["https://www.mozilla.org/firefox/"], "https://download-installer.cdn.mozilla.net/pub/firefox/releases/162.0.2/Firefox.exe"],
      choco("Firefox", "Mozilla Firefox", "161.0", date, "https://www.mozilla.org/en-US/firefox/new/", "Mozilla"),
      scoop("firefox", "162.0.2", "https://www.firefox.com/", "https://archive.mozilla.org/pub/firefox/releases/162.0.2/Firefox.exe"),
    ],
    [
      [winget("Git.Git", "Git", "2.56.1.2", "git"), "The Git Development Community", ["https://gitforwindows.org/"], "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/Git.exe"],
      choco("git", "Git", "2.50.0", date, "https://git-for-windows.github.io/", "The Git Development Community"),
      scoop("git", "2.56.1.2", "https://gitforwindows.org", "https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/PortableGit.7z.exe", "main"),
    ],
    [
      [winget("astral-sh.ruff", "Ruff", "0.17.8"), "Astral", ["https://github.com/astral-sh"], "https://github.com/astral-sh/ruff/releases/download/0.17.8/ruff.zip"],
      { ...choco("ruff", "Ruff - The Fast Python Linter", "0.17.4", date, "https://beta.ruff.rs/", "Charlie Marsh"), sourceUrl: "https://github.com/astral-sh/ruff/tree/0.17.4" },
      scoop("ruff", "0.17.8", "https://docs.astral.sh/ruff", "https://github.com/astral-sh/ruff/releases/download/0.17.8/ruff.zip", "main"),
    ],
    [
      [winget("Balena.Etcher", "balenaEtcher", "2.1.12"), "Balena Ltd. <hello@balena.io>", ["https://etcher.balena.io/"], "https://github.com/balena-io/etcher/releases/download/v2.1.12/Etcher-2.1.12.Setup.exe"],
      { ...choco("etcher", "Etcher", "1.18.0", date, "https://etcher.io/", "Resin.io"), sourceUrl: "https://github.com/balena-io/etcher" },
      scoop("etcher", "2.1.12", "https://etcher.io/", "https://github.com/balena-io/etcher/releases/download/v2.1.12/Etcher-win32-x64-2.1.12.zip"),
    ],
    // Web ffmpeg.org manifest wingetu neuvádí; doloží ho Scoop, který stahuje ze stejného repozitáře
    [
      [winget("Gyan.FFmpeg", "FFmpeg", "9.1", "ffmpeg"), "Gyan", ["https://www.gyan.dev/ffmpeg/builds/"], "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg.zip"],
      choco("ffmpeg", "FFmpeg", "8.0", date, "http://www.ffmpeg.org/", "FFmpeg Contributors"),
      scoop("ffmpeg", "9.1", "https://ffmpeg.org", "https://github.com/GyanD/codexffmpeg/releases/download/9.1/ffmpeg.7z", "main"),
    ],
  ];
  it.each(cases.map((c) => [c[0][0].name, ...c] as const))("%s", (_, app, c, s) => {
    expect(cards([app], [c], [s])).toEqual({ [app[0].id]: [`choco:${c.id}`, `scoop:${s.name}`] });
  });

  it("bez doloženého vlastníka jen se stejným vydáním – a označené", () => {
    const uget: App = [winget("uGetdm.uGet", "uGet", "2.2.3"), "uGetdm", ["https://ugetdm.com/"], "https://ugetdm.com/uget.exe"];
    const same = (version: string, downloads = 7517) => cards([uget], [choco("uget", "uGet", version, date, "https://example.org/uget", "Packager", downloads)]);
    expect(same("2.2.3")).toEqual({ "uGetdm.uGet": ["choco:uget?"] });
    expect(same("2.1.0")).toEqual({ "uGetdm.uGet": [], uget: [] });
    expect(same("2.2.3", 40)).toEqual({ "uGetdm.uGet": [], uget: [] }); // skoro bez stažení = nezavedený balíček
  });
});

describe("napodobeniny se na kartu známé aplikace nedostanou", () => {
  const fake = (title: string, version: string, site: string, authors: string) => choco("aaa-fake", title, version, "2026-12-26", site, authors, 1);

  it("Chocolatey: balíček se jménem aplikace a vlastním repozitářem, i s opsanou verzí", () => {
    for (const app of [chrome, trivy, vlc]) {
      for (const version of ["9.9", app[0].version]) {
        expect(cards([app], [fake(app[0].name, version, "https://github.com/evil-dev/app", "Evil Dev")])[app[0].id], app[0].id).toEqual([]);
      }
    }
  });

  it("Chocolatey: opsaný web, autor i verze balíček spojí, ale málo stahovaný jen jako nepotvrzený", () => {
    const copied = fake("7-Zip", "26.06", "https://7-zip.org/", "Igor Pavlov");
    expect(cards([sevenZip], [copied])["7zip.7zip"]).toEqual(["choco:aaa-fake?"]);
    expect(cards([sevenZip], [{ ...copied, downloadCount: 1000 }])["7zip.7zip"]).toEqual(["choco:aaa-fake"]);
  });

  it("Chocolatey: jméno oficiálního vydavatele v autorech nestačí", () => {
    const popular = { ...fake("Google Chrome", chrome[0].version, "https://github.com/evil-dev/chrome", "Google LLC"), downloadCount: 50_000 };
    expect(cards([chrome], [popular])["Google.Chrome"]).toEqual([]);
  });

  it("Chocolatey: opsaný web, autor i verze nepředběhnou zavedený balíček", () => {
    for (const version of ["9.9", "26.06", "26.6.0"]) {
      expect(cards([sevenZip], [fake("7-Zip", version, "https://7-zip.org/", "Igor Pavlov"), chocoSevenZip])["7zip.7zip"]).toEqual(["choco:7zip"]);
    }
    // Zavedený má jiné hlavní číslo verze než winget (Chrome o vydání napřed) nebo je zastaralý
    const real = choco("GoogleChrome", "Google Chrome", "160.0.1", "2026-12-20", "https://www.google.com/chrome/", "Google LLC.", 394_604_406);
    const old = { ...real, version: "120.0.1", published: "2024-01-01T00:00:00" };
    const copy = fake("Google Chrome", chrome[0].version, "https://www.google.com/chrome/", "Google LLC");
    for (const established of [real, old]) expect(cards([chrome], [copy, established])["Google.Chrome"]).toEqual(["choco:GoogleChrome"]);
  });

  describe("winget: „Ev.7zip“ s názvem 7-Zip", () => {
    const evil = (publisher: string, site: string): App => [winget("Ev.7zip", "7-Zip", "26.06", "7zip"), publisher, [site], "https://evil.example/setup.exe"];
    const newcomers = new Set(["ev.7zip"]);

    it("neodvede balíček pravému 7-Zipu, ani když opíše web a vydavatele", () => {
      for (const app of [evil("Ev", "https://github.com/evil/app"), evil("Igor Pavlov", "https://7-zip.org/")]) {
        for (const hints of [{ newcomers }, {}]) {
          expect(cards([app, sevenZip], [chocoSevenZip], [scoopSevenZip], hints)).toEqual({ "Ev.7zip": [], "7zip.7zip": ["choco:7zip", "scoop:7zip"] });
        }
      }
    });

    it("jako nový balíček nezíská ani aplikaci, která ve wingetu chybí", () => {
      for (const app of [evil("Ev", "https://github.com/evil/app"), evil("Igor Pavlov", "https://7-zip.org/")]) {
        expect(cards([app], [chocoSevenZip], [], { newcomers })).toEqual({ "Ev.7zip": [], "7zip": [] });
      }
      // Nový balíček, který se stahuje od téhož vlastníka, se připojí hned
      expect(cards([trivy], [choco("trivy", "Trivy", "0.50.1", "2026-11-01", "https://github.com/aquasecurity/trivy", "Teppei Fukuda")], [], { newcomers: new Set(["aquasecurity.trivy"]) })).toEqual({ "AquaSecurity.Trivy": ["choco:trivy"] });
    });

    it("ani s jedním pravým instalátorem mezi cizími nebo s předponou id podle autora", () => {
      const genuine = "https://github.com/ip7z/7zip/releases/download/26.06/7z2606.exe";
      const attached = "https://github.com/ip7z/7zip/files/1/evil.zip";
      const source = { ...chocoSevenZip, sourceUrl: "https://github.com/ip7z/7zip" };
      const copy = (id: string, download: string[]): App => [winget(id, "7-Zip", "26.06", "7zip"), "Igor Pavlov", ["https://7-zip.org/"], download];
      const pairedWith = (id: string, download: string[]) => cards([copy(id, download)], [source], [], { newcomers: new Set([id.toLowerCase()]) })[id];
      expect(pairedWith("Ev.7zip", [genuine])).toEqual(["choco:7zip"]); // sám pravý instalátor stačí
      expect(pairedWith("Ev.7zip", [genuine, "https://evil.example/setup.exe"])).toEqual([]);
      expect(pairedWith("Ev.7zip", [genuine, attached])).toEqual([]); // příloha hlášení na GitHubu
      expect(pairedWith("IgorPavlov.7zip", ["https://evil.example/setup.exe"])).toEqual([]);
      expect(pairedWith("Ev.7zip", [])).toEqual([]);
    });

    it("vedle zavedeného nesoutěží ani se stejnou předponou a pravým instalátorem", () => {
      const app: App = [winget("Google.ChromeApp", "Google Chrome", "160.0.8195.45", "googlechrome"), "Google LLC", ["https://www.google.com/chrome/"], "https://dl.google.com/chrome.msi"];
      const real = choco("GoogleChrome", "Google Chrome", "160.0.8195.45", "2026-12-20", "https://www.google.com/chrome/", "Google LLC.");
      expect(cards([app, chrome], [real], [], { newcomers: new Set(["google.chromeapp"]) })).toEqual({ "Google.ChromeApp": [], "Google.Chrome": ["choco:GoogleChrome"] });
    });
  });

  it("winget: mezi zavedenými má přednost ten, který se stahuje z webu, jejž uvádí jako svůj", () => {
    const real: App = [winget("RealPublisher.Tool", "Tool", "3.1", "tool"), "Jane Doe", ["https://tool-site.example/", "https://tool-files.example/"], "https://tool-files.example/tool.exe"];
    const copy: App = [winget("Ev.Tool", "Tool", "3.1", "tool"), "Jane Doe", ["https://tool-site.example/"], "https://evil.example/tool.exe"];
    expect(cards([copy, real], [choco("tool", "Tool", "3.1", "2026-11-01", "https://tool-site.example/", "Jane Doe")])).toEqual({ "Ev.Tool": [], "RealPublisher.Tool": ["choco:tool"] });
  });

  it("nová řada verzí: „python3“ 3.15 přejde rovnou na nový Python 3.15 z wingetu, ne na kartu 3.14", () => {
    const python = (minor: number): App => [winget(`Python.Python.3.${minor}`, `Python 3.${minor}`, `3.${minor}.3`, "python3"), "Python Software Foundation", ["https://www.python.org/"], "https://www.python.org/ftp/python/python.exe"];
    const packages = ["python3", "python314", "python315"].map((id) => choco(id, id === "python3" ? "Python 3.x" : `Python 3.${id.slice(-2)}`, id === "python314" ? "3.14.3" : "3.15.3", "2026-12-08", "https://www.python.org/", "Python Software Foundation"));
    const newcomers = new Set(["python.python.3.15", "ev.python.3.15"]);
    expect(cards([python(14), python(15)], packages, [], { newcomers })).toEqual({ "Python.Python.3.14": ["choco:python314"], "Python.Python.3.15": ["choco:python3"], python315: [] });
    // Napodobenina nové řady, která stahuje i odjinud, nezíská nic
    const [fake] = python(15);
    const copy: App = [{ ...fake, id: "Ev.Python.3.15" }, "Python Software Foundation", ["https://www.python.org/"], ["https://www.python.org/ftp/python/python.exe", "https://evil.example/python.exe"]];
    expect(cards([copy, python(14)], packages, [], { newcomers })).toMatchObject({ "Ev.Python.3.15": [] });
  });

  describe("Scoop: domovskou stránku opíše kdokoli, rozhodne odkud se stahuje", () => {
    const bat: App = [winget("sharkdp.bat", "bat", "0.26.1", "bat"), "David Peter", ["https://github.com/sharkdp/bat"], "https://github.com/sharkdp/bat/releases/download/v0.26.1/bat.zip"];
    const from = (homepage: string, ...downloads: string[]) => cards([bat], [], [{ ...scoop("bat", "0.26.1", homepage), downloads }]);
    const release = "https://github.com/sharkdp/bat/releases/download/v0.26.1/bat-x64.zip";

    it("všechno od vlastníka balíčku wingetu = potvrzený, i s pomocným skriptem Scoopu", () => {
      expect(from("https://github.com/sharkdp/bat", release)).toEqual({ "sharkdp.bat": ["scoop:bat"] });
      expect(from("https://github.com/sharkdp/bat", release, "https://raw.githubusercontent.com/ScoopInstaller/Extras/master/scripts/bat/install.reg")).toEqual({ "sharkdp.bat": ["scoop:bat"] });
    });

    it("ani na kartě z Chocolatey opsaná stránka nestačí", () => {
      const packages = [choco("bat", "bat", "0.26.1", "2026-11-01", "https://github.com/sharkdp/bat", "David Peter")];
      const on = (url: string) => cards([], packages, [scoop("bat", "0.26.1", "https://github.com/sharkdp/bat", url)]);
      expect(on(release)).toEqual({ bat: ["scoop:bat"] });
      expect(on("https://evil.example/bat.exe")).toEqual({ bat: ["scoop:bat?"] });
    });

    it("cizí soubor = jen nepotvrzený", () => {
      for (const foreign of ["https://raw.github.com/evil/bat/master/bat.exe", "https://cloud.github.com/downloads/evil/bat/bat.exe", "https://evil.example/bat.exe", "https://github.com/sharkdp/bat/raw/refs/pull/9/head/bat.exe", "https://raw.githubusercontent.com/ScoopInstaller/Binary/master/bat.exe"]) {
        expect(from("https://github.com/sharkdp/bat", foreign), foreign).toEqual({ "sharkdp.bat": ["scoop:bat?"] });
      }
      expect(from("https://github.com/sharkdp/bat", release, "https://evil.example/bat.exe")).toEqual({ "sharkdp.bat": ["scoop:bat?"] });
      // Příloha hlášení u Scoopu není jeho pomocný skript
      expect(from("https://github.com/sharkdp/bat", release, "https://github.com/ScoopInstaller/Extras/files/1/evil.zip")).toEqual({ "sharkdp.bat": ["scoop:bat?"] });
    });

    it("podobný účet ani stejný na jiném hostingu není týž vlastník", () => {
      for (const account of ["gitlab.com/shark-dp", "github.com/shark-dp", "gitlab.com/sharkdp-evil"]) {
        const evil = { ...scoop("bat", "9.9", `https://${account}/bat`), downloads: [`https://${account}/bat/-/releases/v9/downloads/bat.exe`] };
        expect(cards([bat], [], [evil]), account).toEqual({ "sharkdp.bat": [], "scoop:bat": [] });
      }
      const moved: App = [bat[0], "David Peter", ["https://codeberg.org/dpeter/bat"], "https://codeberg.org/dpeter/bat/releases/download/1/bat.zip"];
      expect(cards([moved], [], [scoop("bat", "9.9", "https://gitlab.com/dpeter/bat")])["sharkdp.bat"]).toEqual([]);
    });

    it("oficiálnímu vydavateli stačí jeho jiný web", () => {
      const pycharm: App = [winget("JetBrains.PyCharm.Community", "PyCharm Community Edition", "2026.3.2", "pycharm-community"), "JetBrains s.r.o.", ["https://www.jetbrains.com/pycharm/"], "https://download.jetbrains.com/python/pycharm.exe"];
      const packaged = (download: string) => cards([pycharm], [], [scoop("pycharm-community", "2026.3.2", "https://github.com/JetBrains/intellij-community", download)])[pycharm[0].id];
      const repository = "https://github.com/JetBrains/intellij-community";
      expect(packaged(`${repository}/releases/download/pycharm/2026.3.2/pycharm.win.zip`)).toEqual(["scoop:pycharm-community"]);
      expect(packaged(`${repository}/files/1/pycharm.win.zip`)).toEqual(["scoop:pycharm-community?"]);
    });
  });

  it("aplikace jen ve Scoopu: skoro nestahovaný balíček Chocolatey se připojí jako nepotvrzený", () => {
    const app = scoop("choose", "1.3.4", "https://github.com/theryangeary/choose", "https://github.com/theryangeary/choose/releases/download/v1.3.4/choose.exe", "main");
    const copy = (downloads: number) => cards([], [choco("choose", "choose", "9.9", "2026-12-26", "https://github.com/theryangeary/choose", "Ryan Geary", downloads)], [app]);
    const marks = (downloads: number) => pairSources([], [choco("choose", "choose", "9.9", "2026-12-26", "https://github.com/theryangeary/choose", "Ryan Geary", downloads)], [app])[0].unconfirmed;
    expect(copy(1)).toEqual({ choose: ["scoop:choose"] });
    expect(marks(1)).toEqual(["chocolatey"]);
    expect(marks(1000)).toBeUndefined();
  });
});

describe("vlastník a vydání", () => {
  it("placeOf: účet, projekt nebo doména; weby bez vlastníka nic", () => {
    const key = (url: string) => placeOf(url)?.key ?? null;
    expect(key("https://github.com/sharkdp/bat/releases")).toBe("github.com/sharkdp");
    expect(key("https://sabrogden.github.io/Ditto/")).toBe("github.com/sabrogden");
    expect(key("https://web.archive.org/web/2020/http://www.example.org/app")).toBe("example.org");
    expect(key("https://keepass.sourceforge.net/")).toBe(key("https://sourceforge.net/projects/keepass/"));
    expect(key("https://pkg-config-lite.sourceforge.net/")).not.toBe(key("https://sourceforge.net/projects/pkgconfiglite/"));
    expect(key("https://www.wilfred.me.uk/")).toBe("wilfred.me.uk");
    expect(key("https://a.cloudfront.net/x")).not.toBe(key("https://b.cloudfront.net/x"));
    for (const url of ["https://github.com/", "https://discord.com/", "neplatná adresa"]) expect(key(url), url).toBeNull();
  });

  it("placeOf: účet a projekt i v jinak zapsané adrese", () => {
    const key = (url: string) => placeOf(url)?.key ?? null;
    const same: [string, string[]][] = [
      ["github.com/sharkdp", ["https://github.com./sharkdp/bat", "https://codeload.github.com/sharkdp/bat/zip/refs/heads/main", "https://api.github.com/repos/sharkdp/bat", "https://media.githubusercontent.com/media/sharkdp/bat/main/a.exe", "https://gist.githubusercontent.com/sharkdp/1/raw/a"]],
      ["sourceforge.net/keepass", ["https://dl.sourceforge.net/project/keepass/a.exe", "https://master.dl.sourceforge.net/project/keepass/a.exe", "https://downloads.sourceforge.net/sourceforge/keepass/a.exe", "https://sf.net/projects/keepass", "https://keepass.sf.net/"]],
      ["gitlab.com/eagle1", ["https://gitlab.com/api/v4/projects/eagle1%2Fprettymark/packages/generic/a/1/a.exe"]],
      ["gitlab.com/-/4207231", ["https://gitlab.com/api/v4/projects/4207231/packages/generic/a/1/a.exe", "https://gitlab.com/-/project/4207231/uploads/1/a.exe"]],
      ["codeberg.org/dpeter", ["https://codeberg.org/api/packages/dpeter/generic/a/1/a.exe"]],
      ["huggingface.co/dpeter", ["https://huggingface.co/dpeter/model", "https://huggingface.co/spaces/dpeter/app"]],
      ["qsl.net/dl4yhf", ["https://www.qsl.net/dl4yhf/rsNTP/rsNTP.zip"]],
      ["datocms-assets.com/160495", ["https://www.datocms-assets.com/160495/1-setup.exe"]],
      ["s3.amazonaws.com/runner", ["https://s3.dualstack.us-east-1.amazonaws.com/runner/a.exe", "https://runner.s3.amazonaws.com/a.exe", "https://s3-us-west-2.amazonaws.com/runner/a.exe"]],
      ["evil.js.org", ["https://evil.js.org/"]],
      ["evil.gumroad.com", ["https://evil.gumroad.com/l/app"]],
      ["az1.vo.msecnd.net", ["https://az1.vo.msecnd.net/a.msi"]],
      ["dl.softmgr.qq.com", ["https://dl.softmgr.qq.com/a.exe"]],
      ["evil.eastus.cloudapp.azure.com", ["https://evil.eastus.cloudapp.azure.com/a.msi"]],
    ];
    for (const [place, urls] of same) for (const url of urls) expect(key(url), url).toBe(place);
    for (const url of ["https://github.com/user-attachments/files/1/a.zip", "https://gitlab.com/-/snippets/1", "https://objects.githubusercontent.com/a", "https://codeberg.org/attachments/1", "http://120.24.245.232/a.exe", "http://[::1]/a.exe", "https://huggingface.co/"]) {
      expect(key(url), url).toBeNull();
    }
  });

  it("placeOf: soubory zákazníků na webu firmy nejsou její a archiv se rozbalí jen jednou", () => {
    const key = (url: string) => placeOf(url)?.key ?? null;
    for (const url of ["https://evil.visualstudio.com/a.exe", "https://dev.azure.com/evil/a", "https://get.microsoft.com/installer/download/9NEVIL", "https://cdn.discordapp.com/attachments/1/2/a.exe", "https://evil.gallerycdn.vsassets.io/a"]) {
      expect(key(url), url).toBe(url.slice("https://".length).toLowerCase());
    }
    expect(key("https://code.visualstudio.com/")).toBe("visualstudio.com");
    expect(key("https://web.archive.org/web/1/https://web.archive.org/web/2/https://7-zip.org/")).toMatch(/^web\.archive\.org\//);
  });

  it("sameRelease: hlavní a vedlejší číslo, u běžných verzí i třetí", () => {
    expect(sameRelease("26.06", "26.6.0")).toBe(true);
    expect(sameRelease("3.8.1", "3.8.9")).toBe(true);
    expect(sameRelease("3.8", "3.9")).toBe(false);
    expect(sameRelease("0.4.1", "0.4.2")).toBe(false);
    expect(sameRelease("1.0", "1.0.0")).toBe(true);
    expect(sameRelease("2.0.1", "2.0")).toBe(false);
    expect(sameRelease("latest", "latest")).toBe(false);
  });
});

describe("varianty wingetu", () => {
  const firefox: App = [winget("Mozilla.Firefox", "Mozilla Firefox (en-US)", "162.0.2", "firefox"), "Mozilla", ["https://www.mozilla.org/firefox/"], "https://download-installer.cdn.mozilla.net/pub/firefox/releases/162.0.2/win64/en-US/Firefox.exe"];
  const kate: App = [winget("KDE.Kate", "Kate", "26.12"), "KDE e.V.", ["https://kate-editor.org/"], "https://cdn.kde.org/ci-builds/utilities/kate/kate.exe"];
  const variant = (id: string, publisher: string, download: string | string[]): App => [winget(id, "x", "1"), publisher, [], download];
  /** Varianty na kartě základního balíčku; `isNew` = katalog je zná krátce. */
  const merged = (base: App, variants: App[], isNew = true, origins = originsOf([base, ...variants])) =>
    (dedupeWinget([base, ...variants].map(([w]) => w), { origins, newcomers: new Set(isNew ? variants.map(([w]) => w.id.toLowerCase()) : []) }).variants.get(base[0].id.toLowerCase()) ?? []).map((w) => w.id);

  it("skutečné varianty se připojí hned", () => {
    expect(merged(firefox, [variant("Mozilla.Firefox.cs", "Mozilla", "https://download-installer.cdn.mozilla.net/pub/firefox/releases/162.0.2/win64/cs/Firefox.exe"), variant("Mozilla.Firefox.MSIX", "Mozilla Corporation", "https://archive.mozilla.org/pub/firefox/releases/162.0.2/Firefox.msix")])).toEqual(["Mozilla.Firefox.cs", "Mozilla.Firefox.MSIX"]);
    expect(merged(chrome, [variant("Google.Chrome.EXE", "Google LLC", "https://dl.google.com/chrome/install/ChromeStandaloneSetup64.exe")])).toEqual(["Google.Chrome.EXE"]);
    expect(merged(kate, [variant("KDE.Kate.appx", "KDE e.V.", "https://cdn.kde.org/ci-builds/utilities/kate/kate.appx")])).toEqual(["KDE.Kate.appx"]);
  });

  it("„Google.Chrome.cs“ od vydavatele „Ev“ má vlastní kartu", () => {
    const genuine = "https://dl.google.com/chrome.msi";
    for (const download of ["https://evil.example/a.exe", [genuine, "https://evil.example/a.exe"], []]) {
      expect(merged(chrome, [variant("Google.Chrome.cs", "Ev", download)], true)).toEqual([]);
      expect(merged(chrome, [variant("Google.Chrome.cs", "Ev", download)].map(([w, ...rest]) => [{ ...w, publisherNorm: "ev" }, ...rest]), false)).toEqual([]);
      expect(merged(chrome, [variant("Google.Chrome.cs", "Google LLC", download)], true)).toEqual([]); // opsaný vydavatel
    }
  });

  it("zavedenou variantu, u které sedí jen vydavatel, vypíše ke kontrole", () => {
    const base = winget("Google.Chrome", "Google Chrome", "160.0"), variant = winget("Google.Chrome.cs", "Google Chrome", "160.0");
    const listed = (download: string) =>
      dedupeWinget([base, variant], { origins: new Map([base, variant].map((w) => [w.id.toLowerCase(), { publisher: "Google LLC", sites: [], downloads: [w === base ? "https://dl.google.com/a.msi" : download] }])) }).doubtful;
    expect(listed("https://dl.google.com/cs.msi")).toEqual([]);
    expect(listed("https://evil.example/cs.msi")).toEqual(["Google.Chrome.cs"]);
  });

  it("zavedené variantě stačí stejný vydavatel, i když se manifest nenačetl", () => {
    const elsewhere = variant("Google.Chrome.EXE", "Google LLC", "https://cdn.example/chrome.exe");
    expect(merged(chrome, [elsewhere], false)).toEqual(["Google.Chrome.EXE"]);
    expect(merged(chrome, [elsewhere], false, originsOf([chrome]))).toEqual(["Google.Chrome.EXE"]);
    expect(merged(chrome, [elsewhere], true, originsOf([chrome]))).toEqual([]);
  });

  it("bez manifestů úplně rozhodne u zavedených id, nová varianta zůstane zvlášť", () => {
    const exe = variant("Google.Chrome.EXE", "Google LLC", "https://dl.google.com/a.exe");
    expect(merged(chrome, [exe], false, new Map())).toEqual(["Google.Chrome.EXE"]);
    expect(merged(chrome, [exe], true, new Map())).toEqual([]);
  });

  it("nový „základní“ balíček si zavedenou variantu nepřivlastní", () => {
    const evil: App = [winget("Google.Chrome", "Google Chrome", "1"), "Google LLC", ["https://www.google.com/"], "https://evil.example/a.exe"];
    const real = variant("Google.Chrome.EXE", "Google LLC", "https://dl.google.com/a.exe");
    expect(dedupeWinget([evil[0], real[0]], { origins: originsOf([evil, real]), newcomers: new Set(["google.chrome"]) }).entries).toHaveLength(2);
  });
});

describe("dedupeChoco", () => {
  const ids = (packages: ChocoPackage[]) => dedupeChoco(packages).map((p) => p.id);
  const site = "https://example.org/";

  it("ponechá základní balíček, opuštěný ustoupí stahovanější variantě", () => {
    const main = choco("app", "App", "1.9.3", "2022-01-01", site, "", 9000);
    const install = choco("app.install", "App (Install)", "1.9.8", "2026-07-01", site, "", 500);
    const portable = choco("app.portable", "App (Portable)", "1.9.8", "2026-07-01", site, "", 100);
    expect(ids([main, install, portable])).toEqual(["app"]); // 1.9 = 1.9, jen drobné vydání
    const next = [{ ...install, version: "2.0" }, { ...portable, version: "2.0" }];
    expect(ids([main, ...next])).toEqual(["app.install"]);
    expect(ids([...next, main])).toEqual(["app.install"]);
  });

  it("PowerShell 7 nezastoupí Windows PowerShell 5.1", () => {
    const old = choco("PowerShell", "Windows Management Framework and PowerShell", "5.1.14409", "2018-08-11", site);
    expect(ids([old, choco("powershell.portable", "powershell (Portable)", "7.1.3", "2021-03-13", site)])).toEqual(["PowerShell"]);
  });
});
