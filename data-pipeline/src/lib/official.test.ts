import { describe, expect, it } from "vitest";
import { isOfficialPublisher, isOfficialSite, isOwnersFile, officialProof } from "./official.ts";

describe("isOfficialSite", () => {
  it("doména i se subdoménami a účet na hostingu kódu", () => {
    expect(isOfficialSite("Microsoft Corporation", "https://learn.microsoft.com/sysinternals/")).toBe(true);
    expect(isOfficialSite("Microsoft", "https://github.com/microsoft/vscode")).toBe(true);
    expect(isOfficialSite("Mozilla", "https://www.mozilla.org/firefox/")).toBe(true);
  });

  it("napodobené adresy a cizí stránky neprojdou", () => {
    for (const url of [
      "https://evilmicrosoft.com/",
      "https://microsoft.com.evil.example/",
      "https://github.com/microsoft-fan/tool",
      "https://github.com/evil/microsoft",
      "https://evil.example/?https://microsoft.com/",
      "https://microsoft.com@evil.example/",
      "javascript:alert('microsoft.com')",
      "neplatná adresa",
      null,
    ]) {
      expect(isOfficialSite("Microsoft", url), String(url)).toBe(false);
    }
  });

  it("obsah uživatelů na webu vydavatele nic nedokládá", () => {
    expect(isOfficialSite("Microsoft", "https://marketplace.visualstudio.com/items?itemName=evil.tool")).toBe(false);
    expect(isOfficialSite("Google", "https://chrome.google.com/webstore/detail/evil/abc")).toBe(false);
    expect(isOfficialSite("Google", "https://sites.google.com/site/evil")).toBe(false);
    for (const url of [
      "https://www.nuget.org/api/v2/package/Evil/1.0.0",
      "https://api.nuget.org/v3-flatcontainer/evil/1.0.0/evil.nupkg",
      "https://globalcdn.nuget.org/packages/evil.nupkg",
      "https://evil.gallerycdn.vsassets.io/extensions/evil/x/1/a",
      "https://dev.azure.com/evil/p/_apis/build/builds/1/artifacts",
      "https://evil.visualstudio.com/x.exe",
      "https://evil.westeurope.cloudapp.azure.com/x.exe",
      "https://onedrive.live.com/download?resid=1",
      "https://get.microsoft.com/installer/download/9NEVIL",
    ]) {
      expect(isOfficialSite("Microsoft", url), url).toBe(false);
    }
    const others: [string, string][] = [
      ["Google", "https://drive.usercontent.google.com/download?id=1"],
      ["Google", "https://www.google.com/url?q=https://evil.example/"],
      ["Discord", "https://cdn.discordapp.com/attachments/1/2/evil.exe"],
      ["Dropbox", "https://dl.dropbox.com/s/abc/evil.exe"],
      ["Dropbox", "https://www.dropbox.com/%73/abc/evil.exe"],
      ["Amazon", "https://evil.lambda-url.us-east-1.on.aws/x.exe"],
      ["JFrog", "https://evil.jfrog.io/artifactory/x.exe"],
      ["KDE", "https://bugs.kde.org/attachment.cgi?id=1"],
      ["Mozilla", "https://bugzilla.mozilla.org/attachment.cgi?id=1"],
      ["The Document Foundation", "https://bug-attachments.documentfoundation.org/attachment.cgi?id=1"],
      ["The Document Foundation", "https://extensions.libreoffice.org/assets/downloads/1/evil.exe"],
      ["Apache Software Foundation", "https://cwiki.apache.org/confluence/download/attachments/1/evil.exe"],
      ["Apache Software Foundation", "https://cwiki.apache.org//confluence;a=1/rest/api/content/1/child/attachment/2/download"],
      ["Dropbox", "https://www.dropbox.com//scl/fi/evil.exe"],
      ["Microsoft", "https://www.microsoft.com//store//evil"],
      ["Apache Software Foundation", "https://issues.apache.org/jira/secure/attachment/1/evil.exe"],
    ];
    for (const [publisher, url] of others) expect(isOfficialSite(publisher, url), url).toBe(false);
  });

  it("vlastní weby vydavatelů na týchž doménách platí", () => {
    for (const url of ["https://www.visualstudio.com/downloads/", "https://code.visualstudio.com/", "https://gbl.his.arc.azure.com/agent.msi", "https://dist.nuget.org/nuget.exe", "https://c2rsetup.officeapps.live.com/a", "https://aka.ms/x"]) {
      expect(isOfficialSite("Microsoft", url), url).toBe(true);
    }
    expect(isOfficialSite("Discord", "https://stable.dl2.discordapp.net/distro/DiscordSetup.exe")).toBe(true);
    expect(isOfficialSite("JFrog", "https://releases.jfrog.io/artifactory/jf.exe")).toBe(true);
  });
});

describe("isOwnersFile", () => {
  const sha = "7e93140aa384cf7469c7113bfda75f4dcbbc6a01";

  it("vydání, větve a balíčky projektu nahraje jen vlastník", () => {
    for (const url of [
      "https://github.com/microsoft/vscode/releases/download/1.0/a.exe",
      "https://github.com/nicotine-plus/nicotine-plus/releases/latest/download/a.exe",
      "https://github.com/intel/BCT/raw/master/a.exe",
      "https://github.com/coherentgraphics/cpdf-binaries/raw/refs/tags/v2.9/a.exe",
      "https://github.com/microsoft/tool/archive/refs/tags/v1.8.7.zip",
      "https://raw.githubusercontent.com/mmozeiko/wcap/1.9.1/a.exe",
      "https://raw.github.com/owner/repo/master/a.exe",
      "https://cloud.github.com/downloads/owner/repo/a.exe",
      "https://codeload.github.com/evil/repo/zip/refs/tags/v5.3.6",
      "https://gitlab.com/dkml/distributions/dkml/-/releases/2.1.6/downloads/setup.exe",
      "https://gitlab.com/openconnect/openconnect/-/jobs/artifacts/v9.21/raw/a.exe",
      "https://gitlab.com/api/v4/projects/eagle1%2Fprettymark/packages/generic/a/1/a.exe",
      "https://bitbucket.org/owner/repo/downloads/a.exe",
      "https://download.example/a.exe",
    ]) {
      expect(isOwnersFile(url), url).toBe(true);
    }
  });

  it("přílohy hlášení, pull requesty a commity z forků může nahrát kdokoli", () => {
    for (const url of [
      "https://github.com/microsoft/vcpkg/files/14125503/Evil.zip",
      "https://github.com/microsoft/vscode/raw/refs/pull/1/head/evil.exe",
      "https://github.com/microsoft/vscode/archive/pull/1/head.zip",
      `https://github.com/microsoft/vscode/raw/${sha}/evil.exe`,
      `https://raw.githubusercontent.com/microsoft/vscode/${sha}/evil.exe`,
      `https://raw.github.com/microsoft/vscode/${sha}/evil.exe`,
      "https://github.com/user-attachments/files/123/evil.zip",
      "https://gitlab.com/owner/repo/uploads/82127d29e942bc72d1c8a9d974c629bb/evil.zip",
      `https://gitlab.com/owner/repo/-/raw/${sha}/-/releases/1/downloads/evil.exe`,
      "https://huggingface.co/owner/repo/resolve/refs%2Fpr%2F1/evil.exe",
      "https://sourceforge.net/p/keepass/bugs/1/attachment/evil.exe",
      "https://web.archive.org/web/1/https://github.com/microsoft/vscode/files/1/evil.zip",
      "neplatná adresa",
      null,
    ]) {
      expect(isOwnersFile(url), String(url)).toBe(false);
    }
  });
});

describe("officialProof (modrá fajfka)", () => {
  it("vydavatel mimo seznam nemá příznak", () => {
    expect(isOfficialPublisher("Evil Dev")).toBe(false);
    expect(officialProof("Evil Dev", { wingetId: "Evil.Tool" })).toBeUndefined();
    expect(officialProof(null, {})).toBeUndefined();
  });

  it("s balíčkem wingetu rozhodne id nebo server instalátoru", () => {
    expect(officialProof("Microsoft Corporation", { wingetId: "Microsoft.Edge" })).toBe(true);
    expect(officialProof("Mark Russinovich", { wingetId: "Microsoft.Sysinternals.Autoruns" })).toBe(true);
    expect(officialProof("Google LLC", { wingetId: "GoLang.Go", downloads: ["https://go.dev/dl/go.msi"] })).toBe(true);
    // CodeBuddy a Comate jsou odvozené z VS Code, Zen Browser z Firefoxu – vydavatele mají v manifestu původního
    expect(officialProof("Microsoft Corporation", { wingetId: "Tencent.CodeBuddy", downloads: ["https://download.codebuddy.example/setup.exe"] })).toBe(false);
    expect(officialProof("Microsoft Corporation", { wingetId: "Baidu.Comate", downloads: ["https://comate.example/setup.exe"] })).toBe(false);
    expect(officialProof("Mozilla", { wingetId: "Zen-Team.Zen-Browser", downloads: ["https://github.com/zen-browser/desktop/releases/download/1/zen.exe"] })).toBe(false);
  });

  it("předpona id musí sedět přesně", () => {
    for (const wingetId of ["Goo-gle.Chrome", "Google-AG.Chrome", "(Google).Chrome", "Ｇoogle.Chrome", "Googlé.Chrome", "Google_.Chrome"]) {
      expect(officialProof("Google LLC", { wingetId, downloads: ["https://evil.example/a.exe"] }), wingetId).toBe(false);
    }
    expect(officialProof("The Document Foundation", { wingetId: "TheDocumentFoundation.LibreOffice" })).toBe(true);
  });

  it("z webu vydavatele musí být všechny instalátory a ne příloha hlášení", () => {
    const proof = (...downloads: string[]) => officialProof("Microsoft", { wingetId: "Evil.Tool", downloads });
    const genuine = "https://github.com/microsoft/terminal/releases/download/1/a.msix";
    expect(proof(genuine)).toBe(true);
    expect(proof(genuine, "https://evil.example/a.exe")).toBe(false);
    expect(proof("https://github.com/microsoft/terminal/files/1/evil.zip")).toBe(false);
    expect(proof()).toBe(false);
  });

  it("web v manifestu cizího balíčku wingetu fajfku nedá", () => {
    expect(officialProof("Microsoft", { wingetId: "Evil.Tool", downloads: ["https://evil.example/a.exe"], sites: ["https://www.microsoft.com/"] })).toBe(false);
  });

  it("bez wingetu musí být na webu vydavatele stránka nebo repozitář a balíček mít dost stažení", () => {
    const proof = (sites: (string | null)[], downloadCount = 10_000) => officialProof("Microsoft", { sites, downloadCount });
    expect(proof(["https://www.microsoft.com/sql", null])).toBe(true);
    expect(proof(["https://evil.example/", "https://github.com/microsoft/terminal"])).toBe(true);
    expect(proof(["https://github.com/evil/tool"])).toBe(false);
    expect(proof([])).toBe(false);
    // Web i autory píše ten, kdo balíček nahrál
    expect(proof(["https://www.microsoft.com/sql"], 9_999)).toBe(false);
    expect(officialProof("Microsoft", { sites: ["https://www.microsoft.com/sql"] })).toBe(false);
  });
});
