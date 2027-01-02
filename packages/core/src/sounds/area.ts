/**
 * Sounds' settings (S-56 to S-59, decision record 66), in three areas:
 *
 * - `sounds`: the settings, the sounds, the note about commands moved here, and what was last sent to Twitch for
 *   each sound's reward. No viewer's name is in it, so it travels in a set-up file with the rules.
 * - `sound-plays`: how often each sound was played and by whom last. It names viewers, so it never leaves this PC
 *   (NEVER_EXPORTED) and stays out of support bundles.
 * - `sounds-page`: the list page's switch (SP-01). Never exported: a copy elsewhere would put up a second page.
 *
 * Each part is read on its own: a sound that can't be used is left out and the rest are kept, and a setting that
 * can't be used falls back to the drawn default.
 */
import {
  SOUNDS_LIMITS,
  SOUNDS_STARTING_SETTINGS,
  soundSchema,
  soundsSettingsSchema,
  type Sound,
  type SoundsMoved,
  type SoundsSettings,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export interface SoundsData {
  settings: SoundsSettings;
  sounds: Sound[];
  /** S-56-moved, until Got it. */
  moved: SoundsMoved | null;
  /** The one-time move of commands that only played a sound has been done (or there was nothing to move). */
  commandsMoved: boolean;
  /** Each sound's reward as last sent to Twitch ("title|cost"), so S-57 can say "Not on Twitch yet". */
  sent: Record<string, string>;
  /** Rewards still on Twitch although their sound was deleted, by id, with the sound's name: what is redeemed on one is given back. */
  left: Record<string, string>;
}

/** Most of those kept, the newest. Twitch has 50 rewards at most, and one deleted there since is still in here. */
const LEFT_REWARDS = 100;
export const newestLeft = (left: Record<string, string>): Record<string, string> => Object.fromEntries(Object.entries(left).slice(-LEFT_REWARDS));

/** Each setting on its own, so one that can't be used doesn't take the rest with it. */
export function readSoundsSettings(data: unknown): SoundsSettings {
  const d = SOUNDS_STARTING_SETTINGS;
  if (!isObj(data)) return { ...d, alert: { ...d.alert }, answer: { ...d.answer } };
  const whole = soundsSettingsSchema.safeParse(data);
  if (whole.success) return whole.data;
  const pick = <K extends keyof SoundsSettings>(key: K): SoundsSettings[K] => {
    const tried = soundsSettingsSchema.safeParse({ ...d, [key]: data[key] });
    return tried.success ? tried.data[key] : d[key];
  };
  return {
    on: pick("on"),
    waitSeconds: pick("waitSeconds"),
    liveOnly: pick("liveOnly"),
    queueMost: pick("queueMost"),
    duckMusic: pick("duckMusic"),
    alert: pick("alert"),
    answer: pick("answer"),
  };
}

function readMoved(data: unknown): SoundsMoved | null {
  if (!isObj(data) || typeof data.at !== "number" || !Array.isArray(data.moved)) return null;
  const moved = data.moved
    .filter((m): m is Obj => isObj(m) && typeof m.word === "string" && typeof m.name === "string" && typeof m.note === "string")
    .slice(0, SOUNDS_LIMITS.sounds)
    .map((m) => ({ word: String(m.word).slice(0, 50), name: String(m.name), note: String(m.note).slice(0, 200), warn: m.warn === true }));
  return { at: Math.max(0, Math.floor(data.at)), moved };
}

export function readSounds(data: unknown): SoundsData {
  const d: SoundsData = { settings: readSoundsSettings(undefined), sounds: [], moved: null, commandsMoved: false, sent: {}, left: {} };
  if (!isObj(data)) return d;
  const names = new Set<string>();
  const ids = new Set<string>();
  const sounds: Sound[] = [];
  for (const item of Array.isArray(data.sounds) ? data.sounds : []) {
    const read = soundSchema.safeParse(item);
    if (!read.success || names.has(read.data.name) || ids.has(read.data.id) || sounds.length >= SOUNDS_LIMITS.sounds) continue;
    names.add(read.data.name);
    ids.add(read.data.id);
    sounds.push(read.data);
  }
  const sent: Record<string, string> = {};
  if (isObj(data.sent)) for (const [id, sig] of Object.entries(data.sent)) if (ids.has(id) && typeof sig === "string") sent[id] = sig.slice(0, 200);
  const left: Record<string, string> = {};
  if (isObj(data.left))
    for (const [id, name] of Object.entries(data.left)) if (typeof name === "string") left[id.slice(0, 64)] = name.slice(0, SOUNDS_LIMITS.name);
  return {
    settings: readSoundsSettings(data.settings),
    sounds,
    moved: readMoved(data.moved),
    commandsMoved: data.commandsMoved === true,
    sent,
    left: newestLeft(left),
  };
}

export const soundsArea = defineArea<SoundsData>({
  name: "sounds",
  version: 1,
  defaults: readSounds(undefined),
  parse: readSounds,
});

/** One sound's plays: every time it was heard (tests, replays and what never got its turn not counted), and who played it last. */
export interface SoundPlays {
  count: number;
  lastBy: string | null;
  lastAt: number | null;
}

export function readSoundPlays(data: unknown): { plays: Record<string, SoundPlays> } {
  const plays: Record<string, SoundPlays> = {};
  if (isObj(data) && isObj(data.plays))
    for (const [id, p] of Object.entries(data.plays)) {
      if (!isObj(p) || !Number.isInteger(p.count) || (p.count as number) < 0) continue;
      plays[id] = {
        count: p.count as number,
        lastBy: typeof p.lastBy === "string" ? p.lastBy.slice(0, 100) : null,
        lastAt: typeof p.lastAt === "number" && p.lastAt >= 0 ? Math.floor(p.lastAt) : null,
      };
    }
  return { plays };
}

export const soundPlaysArea = defineArea<{ plays: Record<string, SoundPlays> }>({
  name: "sound-plays",
  version: 1,
  defaults: { plays: {} },
  parse: readSoundPlays,
});

export const soundsPageArea = defineArea<{ on: boolean }>({
  name: "sounds-page",
  version: 1,
  defaults: { on: false },
  parse: (data) => ({ on: isObj(data) && data.on === true }),
});
