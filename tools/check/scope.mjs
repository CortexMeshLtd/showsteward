// Which files `pnpm format` and `pnpm lint` read, by the option they are given:
//
//   (none)       every file
//   --changed    the files changed since the last commit; with nothing changed since, those of that commit
//   --part       every file this piece of work changed since it left main (`--base <commit>`: since it left that instead)
//   --merge      every file the merge just made brought in
import { existsSync } from "node:fs";
import path from "node:path";
import { changes, mergeSides, partBase, repo } from "./repo.mjs";

export const MODES = ["--changed", "--part", "--merge"];

/** @param {string[]} args @returns {{ mode: string | null, base: string | null, unknown: string[] }} */
export function readArgs(args) {
  const out = { mode: null, base: null, unknown: [] };
  for (let at = 0; at < args.length; at++) {
    if (MODES.includes(args[at]) && out.mode === null) out.mode = args[at];
    else if (args[at] === "--base" && args[at + 1]) out.base = args[++at];
    else out.unknown.push(args[at]);
  }
  if (out.base !== null && out.mode !== "--part") out.unknown.push("--base (only with --part)");
  return out;
}

/** Files changed since the last commit, or in it. */
export function sinceCommit(root = repo) {
  const now = changes("HEAD", null, root);
  return now?.length === 0 ? changes("HEAD^1", "HEAD", root) : now;
}

/** The changed files of a mode (`null`: every file, as it can't be told), those deleted included. */
export function changedIn(mode, base = null, root = repo) {
  if (mode === "--changed") return sinceCommit(root);
  if (mode === "--part") return changes(partBase(base, root), null, root);
  if (mode === "--merge") {
    const sides = mergeSides(root);
    return sides && changes(sides.ours, sides.theirs, root);
  }
  return null;
}

/** Those still there. */
export const present = (changed, root = repo) => changed.map((change) => change.file).filter((file) => existsSync(path.join(root, file)));

/** Splits a list so each command stays under what Windows takes (about 32,000 letters). */
export function batches(files, most = 28_000) {
  const out = [];
  let size = Infinity;
  for (const file of files) {
    if (size + file.length + 1 > most) {
      out.push([]);
      size = 0;
    }
    out.at(-1).push(file);
    size += file.length + 1;
  }
  return out;
}
