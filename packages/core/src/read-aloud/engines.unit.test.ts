/**
 * Read aloud's engines without the real ones (decision record 40): Windows' voices through a
 * stand-in helper (one request at a time, started again after it stops), a Mac's `say -v ?`
 * listing, Pocket TTS's retry of a piece that came out too short (with a stand-in model), and
 * the groups' reasons when the model folder is missing. No PowerShell starts and no model loads.
 */
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { silentLogger } from "../ports/index.js";
import { bundledClips, createLocalEngines, languageName, NO_MODEL_REASON } from "./engines.js";
import { fakeTone } from "./fake.js";
import { macVoices } from "./mac.js";
import { createPocketEngine, POCKET_RETRY_MS } from "./pocket.js";
import { encodeWav } from "./wav.js";
import { createWindowsEngine, windowsVoices } from "./windows.js";

const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});
const tempDir = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "ss-tts-"));
  dirs.push(dir);
  return dir;
};

/** A stand-in for the PowerShell helper: answers list and speak like voices.ps1. `onStuck`: it was given the text it never answers. */
function fakeHelper(started: { count: number }, requests: Record<string, unknown>[], onStuck = (): void => undefined) {
  return (): ChildProcessWithoutNullStreams => {
    started.count++;
    const child = new EventEmitter() as ChildProcessWithoutNullStreams & { exitCode: number | null };
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    Object.assign(child, { stdin, stdout, stderr: new PassThrough(), exitCode: null, kill: () => child.emit("exit", 1) });
    let buffer = "";
    stdin.on("data", (chunk: Buffer) => {
      buffer += chunk.toString();
      for (let nl = buffer.indexOf("\n"); nl >= 0; nl = buffer.indexOf("\n")) {
        const request = JSON.parse(buffer.slice(0, nl)) as Record<string, unknown>;
        buffer = buffer.slice(nl + 1);
        requests.push(request);
        if (request.text === "stuck") {
          onStuck();
          continue;
        }
        if (request.text === "crash") {
          child.emit("exit", 1);
          continue;
        }
        if (request.op === "list")
          stdout.write(
            `${JSON.stringify({
              ok: true,
              voices: [
                { engine: "sapi", id: "Microsoft Hazel Desktop", name: "Microsoft Hazel Desktop", lang: "en-GB" },
                { engine: "sapi", id: "Microsoft Zira Desktop", name: "Microsoft Zira Desktop", lang: "en-US" },
                { engine: "onecore", id: "HKLM\\Tokens\\MSTTS_V110_enGB_HazelM", name: "Microsoft Hazel", lang: "en-GB" },
              ],
            })}\n`,
          );
        else void writeFile(String(request.out), encodeWav(fakeTone(0.5))).then(() => stdout.write(`${JSON.stringify({ ok: true })}\n`));
      }
    });
    setImmediate(() => stdout.write(`\uFEFF${JSON.stringify({ ready: true })}\n`));
    return child;
  };
}

describe("read aloud engines", () => {
  it("lists Windows' voices once each, reads through one helper at a time, and starts it again after it stops", async () => {
    const started = { count: 0 };
    const requests: Record<string, unknown>[] = [];
    const engine = createWindowsEngine({ tempDir: await tempDir(), logger: silentLogger, spawnHelper: fakeHelper(started, requests) });
    expect(await engine.list()).toEqual([
      { id: "sapi:Microsoft Zira Desktop", name: "Microsoft Zira Desktop", group: "system", language: "English (US)" },
      { id: "onecore:HKLM\\Tokens\\MSTTS_V110_enGB_HazelM", name: "Microsoft Hazel", group: "system", language: "English (UK)" },
    ]);
    const [a, b] = await Promise.all([
      engine.speak("sapi:Microsoft Zira Desktop", "one", 1.5),
      engine.speak("onecore:HKLM\\Tokens\\MSTTS_V110_enGB_HazelM", "two", 1),
    ]);
    expect(a.samples.length).toBe(12000);
    expect(b.sampleRate).toBe(24000);
    expect(requests.slice(1).map((r) => [r.engine, r.voice, r.rate, r.text])).toEqual([
      ["sapi", "Microsoft Zira Desktop", 1.5, "one"],
      ["onecore", "HKLM\\Tokens\\MSTTS_V110_enGB_HazelM", 1, "two"],
    ]);
    await expect(engine.speak("sapi:Microsoft Zira Desktop", "crash", 1)).rejects.toThrow("Windows' voices stopped");
    expect((await engine.speak("sapi:Microsoft Zira Desktop", "again", 1)).sampleRate).toBe(24000);
    expect(started.count).toBe(2);
    await engine.stop();
    await expect(engine.list()).rejects.toThrow("Read aloud has stopped");
  });

  it("starts a new helper for the reading after one that got stuck, even while the old one is still ending", async () => {
    // Only the engine's own time limits: the files and the helper's streams are real, and need no timer.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const started = { count: 0 };
    let onStuck = (): void => undefined;
    const stuck = new Promise<void>((resolve) => (onStuck = resolve));
    const spawnHelper = fakeHelper(started, [], () => onStuck());
    /** A real process takes a moment to go after it is killed: here, until the test says so. */
    let end = (): void => undefined;
    const engine = createWindowsEngine({
      tempDir: await tempDir(),
      logger: silentLogger,
      answerMs: 60_000,
      spawnHelper: () => {
        const helper = spawnHelper();
        Object.assign(helper, { kill: () => void (end = () => void helper.emit("exit", null)) });
        return helper;
      },
    });
    const refused = expect(engine.speak("sapi:Microsoft Zira Desktop", "stuck", 1)).rejects.toThrow("took too long to answer");
    await stuck;
    await vi.advanceTimersByTimeAsync(60_000);
    await refused;
    expect((await engine.speak("sapi:Microsoft Zira Desktop", "next", 1)).sampleRate).toBe(24000);
    expect(started.count).toBe(2);
    end();
    expect((await engine.speak("sapi:Microsoft Zira Desktop", "and the next", 1)).sampleRate).toBe(24000);
    expect(started.count).toBe(2);
    await engine.stop();
  });

  it("gives the voice engine another chance after a failed load: with Look again, and by itself after a while", async () => {
    let now = 0;
    let broken = true;
    const pocket = createPocketEngine({
      modelDir: "/models/pocket",
      logger: silentLogger,
      now: () => now,
      loadModule: () => ({
        OfflineTts: {
          createAsync: () => (broken ? Promise.reject(new Error("out of memory")) : Promise.resolve({ generateAsync: () => Promise.resolve(fakeTone(1)) })),
        },
      }),
    });
    const engines = createLocalEngines({ modelsDir: null, tempDir: await tempDir(), logger: silentLogger, system: null, pocket });
    await expect(engines.warm()).rejects.toThrow("couldn't start");
    expect(engines.cloning().available).toBe(false);
    await engines.list();
    expect(engines.cloning().available).toBe(true);
    await expect(engines.warm()).rejects.toThrow("couldn't start");
    now += POCKET_RETRY_MS;
    expect(engines.cloning().available).toBe(true);
    broken = false;
    await engines.warm();
    expect(engines.cloning().available).toBe(true);
  });

  it("reads a Mac's voice list and language names", () => {
    const listing = "Daniel              en_GB    # Hello! My name is Daniel.\nBad News            en_US    # The light you see\nnot a voice line\n";
    expect(macVoices(listing)).toEqual([
      { id: "mac:Daniel", name: "Daniel", group: "system", language: "English (UK)" },
      { id: "mac:Bad News", name: "Bad News", group: "system", language: "English (US)" },
    ]);
    expect(languageName("fr-FR")).toBe("French (France)");
    expect(languageName("")).toBe("");
  });

  it("makes a piece again when Pocket's first try comes out too short, and joins the pieces", async () => {
    const tries: { text: string; seed: number }[] = [];
    const pocket = createPocketEngine({
      modelDir: "/models/pocket",
      logger: silentLogger,
      loadModule: () => ({
        OfflineTts: {
          createAsync: () =>
            Promise.resolve({
              generateAsync: (request: { text: string; enableExternalBuffer: boolean; generationConfig: { extra: Record<string, number> } }) => {
                // Electron refuses sherpa-onnx's external buffers: every reading must ask for a copy.
                expect(request.enableExternalBuffer).toBe(false);
                const seed = request.generationConfig.extra.seed ?? 0;
                tries.push({ text: request.text, seed });
                // The first try of the first piece skips most of it.
                const seconds = tries.length === 1 ? 0.1 : request.text.length / 14;
                return Promise.resolve(fakeTone(seconds));
              },
            }),
        },
      }),
    });
    const made = await pocket.speak("That creeper had a plan all along. We are three hours in.", 1, fakeTone(5));
    expect(made.retries).toBe(1);
    expect(tries.map((t) => t.seed)).toEqual([1000, 1001, 1000]);
    expect(made.audio.samples.length).toBeGreaterThan(24000 * 3);
  });

  it("says plainly why the voices that come with ShowSteward can't read", async () => {
    const none = createLocalEngines({ modelsDir: null, tempDir: await tempDir(), logger: silentLogger, system: null });
    const listed = await none.list();
    expect(listed.bundled).toEqual({ available: false, reason: NO_MODEL_REASON });
    expect(none.cloning()).toEqual({ available: false, reason: NO_MODEL_REASON });
    expect(listed.system.available).toBe(false);

    // Clips: a WAV with its JSON; anything else is passed over.
    const models = await tempDir();
    await mkdir(path.join(models, "voices"));
    await writeFile(path.join(models, "voices", "warm.wav"), encodeWav(fakeTone(1)));
    await writeFile(path.join(models, "voices", "warm.json"), JSON.stringify({ name: "Warm", language: "English (UK)" }));
    await writeFile(path.join(models, "voices", "nojson.wav"), encodeWav(fakeTone(1)));
    expect(bundledClips(path.join(models, "voices"), silentLogger).map((c) => [c.id, c.name, c.language])).toEqual([["bundled:warm", "Warm", "English (UK)"]]);
  });

  it("keeps Windows' voices that only SAPI has", () => {
    expect(
      windowsVoices([
        { engine: "sapi", id: "Old Voice", name: "Old Voice", lang: "en-GB" },
        { engine: "other", id: "x", name: "x" },
      ]),
    ).toEqual([{ id: "sapi:Old Voice", name: "Old Voice", group: "system", language: "English (UK)" }]);
  });
});
