// Odešle manifest z packaging/winget/ do WinGetu – pull request do microsoft/winget-pkgs z účtu
// přihlášeného v GitHub CLI (gh). Schvalují ho lidé z Microsoftu.
//
//   pnpm packages && pnpm packages:winget
//
// Automaticky v GitHub Actions ne: token, který umí založit pull request v cizím repozitáři
// (klasický, public_repo), by uměl zapisovat i do HubGetu.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WINGET_ID } from "./packages.mjs";

const UPSTREAM = "microsoft/winget-pkgs";
const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "packaging", "winget");

const run = (command, args, input) => {
  const result = spawnSync(command, args, { encoding: "utf8", input });
  return { ok: result.status === 0, text: (result.stdout ?? "").trim(), error: `${result.stderr ?? ""}${result.error ?? ""}`.trim() };
};
/** Výstup gh jako JSON; `missing` = nenalezeno (404) není chyba, vrátí null. */
const gh = (args, { body, missing = false } = {}) => {
  const result = run("gh", args, body && JSON.stringify(body));
  if (result.ok) return JSON.parse(result.text);
  if (missing && /HTTP 404/.test(result.error)) return null;
  throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${result.error}`);
};
const get = (path, options) => gh(["api", path], options);
const post = (path, body) => gh(["api", path, "--method", "POST", "--input", "-"], { body });

const files = readdirSync(dir).filter((name) => name.endsWith(".yaml"));
const version = /^PackageVersion: (\d+\.\d+\.\d+)$/m.exec(readFileSync(join(dir, `${WINGET_ID}.yaml`), "utf8"))?.[1];
if (!version) throw new Error("V packaging/winget chybí verze – spusťte pnpm packages");

const valid = run("winget", ["validate", "--manifest", dir]);
if (!valid.ok) throw new Error(`Manifest neprošel kontrolou:\n${valid.text}`);

// Bez zkoušky instalace na čistých Windows se nic neposílá (workflow Správci balíčků u vydání).
// Rozhoduje jen zkouška – odeslání do Chocolatey v témže běhu s WinGetem nesouvisí.
const repo = "repos/matous96/HubGet";
const runs = (query) => get(`${repo}/actions/workflows/packages.yml/runs?${query}`).workflow_runs;
// Ruční běh z main zkouší poslední vydání: platí, jen když je to tahle verze a běžel až po zveřejnění
const latest = get(`${repo}/releases/latest`);
const manual = latest.tag_name === `v${version}` ? runs("branch=main&event=workflow_dispatch").filter((r) => r.created_at > latest.published_at) : [];
const tested = [...runs(`branch=v${version}&event=release`), ...manual].find((r) =>
  get(`${repo}/actions/runs/${r.id}/jobs`).jobs.some((job) => job.name === "Zkouška na čistých Windows" && job.conclusion === "success"),
);
if (!tested) throw new Error(`Zkouška balíčků HubGetu ${version} na GitHubu neproběhla nebo neprošla`);

const packages = `manifests/h/${WINGET_ID.replace(".", "/")}`;
const exists = (path) => get(`repos/${UPSTREAM}/contents/${path}`, { missing: true }) !== null;
if (exists(`${packages}/${version}`)) throw new Error(`HubGet ${version} už ve WinGetu je`);
const open = gh(["search", "prs", WINGET_ID, "--repo", UPSTREAM, "--state", "open", "--json", "url"]);
if (open.length) throw new Error(`Otevřený pull request už existuje: ${open.map((pr) => pr.url).join(", ")}`);

const { login } = get("user");
const fork = `repos/${login}/winget-pkgs`;
if (!get(fork, { missing: true })) throw new Error(`Chybí fork ${login}/winget-pkgs – vytvořte ho na https://github.com/${UPSTREAM}/fork`);
const base = get(`repos/${UPSTREAM}/git/ref/heads/master`).object.sha;
const title = exists(packages) ? `Update: ${WINGET_ID} to ${version}` : `New package: ${WINGET_ID} version ${version}`;
const tree = post(`${fork}/git/trees`, {
  base_tree: base,
  tree: files.map((name) => ({ path: `${packages}/${version}/${name}`, mode: "100644", type: "blob", content: readFileSync(join(dir, name), "utf8") })),
});
const commit = post(`${fork}/git/commits`, { message: title, tree: tree.sha, parents: [base] });
// Každý pokus má vlastní větev – opakování po chybě nenarazí na tu předchozí
const branch = `${WINGET_ID}-${version}-${commit.sha.slice(0, 8)}`;
post(`${fork}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });

const pull = post(`repos/${UPSTREAM}/pulls`, {
  title,
  head: `${login}:${branch}`,
  base: "master",
  body: `## 📖 Description

HubGet ${version} – a free and open-source app store for Windows on top of WinGet, Chocolatey and Scoop. Submitted by the developer.

## ✅ Checklist

- [x] Signed the [Contributor License Agreement](https://cla.opensource.microsoft.com)
- [ ] Linked to an issue (if applicable)

## 📦 Manifest Checklist

- [x] Checked that there aren't other open [pull requests](https://github.com/microsoft/winget-pkgs/pulls) for the same manifest update/change
- [x] This PR only modifies one (1) manifest
- [x] Validated manifest locally with \`winget validate --manifest <path>\`
- [x] Tested on a clean Windows machine: the MSI with \`winget install --manifest <path>\`, the EXE from the manifest URL with its SHA-256 checked and the same \`/S\` switch (SmartScreen stops an unsigned EXE from a local manifest): ${tested.html_url}
- [x] Manifest conforms to the [1.28 schema](https://github.com/microsoft/winget-pkgs/tree/master/doc/manifest/schema/1.28.0)
`,
});
console.log(pull.html_url);
