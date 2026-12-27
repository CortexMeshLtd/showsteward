/**
 * Pocket TTS by Kyutai (CC-BY-4.0), through sherpa-onnx-node, reading with a voice copied from a
 * short recording (decision record 40; spike 0.11).
 *
 * - The model is loaded the first time it is needed (about a second), never in unit tests, and
 *   let go when the Core stops.
 * - The text goes in short pieces (text.ts pieces), because Pocket occasionally skips words in long
 *   stretches. A piece that comes out much shorter than its words need is made again (up to three
 *   tries, a different seed each time); one that runs far past the end is cut, with a short fade.
 * - Temperature 0.5 and 4 frames after the end: steadier than the model's defaults (spike 0.11).
 * - The audio is copied out of sherpa-onnx (enableExternalBuffer false). Electron, which runs the
 *   Core, refuses the external buffers sherpa-onnx hands back by default, and every reading then
 *   fails with "TTS settlement failed". Plain Node allows them, so only Electron shows it:
 *   load-natives.mjs makes one reading in the packed app.
 */
import { createRequire } from "node:module";
import path from "node:path";
import type { Logger } from "../ports/index.js";
import { expectedSeconds, pieces } from "./text.js";
import { join, type Audio } from "./wav.js";
import type { Speech } from "./engines.js";

/** The model's files, in <models>/pocket. */
export const POCKET_FILES = [
  "lm_flow.int8.onnx",
  "lm_main.int8.onnx",
  "encoder.onnx",
  "decoder.int8.onnx",
  "text_conditioner.onnx",
  "vocab.json",
  "token_scores.json",
] as const;

export const POCKET_OPTIONS = { temperature: 0.5, framesAfterEos: 4, numThreads: 2, tries: 3 } as const;

/** What ShowSteward uses of sherpa-onnx-node, which ships no types. */
interface SherpaTts {
  generateAsync(request: {
    text: string;
    sid: number;
    speed: number;
    /** False: the audio is copied. Electron refuses sherpa-onnx's external buffers. */
    enableExternalBuffer: boolean;
    generationConfig: {
      speed: number;
      referenceAudio: Float32Array;
      referenceSampleRate: number;
      extra: Record<string, number>;
    };
  }): Promise<{ samples: Float32Array; sampleRate: number }>;
}
interface SherpaModule {
  OfflineTts: { createAsync(config: unknown): Promise<SherpaTts> };
}

export interface PocketEngine {
  /** Loads the model if it is not loaded yet. Rejects with a plain reason. */
  load(): Promise<void>;
  /** The reason it can't read, for a while after loading has failed; null otherwise. */
  failure(): string | null;
  /** Forgets a failed load, so the next reading tries again ("Look again"). */
  forgetFailure(): void;
  speak(text: string, speed: number, reference: Audio, signal?: AbortSignal): Promise<Speech>;
  /** Lets the model go (the Core is stopping). */
  free(): void;
}

export interface PocketEngineDeps {
  modelDir: string;
  logger: Logger;
  /** Tests: replaces loading sherpa-onnx-node. */
  loadModule?: () => SherpaModule;
  now?: () => number;
}

/** A load can fail for a passing reason (no memory free just then), so it is tried again after this long. */
export const POCKET_RETRY_MS = 60_000;

const LOAD_FAILED = "ShowSteward's voice engine couldn't start on this computer, so the voices that come with ShowSteward and Your voices can't read.";

export function createPocketEngine(deps: PocketEngineDeps): PocketEngine {
  let loading: Promise<SherpaTts> | null = null;
  const now = deps.now ?? (() => performance.now());
  let failedAt: number | null = null;
  /** One piece at a time: the model is not made to run two at once. */
  let chain: Promise<unknown> = Promise.resolve();

  function load(): Promise<SherpaTts> {
    loading ??= (async () => {
      const started = Date.now();
      try {
        const sherpa = deps.loadModule ? deps.loadModule() : (createRequire(import.meta.url)("sherpa-onnx-node") as SherpaModule);
        const file = (name: string): string => path.join(deps.modelDir, name);
        const tts = await sherpa.OfflineTts.createAsync({
          model: {
            pocket: {
              lmFlow: file("lm_flow.int8.onnx"),
              lmMain: file("lm_main.int8.onnx"),
              encoder: file("encoder.onnx"),
              decoder: file("decoder.int8.onnx"),
              textConditioner: file("text_conditioner.onnx"),
              vocabJson: file("vocab.json"),
              tokenScoresJson: file("token_scores.json"),
            },
            numThreads: POCKET_OPTIONS.numThreads,
            provider: "cpu",
          },
          maxNumSentences: 1,
        });
        failedAt = null;
        deps.logger.info("Pocket TTS loaded", { ms: Date.now() - started });
        return tts;
      } catch (err) {
        failedAt = now();
        loading = null;
        deps.logger.error("Pocket TTS could not be loaded", { error: err });
        throw new Error(LOAD_FAILED, { cause: err });
      }
    })();
    return loading;
  }

  async function piece(tts: SherpaTts, text: string, speed: number, reference: Audio): Promise<{ audio: Audio; tries: number }> {
    const expected = Math.max(0.3, expectedSeconds(text, speed));
    let best: { audio: Audio; seconds: number; off: number; tries: number } | null = null;
    for (let i = 0; i < POCKET_OPTIONS.tries; i++) {
      const out = await tts.generateAsync({
        text,
        sid: 0,
        speed,
        enableExternalBuffer: false,
        generationConfig: {
          speed,
          referenceAudio: reference.samples,
          referenceSampleRate: reference.sampleRate,
          extra: {
            temperature: POCKET_OPTIONS.temperature,
            frames_after_eos: POCKET_OPTIONS.framesAfterEos,
            seed: 1000 + i,
            // 12.5 frames a second; three times what the words need, and a little more.
            max_frames: Math.ceil(expected * 3 * 12.5) + 25,
          },
        },
      });
      const audio = { samples: out.samples, sampleRate: out.sampleRate };
      const seconds = audio.samples.length / Math.max(1, audio.sampleRate);
      // Too short means words were skipped; far too long means it ran on past the end. Keep the try closest to expected.
      const off = Math.abs(Math.log(Math.max(seconds, 0.01) / expected));
      if (!best || off < best.off) best = { audio, seconds, off, tries: i + 1 };
      if (seconds >= expected * 0.8 && seconds <= expected * 2.5) break;
    }
    if (!best) throw new Error("Pocket TTS made no audio.");
    if (best.seconds > expected * 4) {
      // Every try ran on: keep what a normal reading would take, with a short fade.
      const rate = best.audio.sampleRate;
      const cut = best.audio.samples.slice(0, Math.round(expected * 2 * rate));
      const fade = Math.min(cut.length, Math.round(rate * 0.15));
      for (let k = 0; k < fade; k++) cut[cut.length - 1 - k] = (cut[cut.length - 1 - k] ?? 0) * (k / fade);
      return { audio: { samples: cut, sampleRate: rate }, tries: best.tries };
    }
    return { audio: best.audio, tries: best.tries };
  }

  return {
    async load() {
      await load();
    },
    failure: () => (failedAt !== null && now() - failedAt < POCKET_RETRY_MS ? LOAD_FAILED : null),
    forgetFailure() {
      failedAt = null;
    },
    speak(text, speed, reference, signal) {
      const run = chain.then(async () => {
        const tts = await load();
        const parts: Audio[] = [];
        let retries = 0;
        for (const p of pieces(text)) {
          if (signal?.aborted) throw new Error("The reading was stopped.");
          const made = await piece(tts, p, speed, reference);
          retries += made.tries - 1;
          if (made.audio.samples.length > 0) parts.push(made.audio);
        }
        if (parts.length === 0) throw new Error("The voice made no sound for that text.");
        return { audio: join(parts), retries };
      });
      chain = run.catch(() => undefined);
      return run;
    },
    free() {
      // sherpa-onnx frees the model when nothing holds it.
      loading = null;
    },
  };
}
