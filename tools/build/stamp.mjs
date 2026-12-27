// Which source the built app came from, so nothing is tested on an old or half-built one.
//
//   node tools/build/stamp.mjs clear   the first step of `pnpm build`
//   node tools/build/stamp.mjs write   its last step: reached only when every step before it worked
//
// The stamp (apps/desktop/dist/build-stamp.json) is a hash of everything the build reads. The plan
// suite works the hash out again and refuses to run when they differ (tests/plan/support/paths.ts).
// `pnpm dev` builds without a stamp, so a stamp from before its changes no longer matches.
//
// Beside it is a wider hash, of every file but the tests (`built` in tools/check/records.mjs): the relay and the
// Stream Deck plugin are built too, and a plan group's pass is recorded only when all of it was built from what is
// there now. It is worked out before the build and again after, so a file changed meanwhile leaves none.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { snapshot } from "../check/records.mjs";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STAMP = path.join("apps", "desktop", "dist", "build-stamp.json");
const STARTED = path.join("apps", "desktop", "dist", "build-started.json");
/** Files and folders the build reads, from the repo root. */
const SOURCES = [
  "package.json",
  "pnpm-lock.yaml",
  "tsconfig.base.json",
  "apps/desktop/src",
  "apps/desktop/static",
  "apps/desktop/scripts",
  "packages/core/src",
  "packages/player/page",
  "packages/player/scripts",
  "packages/player/src",
  "packages/protocol/src",
  "packages/ui/src",
];
const isTest = (file) => /\.(unit|int|e2e)\.test\.tsx?$/.test(file);

/** A hash of the source as it is now. */
export function sourceHash(root = repo) {
  const hash = createHash("sha256");
  const add = (relative) => {
    const full = path.join(root, relative);
    if (!existsSync(full)) return;
    hash.update(relative.replaceAll("\\", "/")).update("\0");
    // Line endings differ between checkouts of the same commit; the build does not care.
    hash.update(readFileSync(full, "latin1").replaceAll("\r\n", "\n"), "latin1").update("\0");
  };
  for (const source of SOURCES) {
    if (/\.\w+$/.test(source)) add(source);
    else if (existsSync(path.join(root, source)))
      for (const entry of readdirSync(path.join(root, source), { recursive: true, withFileTypes: true })
        .filter((e) => e.isFile() && !isTest(e.name))
        .map((e) => path.relative(root, path.join(e.parentPath, e.name)))
        .sort())
        add(entry);
  }
  return hash.digest("hex").slice(0, 32);
}

/** The hash of everything the build is made of, or null where git can't say. */
function everything() {
  try {
    return snapshot().hash("built");
  } catch {
    return null;
  }
}

/** Whether everything built here came from a source with this `built` hash (tools/check/records.mjs). */
export function builtFrom(hash, root = repo) {
  try {
    return JSON.parse(readFileSync(path.join(root, STAMP), "utf8")).everything === hash && staleBuild(root) === null;
  } catch {
    return false;
  }
}

/** Null when the built app is this source, else what is wrong, in words. */
export function staleBuild(root = repo) {
  let stamp;
  try {
    stamp = JSON.parse(readFileSync(path.join(root, STAMP), "utf8"));
  } catch {
    return "The last build did not finish, or there has been none.";
  }
  return stamp.source === sourceHash(root) ? null : "The source has changed since the last good build.";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const file = path.join(repo, STAMP);
  const started = path.join(repo, STARTED);
  mkdirSync(path.dirname(file), { recursive: true });
  if (process.argv[2] === "clear") {
    rmSync(file, { force: true });
    writeFileSync(started, JSON.stringify({ everything: everything() }) + "\n");
  } else if (process.argv[2] === "write") {
    let before = null;
    try {
      before = JSON.parse(readFileSync(started, "utf8")).everything;
    } catch {
      // `pnpm package` clears the folder after it says it starts
    }
    const now = everything();
    writeFileSync(file, JSON.stringify({ source: sourceHash(), everything: now === before ? now : null }) + "\n");
    rmSync(started, { force: true });
  } else {
    process.stderr.write("usage: node tools/build/stamp.mjs clear|write\n");
    process.exit(2);
  }
}
