/* global process, console */
// The Loupedeck plugin as a release ships it: apps/loupedeck-plugin/release holds one .lplug4 and
// source.json, the hash of the source it was built from. The plugin can only be built where
// Logitech's software is installed, so the built file is kept in the repository, and the release
// workflow refuses one that is out of date (docs/v2/release.md).
//
//   node apps/loupedeck-plugin/scripts/release.mjs check   exit 1, in words, when it is missing or old
//
// `pnpm build:loupedeck` writes it (keepForRelease), after the plugin's tests and Logitech's checks.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const pluginRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releaseDir = path.join(pluginRoot, "release");
const stampFile = path.join(releaseDir, "source.json");

/** A hash of what goes into the plugin: its source, package files and licence, not its tests. */
function sourceHash() {
  const hash = createHash("sha256");
  const add = (file) => {
    hash.update(path.relative(pluginRoot, file).replaceAll("\\", "/")).update("\0");
    // Line endings differ between checkouts of the same commit.
    hash.update(fs.readFileSync(file, "latin1").replaceAll("\r\n", "\n"), "latin1").update("\0");
  };
  fs.readdirSync(path.join(pluginRoot, "src"), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => path.join(e.parentPath, e.name))
    .filter((file) => !/[\\/](bin|obj)[\\/]/.test(path.relative(pluginRoot, file)))
    .sort()
    .forEach(add);
  for (const name of ["Directory.Build.props", "LICENSE"]) add(path.join(pluginRoot, name));
  return hash.digest("hex").slice(0, 32);
}

/** Puts a freshly built, checked .lplug4 where a release takes it from, in place of the last one. */
export function keepForRelease(lplug4) {
  fs.rmSync(releaseDir, { recursive: true, force: true });
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.copyFileSync(lplug4, path.join(releaseDir, path.basename(lplug4)));
  fs.writeFileSync(stampFile, `{ "source": "${sourceHash()}" }\n`);
}

/** Null when the kept file is the present source's, else what is wrong. */
export function releaseProblem() {
  const files = fs.existsSync(releaseDir) ? fs.readdirSync(releaseDir).filter((f) => f.endsWith(".lplug4")) : [];
  if (files.length !== 1) return "There is no Loupedeck plugin to release";
  let stamp;
  try {
    stamp = JSON.parse(fs.readFileSync(stampFile, "utf8"));
  } catch {
    return "It is not known which source the Loupedeck plugin was built from";
  }
  return stamp.source === sourceHash() ? null : "The Loupedeck plugin's source has changed since it was built";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  if (process.argv[2] !== "check") {
    console.error("usage: node apps/loupedeck-plugin/scripts/release.mjs check");
    process.exit(2);
  }
  const problem = releaseProblem();
  if (problem) {
    console.error(
      `${process.env.GITHUB_ACTIONS ? "::error::" : ""}${problem}. Run pnpm build:loupedeck on a computer with the Loupedeck software, and commit apps/loupedeck-plugin/release.`,
    );
    process.exit(1);
  }
  console.log("The Loupedeck plugin for release is built from the present source.");
}
