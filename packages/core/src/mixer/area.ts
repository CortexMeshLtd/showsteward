/**
 * What the mixer keeps (decision 81). Two settings areas:
 *
 * - `mixer`: what the streamer has set (the schema and defaults are the contract's). It travels in set-up files, profiles and
 *   backups, with the mix of each game (game-mix.ts); whether the mixer is on, what it muted in the OBS on this PC, and this PC's microphones do not.
 * - `mixer-here`: what is about this PC only, and never leaves it: the engine's port, how "ShowSteward Mix" was last set in OBS,
 *   what switching on changed about "ShowSteward Music", so switching off puts it back, and the programs it has had the slider of.
 *
 * The volume and mute of the Alerts and Music rows in `mixer`, and the Music row's for the headphones, say nothing: they are the
 * alert sounds' and the music's own (one value has one writer, lesson 21). mixer.ts reads and writes them there.
 */
import { MIXER_DEFAULTS, MIXER_FIXED, mixerIsInput, MIXER_LIMITS, mixerSettingsSchema, type MixerChannel, type MixerSettings } from "@showsteward/protocol";
import type { MusicEverywhere } from "../music-audio/index.js";
import { AUDIO_TRACKS } from "../obs-sources/index.js";
import { defineArea } from "../settings/index.js";

/** The four that are always there, whatever a file says, in their own order when one was missing. */
function withFixed(channels: readonly MixerChannel[]): MixerChannel[] {
  const ids = new Set<string>();
  for (const { id, kind } of channels) {
    if (ids.has(id)) throw new Error(`two of the mixer's sounds have the id "${id}"`);
    ids.add(id);
    const fixed = (MIXER_FIXED as readonly string[]).includes(id) || (MIXER_FIXED as readonly string[]).includes(kind);
    if (fixed && id !== kind) throw new Error(`the mixer can't have a second "${kind}"`);
  }
  const missing = MIXER_DEFAULTS.channels.filter(({ id }) => !ids.has(id));
  // The four count towards the limit: what would push one of them out goes.
  const own = channels.slice(0, MIXER_LIMITS.channels - missing.length);
  return missing.length === 0 ? [...channels] : [...missing, ...own];
}

export const mixerArea = defineArea<MixerSettings>({
  name: "mixer",
  version: 1,
  defaults: MIXER_DEFAULTS,
  parse(data) {
    const value = mixerSettingsSchema.parse(data);
    const channels = withFixed(value.channels).map((channel) => ({
      ...channel,
      // What its kind doesn't have, from a file somebody else wrote.
      voice: channel.kind === "mic" ? (channel.voice ?? MIXER_DEFAULTS.channels[0]!.voice) : null,
      duck: channel.kind === "mic" ? 0 : channel.duck,
    }));
    return { ...value, channels };
  },
  // Another PC has other microphones, capture cards and headphones, and its own OBS. A row that was only a device has nothing left to be.
  forExport: (value) => ({
    ...value,
    on: false,
    setUp: false,
    headphones: null,
    earsBefore: {},
    mutedInObs: [],
    channels: value.channels.filter(({ kind }) => kind !== "device").map((channel) => ({ ...channel, device: null })),
  }),
  // Nothing switches on or off by itself, and what was muted in OBS or moved in Windows is still to be put back. The microphone
  // and headphones chosen here stay, and a microphone or capture card that is muted here stays muted: no file unmutes one.
  keepRunning: (next, now) => ({
    ...next,
    on: now.on,
    setUp: now.setUp,
    mutedInObs: now.mutedInObs,
    headphones: now.headphones,
    earsBefore: now.earsBefore,
    channels: next.channels.map((channel) => {
      const here = now.channels.find(({ id }) => id === channel.id);
      const device = channel.device ?? here?.device ?? null;
      return { ...channel, device, muted: channel.muted || (here?.muted === true && mixerIsInput({ kind: channel.kind, device })) };
    }),
  }),
});

export interface MixerHere {
  /** Where the engine listened last; null: never started. */
  port: number | null;
  /** "ShowSteward Mix" as it was last seen in OBS: a source made again gets the same. */
  sound: { volumeDb: number; tracks: boolean[]; offsetMs: number } | null;
  /** While the mixer is on: what it changed about "ShowSteward Music" in OBS. */
  music: MusicEverywhere | null;
  /** Programs whose slider in Windows the mixer has had (ears.ts), the newest first. */
  earsKnown: string[];
}

type Unread = Readonly<Record<string, unknown>>;
const isObject = (value: unknown): value is Unread => typeof value === "object" && value !== null && !Array.isArray(value);
const within = (value: unknown, min: number, max: number): value is number => typeof value === "number" && value >= min && value <= max;
const texts = (value: unknown, most: number, long: number): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v !== "" && v.length <= long).slice(0, most) : [];

/** Only memories: one that can't be read is as good as none, and is never a reason to refuse the rest. */
export const mixerHereArea = defineArea<MixerHere>({
  name: "mixer-here",
  version: 1,
  defaults: { port: null, sound: null, music: null, earsKnown: [] },
  parse(data) {
    if (!isObject(data)) throw new Error("what the mixer remembers must be an object");
    const { port, sound, music, earsKnown } = data;
    const uuids = (value: unknown): string[] => texts(value, MIXER_LIMITS.scenes, 64);
    const tracks = isObject(sound) && Array.isArray(sound.tracks) ? sound.tracks : [];
    return {
      port: within(port, 1024, 65_535) && Number.isInteger(port) ? port : null,
      sound:
        isObject(sound) && within(sound.volumeDb, -100, 26) && within(sound.offsetMs, -950, 20_000) && tracks.length === AUDIO_TRACKS
          ? { volumeDb: sound.volumeDb, tracks: tracks.map((on) => on === true), offsetMs: Math.round(sound.offsetMs) }
          : null,
      music: isObject(music)
        ? {
            added: uuids(music.added),
            leftOut: uuids(music.leftOut),
            hidden: uuids(music.hidden),
            removed: music.removed === true,
            absent: music.absent === true,
            // Not there before 2026-12-31, when only these two were kept silent.
            quiet: music.quiet === undefined ? [...uuids(music.leftOut), ...uuids(music.hidden)] : uuids(music.quiet),
          }
        : null,
      earsKnown: texts(earsKnown, 200, 120),
    };
  },
});
