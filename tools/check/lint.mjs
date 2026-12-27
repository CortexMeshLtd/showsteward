// `pnpm lint`: ESLint over the whole repo, then Prettier's check.
// `pnpm lint --changed`: only the files changed since the last commit; with nothing changed since, those of that commit.
// `pnpm lint --part`: the files changed since the last commit, and those of the piece of work's earlier commits that were
// never linted as they are now (every lint notes what it read: records.mjs).
// `pnpm lint --merge`: the files the merge just made brought in.
//
// None of the three can see a file that was left alone and is wrong because of another, so the whole one still has to run
// before a release. `--changed` reads everything when what says how to lint has changed; the other two never do (owner, 2026-12-24).
//
// ESLint runs on 4 threads on a developer's computer (TESTING.md, "Checks"). Each thread builds the full
// type information, so the findings are the same as on one thread, but so is each thread's memory: on
// GitHub's runners (CI is set there), which have far less, it stays on one thread as before.
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { prettier } from "./format.mjs";
import { repo } from "./repo.mjs";
import { lintCheck, passed, record, snapshot } from "./records.mjs";
import { batches, changedIn, present, readArgs, sinceCommit } from "./scope.mjs";

const threads = process.env.CI ? "off" : "4";
/** The rules themselves, and what the type information is made from. */
const RULES = /(^|\/)(eslint\.config\.[cm]?[jt]s|tsconfig[^/]*\.json|package\.json|pnpm-lock\.yaml)$|^tools\/check\/lint\.mjs$/;
const LINTED = /\.([cm]?[jt]s|[jt]sx)$/;

/** Runs ESLint over some files, or all of them (null). The one place that names it. @returns {number} the exit code */
function eslint(files) {
  const args = [
    "--max-old-space-size=8192",
    path.join("node_modules", "eslint", "bin", "eslint.js"),
    `--concurrency=${files && files.length < 40 ? "off" : threads}`,
    "--no-warn-ignored",
    ...(files ?? ["."]),
  ];
  return spawnSync(process.execPath, args, { cwd: repo, stdio: "inherit" }).status ?? 1;
}

/**
 * What to read. `files` null is everything; `covered` is what a pass speaks for, `changed` what Prettier checks.
 * @param {string | null} mode @param {string | null} base @param {ReturnType<typeof snapshot>} now
 */
export function lintScope(mode, base, now) {
  const everything = (why, covered = null) => ({ files: null, covered, changed: null, why });
  if (!mode) return everything("");
  const changed = changedIn(mode, base);
  if (!changed) return everything("it can't be told what has changed");
  const there = present(changed);
  const covered = there.filter((file) => LINTED.test(file));
  const rules = mode === "--changed" ? changed.map((change) => change.file).filter((file) => RULES.test(file)) : [];
  let files = covered;
  let why = "";
  if (mode === "--part") {
    // Changed since the last commit: always. Earlier commits of this piece of work: only what was never linted like this.
    const fresh = new Set((sinceCommit() ?? changed).map((change) => change.file));
    const before = covered.filter((file) => !fresh.has(file) && !passed(lintCheck(file), now.files.get(file)));
    files = covered.filter((file) => fresh.has(file) || before.includes(file));
    if (before.length > 0) why = `${before.length} from earlier commits, never linted as they are now`;
  }
  if (rules.length > 0) return everything(`${rules[0]} changed`, covered);
  if (batches(files).length > 1) return everything("so many changed", covered);
  return { files, covered, changed: there, why };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { mode, base, unknown } = readArgs(process.argv.slice(2));
  if (unknown.length > 0) {
    process.stderr.write(`lint: unknown option ${unknown.join(" ")}\nusage: pnpm lint [--changed | --part [--base <commit>] | --merge]\n`);
    process.exit(2);
  }
  // GitHub's runners keep no records, and need no git to lint.
  const before = process.env.CI ? null : snapshot();
  const scope = before ? lintScope(mode, base, before) : { files: null, covered: null, changed: null, why: "" };
  if (mode) process.stdout.write(`lint: ${scope.files ? `${scope.files.length} changed files` : "every file is read"}${scope.why ? ` (${scope.why})` : ""}\n`);
  const code = (scope.files?.length === 0 ? 0 : eslint(scope.files)) || prettier("--check", scope.changed);
  if (code === 0 && before) {
    const hash = before.hash("lint");
    // Nothing is noted when a file changed while it ran.
    if (snapshot().hash("lint") === hash) {
      record("lint", hash, { covered: scope.files ? scope.covered : "all" });
      for (const file of scope.files ?? scope.covered ?? []) record(lintCheck(file), before.files.get(file));
    }
  }
  process.exit(code);
}
