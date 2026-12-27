// Fetches Read aloud's speech model (Pocket TTS, decision record 40) and stages it for packaging. The model is about
// 190 MB and is never in git. Run by package.mjs and by the Package workflow; also by hand:
//
//   node apps/desktop/scripts/fetch-pocket-tts.mjs            put it in place, downloading only what is missing
//   node apps/desktop/scripts/fetch-pocket-tts.mjs --check    only check what is there
//
// Each file in pocket-tts-manifest.json is downloaded from one commit of the sherpa-onnx project's own copy, which can't
// change, into apps/desktop/tts-staging/pocket (git-ignored). A file is kept only if its SHA-256 is the pinned one, and
// one already there is downloaded again unless it is. Nothing else is asked for: never the sample clips that lie beside
// the model, whose licence isn't stated.
//
// SHOWSTEWARD_TTS_POCKET_DIR names a folder of your own to take it from instead. Nothing is ever written there: its
// files have to be the pinned ones already.
//
// Exit codes: 0 in place and checked; 1 refused or failed.
import { existsSync, readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { URL, fileURLToPath } from "node:url";
import { download, FetchError, sha256Of } from "./fetch-ffmpeg.mjs";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinned = JSON.parse(readFileSync(new URL("./pocket-tts-manifest.json", import.meta.url), "utf8"));
const say = (text) => process.stdout.write(`[pocket-tts] ${text}\n`);
/** A download that breaks off is tried again; one that is not the pinned file never is. */
const TRIES = 3;

/** The model's files, its licence and its readme: all that ships of it. */
export const POCKET_TTS_FILES = Object.keys(pinned.files);
const ownDir = () => process.env.SHOWSTEWARD_TTS_POCKET_DIR || null;
/** The folder the model is taken from when packaging. */
export const pocketTtsDir = () => ownDir() ?? path.join(appDir, "tts-staging", "pocket");

async function fetchFile(url, to, sha256) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await download(url, to, sha256);
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      if (attempt === TRIES || why.startsWith("REFUSED")) throw err;
      say(`${why}; trying again`);
    }
  }
}

/** Puts the model in place and checks every file. Returns its folder. Throws FetchError when it can't be exactly the pinned one. */
export async function ensurePocketTts({ dir = pocketTtsDir(), checkOnly = ownDir() !== null, manifest = pinned } = {}) {
  const wrong = [];
  for (const [file, { sha256 }] of Object.entries(manifest.files)) {
    const at = path.join(dir, file);
    if (!existsSync(at)) wrong.push([file, "is missing"]);
    else if ((await sha256Of(at)) !== sha256) wrong.push([file, "is not the pinned file"]);
  }
  if (wrong.length > 0 && checkOnly) throw new FetchError(`${dir}: ${wrong.map(([file, why]) => `${file} ${why}`).join(", ")}`);
  if (wrong.length > 0) await mkdir(dir, { recursive: true });
  for (const [file] of wrong) {
    const { bytes, sha256 } = manifest.files[file];
    say(`downloading ${file} (${(bytes / 1e6).toFixed(1)} MB)`);
    await fetchFile(`${manifest.page}/resolve/${manifest.commit}/${file}`, path.join(dir, file), sha256);
  }
  say(`${manifest.model} (${manifest.licence}) in place and checked in ${dir}`);
  return dir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await ensurePocketTts(process.argv.includes("--check") ? { checkOnly: true } : {});
  } catch (err) {
    say(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
