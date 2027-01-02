/**
 * The "sound.play" action (S-17 "Play a sound"): one sound on its own, with no animation, through
 * the overlay page. It waits for its turn in the Sounds lane (S-18 "Sound-only commands and
 * rewards", "Together" up to "Sounds playing together") and holds the turn for as long as it plays.
 * With `wait` off it "carries on without waiting" (S-17): the rule's next action starts at once.
 *
 * The page plays it through its audio graph on the Effect sounds volume (or Alert sounds, when the
 * rule says so), and it is silent while alert sounds are muted (D-20): the same as an animation's
 * sound left at "Stay silent". The music is lowered while it plays when S-18 says so, as for an
 * animation with a sound.
 *
 * How long it plays: the file's length when the media library knows it (or less, when the rule
 * says), at most two minutes, the Sounds lane's watchdog. A file whose length is not known plays
 * for up to `DEFAULT_SOUND_MS` unless the rule gives a length.
 *
 * Test runs play too, marked as a test, because the overlay is ShowSteward's own.
 */
import {
  builtInSound,
  SOUND_FEED_EVENTS,
  SOUND_PLAY_MAX_MS,
  type AnimationLane,
  type BuiltInSound,
  type SoundPlayPayload,
  type StreamEvent,
} from "@showsteward/protocol";
import { showsTestTag, type ActionContext, type ActionDefinition } from "../engine/index.js";
import { createDelivery, NOT_SHOWN_REASON } from "../overlay-server/index.js";
import { takeTurn, type RequestPlay } from "../scheduler/index.js";
import { publishOrThrow, widgetEvent } from "./publish.js";
import { playLabel } from "./animation.js";

export const SOUND_ACTION_NAME = "sound.play";

/** How long a sound whose length is not known may play, when the rule does not say. */
export const DEFAULT_SOUND_MS = 10_000;
/** The shortest length a rule may give. */
const MIN_SOUND_MS = 500;
const ASSET_ID = /^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/;

/** "library": one of ShowSteward's own sounds. "file": one of the streamer's sound files in the media library. */
export type SoundChoice = { source: "library"; id: string } | { source: "file"; asset: string };

export interface SoundActionParams {
  sound: SoundChoice;
  /** 0 to 1. */
  volume: number;
  /** Which volume it counts as. Default "effects" (Effect sounds). */
  bus: AnimationLane;
  /** Play at most this long, ms; null for the whole file. */
  durationMs: number | null;
  /** Wait for it to finish before the rule's next action. Default true. */
  wait: boolean;
}

export interface SoundLookups {
  /** Default: the protocol's built-in sounds. */
  sounds?: (id: string) => BuiltInSound | undefined;
  /** The streamer's own sound files (the media library). Without it, sound files cannot be used. */
  soundFiles?: (asset: string) => { readonly asset: string; readonly name: string } | undefined;
  /** How long a sound file plays, ms, when known (built-in files and the media library's). */
  soundLength?: (asset: string) => number | null | undefined;
}

export interface SoundActionDeps extends SoundLookups {
  publish: (event: StreamEvent) => unknown;
  newId: () => string;
  now: () => number;
  /** Lowers the music under a key while the sound plays; brought back with `restore`. */
  duck?: (key: string) => void;
  restore?: (key: string) => void;
  warn?: (message: string, fields: Record<string, unknown>) => void;
  /** Why viewers can't hear it now (the overlay is hidden); null when they can. Asked once its turn comes. */
  cannotShow?: () => string | null;
  /** Waits for a turn in the Sounds lane. Without it a sound plays at once (tests). */
  requestPlay?: RequestPlay;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Checks rule params. Throws an Error that says plainly what is wrong. */
export function parseSoundParams(params: Record<string, unknown>, lookups: SoundLookups = {}): SoundActionParams {
  const sounds = lookups.sounds ?? builtInSound;
  const { sound, volume = 1, bus = "effects", durationMs = null, wait = true } = params;
  if (!isObj(sound)) throw new Error('sound must be { source: "library", id } or { source: "file", asset }');
  let choice: SoundChoice;
  if (sound.source === "library") {
    if (typeof sound.id !== "string" || sound.id === "") throw new Error("choose the sound to play");
    if (!sounds(sound.id)) throw new Error(`there is no sound called "${sound.id.slice(0, 64)}" in this copy of ShowSteward`);
    choice = { source: "library", id: sound.id };
  } else if (sound.source === "file") {
    if (typeof sound.asset !== "string" || !ASSET_ID.test(sound.asset)) throw new Error("sound.asset must name a sound file in the media library");
    if (!lookups.soundFiles?.(sound.asset)) throw new Error("that sound file is no longer in the media library");
    choice = { source: "file", asset: sound.asset };
  } else throw new Error("sound.source must be library or file");
  if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error("volume must be from 0 to 1");
  if (bus !== "effects" && bus !== "alerts") throw new Error("bus must be effects or alerts");
  if (durationMs !== null && (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs < MIN_SOUND_MS || durationMs > SOUND_PLAY_MAX_MS))
    throw new Error(`durationMs must be a whole number of milliseconds from ${MIN_SOUND_MS} to ${SOUND_PLAY_MAX_MS}, or null for the whole sound`);
  if (typeof wait !== "boolean") throw new Error("wait must be true or false");
  return { sound: choice, volume, bus, durationMs, wait };
}

/** The file and name of a sound choice. */
function soundAsset(choice: SoundChoice, lookups: SoundLookups): { asset: string; name: string } | null {
  if (choice.source === "file") {
    const file = lookups.soundFiles?.(choice.asset);
    return file ? { asset: file.asset, name: file.name } : null;
  }
  const sound = (lookups.sounds ?? builtInSound)(choice.id);
  return sound ? { asset: sound.asset, name: sound.name } : null;
}

/** How long it plays: the rule's length, else the file's, else DEFAULT_SOUND_MS; never past the file or two minutes. */
export function soundLengthMs(params: Pick<SoundActionParams, "durationMs">, fileMs: number | null | undefined): number {
  const own = typeof fileMs === "number" && fileMs > 0 ? fileMs : null;
  const wanted = params.durationMs ?? own ?? DEFAULT_SOUND_MS;
  return Math.max(100, Math.min(SOUND_PLAY_MAX_MS, own === null ? wanted : Math.min(wanted, own)));
}

export function createSoundAction(deps: SoundActionDeps): ActionDefinition<SoundActionParams> {
  const lookups: SoundLookups = {
    ...(deps.sounds ? { sounds: deps.sounds } : {}),
    ...(deps.soundFiles ? { soundFiles: deps.soundFiles } : {}),
    ...(deps.soundLength ? { soundLength: deps.soundLength } : {}),
  };
  const music = (port: ((key: string) => void) | undefined, key: string, what: string): void => {
    try {
      port?.(key);
    } catch (err) {
      deps.warn?.(`could not ${what} the music`, { error: err instanceof Error ? err.message : String(err) });
    }
  };

  const deliver = createDelivery(deps.now);

  /** Plays once the turn is given; resolves when it has finished or was stopped. `played` false: no overlay page got it. */
  async function play(params: SoundActionParams, ctx: ActionContext, stop: AbortSignal, duck: boolean): Promise<{ played: boolean; note: string }> {
    const unheard = deps.cannotShow?.();
    if (unheard) return { played: false, note: unheard };
    const found = soundAsset(params.sound, lookups);
    if (!found) throw new Error("The sound is no longer in this copy of ShowSteward. Choose it again in this rule.");
    const durationMs = soundLengthMs(params, lookups.soundLength?.(found.asset));
    const payload: SoundPlayPayload = { id: deps.newId(), asset: found.asset, volume: params.volume, bus: params.bus, durationMs, test: showsTestTag(ctx) };
    const send = (): unknown => publishOrThrow(deps.publish, widgetEvent(SOUND_FEED_EVENTS.play, payload, deps));
    if (!(await deliver(send, (ms, signal) => ctx.sleepWith(ms, signal), stop)))
      return stop.aborted ? { played: true, note: `"${found.name}" was stopped.` } : { played: false, note: NOT_SHOWN_REASON };
    const duckKey = duck && params.volume > 0 ? `sound:${payload.id}` : null;
    if (duckKey) music(deps.duck, duckKey, "lower");
    let finished: boolean;
    try {
      finished = stop.aborted ? false : await ctx.sleepWith(durationMs, stop);
    } finally {
      if (duckKey) music(deps.restore, duckKey, "restore");
    }
    if (!finished) {
      publishOrThrow(deps.publish, widgetEvent(SOUND_FEED_EVENTS.stop, { id: payload.id }, deps));
      return { played: true, note: `"${found.name}" was stopped.` };
    }
    return { played: true, note: `Played "${found.name}".` };
  }

  async function turnAndPlay(params: SoundActionParams, ctx: ActionContext, signal: AbortSignal): Promise<string> {
    if (!deps.requestPlay) return (await play(params, ctx, signal, true)).note;
    const answer = await takeTurn(deps.requestPlay, ctx, { lane: "sounds", label: playLabel(ctx), signal });
    if (!answer.ok) return answer.reason;
    let missed: string | undefined;
    try {
      const { played, note } = await play(params, ctx, AbortSignal.any([signal, answer.grant.signal]), answer.grant.duck);
      if (!played) missed = note;
      return note;
    } finally {
      answer.grant.release(missed);
    }
  }

  return {
    name: SOUND_ACTION_NAME,
    label: "Play a sound on its own",
    // The longest sound. Waiting for its turn is not counted.
    timeoutMs: SOUND_PLAY_MAX_MS + 5000,
    outsideEffects: false,
    parse: (params) => parseSoundParams(params, lookups),
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      if (!params.wait) {
        void turnAndPlay(params, ctx, ctx.runSignal).then(
          (note) => ctx.logger.info("a sound that did not wait ended", { rule: ctx.rule.id, note }),
          (err: unknown) => ctx.logger.warn("a sound that did not wait failed", { rule: ctx.rule.id, error: err instanceof Error ? err.message : String(err) }),
        );
        const unheard = deps.cannotShow?.();
        ctx.note(`${unheard ? `${unheard}. ` : ""}Carries on without waiting.`);
        return;
      }
      ctx.note(await turnAndPlay(params, ctx, ctx.signal));
    },
  };
}
