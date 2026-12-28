/**
 * The "overlay.animation" action: plays a library animation on the overlay's animation stage. It
 * first waits for its turn in its scheduler lane (Alerts or Full-screen effects, S-18) and holds
 * that turn for exactly as long as it is on screen. With `wait` off it "carries on without
 * waiting" (S-17): the rule's next action starts at once while this one waits and plays.
 *
 * From the scheduler it may learn that it waited too long and should play a short version (half
 * its length, S-18 "Play a short version"), that several follows were bundled into it ({user}
 * becomes "a, b and 3 more" and {count} the number), and whether to lower the music.
 *
 * The page cannot say when a play has ended, so it is timed here: the animation's own length, or
 * the length the rule gives (S-10 "How long it stays"), which the page reaches through the
 * animation's exit marker. A play on the alerts lane with no length of its own takes the Alerts
 * widget's "How long they show" in the layout on air when its turn comes (S-O03, `alertLength`,
 * decided by the protocol's alertLengthMs), and goes with it like a set time.
 * Cancelled (skip, panic, a run stopped): the page is told to stop it.
 *
 * Words: the event's variables that the animation (and any new lines) use are sent, then the
 * rule's own `variables` (templates) over them. `lines` gives the animation's main and second line
 * new words (an alert's S-10 "Main line" and "Second line"); they are filled in on the page with
 * the same rules as the animation's own text, so "{count|a sub|# subs}" works and a missing
 * variable is left blank.
 *
 * Sound: a sound chosen for the play (an alert's S-10 "Sound") goes with it, and only then is the
 * music lowered (or when a video in it says to: its `duck`, as V1's command videos do), for the play's length (architecture section 4: "when a lane with sound starts,
 * music is lowered for exactly as long as the effect reports it is playing"). No sound, no dip.
 * A chosen sound, or "No sound", replaces the streamer's own animation's sound layers: the
 * document goes without them, and the chosen sound counts as the first one would have (its bus,
 * "Alert sounds" or "Effect sounds", and what it does while alerts are muted). With none to
 * replace, it counts as the play's lane: an alert's as "Alert sounds", a command's as "Effect sounds".
 *
 * Test runs play too, marked as a test, because the overlay is ShowSteward's own.
 *
 * The animations are the protocol's catalogue (BUILT_IN_ANIMATIONS), played by id, and the
 * streamer's own (the `userAnimations` lookup; none until the animations store is plugged in),
 * whose whole document goes in the play, because the page has no copy of them. A built-in wins
 * if both have an id. The Core never loads the player, which needs the DOM.
 *
 * Studio tests (S-A12 "Send to OBS as a test"): sendAnimationTest plays a document, saved or not,
 * once, at once, ahead of anything waiting on the page, marked as a test. It takes no turn in the
 * scheduler and is not counted anywhere. Given the held plays, a test of an animation that stays
 * until hidden holds like the real thing, until it is hidden (`animations.hide`, or the
 * "overlay.animation.hide" action) or for at most ANIMATION_HOLD_MAX_MS (holdTestPlay).
 *
 * Held animations (`untilHidden`, S-A02 Lower third "Stays on screen until you hide it"), played
 * for their own length: the page plays to the "exit" marker and holds there. The play takes its
 * lane turn (and any music dip) only for its entrance, up to the marker: then the lane is free, so
 * a lower third never holds up the alerts behind it, and the page shows the next play while it
 * stays (packages/player's stage widget does the same). The rule's step is done once it is on
 * screen, so a later step can hide it. A page that connects meanwhile is told what is on screen
 * (heldPlayEvents), so a refreshed source shows it again and one that missed a hide takes it off. It stays until the "overlay.animation.hide" action (or
 * `animations.hide`) hides it, or for at most ANIMATION_HOLD_MAX_MS, then "overlay.animation.hide"
 * goes to the page, which plays the way out (the animation's length after its exit marker). Skip,
 * panic or a stopped run stop it at once during its entrance; a stopped run also stops it while it
 * stays. Hidden while still waiting for its turn, it does not play at all. A play given a length
 * (S-10 "Set a time", or the scheduler's short version) is timed instead.
 *
 * Countdowns (decision record 49): an animation whose words use {ad_left} goes with the moment they
 * count down to (`countdownTo`), and the page counts. The moment is the event's (an ad starting or
 * ending), however long the play waited for its turn; a number of the rule's own, or a test's sample,
 * counts from when it is sent. A held one leaves at zero, and does not play if that has passed.
 */
import {
  ALERT_CARD_LAYERS,
  alertLengthMs,
  ANIMATION_FEED_EVENTS,
  ANIMATION_HOLD_MAX_MS,
  ANIMATION_LANES,
  ANIMATION_MAX_BYTES,
  ANIMATION_PLAY_LIMITS,
  animationHasCard,
  animationTextVariables,
  builtInAnimation,
  builtInSound,
  CATCH_UP_EVENT,
  COUNTDOWN_VARIABLE,
  catalogueEntryFor,
  catchUpExtraMs,
  readingExtraMs,
  parseAnimationDocument,
  takesTitle,
  variationNumberSchema,
  type AnimationDocument,
  type AnimationLane,
  type AnimationPlayCard,
  type AnimationPlayPayload,
  type AnimationPlayTag,
  type BuiltInAnimation,
  type BuiltInSound,
  type SoundLayer,
  type StreamEvent,
} from "@showsteward/protocol";
import { adCountdownTo, showsTestTag, type ActionContext, type ActionDefinition } from "../engine/index.js";
import { AS_WRITTEN, type RunWords } from "../on-stream/index.js";
import { systemSchedule, type Schedule } from "../ports/index.js";
import { createDelivery, NOT_SHOWN_REASON } from "../overlay-server/index.js";
import { takeTurn, type PlayGrant, type RequestPlay } from "../scheduler/index.js";
import { publishOrThrow, widgetEvent } from "./publish.js";

export const ANIMATION_ACTION_NAME = "overlay.animation";
/** Hides the held plays of an animation (see the top of this file). */
export const ANIMATION_HIDE_ACTION_NAME = "overlay.animation.hide";

export { ANIMATION_HOLD_MAX_MS };

/** Most variables one play sends (the page's limit). */
const MAX_VARIABLES = 32;
const MAX_TEMPLATE = 500;
const VARIABLE_NAME = /^[A-Za-z0-9_]{1,32}$/;
/** Same as the protocol's animation ids. */
const ANIMATION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

export interface AnimationLines {
  /** New words for the main line; null keeps the animation's own. */
  main: string | null;
  /** New words for the second line ("" hides it); null keeps the animation's own. */
  second: string | null;
  /**
   * New words for the big line, where the animation still has the one ShowSteward's cards start with
   * (the name or the amount, takesTitle): a membership's is its tier (O-22). Left out, its own.
   */
  title?: string;
}

/** Rule params. */
export interface AnimationActionParams {
  animation: string;
  lane: AnimationLane;
  /** How long it stays, ms; null for the animation's own length. */
  durationMs: number | null;
  /** Variables for the animation's text, as templates filled from the run's variables. */
  variables: Record<string, string>;
  lines: AnimationLines;
  /** The sound (S-10 "Sound"); null for none. */
  sound: AnimationSound | null;
  /** Wait for it to finish before the rule's next action. Default true. False: "carries on without waiting" (S-17). */
  wait: boolean;
  /** For a variation's step: its own number. */
  variation?: number;
  /** For the alert's own step: the highest number any of its variations was given. */
  variationsMade?: number;
}

/**
 * "animation": the sound that comes with the animation played (each variation its own), if it has
 * one. "library": one of ShowSteward's own sounds, `id`. "file": one of the streamer's own sound
 * files in the media library, by asset id. "none": silent, keeping the volume the streamer set for
 * when they pick a sound again. Volume is 0 to 1.
 */
export type AnimationSound =
  | { source: "animation"; volume: number }
  | { source: "library"; id: string; volume: number }
  | { source: "file"; asset: string; volume: number }
  | { source: "none"; volume: number };

export interface AnimationLookups {
  /** Default: the protocol's built-in animations. */
  animations?: (id: string) => BuiltInAnimation | undefined;
  /** Default: the protocol's built-in sounds. */
  sounds?: (id: string) => BuiltInSound | undefined;
  /** The streamer's own sound files (the media library). Without it, sound files cannot be used. */
  soundFiles?: (asset: string) => { readonly asset: string; readonly name: string } | undefined;
  /**
   * The streamer's own animations, by id (the animations store). Default: none, so only the
   * built-ins can be played. A built-in with the same id is played instead.
   */
  userAnimations?: (id: string) => AnimationDocument | undefined;
}

/** An animation found by id: its catalogue entry, and its document if the page needs it sent. */
export interface FoundAnimation {
  entry: BuiltInAnimation;
  /** Null for a built-in (the page has it). */
  document: AnimationDocument | null;
}

/** Looks an animation up: the built-ins first, then the streamer's own. */
export function findAnimation(id: string, lookups: AnimationLookups = {}): FoundAnimation | undefined {
  const entry = (lookups.animations ?? builtInAnimation)(id);
  if (entry) return { entry, document: null };
  const document = lookups.userAnimations?.(id);
  return document ? { entry: catalogueEntryFor(document), document } : undefined;
}

/** Throws if a document is too big to send in a play (the feed carries at most about 1 MB a message). */
function checkSendable(document: AnimationDocument): void {
  const bytes = new TextEncoder().encode(JSON.stringify(document)).length;
  if (bytes > ANIMATION_MAX_BYTES)
    throw new Error(
      `The animation "${document.name}" is too big to send to the overlay (${Math.ceil(bytes / 1024)} KB; at most ${ANIMATION_MAX_BYTES / 1024} KB).`,
    );
}

/** Same as the protocol's asset ids. */
const ASSET_ID = /^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/;

export interface AnimationActionDeps extends AnimationLookups {
  /** Why nothing on this lane can be seen on stream now (the layout showing has no stage for it), asked when its turn comes; null when it can. */
  cannotShow?: (lane: AnimationLane) => string | null;
  /**
   * S-O03 "How long they show": the Alerts widget's length in the layout on air, ms, asked when a play on the
   * alerts lane gets its turn; null for the animation's own length. Without it, plays keep their own lengths.
   */
  alertLength?: () => number | null;
  /**
   * Decision 72: the look of the streamer's own this alert is drawn with, asked when its turn comes; null for the animation's
   * own card. Without it, every alert has that.
   */
  card?: FindCard;
  /** Publishes an event to the overlay feed. A returned `{ ok: false, error }` counts as a failure. */
  publish: (event: StreamEvent) => unknown;
  newId: () => string;
  now: () => number;
  /**
   * Lowers the music under a key (the music module's duck). Called only for a play with sound.
   * `playsWhenMuted`: the sound plays even while alert sounds are muted (it replaced a layer set to "Play anyway").
   */
  duck?: (key: string, playsWhenMuted?: boolean) => void;
  /** Brings it back, once, however the play ends. */
  restore?: (key: string) => void;
  /** Where a failing music call is reported. */
  warn?: (message: string, fields: Record<string, unknown>) => void;
  /** Waits for a turn in the lane. Without it a play starts at once (tests, previews). */
  requestPlay?: RequestPlay;
  /** The held plays, shared with the "overlay.animation.hide" action. Default: its own. */
  held?: HeldPlays;
  /** The run's words as they go on stream (O-23). Default: as they were written. */
  words?: RunWords;
}

/** A held play, now showing or waiting for its turn. */
export interface HeldPlay {
  readonly animation: string;
  readonly lane: AnimationLane;
  /** Aborted when it is hidden. */
  readonly hidden: AbortSignal;
}

/** One held play, for the code that plays it. */
export interface Hold {
  /** Aborted when it is hidden. */
  readonly hidden: AbortSignal;
  /** Hides this one only. */
  hide(): void;
  /** It has gone to the page, or its words have changed since: what to send again to a page that connects while it stays. */
  sent(play: AnimationPlayPayload): void;
  /** Takes it away again. */
  remove(): void;
}

/** The held plays the "overlay.animation" action has going, for "overlay.animation.hide". */
export interface HeldPlays {
  add(animation: string, lane: AnimationLane): Hold;
  /** The plays sent to the page that stay on screen and have not been hidden, oldest first. */
  onScreen(): AnimationPlayPayload[];
  /** Hides every held play of this animation (on this lane, if given). Returns how many. */
  hide(animation: string, lane?: AnimationLane): number;
  /** All of them, for tests and diagnostics. */
  list(): HeldPlay[];
}

export function createHeldPlays(): HeldPlays {
  interface Held extends HeldPlay {
    readonly control: AbortController;
    play: AnimationPlayPayload | null;
  }
  const plays = new Set<Held>();
  return {
    add(animation, lane) {
      const control = new AbortController();
      const held: Held = { animation, lane, control, hidden: control.signal, play: null };
      plays.add(held);
      return {
        hidden: control.signal,
        hide: () => control.abort(),
        sent: (play) => {
          held.play = play;
        },
        remove: () => void plays.delete(held),
      };
    },
    onScreen: () => [...plays].flatMap((held) => (held.play && !held.hidden.aborted ? [held.play] : [])),
    hide(animation, lane) {
      let count = 0;
      for (const play of [...plays]) {
        if (play.animation !== animation || (lane !== undefined && play.lane !== lane) || play.hidden.aborted) continue;
        play.control.abort();
        count++;
      }
      return count;
    },
    list: () => [...plays].map(({ animation, lane, hidden }) => ({ animation, lane, hidden })),
  };
}

/** What a page that has just connected is told: the plays that stay on screen, then each of them. */
export function heldPlayEvents(held: Pick<HeldPlays, "onScreen">, deps: { newId: () => string; now: () => number }): StreamEvent[] {
  const plays = held.onScreen().slice(-100);
  return [
    widgetEvent(ANIMATION_FEED_EVENTS.held, { plays: plays.map((play) => play.id) }, deps),
    ...plays.map((play) => widgetEvent(ANIMATION_FEED_EVENTS.resume, play, deps)),
  ];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function template(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length > MAX_TEMPLATE) throw new Error(`${name} must be text of up to ${MAX_TEMPLATE} characters`);
  return value;
}

/** Checks rule params. Throws an Error that says plainly what is wrong. */
export function parseAnimationParams(params: Record<string, unknown>, lookups: AnimationLookups = {}): AnimationActionParams {
  const sounds = lookups.sounds ?? builtInSound;
  const { animation, lane = "alerts", durationMs = null, variables = {}, lines = {}, sound = null, wait = true } = params;
  if (typeof wait !== "boolean") throw new Error("wait must be true or false");
  if (typeof animation !== "string" || !ANIMATION_ID.test(animation)) throw new Error("animation must be an animation id such as marquee-follow");
  if (!findAnimation(animation, lookups)) throw new Error(`there is no animation called "${animation}" in this copy of ShowSteward`);
  if (!(ANIMATION_LANES as readonly unknown[]).includes(lane)) throw new Error(`lane must be ${ANIMATION_LANES.join(" or ")}`);
  const { minDurationMs: min, maxDurationMs: max } = ANIMATION_PLAY_LIMITS;
  if (durationMs !== null && (typeof durationMs !== "number" || !Number.isInteger(durationMs) || durationMs < min || durationMs > max)) {
    throw new Error(`durationMs must be a whole number of milliseconds from ${min} to ${max}, or null for the animation's own length`);
  }
  if (!isObj(variables)) throw new Error("variables must be an object of name: template");
  const vars = Object.entries(variables);
  if (vars.length > MAX_VARIABLES) throw new Error(`variables may hold at most ${MAX_VARIABLES} names`);
  const outVars: Record<string, string> = {};
  for (const [name, value] of vars) {
    if (!VARIABLE_NAME.test(name)) throw new Error(`variable name "${name.slice(0, 40)}" must be 1 to 32 letters, digits or _`);
    outVars[name] = template(value, `variables.${name}`);
  }
  if (!isObj(lines)) throw new Error("lines must be an object with main and second");
  const line = (value: unknown, name: string): string | null => (value === undefined || value === null ? null : template(value, `lines.${name}`));
  const title = line(lines.title, "title");
  let outSound: AnimationSound | null = null;
  if (sound !== null) {
    if (!isObj(sound)) throw new Error('sound must be null, { source: "animation" }, { source: "none" }, { id, volume } or { source: "file", asset, volume }');
    const volume = sound.volume ?? 1;
    if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) throw new Error("sound.volume must be from 0 to 1");
    const source = sound.source ?? "library";
    if (source === "animation" || source === "none") outSound = { source, volume };
    else if (source === "library") {
      if (typeof sound.id !== "string") throw new Error("sound.id must name one of ShowSteward's sounds");
      if (!sounds(sound.id)) throw new Error(`there is no sound called "${sound.id.slice(0, 64)}" in this copy of ShowSteward`);
      outSound = { source, id: sound.id, volume };
    } else if (source === "file") {
      if (typeof sound.asset !== "string" || !ASSET_ID.test(sound.asset)) throw new Error("sound.asset must name a sound file in the media library");
      if (!lookups.soundFiles?.(sound.asset)) throw new Error("that sound file is no longer in the media library");
      outSound = { source, asset: sound.asset, volume };
    } else throw new Error("sound.source must be animation, library, file or none");
  }
  return {
    animation,
    lane: lane as AnimationLane,
    durationMs,
    variables: outVars,
    lines: { main: line(lines.main, "main"), second: line(lines.second, "second"), ...(typeof title === "string" ? { title } : {}) },
    sound: outSound,
    wait,
    // Never a reason not to play: a number that isn't one is as if it weren't there.
    ...some("variation", variationNumberSchema.safeParse(params.variation).data),
    ...some("variationsMade", variationNumberSchema.safeParse(params.variationsMade).data),
  };
}
const some = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };

/** What one play sends to the page, apart from its id, test flag, whether its lane plays together and its name tag. */
export type AnimationPlay = Omit<AnimationPlayPayload, "id" | "test" | "together" | "tag" | "countdownTo" | "card">;

/** A play of an alert, for finding the look of the streamer's own it is drawn with (alert-looks/). */
export interface CardAsked {
  /** The play's id: the page's reports name it. */
  readonly id: string;
  readonly ctx: Pick<ActionContext, "rule" | "event" | "test">;
  /** The number of the variation it is. */
  readonly variation?: number | undefined;
  /** False: what plays has no card for a look to take the place of. */
  readonly hasCard: boolean;
  /** The run's words as they go on stream, with the rule's own over them. */
  readonly variables: Readonly<Record<string, string>>;
}
export type FindCard = (asked: CardAsked) => AnimationPlayCard | null;

/**
 * O-05 and O-06: the name tag for a play on the effects lane that a viewer started, by using a
 * command ("tin_can_tom used !hype") or redeeming a channel point reward ("Rookwood redeemed
 * Hydrate!"). Null for anything else: alerts already say who they are for.
 */
export function playTag(lane: AnimationLane, event: Pick<StreamEvent, "type" | "payload">): AnimationPlayTag | null {
  if (lane !== "effects" || !isObj(event.payload)) return null;
  const user = event.payload.user;
  const name = isObj(user) && typeof user.displayName === "string" ? user.displayName.trim().slice(0, 64) : "";
  if (!name) return null;
  if (event.type === "chat.command" && typeof event.payload.command === "string" && event.payload.command !== "") {
    return { kind: "command", name, what: `!${event.payload.command}`.slice(0, 64) };
  }
  const reward = event.payload.reward;
  if (event.type === "twitch.reward.redeemed" && isObj(reward) && typeof reward.title === "string" && reward.title.trim() !== "") {
    return { kind: "reward", name, what: reward.title.trim().slice(0, 64) };
  }
  return null;
}

/**
 * The document without its sound layers (in groups too), for a play whose chosen sound replaces
 * them, and the first one that would have been heard: the chosen sound counts as that one (S-A09
 * "Counts as" and "When alerts are muted"). `layer` is null when it had none to hear.
 */
export function withoutSoundLayers(document: AnimationDocument): { document: AnimationDocument; layer: SoundLayer | null } {
  let layer: SoundLayer | null = null;
  const keep = <T extends { type: string }>(l: T): boolean => {
    if (l.type !== "sound") return true;
    const sound = l as unknown as SoundLayer;
    if (!layer && !sound.hidden) layer = sound;
    return false;
  };
  const layers = document.layers.filter(keep).map((l) => (l.type === "group" ? { ...l, children: l.children.filter(keep) } : l));
  return { document: { ...document, layers }, layer };
}

/** The document with nothing in it to hear: no sound layers, and its videos silent. For the layout editor's demo (decision 90). */
export function silentDocument(from: AnimationDocument): AnimationDocument {
  const { document } = withoutSoundLayers(from);
  const quiet = <T extends { type: string }>(l: T): T => (l.type === "video" ? { ...l, volume: 0 } : l);
  return { ...document, layers: document.layers.map((l) => (l.type === "group" ? { ...l, children: l.children.map(quiet) } : quiet(l))) };
}

/**
 * A video in the document lowers the music while it plays (its `duck`, decision record 59: V1's
 * command videos): one that shows, has sound and isn't set to "off".
 */
export function videoDucks(document: AnimationDocument | null): boolean {
  if (!document) return false;
  const ducks = (l: { type: string }): boolean => {
    if (l.type !== "video") return false;
    const v = l as unknown as { hidden?: boolean; volume?: number; duck?: string };
    return v.hidden !== true && (v.volume ?? 1) > 0 && v.duck !== undefined && v.duck !== "off";
  };
  return document.layers.some((l) => (l.type === "group" ? l.children.some(ducks) : ducks(l)));
}

/**
 * The play for these params and run variables: the variables the animation's words use (the
 * event's, then the rule's own over them), the new lines by layer, the length and the sound. Also
 * used for previews (`alerts.preview`), so a preview shows exactly what would be sent.
 */
export function buildAnimationPlay(
  params: AnimationActionParams,
  runVariables: Readonly<Record<string, string>>,
  render: (template: string) => string,
  lookups: AnimationLookups = {},
): { play: AnimationPlay; lengthMs: number; exitMs: number | null } {
  const found = findAnimation(params.animation, lookups);
  if (!found) throw new Error(`There is no animation called "${params.animation}" in this copy of ShowSteward.`);
  const { entry, document } = found;
  if (document) checkSendable(document);
  const text: Record<string, string> = {};
  const { main, second } = entry.lines;
  if (params.lines.main !== null && main) text[main.layer] = params.lines.main;
  if (params.lines.second !== null && second) text[second.layer] = params.lines.second;
  if (params.lines.title !== undefined && takesTitle(entry)) text[ALERT_CARD_LAYERS.title] = params.lines.title;
  const wanted = new Set([...entry.variables, ...Object.values(text).flatMap(animationTextVariables)]);
  const variables: Record<string, string> = {};
  for (const name of wanted) {
    const value = runVariables[name];
    if (value !== undefined && Object.hasOwn(runVariables, name)) variables[name] = value.slice(0, MAX_TEMPLATE);
  }
  for (const [name, value] of Object.entries(params.variables)) variables[name] = render(value).slice(0, MAX_TEMPLATE);
  const names = Object.keys(variables);
  if (names.length > MAX_VARIABLES) for (const name of names.slice(MAX_VARIABLES)) delete variables[name];
  const soundId = params.sound?.source === "library" ? params.sound.id : params.sound?.source === "animation" ? entry.sound : null;
  const asset = params.sound?.source === "file" ? params.sound.asset : soundId ? (lookups.sounds ?? builtInSound)(soundId)?.asset : undefined;
  // A chosen sound (or "No sound") plays instead of the animation's own sound layers.
  const replaced = params.sound && params.sound.source !== "animation" && document ? withoutSoundLayers(document) : null;
  const counts = replaced?.layer ? { bus: replaced.layer.bus, whenMuted: replaced.layer.whenMuted } : {};
  return {
    play: {
      animation: entry.id,
      document: replaced ? replaced.document : document,
      first: false,
      lane: params.lane,
      variables,
      text,
      durationMs: params.durationMs,
      // The overlay page loads it from the asset store at /assets/<asset>.
      sound: asset && params.sound ? { asset, volume: params.sound.volume, ...counts } : null,
    },
    lengthMs: params.durationMs ?? entry.durationMs,
    exitMs: entry.exitMs ?? null,
  };
}

/** What a play's {ad_left} counts down to: `endsAt`, else its own number of seconds from now; null when its words have none. */
export function countdownTo(variables: Readonly<Record<string, string>>, endsAt: number | null, now: number): number | null {
  const own = variables[COUNTDOWN_VARIABLE];
  if (own === undefined) return null;
  return endsAt ?? (/^\d{1,4}$/.test(own.trim()) ? now + Number(own) * 1000 : null);
}

/** Longest a held play stays: an hour, or until its countdown is over. */
export const holdMs = (play: Pick<AnimationPlayPayload, "countdownTo">, now: number): number =>
  play.countdownTo === null ? ANIMATION_HOLD_MAX_MS : Math.min(ANIMATION_HOLD_MAX_MS, Math.max(0, play.countdownTo - now));

/** "a, b, c and 4 more": the names of a bundle of follows, for {user}. */
export function bundleNames(names: readonly string[], count: number, shown = 3): string {
  const list = names.slice(0, shown);
  const more = count - list.length;
  if (list.length === 0) return `${count} people`;
  if (more <= 0) return list.length === 1 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1] ?? ""}`;
  return `${list.join(", ")} and ${more} more`;
}

/** What the queue view calls a play: the rule's name, and who it is for. */
export function playLabel(ctx: Pick<ActionContext, "rule" | "variables" | "event">): string {
  // D-28: "Playing: Catch-up · 8 alerts".
  if (ctx.event.type === CATCH_UP_EVENT) {
    const n = Number(ctx.variables.total ?? "0");
    return `Catch-up · ${n} ${n === 1 ? "alert" : "alerts"}`;
  }
  const who = ctx.event.type.startsWith("chat.") || ctx.variables.user === undefined || ctx.variables.user === "Anonymous" ? "" : ` · ${ctx.variables.user}`;
  return `${ctx.rule.name}${who}`.slice(0, 120);
}

const COUNTED_OUT = "Its countdown was over before its turn came, so it did not play.";

export function createAnimationAction(deps: AnimationActionDeps): ActionDefinition<AnimationActionParams> {
  const lookups: AnimationLookups = {
    ...(deps.animations ? { animations: deps.animations } : {}),
    ...(deps.sounds ? { sounds: deps.sounds } : {}),
    ...(deps.soundFiles ? { soundFiles: deps.soundFiles } : {}),
    ...(deps.userAnimations ? { userAnimations: deps.userAnimations } : {}),
  };
  const held = deps.held ?? createHeldPlays();
  const words = deps.words ?? AS_WRITTEN;
  const deliver = createDelivery(deps.now);
  const music = (port: ((key: string) => void) | undefined, key: string, what: string) => {
    try {
      port?.(key);
    } catch (err) {
      deps.warn?.(`could not ${what} the music`, { error: err instanceof Error ? err.message : String(err) });
    }
  };

  /**
   * S-O03: the length a play on the alerts lane goes with, by alertLengthMs: its own (S-10 "Set a time"),
   * else the Alerts widget's in the layout on air ("How long they show"), else the animation's own. Asked
   * when the turn comes, so a change of scene or of the setting while it waits is what counts.
   */
  const withAlertLength = (params: AnimationActionParams): AnimationActionParams => {
    if (params.durationMs !== null || params.lane !== "alerts" || !deps.alertLength) return params;
    const entry = findAnimation(params.animation, lookups)?.entry;
    if (!entry) return params;
    const durationMs = alertLengthMs(params.durationMs, deps.alertLength(), entry);
    return durationMs === params.durationMs ? params : { ...params, durationMs };
  };

  /**
   * Plays once the turn is given. Resolves when it has gone, or, for a held play (`hold`, from
   * HeldPlays), once its entrance is over: `stays` then resolves when it has gone. `shown` is false
   * when no overlay page got it.
   */
  async function play(
    asked: AnimationActionParams,
    ctx: ActionContext,
    grant: PlayGrant | null,
    stop: AbortSignal,
    hold: Hold | null,
  ): Promise<{ stays: Promise<void> | null; shown: boolean; over?: true }> {
    // A length from the layout counts as a set time: no extra for a catch-up or a long message.
    const params = withAlertLength(asked);
    /** The play with its words as they go on stream now. */
    const worded = () => {
      const run = words.of(ctx);
      let { variables } = run;
      if (grant?.bundle) {
        const { names, count } = grant.bundle;
        variables = { ...variables, user: bundleNames(names.map(words.name), count), count: String(count) };
      }
      // O-05 and O-06: "tin_can_tom used !hype" in the corner, on the page's chosen look.
      return { ...buildAnimationPlay(params, variables, (text) => run.render(text), lookups), tag: playTag(params.lane, run.event), run: variables };
    };
    const built = worded();
    let { lengthMs } = built;
    // O-09: a catch-up of four or more kinds stays two seconds longer, when it plays at its own length.
    const longer =
      ctx.event.type === CATCH_UP_EVENT && params.durationMs === null && findAnimation(params.animation, lookups)?.entry.lengthAdjustable === true
        ? catchUpExtraMs(Number(ctx.variables.kinds ?? "0"))
        : 0;
    // O-02: a long message on the card (a donation's, a cheer's, a reward's words) is given time to be read.
    const reading =
      params.durationMs === null && longer === 0 && findAnimation(params.animation, lookups)?.entry.lengthAdjustable === true
        ? readingExtraMs(built.play.variables.message ?? built.play.variables.input ?? "")
        : 0;
    lengthMs = Math.min(ANIMATION_PLAY_LIMITS.maxDurationMs, lengthMs + longer + reading);
    const shortened = grant?.short === true;
    if (shortened) lengthMs = Math.max(ANIMATION_PLAY_LIMITS.minDurationMs, Math.round(lengthMs / 2));
    const ownCount = Object.hasOwn(params.variables, COUNTDOWN_VARIABLE);
    const counts = countdownTo(built.play.variables, ownCount ? null : adCountdownTo(ctx.event), deps.now());
    if (hold && counts !== null && counts <= deps.now()) return { stays: null, shown: true, over: true };
    const id = deps.newId();
    const entry = findAnimation(params.animation, lookups)?.entry;
    const cardOf = (now: ReturnType<typeof worded>): AnimationPlayCard | null => {
      if (!deps.card || !entry || params.lane !== "alerts") return null;
      try {
        // Its rule's own words count here too: "Show what the viewer wrote" off leaves them blank in the look as well.
        return deps.card({ id, ctx, variation: params.variation, hasCard: animationHasCard(entry), variables: { ...now.run, ...now.play.variables } });
      } catch (err) {
        deps.warn?.("could not find what an alert's card says, so it is worked out from its animation", {
          error: err instanceof Error ? err.message : String(err),
        });
        return null;
      }
    };
    const card = cardOf(built);
    let payload: AnimationPlayPayload = {
      id,
      ...built.play,
      countdownTo: counts,
      ...(shortened || longer > 0 || reading > 0 ? { durationMs: lengthMs } : {}),
      // S-18 "Together": the lane lets several play at once, so the page plays it on top of the others.
      together: grant?.together ?? false,
      test: showsTestTag(ctx),
      tag: built.tag,
      ...(card ? { card } : {}),
    };
    // Held: for its own length only (a set time or a short version is timed).
    const exitMs = built.exitMs;
    const kept = payload.durationMs === null && exitMs !== null ? hold : null;
    const send = (): unknown => publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.play, payload, deps));
    const until = hold ? AbortSignal.any([stop, hold.hidden]) : stop;
    let onPage = false;
    // "Cover swear words" switched while it waits for a page or is on screen: the page changes its words where they stand.
    const stopWatch = words.subscribe(() => {
      const again = worded();
      const { play, tag } = again;
      // The look stays the one it started with: only its words change.
      const values = payload.card && (cardOf(again)?.values ?? payload.card.values);
      if (JSON.stringify([play.variables, tag, values]) === JSON.stringify([payload.variables, payload.tag, payload.card?.values])) return;
      payload = { ...payload, variables: play.variables, tag, ...(payload.card && values ? { card: { ...payload.card, values } } : {}) };
      if (!onPage) return;
      kept?.sent(payload);
      deps.publish(widgetEvent(ANIMATION_FEED_EVENTS.words, { id: payload.id, variables: payload.variables, tag, ...(values ? { values } : {}) }, deps));
    });
    let stays: Promise<void> | null = null;
    try {
      if (!(await deliver(send, (ms, signal) => ctx.sleepWith(ms, signal), until))) return { stays, shown: until.aborted };
      onPage = true;
      kept?.sent(payload);
      const duckKey = (payload.sound || videoDucks(payload.document)) && (grant?.duck ?? true) ? `animation:${payload.id}` : null;
      if (duckKey) music((key) => deps.duck?.(key, payload.sound?.whenMuted === "play"), duckKey, "lower");
      let finished: boolean;
      try {
        // Held: its entrance, up to the exit marker (cut short by a hide, which skips to the marker).
        finished = await sleepUnless(ctx, kept && exitMs !== null ? exitMs : lengthMs, kept ? AbortSignal.any([stop, kept.hidden]) : stop);
      } finally {
        if (duckKey) music(deps.restore, duckKey, "restore");
      }
      if (kept && exitMs !== null && !stop.aborted) stays = stay(ctx, payload, Math.max(0, lengthMs - exitMs), kept).finally(stopWatch);
      else if (!finished) publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.stop, { id: payload.id }, deps));
      return { stays, shown: true };
    } finally {
      if (!stays) stopWatch();
    }
  }

  /**
   * A held play on screen after its entrance, without a lane turn: until it is hidden, its countdown
   * is over, or for at most an hour, then the way out. A stopped run takes it off at once.
   */
  async function stay(ctx: ActionContext, payload: AnimationPlayPayload, wayOutMs: number, hold: Hold): Promise<void> {
    const { id } = payload;
    const stop = ctx.runSignal;
    await sleepUnless(ctx, holdMs(payload, deps.now()), AbortSignal.any([stop, hold.hidden]));
    // On its way out from here, however it came to it: a page that connects now does not get it back.
    hold.hide();
    let finished = false;
    if (!stop.aborted) {
      publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.hide, { id }, deps));
      finished = await sleepUnless(ctx, wayOutMs, stop);
    }
    if (!finished) publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.stop, { id }, deps));
  }

  /** Waits for the turn and plays. Returns a note for the run's step list. */
  async function turnAndPlay(params: AnimationActionParams, ctx: ActionContext, signal: AbortSignal): Promise<string | null> {
    // A held play is known from now, so a hide while it waits for its turn takes it out.
    const found = params.durationMs === null ? findAnimation(params.animation, lookups) : undefined;
    const hold = found?.entry.untilHidden ? held.add(found.entry.id, params.lane) : null;
    let stays: Promise<void> | null = null;
    /** A held play stays on screen after its turn: it is a held play until it has gone. */
    const staying = (): string => {
      const kept = hold;
      void stays?.then(
        () => kept?.remove(),
        (err: unknown) => {
          kept?.remove();
          ctx.logger.warn("a held animation could not be hidden", { rule: ctx.rule.id, error: err instanceof Error ? err.message : String(err) });
        },
      );
      return "On screen until it is hidden.";
    };
    try {
      if (!deps.requestPlay) {
        const unseen = deps.cannotShow?.(params.lane);
        if (unseen) return unseen;
        const played = await play(params, ctx, null, signal, hold);
        if (!played.shown) return NOT_SHOWN_REASON;
        if (played.over) return COUNTED_OUT;
        stays = played.stays;
        return stays ? staying() : null;
      }
      const waitSignal = hold ? AbortSignal.any([signal, hold.hidden]) : signal;
      const answer = await takeTurn(deps.requestPlay, ctx, { lane: params.lane, label: playLabel(ctx), signal: waitSignal });
      if (!answer.ok) return hold?.hidden.aborted && !signal.aborted ? "It was hidden before its turn came, so it did not play." : answer.reason;
      if (hold?.hidden.aborted) {
        answer.grant.release();
        return "It was hidden before its turn came, so it did not play.";
      }
      // No sound and no dip in the music either: the alert is kept for a replay (decision record 47).
      const unseen = deps.cannotShow?.(params.lane);
      if (unseen) {
        answer.grant.release(unseen);
        return unseen;
      }
      const stop = AbortSignal.any([signal, answer.grant.signal]);
      let missed: string | undefined;
      let over = false;
      try {
        const played = await play(params, ctx, answer.grant, stop, hold);
        stays = played.stays;
        over = played.over === true;
        if (!played.shown) missed = NOT_SHOWN_REASON;
      } finally {
        // Held: the lane is free once its entrance is over.
        answer.grant.release(missed);
      }
      if (missed) return missed;
      if (over) return COUNTED_OUT;
      if (stays) return staying();
      if (answer.grant.bundle) return `Played once for ${answer.grant.bundle.count} follows.`;
      return answer.grant.short ? "It waited too long, so a short version played." : null;
    } finally {
      if (!stays) hold?.remove();
    }
  }

  return {
    name: ANIMATION_ACTION_NAME,
    label: "Play an animation on the overlay",
    // The longest hold and play. Waiting for its turn is not counted: the scheduler decides how long that may take.
    timeoutMs: ANIMATION_HOLD_MAX_MS + ANIMATION_PLAY_LIMITS.maxDurationMs + 5000,
    outsideEffects: false,
    parse: (params) => parseAnimationParams(params, lookups),
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      if (!params.wait) {
        // "Carries on without waiting": the rule goes on; this waits and plays by itself until the run is stopped.
        void turnAndPlay(params, ctx, ctx.runSignal).then(
          (note) => (note ? ctx.logger.info("a play that did not wait ended", { rule: ctx.rule.id, note }) : undefined),
          (err: unknown) => ctx.logger.warn("a play that did not wait failed", { rule: ctx.rule.id, error: err instanceof Error ? err.message : String(err) }),
        );
        ctx.note("Carries on without waiting.");
        return;
      }
      const note = await turnAndPlay(params, ctx, ctx.signal);
      if (note) ctx.note(note);
    },
  };
}

/** "overlay.animation.hide" rule params. */
export interface AnimationHideParams {
  animation: string;
  /** Only its plays on this lane; null for any. */
  lane: AnimationLane | null;
}

/** Checks "overlay.animation.hide" params. Throws an Error that says plainly what is wrong. */
export function parseAnimationHideParams(params: Record<string, unknown>, lookups: AnimationLookups = {}): AnimationHideParams {
  const { animation, lane = null } = params;
  if (typeof animation !== "string" || !ANIMATION_ID.test(animation)) throw new Error("animation must be an animation id such as my-lower-third");
  if (!findAnimation(animation, lookups)) throw new Error(`there is no animation called "${animation}" in this copy of ShowSteward`);
  if (lane !== null && !(ANIMATION_LANES as readonly unknown[]).includes(lane))
    throw new Error(`lane must be ${ANIMATION_LANES.join(" or ")}, or left out for any`);
  return { animation, lane: lane as AnimationLane | null };
}

/**
 * The "overlay.animation.hide" action: every held play of the animation (S-A02 Lower third) now
 * on screen leaves, playing its way out, and one still waiting for its turn does not play. Its
 * own "overlay.animation" action sends the hide to the page and carries on to the end.
 */
export function createAnimationHideAction(deps: AnimationLookups & { held: HeldPlays }): ActionDefinition<AnimationHideParams> {
  const lookups: AnimationLookups = {
    ...(deps.animations ? { animations: deps.animations } : {}),
    ...(deps.userAnimations ? { userAnimations: deps.userAnimations } : {}),
  };
  return {
    name: ANIMATION_HIDE_ACTION_NAME,
    label: "Hide an animation that stays until hidden",
    outsideEffects: false,
    parse: (params) => parseAnimationHideParams(params, lookups),
    run(params, ctx) {
      const count = deps.held.hide(params.animation, params.lane ?? undefined);
      ctx.note(count === 0 ? "It was not on screen, so there was nothing to hide." : count === 1 ? "Hidden." : `Hid ${count} plays of it.`);
    },
  };
}

/** S-A12 "Send to OBS as a test": the animation, its words and where it plays. */
export interface AnimationTestRequest {
  /** The document as the Studio has it, saved or not; checked here (older versions are brought up to date). */
  document: unknown;
  /** Default "alerts". */
  lane?: AnimationLane;
  /** Words for its {variables}. Default: the document's own samples. */
  variables?: Record<string, string>;
  /** S-O04 "Name tag": who the corner tag names while it plays. Default none. */
  tag?: AnimationPlayTag;
}

export interface AnimationTestSent {
  /** The play's id (stop it with an "overlay.animation.stop" for this id). */
  id: string;
  /** How long it plays, ms. */
  lengthMs: number;
  /** It stays on screen until it is hidden (held plays given, and an animation that stays until hidden). */
  holds: boolean;
}

/** What a Studio test needs to hold like the real thing. */
export interface TestHoldDeps extends Pick<AnimationActionDeps, "publish" | "newId" | "now"> {
  /** The held plays the "overlay.animation" action shares with "overlay.animation.hide" and `animations.hide`. */
  held: HeldPlays;
  /** For the hour a held test may stay. Default: real timers. */
  schedule?: Schedule;
}

/**
 * A test play of an animation that stays until hidden, sent with no length, is held like the real
 * thing: it counts as a held play of its animation, so a hide (`animations.hide`, or the
 * "overlay.animation.hide" action) sends the page "overlay.animation.hide" for it. After an hour, or
 * when its countdown is over, it is hidden by itself.
 */
export function holdTestPlay(deps: TestHoldDeps, play: AnimationPlayPayload): void {
  const hold = deps.held.add(play.animation, play.lane);
  hold.sent(play);
  const cancel = (deps.schedule ?? systemSchedule)(() => hold.hide(), holdMs(play, deps.now()));
  hold.hidden.addEventListener(
    "abort",
    () => {
      cancel();
      hold.remove();
      try {
        publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.hide, { id: play.id }, deps));
      } catch {
        // The overlay has gone, and the play with it.
      }
    },
    { once: true },
  );
}

/**
 * Plays a document on the overlay once as a test (S-A12): at once, ahead of anything waiting on
 * the page, marked as a test, nothing sent to Twitch and nothing counted. Throws an Error that
 * says plainly what is wrong (a document that is not valid, too big, or a feed that refused it).
 */
export function sendAnimationTest(
  deps: Pick<AnimationActionDeps, "publish" | "newId" | "now"> & Partial<Pick<TestHoldDeps, "held" | "schedule">>,
  request: AnimationTestRequest,
): AnimationTestSent {
  const parsed = parseAnimationDocument(request.document);
  if (!parsed.ok) throw new Error(parsed.error);
  const document = parsed.value;
  checkSendable(document);
  const lane = request.lane ?? "alerts";
  if (!(ANIMATION_LANES as readonly unknown[]).includes(lane)) throw new Error(`lane must be ${ANIMATION_LANES.join(" or ")}`);
  const variables: Record<string, string> = {};
  for (const [name, value] of Object.entries(request.variables ?? document.samples).slice(0, MAX_VARIABLES)) {
    if (VARIABLE_NAME.test(name) && typeof value === "string") variables[name] = value.slice(0, MAX_TEMPLATE);
  }
  const holds = document.untilHidden && deps.held !== undefined;
  const payload: AnimationPlayPayload = {
    id: deps.newId(),
    animation: document.id,
    document,
    first: true,
    together: false,
    lane,
    variables,
    countdownTo: countdownTo(variables, null, deps.now()),
    text: {},
    // One that stays until hidden holds like the real thing when it can be hidden; otherwise it plays straight through.
    durationMs:
      document.untilHidden && !holds ? Math.max(ANIMATION_PLAY_LIMITS.minDurationMs, Math.min(ANIMATION_PLAY_LIMITS.maxDurationMs, document.durationMs)) : null,
    sound: null,
    test: true,
    tag: request.tag ?? null,
  };
  publishOrThrow(deps.publish, widgetEvent(ANIMATION_FEED_EVENTS.play, payload, deps));
  if (holds && deps.held) holdTestPlay({ ...deps, held: deps.held }, payload);
  return { id: payload.id, lengthMs: document.durationMs, holds };
}

/** Sleeps on the run's schedule, cut short by `stop` as well as by the action's own signal. */
async function sleepUnless(ctx: ActionContext, ms: number, stop: AbortSignal): Promise<boolean> {
  if (stop.aborted) return false;
  return ctx.sleepWith(ms, stop);
}
