/**
 * X-15's component list and S-24's "built" date, written when the app is built (scripts/build-window.mjs
 * runs writeBuildInfo after bundling), never when it starts. Offline: everything is read from the
 * installed packages in node_modules, nothing is downloaded.
 *
 *   dist/build-info.json             { builtAt }: when this copy was built (S-24's version line)
 *   dist/third-party-components.json every package that ships in the app, with its version, licence,
 *                                    homepage and the licence and notice files it ships with
 *
 * "Ships in the app": the production dependencies of apps/desktop and, through the workspace
 * packages it bundles (@showsteward/*, which are not listed themselves), theirs, all the way down;
 * plus Electron, a development dependency that is the app's own program (listed alone: its npm
 * package's own dependencies only download the program and do not ship). Optional dependencies that
 * are not installed on this computer, such as another system's keychain code, are left out.
 */
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/** One package in X-15's list. */
export interface ShippedComponent {
  /** The package's name: unique in the list. */
  id: string;
  name: string;
  version: string;
  /** As the package states it (an SPDX expression such as "MIT" or "(MIT OR Apache-2.0)"). */
  licence: string;
  /** What it does for ShowSteward, in a few words. */
  what: string;
  /** Its own website, http or https only; null when it gives none. */
  homepage: string | null;
  /** Its LICENSE, NOTICE and similar files as they ship, one after another. */
  text: string;
}

export interface ComponentsFile {
  format: "showsteward-components";
  formatVersion: 1;
  components: ShippedComponent[];
}

export interface BuildInfo {
  /** ISO 8601: when `pnpm build` (or packaging) wrote the window script. */
  builtAt: string;
}

export const COMPONENTS_FILE = "third-party-components.json";
export const BUILD_INFO_FILE = "build-info.json";

/** Plain words for the packages ShowSteward uses directly; anything else uses its own description. */
const WHAT: Readonly<Record<string, string>> = {
  electron: "The window and desktop shell",
  react: "The interface",
  "react-dom": "The interface, drawn in the window",
  zod: "Checking every message between the parts of ShowSteward",
  ws: "Talking to OBS, Twitch and the overlay",
  "electron-updater": "Downloading and installing updates",
  "@napi-rs/keyring": "Keeping sign-ins stored locally, in the system's own secure store, where we have no access to them",
  scheduler: "Part of React",
  "music-metadata": "Music: reading titles, artists and pictures from your files",
  "sherpa-onnx-node": "Read aloud: speaking with Pocket TTS on this computer",
  "sherpa-onnx-win-x64": "Read aloud: the speech engine for Windows",
  "sherpa-onnx-darwin-arm64": "Read aloud: the speech engine for Macs with Apple silicon",
  "sherpa-onnx-darwin-x64": "Read aloud: the speech engine for Macs with Intel",
};

/** What a package pulled in by one of these is, in words, when it has no line of its own above. */
const PART_OF: Readonly<Record<string, string>> = {
  "electron-updater": "Part of the updater",
  "@napi-rs/keyring": "Part of the keychain link",
  react: "Part of React",
  "react-dom": "Part of React",
};

/**
 * Packages that ship without a licence file of their own: the texts in packaging/licences that apply,
 * the package's first, then what is built into it.
 */
const TEXTS_FOR: readonly { package: RegExp; files: readonly string[] }[] = [
  { package: /^sherpa-onnx-node$/, files: ["Apache-2.0.txt"] },
  { package: /^sherpa-onnx-(?:win|darwin|linux)-/, files: ["Apache-2.0.txt", "ONNX-Runtime-MIT.txt"] },
  { package: /^lazy-val$/, files: ["lazy-val-MIT.txt"] },
];

const LICENCE_FILE = /^(?:licen[cs]e|copying|notice|copyright|patents)(?:[.\-_][\w.-]*)?$/i;
const MAX_TEXT = 256 * 1024;
const MAX_WHAT = 120;

interface PackageJson {
  name?: unknown;
  version?: unknown;
  description?: unknown;
  license?: unknown;
  licenses?: unknown;
  homepage?: unknown;
  repository?: unknown;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

async function readJson(file: string): Promise<PackageJson | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as PackageJson;
  } catch {
    return null;
  }
}

/** Where `name` is installed as seen from `fromDir`, as Node would find it; null when it is not. */
async function resolvePackage(name: string, fromDir: string): Promise<string | null> {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, "node_modules", ...name.split("/"));
    if (existsSync(path.join(candidate, "package.json"))) return realpath(candidate);
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** The licence as the package states it: `license`, an old `{ type }`, or an old `licenses` list. */
export function licenceOf(pkg: PackageJson): string {
  const one = (value: unknown): string | null =>
    typeof value === "string" ? value : typeof (value as { type?: unknown } | null)?.type === "string" ? (value as { type: string }).type : null;
  const direct = one(pkg.license);
  if (direct) return direct;
  if (Array.isArray(pkg.licenses)) {
    const all = pkg.licenses.map(one).filter((l): l is string => l !== null);
    if (all.length > 0) return all.length === 1 ? all[0]! : `(${all.join(" OR ")})`;
  }
  return "Not stated";
}

/** An http(s) address for the package: its homepage, or its repository on the web. */
export function homepageOf(pkg: PackageJson): string | null {
  const web = (value: unknown): string | null => {
    if (typeof value !== "string") return null;
    const url = value
      .replace(/^git\+/, "")
      .replace(/\.git$/, "")
      .replace(/^git:\/\//, "https://");
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
    } catch {
      return null;
    }
  };
  const repo = typeof pkg.repository === "string" ? pkg.repository : (pkg.repository as { url?: unknown } | null)?.url;
  const github = typeof repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}` : repo;
  return web(pkg.homepage) ?? web(github);
}

/** The text from packaging/licences for a package that has none of its own; "" when there is none. */
async function standInText(name: string, appDir: string): Promise<string> {
  const files = TEXTS_FOR.find((t) => t.package.test(name))?.files ?? [];
  // One after another, so that with several missing the build always names the first.
  const texts: string[] = [];
  for (const file of files) texts.push(await readFile(path.join(appDir, "packaging", "licences", file), "utf8"));
  const lead = (file: string): string => (file.startsWith("ONNX-Runtime") ? "ONNX Runtime, which is built into it:\n\n" : "");
  return texts.map((text, i) => `${lead(files[i]!)}${text.trim()}`).join("\n\n----------------------------------------\n\n");
}

async function licenceText(dir: string): Promise<string> {
  const names = (await readdir(dir).catch(() => [] as string[])).filter((n) => LICENCE_FILE.test(n)).sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  const parts: string[] = [];
  for (const name of names) {
    const file = path.join(dir, name);
    if (!(await stat(file).catch(() => null))?.isFile()) continue;
    const text = (await readFile(file, "utf8").catch(() => "")).trim();
    if (text) parts.push(names.length > 1 ? `${name}\n\n${text}` : text);
  }
  const all = parts.join("\n\n----------------------------------------\n\n");
  return all.length > MAX_TEXT ? `${all.slice(0, MAX_TEXT)}\n\n[Shortened here; the whole text ships with the package.]` : all;
}

const order = (name: string): number => (/^licen/i.test(name) ? 0 : /^copying/i.test(name) ? 1 : 2);

const isWorkspace = (name: string): boolean => name.startsWith("@showsteward/");

/**
 * Every package that ships, read from node_modules beside `appDir` (apps/desktop), sorted by name.
 * `alsoShips` names development dependencies that ship anyway (Electron).
 */
export async function collectComponents(appDir: string, alsoShips: readonly string[] = ["electron"]): Promise<ShippedComponent[]> {
  const own = await readJson(path.join(appDir, "package.json"));
  if (!own) throw new Error(`no package.json in ${appDir}`);
  // `root`: the first package outside the workspace that brought this one in.
  const queue: { name: string; from: string; optional: boolean; alone?: true; root?: string }[] = [
    ...Object.keys(own.dependencies ?? {}).map((name) => ({ name, from: appDir, optional: false })),
    ...alsoShips.map((name) => ({ name, from: appDir, optional: false, alone: true as const })),
  ];
  const seen = new Set<string>();
  const found = new Map<string, ShippedComponent>();
  while (queue.length > 0) {
    const next = queue.shift()!;
    const dir = await resolvePackage(next.name, next.from);
    if (dir === null) {
      if (next.optional) continue;
      throw new Error(`${next.name} is not installed (needed from ${next.from})`);
    }
    if (seen.has(dir)) continue;
    seen.add(dir);
    const pkg = await readJson(path.join(dir, "package.json"));
    if (!pkg) continue;
    const name = typeof pkg.name === "string" ? pkg.name : next.name;
    const root = isWorkspace(name) ? undefined : (next.root ?? name);
    if (!next.alone)
      queue.push(
        ...Object.keys(pkg.dependencies ?? {}).map((dep) => ({ name: dep, from: dir, optional: false, root })),
        ...Object.keys(pkg.optionalDependencies ?? {}).map((dep) => ({ name: dep, from: dir, optional: true, root })),
      );
    if (isWorkspace(name)) continue;
    const version = typeof pkg.version === "string" ? pkg.version : "";
    // Two versions of one package both ship: list each.
    const id = found.has(name) && found.get(name)!.version !== version ? `${name}@${version}` : name;
    if (found.has(id)) continue;
    const description = typeof pkg.description === "string" ? pkg.description.trim().replace(/\s+/g, " ") : "";
    found.set(id, {
      id,
      name,
      version,
      licence: licenceOf(pkg),
      what:
        WHAT[name] ??
        (root !== undefined && root !== name ? PART_OF[root] : undefined) ??
        (description.length > MAX_WHAT ? `${description.slice(0, MAX_WHAT - 1)}…` : description),
      homepage: homepageOf(pkg),
      text: (await licenceText(dir)) || (await standInText(name, appDir)),
    });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

/** Writes dist/build-info.json and dist/third-party-components.json for the app in `appDir`. */
export async function writeBuildInfo(appDir: string, now: Date = new Date()): Promise<{ components: number }> {
  const out = path.join(appDir, "dist");
  await mkdir(out, { recursive: true });
  const components = await collectComponents(appDir);
  const file: ComponentsFile = { format: "showsteward-components", formatVersion: 1, components };
  await writeFile(path.join(out, COMPONENTS_FILE), `${JSON.stringify(file)}\n`, "utf8");
  const info: BuildInfo = { builtAt: now.toISOString() };
  await writeFile(path.join(out, BUILD_INFO_FILE), `${JSON.stringify(info)}\n`, "utf8");
  return { components: components.length };
}
