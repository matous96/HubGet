/**
 * Oficiální vydavatelé (modrá fajfka, párování balíčků). Jméno vydavatele nic nedokazuje:
 * v Chocolatey ho píše ten, kdo balíček nahrál, a programy odvozené z VS Code nebo Firefoxu
 * mají ve wingetu vydavatele „Microsoft“ a „Mozilla“. Proto u každého i weby, které mu patří.
 */
import { publisherKey } from "../../../src/lib/verified.ts";
import { publisherFromId } from "./text.ts";

/**
 * Oficiální vydavatelé a jejich weby: domény (i se subdoménami) a účty na hostingu kódu.
 * U známých projektů i ty, které dřív vlastnil někdo jiný a balíčky ho dosud uvádějí
 * (Kubernetes „od Googlu“, Rust „od Mozilly“). Jména jsou po normalizaci (publisherKey:
 * „Microsoft Corporation“ = „microsoft“, „JetBrains s.r.o.“ = „jetbrains“).
 */
const OFFICIAL_PUBLISHERS: [names: string[], sites: string[]][] = [
  // Velké technologické firmy
  [["microsoft", "sysinternals", "mark russinovich", "powertoys"], [
    "microsoft.com", "microsoft", "visualstudio.com", "vsassets.io", "dot.net", "asp.net", "iis.net", "nuget.org", "typescriptlang.org", "silverlight.net",
    "azure.com", "windowsazure.com", "windows.com", "windowsupdate.com", "windowsphone.com", "office.com", "office.net", "onenote.com", "sfx.ms", "live.com", "live.net", "bing.com",
    "skype.com", "xbox.com", "xboxlive.com", "minecraft.net", "fslogix.com", "microsoftedgeinsider.com", "sysinternals.com", "aka.ms", "aspire.dev",
    "github.com/microsoft", "github.com/azure", "github.com/azuread", "github.com/windowsazure", "github.com/powershell", "github.com/dotnet", "github.com/nuget",
    "github.com/microsoftdocs", "github.com/microsoftedge", "github.com/microsoftarchive", "github.com/officedev", "github.com/mcaps-microsoft", "github.com/xbox", "github.com/z3prover",
  ]],
  [["google", "golang", "the go authors"], [
    "google.com", "google", "google.co.jp", "withgoogle.com", "googlesource.com", "gvt1.com", "android.com", "golang.org", "go.dev", "flutter.dev", "dart.dev", "flatbuffers.dev", "skaffold.dev",
    "github.com/google", "github.com/googlecloudplatform", "github.com/googlecontainertools", "github.com/googleworkspace", "github.com/google-gemini", "github.com/googlei18n",
    "kubernetes.io", "github.com/kubernetes", "github.com/firebase", "github.com/flutter", "github.com/golang", "github.com/protocolbuffers",
  ]],
  [["kubernetes", "cncf"], ["kubernetes.io", "k8s.io", "cncf.io", "github.com/kubernetes", "github.com/kubernetes-sigs"]],
  [["apple"], ["apple.com", "cdn-apple.com", "pkl-lang.org", "github.com/apple"]],
  [["amazon", "amazon web services"], [
    "amazon.com", "aws.com", "aws", "awsstatic.com", "amazonworkspaces.com", "amazonappstream.com", "amazondcv.com", "nice-dcv.com", "d1uj6qtbmh3dt5.cloudfront.net", "kiro.dev", "github.com/aws", "github.com/awslabs", "github.com/amzn",
  ]],
  [["meta", "meta platforms", "facebook", "whatsapp"], ["meta.com", "fb.com", "oculus.com", "whatsapp.com", "buck.build", "pyrefly.org", "github.com/facebook", "github.com/facebookincubator", "github.com/meta"]],
  [["oracle"], [
    "oracle.com", "java.com", "jdk.java.net", "openjdk.java.net", "mysql.com", "virtualbox.org", "graalvm.org", "netbeans.org", "github.com/oracle", "github.com/mysql", "github.com/openjdk", "github.com/graalvm",
  ]],
  [["ibm"], ["ibm.com", "ibmaspera.com", "github.com/ibm"]],
  [["red hat", "redhat"], [
    "redhat.com", "openshift.com", "openshift.org", "ansible.com", "jboss.org", "wildfly.org", "podman.io", "podman-desktop.io", "virt-manager.org", "fedorapeople.org/groups/virt",
    "github.com/redhat-developer", "github.com/openshift", "github.com/ansible", "github.com/wildfly", "github.com/containers", "github.com/podman-container-tools", "github.com/podman-desktop",
    "github.com/virtio-win", "github.com/fabric8-analytics", "gitlab.com/virt-viewer",
  ]],
  [["canonical"], ["canonical.com", "ubuntu.com", "juju.is", "multipass.run", "github.com/canonical"]],
  [["cisco systems"], ["cisco.com", "webex.com", "talosintelligence.com", "immunet.com", "github.com/cisco", "github.com/cisco-talos"]],
  [["citrix systems"], ["citrix.com"]],
  [["vmware", "vmware by broadcom", "broadcom"], ["vmware.com", "broadcom.com", "spring.io", "rabbitmq.com", "github.com/vmware", "github.com/vmware-tanzu", "github.com/spring-projects", "github.com/rabbitmq"]],
  [["dell"], ["dell.com", "github.com/dell"]],
  [["hp"], ["hp.com", "poly.com"]],
  [["lenovo"], ["lenovo.com"]],
  [["intel"], [
    "intel.com", "openvino.ai", "openvinotoolkit.org", "embree.org", "thunderbolttechnology.net",
    "github.com/intel", "github.com/openvinotoolkit", "github.com/embree", "github.com/renderkit", "github.com/ospray", "github.com/ispc", "github.com/gametechdev", "github.com/acpica",
  ]],
  [["nvidia"], ["nvidia.com", "github.com/nvidia"]],
  [["amd", "advanced micro devices"], ["amd.com", "lemonade-server.ai", "github.com/amd", "github.com/gpuopen-tools", "github.com/lemonade-sdk"]],
  [["qualcomm"], ["qualcomm.com", "github.com/qualcomm"]],
  [["samsung electronics"], ["samsung.com", "github.com/samsung"]],
  [["logitech"], ["logitech.com", "logitechg.com", "logi.com", "myharmony.com", "mysqueezebox.com", "github.com/logitech"]],
  [["corsair memory"], ["corsair.com", "elgato.com"]],
  [["razer"], ["razer.com", "razerzone.com"]],
  [["asus", "asustek computer"], ["asus.com"]],
  // Vývojářské nástroje a služby
  [["github"], [
    "desktop.github.com", "windows.github.com", "cli.github.com", "hub.github.com", "git-lfs.github.com", "docs.github.com", "atom.io", "desktop.githubusercontent.com", "github.com/apps/desktop", "github.com/features",
    "github.com/github", "github.com/cli", "github.com/desktop", "github.com/atom", "github.com/primer", "github.com/dependabot", "github.com/git-lfs", "github.com/git-ecosystem",
  ]],
  [["gitlab"], ["about.gitlab.com", "docs.gitlab.com", "gitlab.com/gitlab-org"]],
  [["atlassian"], ["atlassian.com", "sourcetreeapp.com", "trello.com", "github.com/atlassian"]],
  [["jetbrains"], ["jetbrains.com", "kotlinlang.org", "ktor.io", "github.com/jetbrains"]],
  [["docker"], ["docker.com", "tilt.dev", "github.com/docker", "github.com/tilt-dev"]],
  [["hashicorp"], [
    "hashicorp.com", "terraform.io", "vagrantup.com", "packer.io", "consul.io", "nomadproject.io", "vaultproject.io", "boundaryproject.io", "waypointproject.io", "serf.io", "github.com/hashicorp",
  ]],
  [["elastic"], ["elastic.co", "github.com/elastic"]],
  [["mongodb"], ["mongodb.com", "mongodb.org", "github.com/mongodb", "github.com/mongodb-js"]],
  [["grafana labs"], ["grafana.com", "k6.io", "github.com/grafana", "github.com/k6io"]],
  [["postman"], ["postman.com", "getpostman.com", "pstmn.io"]],
  [["figma"], ["figma.com"]],
  [["notion labs"], ["notion.com", "notion.so", "notion-static.com", "ntn.dev"]],
  [["slack technologies"], ["slack.com", "slack-edge.com"]],
  [["zoom video communications"], ["zoom.us", "zoom.com"]],
  [["dropbox"], ["dropbox.com", "dropboxstatic.com", "github.com/dropbox"]],
  [["unity technologies"], ["unity.com", "unity3d.com"]],
  [["epic games"], ["epicgames.com", "unrealengine.com", "lore.org", "github.com/epicgames"]],
  [["autodesk"], ["autodesk.com", "autodesk.ca", "autodesk.net", "meshmixer.com"]],
  [["adobe", "adobe systems"], ["adobe.com", "substance3d.com", "github.com/adobe", "github.com/adobe-fonts", "github.com/adobe-research"]],
  [["anaconda"], ["anaconda.com", "continuum.io", "github.com/anaconda", "github.com/continuumio"]],
  [["jfrog"], ["jfrog.com", "releases.jfrog.io", "conan.io", "github.com/jfrog", "github.com/conan-io"]],
  [["sublime hq"], ["sublimetext.com", "sublimemerge.com", "sublimehq.com"]],
  [["panic"], ["panic.com"]],
  [["the git development community", "git for windows"], ["gitforwindows.org", "git-scm.com", "git-for-windows.github.io", "github.com/git-for-windows", "github.com/git"]],
  // Nadace a open-source projekty
  [["mozilla", "mozilla foundation", "mozilla corporation"], [
    "mozilla.org", "mozilla.com", "mozilla.net", "firefox.com", "thunderbird.net", "rust-lang.org", "github.com/mozilla", "github.com/mozilla-firefox", "github.com/mozilla-mobile", "github.com/rust-lang",
  ]],
  [["blender foundation"], ["blender.org"]],
  [["the document foundation"], ["libreoffice.org", "documentfoundation.org"]],
  [["python software foundation"], ["python.org", "github.com/python", "github.com/psf"]],
  [["apache software foundation", "the apache software foundation"], ["apache.org", "openoffice.org", "github.com/apache"]],
  [["openjs foundation", "node js foundation"], ["openjsf.org", "nodejs.org", "electronjs.org", "github.com/nodejs", "github.com/electron"]],
  [["linux foundation"], ["linuxfoundation.org"]],
  [["eclipse foundation"], ["eclipse.org", "mosquitto.org", "github.com/eclipse"]],
  [["free software foundation", "gnu project"], ["gnu.org", "fsf.org", "nano-editor.org"]],
  [["kde", "krita foundation"], [
    "kde.org", "krita.org", "kdenlive.org", "kdevelop.org", "kate-editor.org", "labplot.org", "glaxnimate.org", "falkon.org", "kaidan.im", "rolisteam.org", "github.com/kde",
  ]],
  [["gnome foundation"], ["gnome.org"]],
  [["videolan"], ["videolan.org", "github.com/videolan"]],
  [["obs project"], ["obsproject.com", "github.com/obsproject"]],
  [["audacity team", "muse group"], ["audacityteam.org", "mu.se", "muse-cdn.com", "musescore.org", "github.com/audacity", "github.com/musescore"]],
  [["the gimp team", "gimp"], ["gimp.org"]],
  [["inkscape", "inkscape project"], ["inkscape.org"]],
  [["wireshark foundation", "the wireshark developer community"], ["wireshark.org"]],
  [["postgresql global development group"], ["postgresql.org", "enterprisedb.com", "github.com/postgres", "github.com/postgresql-interfaces"]],
  [["the tor project", "tor project"], ["torproject.org"]],
  [["signal messenger"], ["signal.org", "github.com/signalapp"]],
  [["rust foundation", "the rust project developers"], ["rust-lang.org", "rustup.rs", "github.com/rust-lang", "github.com/rust-analyzer", "rust-lang.github.io"]],
  [["adoptium", "eclipse adoptium"], ["adoptium.net", "github.com/adoptium"]],
  [["the qt"], ["qt.io", "github.com/qt", "github.com/qt-creator"]],
  [["openssl"], ["openssl.org", "openssl-library.org", "github.com/openssl"]],
  // Komunikace, zábava a hry
  [["valve", "steam"], ["steampowered.com", "valvesoftware.com", "steamchina.com", "steamchina.eccdnx.com", "github.com/valvesoftware"]],
  [["discord"], ["discord.com", "discordapp.com", "discordapp.net", "github.com/discord"]],
  [["spotify"], ["spotify.com", "scdn.co", "github.com/spotify"]],
  [["telegram fz", "telegram messenger"], ["telegram.org", "github.com/telegramdesktop"]],
  [["electronic arts", "ea app"], ["ea.com", "origin.com"]],
  [["ubisoft"], ["ubisoft.com", "ubisoftconnect.com", "ubi.com", "github.com/ubisoft"]],
  [["blizzard entertainment"], ["blizzard.com", "battle.net"]],
  [["riot games"], ["riotgames.com", "riotcdn.net", "leagueoflegends.com", "playvalorant.com", "playruneterra.com"]],
  [["gog", "gog sp z o o"], ["gog.com"]],
  [["plex"], ["plex.tv", "github.com/plexinc"]],
  [["netflix"], ["netflix.com", "github.com/netflix"]],
  // Prohlížeče a bezpečnost
  [["brave software"], ["brave.com", "bravesoftware.com", "github.com/brave"]],
  [["opera software", "opera norway"], ["opera.com", "github.com/operasoftware"]],
  [["vivaldi technologies"], ["vivaldi.com"]],
  [["proton"], ["proton.me", "protonvpn.com", "protonmail.com", "protondownload.com", "github.com/protonmail", "github.com/protonvpn", "github.com/protonlumo"]],
  [["bitwarden"], ["bitwarden.com", "github.com/bitwarden"]],
  [["1password", "agilebits"], ["1password.com", "agilebits.com", "github.com/1password"]],
  [["keepassxc team"], ["keepassxc.org", "github.com/keepassxreboot"]],
  [["malwarebytes"], ["malwarebytes.com", "mbamupdates.com"]],
  [["eset"], ["eset.com"]],
  [["avast software"], ["avast.com"]],
  [["kaspersky"], ["kaspersky.com"]],
  [["bitdefender"], ["bitdefender.com"]],
  [["yubico"], ["yubico.com", "github.com/yubico"]],
  [["teamviewer"], ["teamviewer.com"]],
  [["anydesk software"], ["anydesk.com"]],
  [["realvnc"], ["realvnc.com"]],
  // Známé nástroje pro Windows
  [["igor pavlov"], ["7-zip.org", "7-max.com", "sourceforge.net/projects/sevenzip", "github.com/ip7z"]],
  [["notepad++ team", "don ho"], ["notepad-plus-plus.org", "github.com/notepad-plus-plus"]],
  [["voidtools"], ["voidtools.com", "github.com/voidtools"]],
  [["dominik reichl"], ["keepass.info", "sourceforge.net/projects/keepass", "sourceforge.net/projects/rehash", "rehash.sourceforge.net"]],
  [["simon tatham"], ["chiark.greenend.org.uk/~sgtatham", "the.earth.li/~sgtatham"]],
  [["irfan skiljan"], ["irfanview.com", "irfanview.net", "irfanview.info"]],
  [["nirsoft", "nir sofer"], ["nirsoft.net"]],
  [["piriform", "ccleaner"], ["ccleaner.com", "piriform.com"]],
  [["rarlab", "alexander roshal", "win rar"], ["rarlab.com", "win-rar.com"]],
  [["cpuid"], ["cpuid.com"]],
  [["techpowerup"], ["techpowerup.com"]],
  [["crystal dew world"], ["crystalmark.info", "sourceforge.net/projects/crystaldiskinfo", "sourceforge.net/projects/crystaldiskmark", "sourceforge.net/projects/crystalmarkretro"]],
  [["pete batard", "akeo consulting"], ["rufus.ie", "akeo.ie", "github.com/pbatard"]],
  [["sharex team"], ["getsharex.com", "github.com/sharex"]],
  [["greenshot"], ["getgreenshot.org", "github.com/greenshot"]],
  [["paint net", "dotpdn"], ["getpaint.net", "dotpdn.com", "github.com/paintdotnet"]],
  [["the sumatrapdf project", "krzysztof kowalczyk"], ["sumatrapdfreader.org", "github.com/sumatrapdfreader", "github.com/kjk"]],
  [["foxit software"], ["foxit.com", "foxitsoftware.com"]],
  [["tracker software products", "pdf xchange"], ["pdf-xchange.com", "tracker-software.com"]],
  [["tablacus"], ["tablacus.github.io", "github.com/tablacus"]],
  [["files community"], ["files.community", "github.com/files-community"]],
];

const OFFICIAL_SITES = new Map(OFFICIAL_PUBLISHERS.flatMap(([names, sites]) => names.map((name) => [name, sites] as const)));

/**
 * Části oficiálních webů, kam nahrává obsah kdokoli (rozšíření, obchody, soubory a servery zákazníků).
 * U domén, kde má subdoménu každý zákazník (azure.com, visualstudio.com), platí jen vyjmenované weby samotné firmy.
 */
const USER_CONTENT = [
  /^(?!(code|update\.code|landinghub|download)\.)([a-z0-9-]+\.)+visualstudio\.com\/./,
  /^(?!([a-z]+\.his\.arc|cli\.dfd\.security|feedback|portal)\.)([a-z0-9-]+\.)+azure\.com\/./,
  /^([a-z0-9-]+\.)+(vsassets\.io|on\.aws)\/./,
  /^((api|globalcdn)\.nuget\.org|nuget\.org\/(packages|api)|([a-z0-9-]+\.)*(onedrive|skydrive|storage)\.live\.com)\/./,
  /^((gallery\.technet|code\.msdn|apps|get)\.microsoft\.com|microsoft\.com(\/[a-z-]+)?\/(store|p))\/./,
  /^(chrome\.google\.com\/webstore|chromewebstore\.google\.com|code\.google\.com\/(archive\/)?p|play\.google\.com\/store)\/./,
  /^(sites|groups|drive|drive\.usercontent|docs|script|storage\.cloud|colab\.research)\.google\.com\/./,
  /^google\.com\/(url|amp)\b/, // přesměrování na cizí web
  /\/attachment\.cgi\b/, // přílohy hlášení v Bugzille (bugs.kde.org, bugzilla.mozilla.org)
  /^(extensions\.(libreoffice|openoffice)\.org|cwiki\.apache\.org\/confluence|issues\.apache\.org\/(jira|bugzilla))\/./,
  /^((apps|itunes)\.apple\.com|plugins\.jetbrains\.com|addons\.mozilla\.org|marketplace\.eclipse\.org|store\.steampowered\.com\/app)\/./,
  /^(dl\.dropbox\.com|dropbox\.com\/(s|scl|sh|u)|(cdn|media)\.discordapp\.(com|net)|files\.slack\.com|file\.notion\.so|trello\.com\/1)\/./,
];

/** Hostingy kódu, kde pod adresou účtu nebo projektu leží i soubory cizích lidí (přílohy hlášení, pull requesty, forky), a archiv webu. */
const SHARED_HOSTS =
  /^(github\.com|(raw|media|gist)\.githubusercontent\.com|(api|codeload|gist|raw|cloud)\.github\.com|gitlab\.com|codeberg\.org|gitea\.com|gitee\.com|atomgit\.com|bitbucket\.org|huggingface\.co|sourceforge\.net\/p|(invent\.kde|gitlab\.gnome|gitlab\.eclipse|code\.videolan|projects\.blender|web\.archive)\.org)\//;
/** Větev nebo vydání – zapíše je jen vlastník. Otisk commitu ne: GitHub pod ním vydá i soubor z cizího forku. */
const REF = String.raw`(refs/(heads|tags)/[^/]+|main|master|v?\d+(\.\d+)+)`;
/** Co na nich nahraje jen vlastník repozitáře: soubory vydání, větví a balíčků projektu. */
const OWNERS_FILES = [
  /^(github\.com|codeberg\.org|gitea\.com|gitee\.com|atomgit\.com)\/[^/]+\/[^/]+\/releases\/(latest\/)?download\//,
  new RegExp(String.raw`^github\.com/[^/]+/[^/]+/(raw|archive)/${REF}[./]`),
  new RegExp(String.raw`^((raw|media)\.githubusercontent|raw\.github)\.com/(media/)?[^/]+/[^/]+/${REF}/`),
  /^cloud\.github\.com\/downloads\/[^/]+\/[^/]+\//,
  new RegExp(String.raw`^codeload\.github\.com/[^/]+/[^/]+/[^/]+/${REF}$`),
  /^bitbucket\.org\/[^/]+\/[^/]+\/downloads\//,
  new RegExp(String.raw`^gitlab\.com(/(?!-/)[^/]+){2,}/-/(releases/[^/]+/downloads|jobs/artifacts/${REF})/`),
  /^gitlab\.com\/api\/v4\/projects\/[^/]+\/packages\//,
];

/** „server/cesta“ malými písmeny, bez „www.“ a tečky na konci serveru; null u vadné adresy a jiného protokolu. */
function pageOf(url: string | null | undefined): string | null {
  try {
    const u = new URL((url ?? "").trim());
    return /^https?:$/.test(u.protocol) ? `${u.hostname.replace(/\.+$/, "").replace(/^www\./, "")}${u.pathname}`.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Je na adrese obsah, který tam mohl nahrát kdokoli? I když je cesta zapsaná jinak („dropbox.com/%73/…“, „dropbox.com//s/…“). */
export function isUserContent(url: string | null | undefined): boolean {
  const page = pageOf(url);
  if (!page) return false;
  const plain = page
    .replace(/%([2-7][0-9a-f])/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16)).toLowerCase())
    .replace(/;[^/]*/g, "")
    .replace(/\/{2,}/g, "/");
  return USER_CONTENT.some((pattern) => pattern.test(plain));
}

/**
 * Nahraje soubor na téhle adrese jen vlastník webu nebo repozitáře? Pod „github.com/microsoft/…“ jsou i přílohy
 * hlášení (/files/) a soubory z cizích pull requestů (/raw/refs/pull/) – ty nedokládají nic.
 */
export function isOwnersFile(url: string | null | undefined): boolean {
  const page = pageOf(url);
  if (!page || isUserContent(url)) return false;
  return !SHARED_HOSTS.test(page) || OWNERS_FILES.some((pattern) => pattern.test(page));
}

/** Je vydavatel na seznamu oficiálních? Jen podle jména – fajfku samo nedává (officialProof). */
export function isOfficialPublisher(publisher: string | null | undefined): boolean {
  return !!publisher && OFFICIAL_SITES.has(publisherKey(publisher));
}

/** Vede adresa na web nebo účet, který oficiálnímu vydavateli prokazatelně patří? */
export function isOfficialSite(publisher: string | null | undefined, url: string | null | undefined): boolean {
  const sites = OFFICIAL_SITES.get(publisherKey(publisher ?? ""));
  const page = pageOf(url);
  if (!sites || !page || isUserContent(url)) return false;
  // „github.com/microsoft“ i s repozitářem, ne „github.com/microsoft-fan“; „microsoft.com“ i se subdoménou, ne „evilmicrosoft.com“
  return sites.some((site) => {
    if (site.includes("/")) return `${page}/`.startsWith(`${site}/`);
    return `.${page.split("/")[0]}`.endsWith(`.${site}`);
  });
}

/** Doklady, že aplikace je opravdu od vydavatele, kterého uvádí. */
export interface OfficialEvidence {
  wingetId?: string;
  /** Adresy instalátorů wingetu. */
  downloads?: string[];
  /** Web a repozitář aplikace. */
  sites?: (string | null | undefined)[];
  /** Počet stažení balíčku Chocolatey. */
  downloadCount?: number;
}

/** Předpony id wingetu bez mezer („The Document Foundation“ → „TheDocumentFoundation“). */
const PREFIXES = new Map([...OFFICIAL_SITES].map(([name, sites]) => [name.replace(/ /g, ""), sites]));

/** Web i autory balíčku Chocolatey píše ten, kdo ho nahrál. Fajfku proto dostane jen zavedený, který by napodobeninu prozradil. */
const MIN_CHOCO_DOWNLOADS = 10_000;

/**
 * Pole `verified` katalogu. S balíčkem wingetu rozhodne jeho id („Microsoft.Edge“, písmeno po písmenu – „Goo-gle“
 * ani „Micrósoft“ to není) nebo server všech instalátorů – web v manifestu si může napsat kdokoli. Bez wingetu musí
 * na webu vydavatele být domovská stránka nebo repozitář a balíček mít dost stažení. `false` = jméno je oficiální,
 * ale nedoložené: starší verze HubGetu by bez příznaku daly fajfku podle jména.
 */
export function officialProof(publisher: string | null | undefined, { wingetId, downloads = [], sites = [], downloadCount = 0 }: OfficialEvidence): boolean | undefined {
  if (!publisher || !isOfficialPublisher(publisher)) return undefined;
  if (!wingetId) return downloadCount >= MIN_CHOCO_DOWNLOADS && sites.some((url) => isOfficialSite(publisher, url));
  const prefix = publisherFromId(wingetId);
  if (/^[A-Za-z0-9]+$/.test(prefix) && PREFIXES.get(prefix.toLowerCase()) === OFFICIAL_SITES.get(publisherKey(publisher))) return true;
  return downloads.length > 0 && downloads.every((url) => isOfficialSite(publisher, url) && isOwnersFile(url));
}
