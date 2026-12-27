// The licences of the Rust libraries built into one of ShowSteward's small programs, the tray helper or
// the mixer's engine, as one text file that ships with it (resources/TRAY-HELPER-LICENCES.txt and
// MIXER-LICENCES.txt). Most of them ask for their notice to travel with the program.
//
//   node apps/tray-helper/scripts/licences.mjs <tray-helper|mixer-engine> <out file> <rust target> [<rust target> ...]
//
// Offline: cargo reads the crates the build has already fetched (package.mjs runs this after the
// build). It stops when a library's licence is not one of the kinds below, so a new library under
// the GPL, or under anything nobody has read yet, cannot ship unnoticed.
import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const apps = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** By their folder in apps/: what each is called in the file, and what it is. */
const PROGRAMS = {
  "tray-helper": { name: "tray helper", about: "The tray helper is the small program that draws ShowSteward's icon by the clock." },
  "mixer-engine": { name: "mixer", about: "The mixer is the small program that mixes your microphone, games, alerts and music." },
};

/** Licences that let a library be built into a program that is not under the same licence. */
const ALLOWED = new Set(["0BSD", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "BSL-1.0", "CC0-1.0", "ISC", "MIT", "Unicode-3.0", "Unlicense", "Zlib"]);
const LICENCE_FILE = /^(?:licen[cs]e|copying|notice|copyright|unlicense)/i;

/**
 * Whether an SPDX expression can be met with the licences allowed here: one side of an OR is
 * enough, an AND needs both. "MIT/Apache-2.0" is the old way of writing OR. An exception ("WITH")
 * only ever adds permission.
 */
export function licenceAllowed(expression) {
  if (typeof expression !== "string") return false;
  const tokens = expression.replaceAll("/", " OR ").match(/\(|\)|[^\s()]+/g) ?? [];
  let at = 0;
  const one = () => {
    if (tokens[at] === "(") {
      at++;
      const inside = either();
      if (tokens[at++] !== ")") throw new Error(`cannot read the licence "${expression}"`);
      return inside;
    }
    const ok = ALLOWED.has(tokens[at++]);
    if (tokens[at] === "WITH") at += 2;
    return ok;
  };
  const both = () => {
    let ok = one();
    while (tokens[at] === "AND") {
      at++;
      ok = one() && ok;
    }
    return ok;
  };
  const either = () => {
    let ok = both();
    while (tokens[at] === "OR") {
      at++;
      ok = both() || ok;
    }
    return ok;
  };
  const ok = either();
  return ok && at === tokens.length;
}

/** The libraries in `metadata` (cargo's JSON) that end up in the program: no build or test helpers. */
function builtIn(metadata) {
  const packages = new Map(metadata.packages.map((p) => [p.id, p]));
  const nodes = new Map(metadata.resolve.nodes.map((n) => [n.id, n]));
  const seen = new Set();
  const queue = [metadata.resolve.root];
  while (queue.length > 0) {
    const id = queue.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    for (const dep of nodes.get(id).deps) if (dep.dep_kinds.some((k) => k.kind === null)) queue.push(dep.pkg);
  }
  seen.delete(metadata.resolve.root);
  return [...seen].map((id) => packages.get(id));
}

function metadataFor(program, target) {
  const args = [
    "metadata",
    "--offline",
    "--locked",
    "--format-version",
    "1",
    "--filter-platform",
    target,
    "--manifest-path",
    path.join(apps, program, "Cargo.toml"),
  ];
  const result = spawnSync("cargo", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`cargo could not list the ${PROGRAMS[program].name}'s libraries for ${target}:\n${result.stderr.trim()}`);
  return JSON.parse(result.stdout);
}

/** The whole file's text. Throws when a library cannot ship, naming every one that cannot. */
export function licencesText(program, targets) {
  const { name: called, about } = PROGRAMS[program];
  const libraries = new Map();
  for (const target of targets) for (const p of builtIn(metadataFor(program, target))) libraries.set(`${p.name} ${p.version}`, p);
  const names = [...libraries.keys()].sort();

  const refused = [];
  /** Each licence text once, with the libraries that carry it. */
  const texts = new Map();
  const lines = [];
  for (const name of names) {
    const p = libraries.get(name);
    if (!licenceAllowed(p.license)) {
      refused.push(`${name}: ${p.license ?? "no licence stated"}`);
      continue;
    }
    const dir = path.dirname(p.manifest_path);
    const files = readdirSync(dir, { withFileTypes: true }).filter((f) => f.isFile() && LICENCE_FILE.test(f.name));
    const by = p.authors.length > 0 ? `, by ${p.authors.map((a) => a.replace(/\s*<[^>]*>/, "")).join(", ")}` : "";
    lines.push(
      `${name} (${p.license})${by}${p.repository ? `\n    ${p.repository}` : ""}${files.length === 0 ? "\n    It comes with no licence file of its own." : ""}`,
    );
    for (const file of files) {
      const text = readFileSync(path.join(dir, file.name), "utf8").replaceAll("\r\n", "\n").trim();
      if (!text) continue;
      const key = text.replace(/\s+/g, " ");
      if (!texts.has(key)) texts.set(key, { text, by: [] });
      texts.get(key).by.push(name);
    }
  }
  if (refused.length > 0) throw new Error(`These libraries in the ${called} cannot ship until someone has read their licence:\n  ${refused.join("\n  ")}`);
  if (names.length === 0) throw new Error(`cargo listed no libraries for the ${called}, which cannot be right`);

  const rule = "=".repeat(78);
  return [
    `The libraries built into ShowSteward's ${called}`,
    "",
    about,
    "It is written in Rust and contains the libraries below. Each stays under its own licence. The licence",
    "texts follow the list, each one once, with the libraries it came with.",
    "",
    ...lines,
    ...[...texts.values()].flatMap(({ text, by }) => ["", rule, `Came with: ${[...new Set(by)].join(", ")}`, rule, "", text]),
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [program, out, ...targets] = process.argv.slice(2);
  if (!Object.hasOwn(PROGRAMS, program ?? "") || !out || targets.length === 0) {
    process.stderr.write("usage: licences.mjs <tray-helper|mixer-engine> <out file> <rust target> [<rust target> ...]\n");
    process.exit(2);
  }
  try {
    const text = licencesText(program, targets);
    mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    writeFileSync(out, text);
    process.stdout.write(`[${program}] licences written to ${out}\n`);
  } catch (err) {
    process.stderr.write(`[${program}] ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
