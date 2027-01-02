// What has already passed, so no check runs twice on the same contents (`pnpm check --part` and `--merge`).
//
// A record is a small file in the .git folder every worktree shares (showsteward-checks/records). Its name is a hash of
// every file the check could read, of the packages installed, and of Node's version: another worktree's record is used
// only when all of those are the same, and changing one letter of one of them makes the check run again. The lists of
// what a check reads (INPUTS) are wide on purpose: a wrong skip is worse than a slow run.
//
// Only passes are recorded, and only when nothing changed while the check ran. The whole `pnpm check` and the release
// write records but never read them.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { contents, git, repo, sharedDir, treeName } from "./repo.mjs";
import { madeOf, RUST } from "./rust.mjs";
import { COVERAGE_SPEC, isTest, placeOf, segmentsOfSpec } from "./segments.mjs";

/** The documents, which no check but 00-coverage (the test plan) and docs:check reads. Licences, notices and SOURCES.md are in the app, so they are not among them. */
const DOCUMENT = /^docs\/|(?:^|\/)README\.md$|^(?:CLAUDE|CONTRIBUTING|TESTING)\.md$/;
/** Everything but those. */
const code = (file) => !DOCUMENT.test(file);
/** The plan suite's own specs, safety checks and pictures: no unit or integration test reads them. */
const planOwn = (file) => /^tests\/plan\/(?:specs|safety|audit|website)\//.test(file);
/** What the app and every test's set-up are made of. */
const app = (file) => code(file) && !isTest(file) && !planOwn(file);

/** Which files each check could read. A plan group's name is `plan/<spec>`, an integration test's `int/<file>`, a feature's journeys `journey/<file>`, a Rust program's `rust/<folder>`. */
export const INPUTS = {
  types: code,
  lint: code,
  unit: (file) => code(file) && !planOwn(file) && !file.endsWith(".feature") && !/\.(?:int|e2e)\.test\.[cm]?tsx?$/.test(file),
  /** What the built app is made of: tools/build/stamp.mjs notes it, so a plan run knows which source it tested. */
  built: (file) => app(file) && !file.startsWith("tests/"),
  safety: (file) => app(file) || file.startsWith("tests/plan/safety/"),
  /** A whole `--part`, `--merge` or `pnpm check` on these contents. */
  all: code,
};
/** Which files one check could read. @param {string} check @returns {(file: string) => boolean} */
export function inputsOf(check) {
  if (Object.hasOwn(INPUTS, check)) return INPUTS[check];
  const [kind, ...rest] = check.split("/");
  const name = rest.join("/");
  if (kind === "int" || kind === "journey") return (file) => app(file) || file === name;
  if (kind === "rust" && Object.hasOwn(RUST, name)) return (file) => madeOf(name, file);
  if (kind === "plan" && name === COVERAGE_SPEC) return (file) => app(file) || planOwn(file) || /^docs\/v2\/plan\//.test(file);
  if (kind === "plan") return (file) => app(file) || file === `tests/plan/specs/${name}`;
  throw new Error(`no such check: ${check}`);
}

/** What the files alone don't say: the packages as they are installed, Node, and the computer. */
export function surroundings(root = repo) {
  let installed = "none";
  try {
    installed = createHash("sha256")
      .update(readFileSync(path.join(root, "node_modules", ".pnpm", "lock.yaml")))
      .digest("hex");
  } catch {
    // nothing installed: the checks fail by themselves
  }
  return `${installed} ${process.version} ${process.platform} ${process.arch}`;
}

/**
 * @param {ReadonlyMap<string, string>} files @param {(file: string) => boolean} wanted @param {string} around
 * @param {(file: string) => boolean} [named] files whose names count and contents don't
 */
export function hashOf(files, wanted, around, named = () => false) {
  const hash = createHash("sha256").update(around);
  for (const file of [...files.keys()].sort()) {
    if (wanted(file)) hash.update(`\0${file}\0${files.get(file)}`);
    else if (named(file)) hash.update(`\0${file}`);
  }
  return hash.digest("hex").slice(0, 40);
}

/** The contents of a checkout at one moment, and the hash each check has on them. */
export function snapshot(root = repo) {
  const files = contents(root);
  const around = surroundings(root);
  const known = new Map();
  return {
    files,
    /** @param {string} check */
    hash(check) {
      if (!known.has(check))
        // Some unit tests read which files there are (segments.unit.test.mjs), so a new name counts there.
        known.set(check, hashOf(files, inputsOf(check), `${check}\0${around}`, check === "unit" ? code : undefined));
      return known.get(check);
    },
    /** What a plan group's segments hold, with the group itself: whether it is out of date (plan-status.mjs). */
    segmentHash(spec) {
      const segments = new Set(segmentsOfSpec(spec));
      return hashOf(files, (file) => file === `tests/plan/specs/${spec}` || (!isTest(file) && segments.has(placeOf(file).segment)), spec);
    },
  };
}

const folderOf = (check, root) => path.join(sharedDir(root), "records", ...check.replaceAll("\\", "/").split("/"));

/** The record of a check passing on these contents, or null. @param {string} check @param {string} hash */
export function passed(check, hash, root = repo) {
  try {
    const record = JSON.parse(readFileSync(path.join(folderOf(check, root), `${hash}.json`), "utf8"));
    return record.check === check && record.hash === hash ? record : null;
  } catch {
    return null;
  }
}

/** Writes a small file whole or not at all. */
export function writeWhole(file, value) {
  mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, `${JSON.stringify(value)}\n`);
  try {
    renameSync(part, file);
  } catch (error) {
    // Windows refuses while another program reads the old one, which says the same.
    rmSync(part, { force: true });
    if (!["EPERM", "EACCES", "EBUSY"].includes(error.code)) throw error;
  }
}

/** Notes that a check passed on these contents. */
export function record(check, hash, about = {}, root = repo) {
  writeWhole(path.join(folderOf(check, root), `${hash}.json`), {
    check,
    hash,
    at: new Date().toISOString(),
    tree: treeName(root),
    commit: git(["rev-parse", "HEAD"], { root })?.trim() ?? "",
    ...about,
  });
}

/** Every record of a check, the newest first. */
export function recordsOf(check, root = repo) {
  let found;
  try {
    found = readdirSync(folderOf(check, root), { withFileTypes: true });
  } catch {
    return [];
  }
  return found
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .flatMap((entry) => passed(check, entry.name.slice(0, -5), root) ?? [])
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** When a file was linted as it is now: its own contents only, for the commits of a piece of work already behind it. */
export const lintCheck = (file) => `linted/${file}`;

/** Takes away records older than 60 days, but each plan group's last one. */
export function prune(root = repo, now = Date.now()) {
  const top = path.join(sharedDir(root), "records");
  const old = (file) => now - statSync(file).mtimeMs > 60 * 86_400_000;
  const walk = (folder) => {
    const entries = readdirSync(folder, { withFileTypes: true });
    for (const entry of entries) if (entry.isDirectory()) walk(path.join(folder, entry.name));
    const records = entries.filter((entry) => entry.isFile()).map((entry) => path.join(folder, entry.name));
    const keep = folder.startsWith(path.join(top, "plan")) ? records.reduce((a, b) => (a && statSync(a).mtimeMs > statSync(b).mtimeMs ? a : b), null) : null;
    for (const file of records) if (file !== keep && old(file)) rmSync(file, { force: true });
  };
  try {
    walk(top);
  } catch {
    // no records yet, or another worktree took one first
  }
}
