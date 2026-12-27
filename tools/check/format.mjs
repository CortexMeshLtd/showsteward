// `pnpm format`: Prettier over every file, or over the changed ones only (`--changed`, `--part`, `--merge`: scope.mjs).
//
// The whole one keeps a cache, but the cache holds full folder paths: the first run in every new worktree reads every
// file (33 to 45 seconds). The changed files alone take a second or two. When what says how to format has changed,
// every file is formatted.
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { repo } from "./repo.mjs";
import { batches, changedIn, present, readArgs } from "./scope.mjs";

const CACHE = ["--cache", "--cache-strategy", "content", "--cache-location", path.join("node_modules", ".cache", "prettier", "checks-cache")];
const RULES = /(^|\/)(\.prettierrc\.json|\.prettierignore|\.editorconfig|pnpm-lock\.yaml)$/;

/**
 * Runs Prettier over some files, or all of them (null). The one place that names it.
 * @param {"--write" | "--check"} how @param {string[] | null} files @returns {number} the exit code
 */
export function prettier(how, files) {
  const run = (args) =>
    spawnSync(process.execPath, [path.join("node_modules", "prettier", "bin", "prettier.cjs"), how, "--log-level", "warn", ...args], {
      cwd: repo,
      stdio: "inherit",
    }).status ?? 1;
  if (files === null || files.some((file) => RULES.test(file))) return run([...CACHE, "."]);
  // A kind Prettier doesn't know, or one .prettierignore names, is passed over.
  return Math.max(0, ...batches(files).map((batch) => run(["--ignore-unknown", ...batch])));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { mode, base, unknown } = readArgs(process.argv.slice(2));
  if (unknown.length > 0) {
    process.stderr.write(`format: unknown option ${unknown.join(" ")}\nusage: pnpm format [--changed | --part [--base <commit>] | --merge]\n`);
    process.exit(2);
  }
  const changed = mode && changedIn(mode, base);
  const files = changed && present(changed);
  process.stdout.write(files ? `format: ${files.length} changed files\n` : "format: every file\n");
  process.exit(prettier("--write", files));
}
