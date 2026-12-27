/** What the engine is told to do, made from the settings, the scene on air and what is there now. Pure. */
import {
  mixerIsInput,
  MIXER_LIMITS,
  MIXER_VOICE_SOUNDS,
  type EngineChannel,
  type EngineCommand,
  type MixerChannel,
  type MixerDevice,
} from "@showsteward/protocol";

export type EngineSet = Extract<EngineCommand, { kind: "set" }>;

/** Programs that are never heard, whatever is chosen: OBS (its own monitoring would come round again) and ShowSteward. */
export const NEVER_HEARD: readonly string[] = ["obs64.exe", "obs32.exe", "showsteward.exe", "showsteward-mixer.exe", "obs-browser-page.exe"];

export interface EngineSetFrom {
  channels: readonly MixerChannel[];
  /** The mixer is on, or being switched on. Without it nobody is sent anything, so nothing is heard. */
  mixing: boolean;
  splitMusic: boolean;
  /**
   * The scene on air, by OBS UUID, or the last that was known; null: none ever was. Then everything is heard but a microphone or
   * capture card that is left out of some scene: this could be that one.
   */
  onAir: string | null;
  /**
   * How loud the music is now, 0 to 1, as its own page would play it: its stream volume, with a rule's lowering and the fade at a
   * stream's end. The page sends it at full while it is joined.
   */
  musicGain01: number;
  /** "Lower music during alerts": how much is taken off; 0: off. */
  dipMusic01: number;
  /** "Your headphones", as it is to be sent (ears.ts). */
  ears01: (channel: MixerChannel) => number;
  headphones: MixerDevice | null;
  earsBefore: Readonly<Record<string, number>>;
  overlayPort: number;
  levels: boolean;
}

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** Heard now: not muted, and not one of the scenes the streamer left it out of. */
export const heardIn = (channel: Pick<MixerChannel, "kind" | "device" | "muted" | "silentIn">, onAir: string | null): boolean =>
  !channel.muted && (onAir === null ? channel.silentIn.length === 0 || !mixerIsInput(channel) : !channel.silentIn.includes(onAir));

/** The engine squares a volume (`gain` in apps/mixer-engine/src/engine.rs); the music's page doesn't. This keeps the music as loud either way. */
export const asEngineVolume01 = (gain01: number): number => Math.round(Math.sqrt(clamp01(gain01)) * 10_000) / 10_000;

function engineChannel(channel: MixerChannel, from: EngineSetFrom): EngineChannel {
  const { id, kind, voice } = channel;
  const fine = voice ? (voice.fine ?? MIXER_VOICE_SOUNDS[voice.preset]) : null;
  const volume01 =
    kind === "alerts"
      ? 1 // The overlay's page has turned its sounds to the Alert sounds volume already.
      : kind === "music"
        ? asEngineVolume01(from.musicGain01)
        : channel.volume / 100;
  // The page keeps silent what is to be silent while alert sounds are muted; the music's mute is its volume at nothing.
  const own = kind === "alerts" || kind === "music";
  let sound: EngineChannel["voice"] = null;
  if (voice && fine) {
    const { evenness: _, ...rest } = fine;
    sound = { ...rest, noise: voice.noise, breaths: voice.breaths };
  }
  const others = (): string[] => [...new Set(from.channels.filter((c) => c.id !== id).flatMap((c) => c.apps.map((app) => app.exe)))];
  return {
    id,
    kind,
    volume01,
    heard: from.mixing && heardIn(own ? { ...channel, muted: false } : channel, from.onAir),
    duck01: kind === "mic" ? 0 : channel.duck / 100,
    even01: !channel.even ? 0 : fine ? fine.evenness / 100 : 0.5,
    ears01: clamp01(from.ears01(channel)),
    apps: kind === "rest" ? others() : channel.apps.map((app) => app.exe),
    device: channel.device,
    voice: sound,
  };
}

export const engineSet = (from: EngineSetFrom): EngineSet => ({
  kind: "set",
  channels: from.channels.map((channel) => engineChannel(channel, from)),
  mixing: from.mixing,
  splitMusic: from.splitMusic,
  dipMusic01: clamp01(from.dipMusic01),
  headphones: from.headphones,
  earsBefore: { ...from.earsBefore },
  fadeMs: MIXER_LIMITS.fadeMs,
  overlayPort: from.overlayPort,
  never: [...NEVER_HEARD],
  levels: from.levels,
});
