// Run by package.mjs with a packed app's own program, started as Node (as the Core is): loads each
// native module from inside that app, the way the Core does. Exits 1 and says why when one does not
// load, or when anything came from outside the app (node looks in the folders above it as well).
// With Read aloud's model packed, it also makes one short reading.
//
//   ELECTRON_RUN_AS_NODE=1 <ShowSteward> load-natives.mjs <the app's resources folder>
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const resources = path.resolve(process.argv[2]);
const inApp = createRequire(path.join(resources, "app.asar", "node_modules", "@showsteward", "core", "dist", "index.js"));
/** Each module, and something the Core uses of it. */
const NATIVE = { "@napi-rs/keyring": "AsyncEntry", "sherpa-onnx-node": "OfflineTts" };

let failed = false;
const fail = (text) => {
  failed = true;
  process.stderr.write(`${text}\n`);
};

for (const [name, used] of Object.entries(NATIVE)) {
  try {
    if (typeof inApp(name)[used] !== "function") fail(`${name} loaded, but it has no ${used}`);
  } catch (err) {
    fail(`${name} does not load: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
  }
}
// One short reading with the packed model and voice, through the Core's own engine: loading alone
// passed while every reading failed under Electron ("TTS settlement failed", external buffers).
const pocketDir = path.join(resources, "tts", "pocket");
const voicesDir = path.join(resources, "tts", "voices");
if (!failed && existsSync(pocketDir) && existsSync(voicesDir)) {
  const voice = readdirSync(voicesDir).find((file) => file.endsWith(".wav"));
  const core = path.join(resources, "app.asar", "node_modules", "@showsteward", "core", "dist", "read-aloud");
  try {
    if (!voice) throw new Error("no voice in tts/voices");
    const { createPocketEngine } = await import(pathToFileURL(path.join(core, "pocket.js")).href);
    const { decodeWav } = await import(pathToFileURL(path.join(core, "wav.js")).href);
    const quiet = { debug() {}, info() {}, warn() {}, error() {}, child: () => quiet };
    const engine = createPocketEngine({ modelDir: pocketDir, logger: quiet });
    const made = await engine.speak("Testing the voice.", 1, decodeWav(readFileSync(path.join(voicesDir, voice))));
    engine.free();
    if (made.audio.samples.length === 0) fail("Read aloud's voice made no sound");
    else process.stdout.write(`Read aloud made ${(made.audio.samples.length / made.audio.sampleRate).toFixed(1)} s with ${voice}\n`);
  } catch (err) {
    fail(`Read aloud's voice can't read in the packed app: ${err instanceof Error ? err.message.split("\n")[0] : String(err)}`);
  }
}

const loaded = Object.keys(inApp.cache).filter((file) => file.endsWith(".node"));
for (const file of loaded) if (!path.resolve(file).startsWith(resources + path.sep)) fail(`${file} is not in the packed app`);
if (!failed) process.stdout.write(`${loaded.map((file) => path.basename(file)).join(", ")}\n`);
process.exit(failed ? 1 : 0);
