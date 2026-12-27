/**
 * The speech engines behind Read aloud (decision record 40), as one port the service uses:
 *
 * - Pocket TTS (pocket.ts) reads with a voice copied from a short recording: the clips that come
 *   with ShowSteward ("Comes with ShowSteward") and the streamer's own (S-32, "Your voices").
 * - The voices already on this PC: Windows' (windows.ts) or a Mac's (mac.ts), "On this PC".
 * - fake.ts, for tests and SHOWSTEWARD_TTS=fake: tones, no model, no PowerShell.
 *
 * Every engine makes speech on this PC; nothing goes to a cloud service.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { VoiceGroupState, VoiceId } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { createPocketEngine, POCKET_FILES, type PocketEngine } from "./pocket.js";
import { createMacEngine } from "./mac.js";
import { createWindowsEngine } from "./windows.js";
import { decodeWav, type Audio } from "./wav.js";

export interface EngineVoice {
  id: VoiceId;
  name: string;
  group: "bundled" | "system";
  /** "English (UK)"; "" when unknown. */
  language: string;
}

export interface VoiceList {
  voices: EngineVoice[];
  bundled: VoiceGroupState;
  system: VoiceGroupState;
}

export interface Speech {
  audio: Audio;
  /** Pieces Pocket made again because the first try came out too short. */
  retries: number;
}

export interface SpeakRequest {
  /** A bundled or system voice; for Your voices and drafts, `reference` is given instead and this is the voice's id. */
  voice: VoiceId;
  /** Prepared text (numbers spelled out, names split): see text.ts prepareSpeech. */
  text: string;
  speed: number;
  /** The recording a voice is copied from (Your voices, drafts). */
  reference?: Audio;
  signal?: AbortSignal;
}

export interface SpeechEngines {
  /** Bundled and system voices (Your voices come from the voice store). */
  list(): Promise<VoiceList>;
  /** Whether a voice can be copied from a recording (Pocket TTS is there and loads), and why not. */
  cloning(): VoiceGroupState;
  speak(request: SpeakRequest): Promise<Speech>;
  /** Loads Pocket TTS ahead of the first reading (S-32 "Use this recording"). */
  warm(): Promise<void>;
  /** Ends the Windows voices' helper and lets the model go. */
  stop(): Promise<void>;
}

/** One system-voice engine (Windows or Mac). */
export interface SystemEngine {
  list(): Promise<EngineVoice[]>;
  speak(voice: VoiceId, text: string, speed: number): Promise<Audio>;
  stop(): Promise<void>;
}

/** A clip that comes with ShowSteward: <models>/voices/<name>.wav beside <name>.json { name, language }. */
export interface BundledClip {
  id: VoiceId;
  name: string;
  language: string;
  file: string;
}

const CLIP_NAME = /^[A-Za-z0-9][A-Za-z0-9 _-]{0,60}$/;

/** The clips in a voices folder (<models>/voices). Each needs its WAV and a JSON with its name; anything else is passed over. */
export function bundledClips(dir: string, logger?: Logger): BundledClip[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const clips: BundledClip[] = [];
  for (const file of names.sort()) {
    if (!file.toLowerCase().endsWith(".wav")) continue;
    const base = file.slice(0, -4);
    if (!CLIP_NAME.test(base)) continue;
    try {
      const info = JSON.parse(readFileSync(path.join(dir, `${base}.json`), "utf8")) as { name?: unknown; language?: unknown };
      const name = typeof info.name === "string" && info.name.trim() ? info.name.trim().slice(0, 80) : base;
      const language = typeof info.language === "string" ? info.language.slice(0, 60) : "";
      clips.push({ id: `bundled:${base}`, name, language, file: path.join(dir, file) });
    } catch (err) {
      logger?.warn("a voice that comes with ShowSteward has no readable details; it is left out", { clip: base, error: err });
    }
  }
  return clips;
}

export interface LocalEnginesDeps {
  /** <models>: pocket/ (the model) and voices/ (the clips). Null: no model folder known. */
  modelsDir: string | null;
  /** The clips that come with ShowSteward, when not <models>/voices (development: apps/desktop/packaging/tts-voices). */
  voicesDir?: string | null;
  /** Where Windows' and the Mac's voices write their WAV before it is read back. */
  tempDir: string;
  platform?: NodeJS.Platform;
  logger: Logger;
  /** Tests: replaces the Pocket engine. */
  pocket?: PocketEngine;
  /** Tests: replaces the system engine. */
  system?: SystemEngine | null;
}

export const NO_MODEL_REASON =
  "The voices that come with ShowSteward aren't installed, so they and Your voices can't read. Reinstalling ShowSteward puts them back.";

/** Pocket TTS for the bundled clips and Your voices, and this PC's own voices. */
export function createLocalEngines(deps: LocalEnginesDeps): SpeechEngines {
  const log = deps.logger.child("read-aloud");
  const platform = deps.platform ?? process.platform;
  const pocketDir = deps.modelsDir ? path.join(deps.modelsDir, "pocket") : null;
  const voicesDir = deps.voicesDir ?? (deps.modelsDir ? path.join(deps.modelsDir, "voices") : null);
  const modelThere = pocketDir !== null && POCKET_FILES.every((f) => existsSync(path.join(pocketDir, f)));
  const pocket: PocketEngine | null = deps.pocket ?? (modelThere && pocketDir ? createPocketEngine({ modelDir: pocketDir, logger: log }) : null);
  const system: SystemEngine | null =
    deps.system !== undefined
      ? deps.system
      : platform === "win32"
        ? createWindowsEngine({ tempDir: deps.tempDir, logger: log })
        : platform === "darwin"
          ? createMacEngine({ tempDir: deps.tempDir, logger: log })
          : null;
  const references = new Map<string, Audio>();
  let clips: BundledClip[] = [];

  function cloning(): VoiceGroupState {
    if (!pocket) return { available: false, reason: NO_MODEL_REASON };
    const failed = pocket.failure();
    return failed ? { available: false, reason: failed } : { available: true, reason: null };
  }

  async function referenceOf(voice: VoiceId): Promise<Audio> {
    const known = references.get(voice);
    if (known) return known;
    const clip = clips.find((c) => c.id === voice) ?? (voicesDir ? bundledClips(voicesDir, log) : []).find((c) => c.id === voice);
    if (!clip) throw new Error("That voice isn't there any more.");
    const audio = decodeWav(await readFile(clip.file));
    references.set(voice, audio);
    return audio;
  }

  return {
    async list() {
      const voices: EngineVoice[] = [];
      // Looking again gives a model that failed to load another chance.
      pocket?.forgetFailure();
      const pocketState = cloning();
      clips = voicesDir ? bundledClips(voicesDir, log) : [];
      references.clear();
      for (const clip of clips) voices.push({ id: clip.id, name: clip.name, group: "bundled", language: clip.language });
      const bundled: VoiceGroupState = !pocketState.available
        ? pocketState
        : clips.length === 0
          ? { available: false, reason: "No voices come with this copy of ShowSteward yet." }
          : { available: true, reason: null };
      let systemState: VoiceGroupState;
      if (!system) systemState = { available: false, reason: "This computer's own voices can't be used by ShowSteward." };
      else {
        try {
          const found = await system.list();
          voices.push(...found);
          systemState =
            found.length > 0
              ? { available: true, reason: null }
              : {
                  available: false,
                  reason:
                    platform === "darwin"
                      ? "This Mac has no voices to read with. Add some in System Settings › Accessibility › Spoken Content."
                      : "Windows has no voices to read with. Add some in Settings › Time & language › Speech.",
                };
        } catch (err) {
          log.warn("could not list this computer's voices", { error: err });
          systemState = { available: false, reason: "ShowSteward couldn't find this computer's own voices. Try Look again." };
        }
      }
      return { voices, bundled, system: systemState };
    },
    cloning,
    async speak(request) {
      if (request.reference || request.voice.startsWith("bundled:")) {
        if (!pocket) throw new Error(NO_MODEL_REASON);
        const reference = request.reference ?? (await referenceOf(request.voice));
        return pocket.speak(request.text, request.speed, reference, request.signal);
      }
      if (!system) throw new Error("This computer's own voices can't be used by ShowSteward.");
      return { audio: await system.speak(request.voice, request.text, request.speed), retries: 0 };
    },
    async warm() {
      if (!pocket) throw new Error(NO_MODEL_REASON);
      await pocket.load();
    },
    async stop() {
      await system?.stop();
      pocket?.free();
    },
  };
}

const LANGUAGE_NAMES = (() => {
  try {
    return { language: new Intl.DisplayNames(["en-GB"], { type: "language" }), region: new Intl.DisplayNames(["en-GB"], { type: "region" }) };
  } catch {
    return null;
  }
})();
const SHORT_REGIONS: Readonly<Record<string, string>> = { GB: "UK", US: "US", AU: "Australia", CA: "Canada", IE: "Ireland", IN: "India", NZ: "New Zealand" };

/** "en-GB" or "en_GB" -> "English (UK)"; "" when it can't be read. */
export function languageName(tag: string): string {
  const match = /^([a-z]{2,3})(?:[-_]([A-Za-z]{2}|\d{3}))?/.exec(tag.trim());
  if (!match?.[1]) return "";
  const lang = match[1];
  const region = match[2]?.toUpperCase();
  let name = lang;
  try {
    name = LANGUAGE_NAMES?.language.of(lang) ?? lang;
  } catch {
    // keep the code
  }
  if (!region) return name;
  let where = SHORT_REGIONS[region] ?? region;
  if (!SHORT_REGIONS[region]) {
    try {
      where = LANGUAGE_NAMES?.region.of(region) ?? region;
    } catch {
      // keep the code
    }
  }
  return `${name} (${where})`;
}
