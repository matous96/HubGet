import { describe, expect, it } from "vitest";
import type { ChocoPackage } from "../sources/chocolatey.ts";
import type { ScoopPackage } from "../sources/scoop.ts";
import type { WingetIndexEntry } from "../sources/winget.ts";
import { dedupeChoco, pairSources } from "./match.ts";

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

const scoop = (name: string, version: string, homepage: string) => ({ name, version, homepage, bucket: "extras" }) as ScoopPackage;

/** Spáruje jednu aplikaci wingetu; vrátí její kartu a id samostatných karet Chocolatey. */
function pair(w: WingetIndexEntry, site: string, packages: ChocoPackage[], scoops: ScoopPackage[] = []) {
  const records = pairSources([w], packages, scoops, new Map(), new Map([[w.id.toLowerCase(), [site]]]));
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
      new Map([["readdle.spark", ["https://sparkmailapp.com/", "https://readdle.com/"]]]),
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
