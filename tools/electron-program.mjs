// The Electron program apps/desktop depends on, for the tests that start it (the Core launcher's
// integration test, the e2e tests, the plan suite).
//
// Found by its files, never by loading the electron package: loading it downloads the program when
// this copy has none (lesson 204), which a fresh worktree has not, because its install script is not
// allowed to run (pnpm-workspace.yaml). A worktree uses the main checkout's copy when that is the
// same version: Windows asks about the firewall once for each program file that opens a network
// address, so every worktree having its own copy brought the question up again and again.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** How to put the program in, for a message: the package's own install script, run on purpose. */
export const ELECTRON_INSTALL = "node apps/desktop/node_modules/electron/install.js";

/** The main checkout, when `root` is a git worktree (an agent's copy); null in the main checkout itself. */
export function mainCheckout(root) {
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).trim();
    const main = path.dirname(common);
    return path.resolve(main) === path.resolve(root) ? null : main;
  } catch {
    return null; // not a git checkout
  }
}

/** The program the electron package under `appDir` points to, with its version; null when it is not there. */
export function electronUnder(appDir) {
  try {
    const pkg = createRequire(path.join(appDir, "package.json")).resolve("electron/package.json");
    const version = JSON.parse(readFileSync(pkg, "utf8")).version;
    const exe = path.join(path.dirname(pkg), "dist", readFileSync(path.join(path.dirname(pkg), "path.txt"), "utf8").trim());
    return existsSync(exe) ? { exe, version } : null;
  } catch {
    return null;
  }
}

/**
 * The Electron program for apps/desktop in the checkout at `root` (this one by default): the main
 * checkout's when this is a worktree and it has the same version, else this copy's own. Null when
 * neither has the program; nothing is downloaded.
 */
export function electronProgram(root = repo) {
  const own = electronUnder(path.join(root, "apps", "desktop"));
  const main = mainCheckout(root);
  const shared = main ? electronUnder(path.join(main, "apps", "desktop")) : null;
  if (shared && (!own || shared.version === own.version)) return shared.exe;
  return own?.exe ?? null;
}
