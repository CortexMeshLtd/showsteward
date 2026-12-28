// What git knows about this checkout, for the checks: which files changed, and what every file holds now.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
/** The branch every piece of work leaves and comes back to. */
export const TRUNK = "main";

/** What a git command says, or null when it fails. @param {string[]} args @param {{ root?: string, input?: string }} [options] */
export function git(args, { root = repo, input } = {}) {
  const { status, stdout } = spawnSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", input, maxBuffer: 1 << 30, windowsHide: true });
  return status === 0 ? stdout : null;
}
/** The same, and a stop when it fails. */
export function mustGit(args, options) {
  const out = git(args, options);
  if (out === null) throw new Error(`git ${args.join(" ")} failed`);
  return out;
}
const list = (out) => out.split("\0").filter((entry) => entry !== "");

/** The .git folder every worktree shares. */
export const sharedGitDir = (root = repo) => mustGit(["rev-parse", "--path-format=absolute", "--git-common-dir"], { root }).trim();
/** Where the checks keep what every worktree shares: records of what passed, and the queue. */
export const sharedDir = (root = repo) => path.join(sharedGitDir(root), "showsteward-checks");

/** Every file git has or would add, with a hash of what it holds now. @returns {Map<string, string>} */
export function contents(root = repo) {
  const found = new Map();
  for (const entry of list(mustGit(["ls-files", "--stage", "-z"], { root }))) {
    const [about, file] = entry.split("\t");
    found.set(file, about.split(" ")[1]);
  }
  const touched = list(mustGit(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { root }))
    // The second letter is what the folder has that the index hasn't; "?" is a new file.
    .filter((entry) => entry[1] !== " ")
    .map((entry) => entry.slice(3));
  const there = touched.filter((file) => existsSync(path.join(root, file)));
  for (const file of touched) found.delete(file);
  if (there.length > 0) {
    const ids = mustGit(["hash-object", "--stdin-paths"], { root, input: `${there.join("\n")}\n` })
      .trim()
      .split("\n");
    if (ids.length !== there.length) throw new Error("git hashed a different number of files than it was given");
    there.forEach((file, at) => found.set(file, ids[at]));
  }
  return found;
}

/** Files that differ between two commits, or a commit and the folder (`to` left out), with how many lines changed. */
export function changes(from, to = null, root = repo) {
  const out = git(["diff", "--numstat", "--no-renames", "-z", from, ...(to ? [to] : [])], { root });
  if (out === null) return null;
  const found = list(out).map((entry) => {
    const [added, removed, file] = entry.split("\t");
    return { file, lines: (Number(added) || 0) + (Number(removed) || 0) };
  });
  if (to) return found;
  for (const file of list(mustGit(["ls-files", "--others", "--exclude-standard", "-z"], { root })))
    found.push({ file, lines: readFileSync(path.join(root, file), "latin1").split("\n").length });
  return found;
}

/**
 * Whether all that changed in a code file since a commit is comments and layout: the code itself, as TypeScript reads it,
 * is the same. The changed lines alone can't say: a line with the start of a comment above some code, and one with its end
 * below, switch the code off.
 */
export function onlyComments(from, file, root = repo) {
  if (!/\.[cm]?[jt]sx?$/.test(file) || !existsSync(path.join(root, file))) return false;
  const was = git(["show", `${from}:${file}`], { root });
  const now = readFileSync(path.join(root, file), "utf8");
  if (was === null || was === now) return false;
  // Loaded here, as it takes a moment and only `pnpm check --part` asks.
  const ts = createRequire(import.meta.url)("typescript");
  const printer = ts.createPrinter({ removeComments: true });
  const code = (text) => printer.printFile(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true));
  return code(was) === code(now);
}

/** Where this piece of work left the trunk: everything after it is the piece of work. */
export function partBase(asked = null, root = repo) {
  if (asked) {
    const base = git(["merge-base", "HEAD", asked], { root })?.trim();
    if (!base) throw new Error(`there is no ${asked} to compare with`);
    return base;
  }
  const bases = [TRUNK, `origin/${TRUNK}`].flatMap((ref) => git(["merge-base", "HEAD", ref], { root })?.trim() ?? []);
  if (bases.length === 0) throw new Error(`there is no ${TRUNK} branch to compare with: say what to compare with, --base <commit>`);
  // The later of the two: a pushed branch can be behind the one here, or in front of it.
  return bases.reduce((a, b) => (git(["merge-base", "--is-ancestor", a, b], { root }) === null ? a : b));
}

/**
 * The two sides of the merge this checkout has just had, as commits; `theirs` null is the folder as it is now.
 * tools/dev/merge-worktree.mjs leaves a note of what it brought in, as it makes no merge commit.
 * @returns {{ base: string, ours: string, theirs: string | null, from: string } | null}
 */
export function mergeSides(root = repo) {
  const at = (ref) => git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { root })?.trim() || null;
  const head = at("HEAD");
  const sides = (ours, theirs, from) => ({ base: mustGit(["merge-base", ours, theirs], { root }).trim(), ours, theirs, from });
  const waiting = at("MERGE_HEAD");
  if (waiting) return { ...sides(head, waiting, "the merge not committed yet"), theirs: null };
  const parent = at("HEAD^1");
  let note = null;
  try {
    note = JSON.parse(readFileSync(mergeNote(root), "utf8"));
  } catch {
    // merge-worktree.mjs has not been used here
  }
  if (note && note.head === head) return { base: note.base, ours: head, theirs: null, from: `what merge-worktree brought from ${note.from}` };
  if (note && note.head === parent) return { base: note.base, ours: parent, theirs: null, from: `what merge-worktree brought from ${note.from}` };
  const second = at("HEAD^2");
  if (second) return { ...sides(parent, second, "the last merge"), theirs: null };
  return parent ? { base: parent, ours: parent, theirs: null, from: "the last commit" } : null;
}
/** Where merge-worktree.mjs leaves its note, one for each worktree. */
export const mergeNote = (root = repo) => path.resolve(root, mustGit(["rev-parse", "--git-path", "showsteward-merge.json"], { root }).trim());

/** The worktree's name, for messages: its folder. */
export const treeName = (root = repo) => path.basename(root);
