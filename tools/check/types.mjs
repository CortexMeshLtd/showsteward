// `pnpm typecheck`: the type check of every project, tests included, and the JavaScript they run from (`tsc -b`).
// The one place that names the compiler: `pnpm build`, `pnpm dev` and `pnpm package` start it from here too, so another
// can be put in its place.
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { repo } from "./repo.mjs";

export const TYPE_CHECK = [path.join("node_modules", "@typescript", "native", "bin", "tsc"), "-b"];

/** @param {string[]} [args] @returns {number} the exit code */
export const typeCheck = (args = []) => spawnSync(process.execPath, [...TYPE_CHECK, ...args], { cwd: repo, stdio: "inherit" }).status ?? 1;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(typeCheck(process.argv.slice(2)));
