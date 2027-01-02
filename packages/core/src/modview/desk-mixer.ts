/**
 * The mixer in the mods' Live controls (decision 88, MV-20): what a mod sees of it, and what each of their changes does.
 * Only what viewers hear in the scene on air, and only its volume and mute: never the headphones, the scenes, the voice,
 * what a sound listens to, or the mixer's switch.
 *
 * A microphone (or anything that can have one in it: `mixerIsInput`) can be turned down or muted at once. Viewers never
 * begin to hear one because of a mod alone: unmuting it, or bringing it up from 0, is a question on the streamer's
 * dashboard, and only their yes does it.
 *
 * Nothing here reaches the engine or OBS: every change is the mixer's own `update`, as the streamer's sliders use.
 */
import { randomUUID } from "node:crypto";
import {
  MODVIEW_LIMITS,
  mixerChannelIcon,
  mixerHeardIn,
  mixerIsInput,
  type ActivityIcon,
  type MixerState,
  type ModAction,
  type ModRefusal,
  type ModUnmuteAsk,
  type ModViewData,
} from "@showsteward/protocol";
import { MOD_MERGE_MS } from "../activity/index.js";
import type { Mixer } from "../mixer/index.js";
import { clip } from "./desk-words.js";
import type { ModActor } from "./types.js";

type Words = (string | [string])[];
type Channel = MixerState["channels"][number];
type MixerAction = Extract<ModAction, { type: `mixer.${string}` }>;
export type ModMixer = NonNullable<Extract<ModViewData, { view: "live" }>["mixer"]>;

export interface MixerDeskDeps {
  mixer: Pick<Mixer, "state" | "update" | "subscribe">;
  /** The streamer's name, for "Asked comedymonkey". */
  streamer: () => string;
  now: () => number;
  refuse: (refusal: ModRefusal, words?: string) => never;
  line: (actor: ModActor, action: object, words: Words, icon: ActivityIcon, extra?: { undoId?: string; merge?: string }) => void;
  keepUndo: (record: {
    what: string;
    byHand: string;
    check: () => string | null;
    putBack: () => Promise<string | null>;
    done: Words;
    icon: ActivityIcon;
  }) => string;
  /** An Undo a later one of the same line has taken the place of. */
  dropUndo: (undoId: string) => void;
  mark: (key: string, actor: ModActor) => void;
  sinceWords: (key: string, at: number) => string;
  /** The streamer's own line. */
  noteByYou: (words: Words, icon: ActivityIcon) => void;
  /** Mods' pages show something else now. */
  changed: () => void;
}

export interface MixerDesk {
  run(actor: ModActor, action: MixerAction, original: object): Promise<string>;
  /** For MV-20; undefined while the mixer isn't carrying the sound. */
  view(): ModMixer | undefined;
  /** Waiting for the streamer's answer, newest first. */
  asks(): ModUnmuteAsk[];
  answer(askId: string, answer: "unmute" | "not-now"): Promise<{ ok: boolean; message: string | null }>;
  onAsks(listener: () => void): () => void;
  /** Lets go of questions that are over: heard again, taken out, the mixer off, or too old. */
  sweep(): void;
}

/** What a microphone left at 0 comes back at, when the streamer says yes: the mixer's own "unmute with nothing to go back to". */
const HEARD_AGAIN_PERCENT = 50;
/** The steps of one slide come this soon after each other: a key held down on the slider sends each. */
const SLIDING_MS = 2_000;

export function createMixerDesk(deps: MixerDeskDeps): MixerDesk {
  interface Ask extends ModUnmuteAsk {
    answer: "waiting" | "not-now";
  }
  let asks: Ask[] = [];
  const listeners = new Set<() => void>();
  const asksChanged = (): void => {
    for (const listener of listeners) listener();
    deps.changed();
  };
  /** Each sound's volume before a mod began to slide it, so one line's Undo goes back past every step of the slide. */
  const slides = new Map<string, { login: string; from: number; left: number; at: number; last: number; undoId: string }>();

  /** The mixer while viewers hear it; null when it is off, stopped, or not for this computer. */
  function carrying(): MixerState | null {
    const state = deps.mixer.state();
    return state.supported && state.on && state.running !== "stopped" && state.running !== "off" ? state : null;
  }
  const silent = (c: Channel): boolean => c.muted || c.volume === 0;
  const mustAsk = (c: Channel): boolean => mixerIsInput(c) && silent(c);

  /** The sound a page names, as it is now: it was drawn from the scene on air, which may have changed since. */
  function soundOf(id: string): Channel {
    const state = carrying();
    if (!state) return deps.refuse("not-now", "The mixer is off.");
    const sound = state.channels.find((c) => c.id === id);
    if (!sound) return deps.refuse("not-found", "That sound has been taken out of the mixer.");
    if (!mixerHeardIn(sound, state.onAir)) return deps.refuse("not-now", `${sound.name} isn't heard in the scene on air.`);
    return sound;
  }

  /** Whether a sound is still as a mod left it: null, or what changed since. */
  function since(sound: Channel, at: number, still: (now: Channel) => boolean): string | null {
    const state = deps.mixer.state();
    const now = state.channels.find((c) => c.id === sound.id);
    if (!now) return "It was taken out of the mixer.";
    return still(now) ? null : deps.sinceWords(`mixer:${sound.id}`, at);
  }
  const undoOf = (actor: ModActor, sound: Channel, change: { volume?: number; muted?: boolean }, still: (now: Channel) => boolean): string => {
    const at = deps.now();
    const game = deps.mixer.state().game?.id ?? null;
    return deps.keepUndo({
      what: sound.name,
      byHand: "change it in the mixer",
      check: () => ((deps.mixer.state().game?.id ?? null) === game ? since(sound, at, still) : "The mixer is on another game's volumes now."),
      putBack: async () => {
        await deps.mixer.update({ id: sound.id, change });
        return null;
      },
      done: ["You put ", [sound.name], ` back as it was before ${actor.who.name}'s change`],
      icon: "volume",
    });
  };

  async function mute(actor: ModActor, sound: Channel, muted: boolean, original: object): Promise<string> {
    if (sound.muted === muted) return `${sound.name} is ${muted ? "muted" : "on"} already.`;
    if (!muted && mustAsk(sound)) return deps.refuse("not-allowed", `Only ${deps.streamer()} can unmute ${sound.name}. Ask them to.`);
    await deps.mixer.update({ id: sound.id, change: { muted } });
    return said(actor, sound, muted, original);
  }
  /** It has been muted, or unmuted: the line, with its Undo. */
  function said(actor: ModActor, sound: Channel, muted: boolean, original: object): string {
    deps.mark(`mixer:${sound.id}`, actor);
    const undoId = undoOf(actor, sound, { muted: !muted }, (now) => now.muted === muted);
    deps.line(actor, original, [muted ? "muted " : "unmuted ", [sound.name], " on stream"], muted && mixerIsInput(sound) ? "micoff" : "volume", { undoId });
    return muted ? `${sound.name} muted.` : `${sound.name} is on.`;
  }

  async function slide(actor: ModActor, sound: Channel, percent: number, original: object): Promise<string> {
    if (mustAsk(sound)) return deps.refuse("not-allowed", `Only ${deps.streamer()} can unmute ${sound.name}. Ask them to.`);
    const before = slides.get(sound.id);
    // Down to nothing is a mute, so a yes to "Ask to unmute" brings back the volume there was: before the whole slide, not its last step.
    if (percent === 0 && mixerIsInput(sound)) {
      const sliding = before?.login === actor.who.login && deps.now() - before.last <= SLIDING_MS && before.left === sound.volume;
      if (sliding && !sound.muted) {
        await deps.mixer.update({ id: sound.id, change: { muted: true, volume: before.from } });
        deps.dropUndo(before.undoId);
        slides.delete(sound.id);
        return said(actor, sound, true, original);
      }
      return mute(actor, sound, true, original);
    }
    if (sound.volume === percent) return `${sound.name} is at ${percent}% already.`;
    await deps.mixer.update({ id: sound.id, change: { volume: percent } });
    deps.mark(`mixer:${sound.id}`, actor);
    const at = deps.now();
    // The line of the slide going on is written over (Activity's own time for it), and so its Undo is too.
    const same = before && before.login === actor.who.login && at - before.at <= MOD_MERGE_MS ? before : null;
    const from = same && same.left === sound.volume ? same.from : sound.volume;
    const undoId = undoOf(actor, sound, { volume: from }, (now) => now.volume === percent);
    if (same) deps.dropUndo(same.undoId);
    slides.set(sound.id, { login: actor.who.login, from, left: percent, at: same?.at ?? at, last: at, undoId });
    deps.line(actor, original, ["set ", [sound.name], ` to ${percent}% on stream`], "volume", { undoId, merge: `mix-${sound.id.slice(0, 30)}` });
    return `${sound.name} at ${percent}%.`;
  }

  function askUnmute(actor: ModActor, sound: Channel, original: object): string {
    if (!silent(sound)) return `${sound.name} is on already.`;
    if (!mixerIsInput(sound)) return deps.refuse("invalid", `${sound.name} can be unmuted without asking.`);
    if (asks.some((a) => a.sound.id === sound.id && a.answer === "waiting")) return `${deps.streamer()} has been asked already.`;
    const ask: Ask = {
      id: randomUUID(),
      by: actor.who,
      sound: { id: sound.id, name: clip(sound.name, 40), mic: sound.kind === "mic" },
      at: deps.now(),
      answer: "waiting",
    };
    asks = [ask, ...asks.filter((a) => a.sound.id !== sound.id)];
    deps.line(actor, original, ["asked to unmute ", [sound.name]], "micoff");
    asksChanged();
    return `Asked ${deps.streamer()}.`;
  }

  function sweep(): void {
    const state = carrying();
    const t = deps.now();
    const left = asks.filter((a) => {
      const sound = state?.channels.find((c) => c.id === a.sound.id);
      return sound !== undefined && mustAsk(sound) && t - a.at <= MODVIEW_LIMITS.unmuteAskMs;
    });
    if (left.length === asks.length) return;
    asks = left;
    asksChanged();
  }

  return {
    run(actor, action, original) {
      const sound = soundOf(action.soundId);
      switch (action.type) {
        case "mixer.volume":
          return slide(actor, sound, action.percent, original);
        case "mixer.mute":
          return mute(actor, sound, action.muted, original);
        case "mixer.askUnmute":
          return Promise.resolve(askUnmute(actor, sound, original));
      }
    },

    view() {
      const state = carrying();
      if (!state) return undefined;
      return {
        sounds: state.channels
          .filter((c) => mixerHeardIn(c, state.onAir))
          .slice(0, MODVIEW_LIMITS.mixerSounds)
          .map((c) => ({
            id: c.id,
            name: clip(c.name, 40),
            icon: mixerChannelIcon(c),
            volume: Math.round(c.volume),
            muted: c.muted,
            mustAsk: mustAsk(c),
            asked: asks.find((a) => a.sound.id === c.id)?.answer ?? null,
          })),
      };
    },

    asks: () => asks.filter((a) => a.answer === "waiting").map(({ id, by, sound, at }) => ({ id, by, sound, at })),

    async answer(askId, answer) {
      const ask = asks.find((a) => a.id === askId && a.answer === "waiting");
      if (!ask) return { ok: false, message: "That question has gone." };
      if (answer === "not-now") {
        ask.answer = "not-now";
        asksChanged();
        return { ok: true, message: null };
      }
      const sound = carrying()?.channels.find((c) => c.id === ask.sound.id);
      if (!sound) return { ok: false, message: `The mixer is off, or ${ask.sound.name} has been taken out of it.` };
      try {
        await deps.mixer.update({ id: sound.id, change: { muted: false, ...(sound.volume === 0 ? { volume: HEARD_AGAIN_PERCENT } : {}) } });
      } catch (err) {
        return { ok: false, message: err instanceof Error && err.message ? clip(err.message, 300) : "It couldn't be unmuted." };
      }
      deps.noteByYou(["You unmuted ", [sound.name], ", as ", [ask.by.name], " asked"], "volume");
      // The mixer's own news of the change may have let go of it already (sweep).
      if (asks.includes(ask)) {
        asks = asks.filter((a) => a !== ask);
        asksChanged();
      }
      return { ok: true, message: null };
    },

    onAsks(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    sweep,
  };
}
