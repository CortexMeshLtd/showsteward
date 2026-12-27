/**
 * The test engine (SHOWSTEWARD_TTS=fake, and unit tests): a soft tone as long as the text would
 * take to say. No model, no PowerShell, no sound card. Its voices are "fake:Stuart Bell" (Comes with
 * ShowSteward, named as the voice that ships) and "fake:System One" and "fake:System Two" (On this PC);
 * it copies voices from recordings too.
 */
import type { VoiceGroupState } from "@showsteward/protocol";
import type { EngineVoice, SpeakRequest, SpeechEngines, VoiceList } from "./engines.js";
import type { Audio } from "./wav.js";

export interface FakeEnginesOptions {
  /** Default true: the bundled voice is there. */
  bundled?: boolean;
  /** Default ["System One", "System Two"]. */
  system?: string[];
  /** Default true. */
  cloning?: boolean;
  /** Seconds of tone per letter. Default 0.06. */
  secondsPerLetter?: number;
  /** Called with each request (tests count and inspect them). */
  onSpeak?: (request: SpeakRequest) => void;
  /** Throws this for every speak (tests of a voice that fails). */
  failWith?: string;
}

export interface FakeEngines extends SpeechEngines {
  /** Changes what the next list() finds (tests of gone voices). */
  setSystem(names: string[]): void;
  readonly stopped: boolean;
}

export const FAKE_SAMPLE_RATE = 24000;

export function fakeTone(seconds: number, sampleRate = FAKE_SAMPLE_RATE, amplitude = 0.3): Audio {
  const samples = new Float32Array(Math.max(1, Math.round(seconds * sampleRate)));
  for (let i = 0; i < samples.length; i++) samples[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
  return { samples, sampleRate };
}

export function createFakeEngines(options: FakeEnginesOptions = {}): FakeEngines {
  let system = options.system ?? ["System One", "System Two"];
  const bundled = options.bundled ?? true;
  let stopped = false;
  const cloning = (): VoiceGroupState =>
    options.cloning === false ? { available: false, reason: "The test engine copies no voices." } : { available: true, reason: null };
  return {
    get stopped() {
      return stopped;
    },
    setSystem(names) {
      system = names;
    },
    list(): Promise<VoiceList> {
      const voices: EngineVoice[] = [];
      if (bundled) voices.push(...["Stuart Bell"].map((name): EngineVoice => ({ id: `fake:${name}`, name, group: "bundled", language: "English (UK)" })));
      voices.push(...system.map((name): EngineVoice => ({ id: `fake:${name}`, name, group: "system", language: "English (UK)" })));
      return Promise.resolve({
        voices,
        bundled: bundled ? { available: true, reason: null } : { available: false, reason: "The test engine has no bundled voices." },
        system: system.length > 0 ? { available: true, reason: null } : { available: false, reason: "The test engine has no voices on this PC." },
      });
    },
    cloning,
    speak(request) {
      options.onSpeak?.(request);
      if (options.failWith) return Promise.reject(new Error(options.failWith));
      if (request.reference && !cloning().available) return Promise.reject(new Error("The test engine copies no voices."));
      const letters = request.text.replace(/[^\p{L}\p{N}]/gu, "").length;
      const seconds = Math.max(0.2, (letters * (options.secondsPerLetter ?? 0.06)) / request.speed);
      return Promise.resolve({ audio: fakeTone(seconds), retries: 0 });
    },
    warm: () => (cloning().available ? Promise.resolve() : Promise.reject(new Error("The test engine copies no voices."))),
    stop() {
      stopped = true;
      return Promise.resolve();
    },
  };
}
