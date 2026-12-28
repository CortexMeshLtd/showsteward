// The Rust programs' own tests (`cargo test`): the mixer's engine and the tray helper. The one place that names cargo
// for the checks.
//
//   node tools/check/rust.mjs                every program this computer can build
//   node tools/check/rust.mjs mixer-engine   one of them
//
// `--locked` builds with the libraries in Cargo.lock and no others: those the app's own build fetches, and nothing more.
// A test marked `#[ignore]` listens to this PC and is run by hand.
import { spawnSync } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { repo } from "./repo.mjs";

/** Each program, by its folder in apps/. `on`: the systems it is built for. `also`: files outside its folder that are built into it. */
export const RUST = {
  "mixer-engine": { title: "mixer's engine", on: ["win32"], also: null },
  "tray-helper": { title: "tray helper", on: ["win32", "darwin"], also: /^assets\/brand\/png\// },
};

/** Whether a program is made of a file. wire-examples.json, which the Core's tests read too, is in the engine's folder. */
export const madeOf = (name, file) => (file.startsWith(`apps/${name}/`) && !file.endsWith(".md")) || (RUST[name].also?.test(file) ?? false);
/** The programs some files belong to. @param {readonly string[]} files */
export const rustOf = (files) => Object.keys(RUST).filter((name) => files.some((file) => madeOf(name, file)));
export const buildsHere = (name) => RUST[name].on.includes(process.platform);

/** "cargo 1.92.0 (…)", or null when Rust isn't installed. */
export function cargoVersion() {
  const { status, stdout } = spawnSync("cargo", ["--version"], { encoding: "utf8", windowsHide: true });
  return status === 0 ? stdout.trim() : null;
}

/** How many tests passed, by cargo's own last line. @param {string} output */
export const rustPassed = (output) => [...output.matchAll(/^test result: ok\. (\d+) passed/gm)].reduce((sum, [, passed]) => sum + Number(passed), 0);

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(RUST);
  const unknown = names.filter((name) => !Object.hasOwn(RUST, name));
  if (unknown.length > 0) {
    process.stderr.write(`rust: no program ${unknown.join(" ")}\nusage: node tools/check/rust.mjs [${Object.keys(RUST).join("] [")}]\n`);
    process.exit(2);
  }
  for (const name of names)
    if (!buildsHere(name)) process.stdout.write(`rust: the ${RUST[name].title} isn't built for this system, so its tests are left out\n`);
  const here = names.filter(buildsHere);
  if (here.length > 0 && !cargoVersion()) {
    process.stderr.write(
      `rust: cargo not found, so the tests of the ${here.map((name) => RUST[name].title).join(" and the ")} can't run. Install Rust: https://rustup.rs\n`,
    );
    process.exit(1);
  }
  let code = 0;
  for (const name of here) {
    const args = ["test", "--locked", "--manifest-path", path.join("apps", name, "Cargo.toml")];
    // A failure doesn't stop the other's, so both can be put right together.
    if (spawnSync("cargo", args, { cwd: repo, stdio: "inherit" }).status !== 0) code = 1;
  }
  process.exit(code);
}
