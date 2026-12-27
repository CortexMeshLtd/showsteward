/**
 * What must never be in a packed app: stand-ins for tests and their make-believe keys, and the folder names of whoever built it.
 * And what must be: every file of ours that another of ours imports, as leaving one out shows only when somebody opens that page.
 *
 *   checkPacked(resources, homes)   the faults found, in words; none: []
 *   buildersFolders(env, homes)     the homes to look for on this computer
 *   checkFuses(program)             the same for the switches in Electron's program (electronFuses in electron-builder.config.mjs)
 *   checkPublisher(program, appUpdateYml)   the same for a signed Windows app that wouldn't check who signed its updates
 */
import { Buffer } from "node:buffer";
import { closeSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import path from "node:path";

/** The publisher every signed update must come from, as in the signing certificate. */
export const PUBLISHER = "Cortex Mesh Limited";

/** What marks the switches in Electron's program (@electron/fuses): then their version, how many, and "0" or "1" for each. */
const FUSES = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
const FUSES_WANTED = [
  ["running as Node, which the Core needs", 0, "1"],
  ["encrypted cookies", 1, "1"],
  ["NODE_OPTIONS", 2, "0"],
  ["--inspect", 3, "0"],
  ["the check that app.asar is unchanged", 4, "1"],
  ["code from app.asar only", 5, "1"],
];

/** Asked for only when a test says so: the window's test control (src/main.ts, testHooks), and Read aloud's tones (the Core's app/main.ts). */
const LEFT_OUT_ON_PURPOSE = new Set(["dist/test-control.js", "node_modules/@showsteward/core/dist/read-aloud/testing.js"]);
const STAND_IN = /(^|\/)(fakes?|fake-[^/]*|testing|test-certs|test-control|harness|[^/]*-harness|[^/]*\.harness|[^/]*-fake)(\.js|\/)/;
const OURS = /^(dist\/|(.*\/)?node_modules\/@showsteward\/[^/]+\/)/;

/** The files of an asar archive: a header in JSON, then their bytes one after another. */
function readAsar(file) {
  const fd = openSync(file, "r");
  try {
    const sizes = Buffer.alloc(16);
    readSync(fd, sizes, 0, 16, 0);
    const header = Buffer.alloc(sizes.readUInt32LE(12));
    readSync(fd, header, 0, header.length, 16);
    const base = 8 + sizes.readUInt32LE(4);
    const files = new Map();
    const walk = (folder, at) => {
      for (const [name, entry] of Object.entries(folder.files)) {
        const whole = at ? `${at}/${name}` : name;
        if (entry.files) walk(entry, whole);
        else if (entry.offset === undefined) files.set(whole, null);
        else {
          const data = Buffer.alloc(entry.size);
          readSync(fd, data, 0, entry.size, base + Number(entry.offset));
          files.set(whole, data);
        }
      }
    };
    walk(JSON.parse(header.toString("utf8")), "");
    return files;
  } finally {
    closeSync(fd);
  }
}

function everyFile(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

export function checkFuses(program) {
  const data = readFileSync(program);
  const at = data.indexOf(FUSES);
  if (at < 0) return [`${path.basename(program)} has no fuses to read`];
  const wire = at + FUSES.length;
  if (data[wire] !== 1) return [`${path.basename(program)} has fuses of a kind this check doesn't know`];
  const is = (n) => (n < data[wire + 1] ? String.fromCharCode(data[wire + 2 + n]) : "none");
  return FUSES_WANTED.filter(([, n, wanted]) => is(n) !== wanted).map(
    ([name, , wanted]) => `the switch for ${name} should be ${wanted === "1" ? "on" : "off"}`,
  );
}

/** Whether a Windows program carries a signature: its header says where one is. Whether it is valid is for Windows to say. */
export function isSigned(program) {
  const data = readFileSync(program);
  const optional = data.readUInt32LE(0x3c) + 24;
  return data.readUInt32LE(optional + (data.readUInt16LE(optional) === 0x20b ? 112 : 96) + 4 * 8 + 4) > 0;
}

/** The updater checks an update's signature only against the publisher named in this file: with none, it installs anything. */
export function checkPublisher(program, appUpdateYml) {
  if (!isSigned(program)) return [];
  const named = new RegExp(`^publisherName:\\s+(?:- )?${PUBLISHER}\\s*$`, "m");
  return named.test(appUpdateYml)
    ? []
    : [`app-update.yml doesn't name ${PUBLISHER} as the publisher, so this signed copy would install an update signed by nobody`];
}

/**
 * GitHub's own computers share one account (/Users/runner, C:\Users\runneradmin), which names nobody, and
 * ready-made parts that ship in the app (the password store, the Mac's FFmpeg) were built there too.
 */
export const buildersFolders = (env, homes) => (env.GITHUB_ACTIONS === "true" ? [] : homes);

export function checkPacked(resources, homes) {
  const faults = [];
  const files = readAsar(path.join(resources, "app.asar"));
  for (const [name, data] of files) {
    if (!OURS.test(name)) continue;
    const own = name.replace(/^.*node_modules\/@showsteward\/[^/]+\//, "");
    if (STAND_IN.test(own)) faults.push(`${name} is only for tests`);
    if (data?.includes("-----BEGIN PRIVATE KEY-----\nM")) faults.push(`${name} has a private key in it`);
    if (!data || !name.endsWith(".js")) continue;
    for (const [, relative] of data.toString("utf8").matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"'\n]+\.js)["']/g)) {
      const wanted = path.posix.join(path.posix.dirname(name), relative);
      if (!files.has(wanted) && !LEFT_OUT_ON_PURPOSE.has(wanted)) faults.push(`${name} needs ${wanted}, which isn't packed`);
    }
  }
  const spellings = homes.flatMap((home) => [home, home.replaceAll("\\", "/"), home.replaceAll("\\", "\\\\")]);
  for (const file of everyFile(resources)) {
    const data = readFileSync(file);
    if (spellings.some((home) => data.includes(home))) faults.push(`${path.relative(resources, file)} has the folder of whoever built it in it`);
  }
  return [...new Set(faults)];
}
