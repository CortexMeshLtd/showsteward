/**
 * The one runner for the action list (protocol remote-actions.ts): hotkeys, the Remote API (decks,
 * the Stream Deck plugin) and, later, the MCP server all run actions here, so an action does the
 * same thing from everywhere and says what happened in the same words.
 *
 * Each action goes through the same Core methods and rule actions the dashboard and rules use,
 * with the same checks: a press of the streamer's own, never a test run. Nothing here talks to
 * Twitch or OBS itself except "Snooze the next ad", through the Helix client like the rest.
 * Window actions ("Show or hide the dashboard") belong to the window process and are refused here.
 *
 * - An answer never waits long: a deck gives up on a slow one and would press again. A clip or an
 *   instant replay answers once it has started ("Clip asked for"), and anything else that is still
 *   going after a few seconds says so; how it went is then told to `report` (Activity).
 * - A toggle with `on` ends that way whatever it was before, so a late press never turns it back.
 * - "Hold to lower music" belongs to the client holding it and ends with it (holds.ts).
 */
import { randomUUID } from "node:crypto";
import {
  DEFAULT_GAME_LAYOUT_TARGET,
  DEFAULT_LAYOUT_GROUP_NAME,
  REMOTE_ACTION_GROUP_LABELS,
  isWindowAction,
  mixerActionParts,
  remoteAction,
  remoteInputProblem,
  type AppContract,
  type ChatModes,
  type GamesResult,
  type GiveawaysResult,
  type MethodName,
  type MethodParamsInput,
  type MethodResult,
  panicIsOn,
  panicIsSetOff,
  type PanicState,
  type RemoteActionCall,
  type RemoteActionId,
  type RemoteActionResult,
  type RemoteOrigin,
  secondsWords,
  type StreamEvent,
} from "@showsteward/protocol";
import type { ActionContext, ActionRegistry, AgainHow } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Pressed, Shows } from "../shows/index.js";
import type { GiveawayActor, Giveaways } from "../giveaways/index.js";
import type { Mixer } from "../mixer/index.js";
import { NOTHING_PLAYED, playsNow } from "../music/index.js";
import { createHolds, type Holds } from "./holds.js";

type MixerAction = NonNullable<ReturnType<typeof mixerActionParts>>;
type GiveawayAction = "giveaways.run" | "giveaways.close" | "giveaways.draw" | "giveaways.accept" | "giveaways.redraw" | "giveaways.pick";

/** Calls one of the Core's own methods, checked as a window's call is. Throws with the Core's words. */
export type CallCore = <M extends MethodName<AppContract>>(method: M, params: MethodParamsInput<AppContract, M>) => Promise<MethodResult<AppContract, M>>;

/**
 * The music player's controls the actions use (../music). The player's volumes are 0 to 1; the
 * action list's (sliders, "Stream volume up") are 0 to 100, so the runner converts both ways.
 */
export interface RunnerMusic {
  state(): { nowPlaying: { status: string }; playingFrom: "queue" | "web"; settings: { streamVolume: number }; playlists: { id: string; name: string }[] };
  /** It plays, or will once its song has loaded. */
  isPlaying(): boolean;
  play(): Promise<void>;
  pause(): void;
  next(): Promise<void>;
  previous(): Promise<void>;
  /** Excludes the track playing and goes on to the next (S-M18). Returns which it was, or why not in plain words. */
  excludeCurrent(): { track: { title: string } } | { why: string };
  /** `fraction`: 0 to 1. */
  setVolumeFraction(output: "stream" | "listen", fraction: number): void;
  duck(reason?: string, options?: { always?: boolean }): void;
  restore(reason?: string): void;
  /** Returns why it would not play, or null. */
  playPlaylist(id: string): Promise<string | null | void>;
}

export interface RunnerOverlay {
  /** Why it can't run as it is (the widget or the layout has gone), in plain words; null when it can. */
  problem(widget: string, layout: string | null): string | null;
  /** `elsewhere`: nothing was done, as it is only in layouts that aren't in use now (decision 77), in plain words. */
  turnWidget(
    id: string,
    layout: string | null,
    to: "on" | "off" | "toggle",
    forMs: number | null,
  ): Promise<{ shown: boolean; changed: boolean; elsewhere?: string }>;
  turnWhole(to: "on" | "off" | "toggle", forMs: number | null): { shown: boolean; changed: boolean };
  hiddenBy(): "panic" | "rule" | null;
  /** What the widget is called ("Chat", "Goal: Nether fund"). */
  widgetName(id: string): string | null;
}

export interface RemoteRunnerDeps {
  call: CallCore;
  /** A rule (command, timer, custom rule) by id. */
  rule: (id: string) => { id: string; name: string; enabled: boolean } | null;
  /** The engine's "Run now": a rule starts as if pressed on the dashboard, from a deck or a hotkey. */
  fire: (ruleId: string, from: "deck" | "hotkey", app?: string) => { ok: true } | { ok: false; error: string };
  /** D-28: hold alerts, and let them go as S-18 says (catch-up or one by one). */
  catchUp: { hold(): boolean; release(): { total: number; test: number; summary: string | null; note: string | null } };
  music: RunnerMusic;
  /** The panic button (../panic). A hotkey's first press only arms it, unless S-33 says once. */
  panic: {
    state(): PanicState;
    press(from: "deck"): PanicState;
    pressHotkey(): PanicState;
    undo(from: "hotkey" | "deck"): PanicState;
  };
  /** The running order (../shows). What it has to ask, it asks in its own window. */
  shows: Pick<Shows, "startShow" | "next" | "back" | "endShow" | "state">;
  /** The warnings (D-45): "Warnings" opens the dashboard, where the strip says what is wrong; "I'm being quiet". */
  warnings: { show(): string; quiet(): Promise<unknown> };
  /**
   * "Show or hide a widget" and "Hide or show the whole overlay" (decision record 48): the same overlay methods and
   * check as the rule step. `turn` "on" shows; `forMs` puts it back after that long.
   */
  overlay: RunnerOverlay;
  /** The rule actions (clip, marker, shout-out, filters, chapters, instant replay, effects). */
  registry: Pick<ActionRegistry, "get">;
  /** A rehearsal runs (D-47): what a press sets going now is the rehearsal's, and ends with it. */
  rehearsing: () => boolean;
  /** The last raid that arrived, for "Shout out the last raider". */
  lastRaid: () => StreamEvent | null;
  /** "Snooze the next ad": Twitch's words for what happened. */
  snoozeAd: () => Promise<string>;
  /** How an action went that had not finished when it was answered, for Activity. */
  report?: (outcome: LateOutcome) => void;
  holds?: Holds;
  /** Giveaways (decision 68): Run, Close entries, Draw, Accept, Draw again, Pick someone in chat now. */
  giveaways?: Pick<Giveaways, "state" | "run" | "close" | "draw" | "accept" | "redraw" | "pick">;
  /** Start a Coins raffle (games.ts); `pot` null is the raffle's own. */
  raffle?: (params: { pot: number | null; seconds: number | null }, by: GiveawayActor) => Promise<GamesResult>;
  /** The mixer (decision 81): a sound's volume and mute. */
  mixer?: Pick<Mixer, "state" | "update"> | null;
  /** Tests pass their own timer. */
  wait?: (ms: number) => Promise<void>;
  clock: Clock;
  logger: Logger;
}

/** An action that finished after its press was answered. */
export interface LateOutcome {
  action: RemoteActionId;
  ok: boolean;
  /** What was done ("Clip made"), or why it didn't work. */
  text: string;
  from: RemoteOrigin;
  app?: string;
}

export interface RemoteRunner {
  /**
   * `app`: ShowSteward's own plugin that asked ("Loupedeck"), for Activity and the log. `client`: who is
   * asking, for holds; without it, everything from one surface is one client.
   */
  run(call: RemoteActionCall, from: RemoteOrigin, app?: string, client?: string): Promise<RemoteActionResult>;
  /** A client's last feed closed, or its key was revoked: what it was holding ends. */
  clientGone(client: string): void;
  /** "Hold to lower music" is held now (the state feed's `music.lowered`). */
  lowered(): boolean;
}

/** A failure to report as it is (plain words). */
class Refused extends Error {}

const ORIGIN_WORDS: Readonly<Record<RemoteOrigin, string>> = { hotkey: "A hotkey", deck: "A deck button", api: "A remote control" };
const LOWER_KEY = "remote-lower";
/**
 * Actions that take many seconds (Twitch takes up to a minute over a clip; a replay is saved, waits its
 * turn and plays): answered once started. `report` false: the action writes its own Activity lines.
 */
const LONG_ACTIONS: Partial<Record<RemoteActionId, { started: string; report: boolean }>> = {
  "twitch.clip": { started: "Clip asked for", report: true },
  "obs.replay": { started: "Replay asked for", report: false },
};
/** How long a long action may take to refuse ("You are not live") before it counts as started. */
const LONG_STARTED_MS = 1_500;
/** The longest any answer waits, well inside the 5 seconds older plugins give up after. */
const ANSWER_MS = 4_000;
const defaultWait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms).unref?.();
  });
const VOLUME_STEP = 5;
const DEFAULT_UNMUTE_VOLUME = 50;

/** The player's 0 to 1 volume as the action list's 0 to 100. */
export const volumePercent = (volume: number): number => Math.max(0, Math.min(100, Math.round(volume * 100)));

export function createRemoteRunner(deps: RemoteRunnerDeps): RemoteRunner {
  const log = deps.logger.child("remote-actions");
  const now = (): number => deps.clock.now().getTime();
  /** "Mute music" remembers the level it muted from. */
  let mutedFrom: number | null = null;
  const holds = deps.holds ?? createHolds();
  const wait = deps.wait ?? defaultWait;

  /** The last press on each of the mixer's sounds: the next waits for it, so two quick presses of Louder are two steps. */
  const mixing = new Map<string, Promise<unknown>>();

  /** Decision 81: Louder, Quieter, a slider's or a dial's volume, and Mute, for one of the mixer's sounds: on the stream, or in the headphones. */
  function mix({ does, ears }: MixerAction, target: string, value: number | undefined, on: boolean | undefined): Promise<string> {
    const mixer = deps.mixer;
    if (!mixer) throw new Refused("That isn't available in this copy of ShowSteward.");
    const step = async (): Promise<string> => {
      const state = mixer.state();
      if (!state.supported) throw new Refused(state.why ?? "The mixer doesn't work on this computer.");
      if (!state.on) throw new Refused("The mixer is off.");
      const sound = state.channels.find((c) => c.id === target);
      if (!sound) throw new Refused("That sound has been taken out of the mixer. Choose another.");
      const { volume, muted } = ears ? sound.ears : sound;
      const where = ears ? " in your headphones" : "";
      const change = async (to: { volume: number; muted: boolean }) => {
        const now = await mixer.update({ id: sound.id, change: ears ? { ears: to } : to.muted === muted ? { volume: to.volume } : { muted: to.muted } });
        return ears ? now.ears : now;
      };
      if (does === "mute") {
        if (on === muted) return `${sound.name} is already ${muted ? "muted" : "on"}${where}`;
        return `${sound.name} ${(await change({ volume, muted: !muted })).muted ? "muted" : "on"}${where}`;
      }
      const wants = does === "volume" ? Math.round(value ?? 0) : volume + (does === "louder" ? VOLUME_STEP : -VOLUME_STEP);
      const level = Math.max(0, Math.min(100, wants));
      const is = level === volume ? volume : (await change({ volume: level, muted })).volume;
      return `${sound.name} volume ${is}${where}${muted ? ", still muted" : ""}`;
    };
    const before = mixing.get(target) ?? Promise.resolve();
    const done = before.then(step, step);
    mixing.set(target, done);
    void done
      .catch(() => undefined)
      .then(() => {
        if (mixing.get(target) === done) mixing.delete(target);
      });
    return done;
  }

  /** Runs one of the rules' actions once, as a press: never a test, its notes returned. A press while rehearsing is the rehearsal's (lesson 138). */
  async function runRegistered(
    name: string,
    params: Record<string, unknown>,
    from: RemoteOrigin,
    app: string | undefined,
    event?: StreamEvent,
    how: AgainHow & { runId?: string } = { test: false, ...(deps.rehearsing() ? { rehearsal: true } : {}) },
  ): Promise<string[]> {
    const definition = deps.registry.get(name);
    if (!definition) throw new Refused("That isn't available in this copy of ShowSteward.");
    let parsed: unknown;
    try {
      parsed = definition.parse(params);
    } catch (err) {
      throw new Refused(err instanceof Error ? err.message : String(err));
    }
    const notes: string[] = [];
    const controller = new AbortController();
    const startLimit = () => setTimeout(() => controller.abort(), definition.timeoutMs ?? 60_000);
    let timer = startLimit();
    let over = false;
    const sleepWith = (ms: number, signal: AbortSignal): Promise<boolean> =>
      new Promise((resolve) => {
        if (signal.aborted) return resolve(false);
        const t = setTimeout(() => resolve(true), ms);
        signal.addEventListener("abort", () => (clearTimeout(t), resolve(false)), { once: true });
      });
    const ctx: ActionContext = {
      runId: how.runId ?? randomUUID(),
      event: event ?? { id: randomUUID(), type: "manual.fired", timestamp: now(), source: "manual", payload: { from: from === "hotkey" ? "hotkey" : "deck" } },
      rule: { id: `remote-${name}`, name: app ?? ORIGIN_WORDS[from], kind: "custom" },
      test: how.test,
      ...(how.replay ? { replay: true } : {}),
      ...(how.rehearsal ? { rehearsal: true } : {}),
      again: (next) => {
        const runId = randomUUID();
        runRegistered(name, params, from, app, ctx.event, { ...next, runId }).catch((err: unknown) =>
          log.warn("a deck's play was not replayed", { action: name, error: err instanceof Error ? err.message : String(err) }),
        );
        return { fired: true, runId };
      },
      signal: controller.signal,
      runSignal: controller.signal,
      variables: {},
      render: (template) => template,
      sleep: (ms) => sleepWith(ms, controller.signal),
      sleepWith,
      now,
      logger: log,
      chain: [],
      // As in the rule engine: waiting for a turn on stream is not counted.
      whileQueued: async (turn) => {
        clearTimeout(timer);
        try {
          return await turn;
        } finally {
          if (!over) timer = startLimit();
        }
      },
      note: (text) => void notes.push(text),
      setVariable: () => undefined,
    };
    try {
      await definition.run(parsed, ctx);
    } finally {
      over = true;
      clearTimeout(timer);
    }
    return notes;
  }

  const lane = async () => (await deps.call("queues.getState", {})).lanes.find((l) => l.id === "alerts") ?? null;

  async function chatMode(change: (modes: ChatModes) => Partial<ChatModes>): Promise<string> {
    const current = await deps.call("chat.getSettings", {});
    if (!current.modes) throw new Refused(current.reason ?? "The chat modes aren't known yet. Connect Twitch first.");
    const result = await deps.call("chat.moderate", { action: "modes", modes: change(current.modes) });
    if (!result.ok) throw new Refused(result.reason);
    return result.done;
  }

  function runRule(id: string, from: RemoteOrigin, app: string | undefined, what: string): string {
    const rule = deps.rule(id);
    if (!rule) throw new Refused(`That ${what} has been deleted. Choose another.`);
    if (!rule.enabled) throw new Refused(`"${rule.name}" is switched off. Switch it on to run it.`);
    const fired = deps.fire(rule.id, from === "hotkey" ? "hotkey" : "deck", app);
    if (!fired.ok) throw new Refused(`"${rule.name}" did not run: ${fired.error}`);
    return what === "command" ? `Ran ${rule.name}` : `Ran "${rule.name}"`;
  }

  async function counter(op: "add" | "subtract" | "set" | "reset", id: string, value: number | undefined, from: RemoteOrigin): Promise<string> {
    const via = from === "hotkey" ? "hotkey" : "deck";
    const params =
      op === "set"
        ? { id, op, via, value: Math.round(value ?? 0) }
        : op === "reset"
          ? { id, op, via }
          : { id, op, via, ...(value !== undefined ? { amount: Math.max(1, Math.round(value)) } : {}) };
    const changed = await deps.call("counters.change", params as MethodParamsInput<AppContract, "counters.change">);
    return `${changed.name}: ${changed.value.toLocaleString("en-GB")}`;
  }

  const pressed = (did: Pressed): string => {
    if (!did.ok) throw new Refused(did.reason);
    return did.done;
  };

  async function act(call: RemoteActionCall, from: RemoteOrigin, app: string | undefined, client: string): Promise<string> {
    const input = call.input;
    /** What a toggle should be: what was asked for, or the other way round from now. */
    const wanted = (now_: boolean): boolean => call.on ?? !now_;
    const already = (is: boolean): boolean => call.on === is;
    /** `done`, when the music plays that was asked for. */
    const played = (done: string): string => {
      const { nowPlaying, playingFrom } = deps.music.state();
      if (!playsNow(nowPlaying.status, playingFrom)) throw new Refused(`${NOTHING_PLAYED}.`);
      return done;
    };
    switch (call.action) {
      // ---- The panic button: the state feed says how each step went.
      case "panic.press": {
        if (panicIsSetOff(deps.panic.state())) return "Panic is already on";
        return panicIsSetOff(from === "hotkey" ? deps.panic.pressHotkey() : deps.panic.press("deck")) ? "Panic is on" : "Press again for panic";
      }
      case "panic.undo": {
        if (!panicIsOn(deps.panic.state())) throw new Refused("Panic isn't on, so there is nothing to undo.");
        deps.panic.undo(from === "hotkey" ? "hotkey" : "deck");
        return "Panic undone";
      }
      // ---- The running order
      case "shows.next":
        return pressed(deps.shows.next(from === "hotkey" ? "hotkey" : "deck"));
      case "shows.back":
        return pressed(deps.shows.back(from === "hotkey" ? "hotkey" : "deck"));
      case "shows.start-end": {
        const running = deps.shows.state().running !== null;
        if (already(running)) return running ? "The show is running already" : "No show is running";
        const by = from === "hotkey" ? "hotkey" : "deck";
        return pressed(running ? deps.shows.endShow(by) : deps.shows.startShow(by));
      }
      // ---- Warnings
      case "warnings.show":
        return deps.warnings.show();
      case "warnings.quiet":
        await deps.warnings.quiet();
        return "No microphone warning for 30 minutes";
      // ---- Alerts
      case "alerts.pause": {
        const paused = (await lane())?.paused === true;
        if (already(paused)) return paused ? "Alerts are already paused" : "Alerts are already playing";
        if (!wanted(paused)) {
          await deps.call("queues.resume", { lane: "alerts" });
          return "Alerts playing again";
        }
        await deps.call("queues.pause", { lane: "alerts" });
        return "Alerts paused";
      }
      case "alerts.skip": {
        const { skipped } = await deps.call("queues.skip", { lane: "alerts" });
        return skipped > 0 ? "Alert skipped" : "No alert was playing";
      }
      case "alerts.replay": {
        // The newest that played, not one that was skipped, nor a command read out in between.
        const last = (await lane())?.recent.find((r) => !r.test && r.outcome === "played" && r.ruleKind !== "command");
        if (!last) throw new Refused("No alert has played yet, so there is nothing to replay.");
        const result = await deps.call("queues.replay", { jobId: last.jobId });
        if (!result.ok) throw new Refused(result.reason);
        return `Replaying ${last.label}`;
      }
      case "alerts.mute-sounds": {
        const audio = await deps.call("alertAudio.get", {});
        if (already(audio.muted)) return audio.muted ? "Alert sounds are already muted" : "Alert sounds are already on";
        const muted = wanted(audio.muted);
        await deps.call("alertAudio.set", { muted });
        return muted ? "Alert sounds muted" : "Alert sounds on";
      }
      case "alerts.hold": {
        const alerts = await lane();
        const held = alerts?.held === true;
        if (held && alerts?.heldBy === "panic" && !wanted(held)) throw new Refused("The panic button is holding them. They can play after its Undo.");
        if (already(held)) return held ? "Alerts are already held" : "Alerts are not held";
        if (wanted(held)) {
          deps.catchUp.hold();
          return "Alerts held";
        }
        const done = deps.catchUp.release();
        const words = done.summary ? `Caught up in one: ${done.summary}` : `${done.total + done.test} held alerts play one by one`;
        return done.note ? `${words}. ${done.note}` : words;
      }
      // ---- Music
      case "music.play-pause": {
        const playing = deps.music.isPlaying();
        if (already(playing)) {
          if (!playing) return "Music is already paused";
          // One that is still loading isn't heard yet.
          return deps.music.state().nowPlaying.status === "playing" ? "Music is already playing" : "Music playing";
        }
        // Not its toggle: a deck shows "Play" until the song is heard, and what it asks for twice isn't its opposite.
        if (playing) deps.music.pause();
        else await deps.music.play();
        return playing ? "Music paused" : played("Music playing");
      }
      case "music.next":
        await deps.music.next();
        return played("Next track");
      case "music.previous":
        await deps.music.previous();
        return played("Previous track");
      case "music.exclude": {
        const done = deps.music.excludeCurrent();
        if ("why" in done) throw new Refused(done.why);
        return `"${done.track.title}" is excluded`;
      }
      case "music.volume-up":
      case "music.volume-down": {
        const level = volumePercent(deps.music.state().settings.streamVolume);
        const next = Math.max(0, Math.min(100, level + (call.action === "music.volume-up" ? VOLUME_STEP : -VOLUME_STEP)));
        deps.music.setVolumeFraction("stream", next / 100);
        return `Stream volume ${next}`;
      }
      case "music.stream-volume":
      case "music.listen-volume": {
        const output = call.action === "music.stream-volume" ? "stream" : "listen";
        const level = Math.max(0, Math.min(100, Math.round(input.value ?? 0)));
        deps.music.setVolumeFraction(output, level / 100);
        return `${output === "stream" ? "Stream" : "Listen"} volume ${level}`;
      }
      case "music.mute": {
        const level = volumePercent(deps.music.state().settings.streamVolume);
        if (already(level === 0)) return level === 0 ? "Music is already muted on stream" : "Music is already on stream";
        if (level > 0) {
          mutedFrom = level;
          deps.music.setVolumeFraction("stream", 0);
          return "Music muted on stream";
        }
        deps.music.setVolumeFraction("stream", (mutedFrom ?? DEFAULT_UNMUTE_VOLUME) / 100);
        mutedFrom = null;
        return "Music back on stream";
      }
      case "music.lower": {
        if (call.down === false) {
          holds.up(LOWER_KEY, client);
          return "Music back up";
        }
        const key = `${LOWER_KEY}-${client}`;
        holds.down(LOWER_KEY, client, {
          // Held by hand, so it works with "lower the music for alerts" switched off.
          begin: () => deps.music.duck(key, { always: true }),
          end: (why) => {
            deps.music.restore(key);
            if (why !== "let-go") log.info("a hold ended without being let go", { action: call.action, client, why });
          },
        });
        return "Music lowered";
      }
      case "music.playlist": {
        const playlist = deps.music.state().playlists.find((p) => p.id === input.target);
        if (!playlist) throw new Refused("That playlist has been deleted. Choose another.");
        const why = await deps.music.playPlaylist(playlist.id);
        if (why) throw new Refused(why);
        return `Playing ${playlist.name}`;
      }
      // ---- The mixer
      case "mixer.volume":
      case "mixer.louder":
      case "mixer.quieter":
      case "mixer.mute":
      case "mixer.ears-volume":
      case "mixer.ears-louder":
      case "mixer.ears-quieter":
      case "mixer.ears-mute":
        return mix(mixerActionParts(call.action)!, input.target!, input.value, call.on);
      // ---- Commands and effects
      case "commands.run":
        return runRule(input.target!, from, app, "command");
      case "rules.run":
        return runRule(input.target!, from, app, "rule");
      case "effects.play": {
        await runRegistered("overlay.animation", { animation: input.target, lane: "effects", wait: false }, from, app);
        return "Effect playing";
      }
      // ---- The overlay (decision record 48). `show` fixes the way; else what the press asked for, else it switches.
      case "overlay.widget": {
        const layout = input.layout ?? null;
        const problem = deps.overlay.problem(input.target!, layout);
        if (problem) throw new Refused(problem);
        const to = input.show !== undefined ? (input.show ? "on" : "off") : call.on !== undefined ? (call.on ? "on" : "off") : "toggle";
        const forMs = input.value === undefined ? null : Math.round(input.value) * 1000;
        const done = await deps.overlay.turnWidget(input.target!, layout, to, forMs);
        if (done.elsewhere !== undefined) return done.elsewhere;
        const name = deps.overlay.widgetName(input.target!) ?? "It";
        if (!done.changed) return `${name} was already ${done.shown ? "showing" : "hidden"}`;
        return `${name} ${done.shown ? "shown" : "hidden"}${forMs === null ? "" : ` for ${secondsWords(forMs / 1000)}`}`;
      }
      case "overlay.whole": {
        // The key is lit while the overlay is hidden, so `on` asks for it hidden.
        const hide = input.show !== undefined ? !input.show : call.on;
        const forMs = input.value === undefined ? null : Math.round(input.value) * 1000;
        const done = deps.overlay.turnWhole(hide === undefined ? "toggle" : hide ? "off" : "on", forMs);
        const time = forMs === null ? "" : ` for ${secondsWords(forMs / 1000)}`;
        if (done.shown && deps.overlay.hiddenBy() === "panic") return "The overlay shows again after the panic button's Undo";
        if (!done.changed) return done.shown ? "The overlay is already showing" : "The overlay is already hidden";
        return done.shown ? `Overlay showing${time}` : `Overlay hidden${time}`;
      }
      // Decision 77: the game's layouts and theme go on stream together.
      case "overlay.game": {
        const id = input.target === DEFAULT_GAME_LAYOUT_TARGET ? null : input.target!;
        const game = id === null ? null : (await deps.call("gameLayouts.get", {})).games.find((g) => g.id === id);
        if (game === undefined) throw new Refused("That game has been deleted. Choose another.");
        await deps.call("gameLayouts.use", { id });
        return `${game?.name ?? DEFAULT_LAYOUT_GROUP_NAME} is on stream`;
      }
      // ---- OBS
      case "obs.scene":
        await deps.call("obs.switchScene", { sceneName: input.target! });
        return `Switched to ${input.target}`;
      case "obs.mic": {
        let name = input.target;
        if (!name) {
          const obs = await deps.call("obs.getState", {});
          name = obs.mics[0]?.name;
          if (!name) throw new Refused(obs.status === "connected" ? "OBS has no microphone to mute." : "OBS is not connected.");
        }
        if (call.on !== undefined) {
          await deps.call("obs.setInputMuted", { inputName: name, muted: call.on });
          return call.on ? `${name} muted` : `${name} on`;
        }
        const { muted } = await deps.call("obs.toggleInputMute", { inputName: name });
        return muted ? `${name} muted` : `${name} on`;
      }
      case "obs.filter": {
        const notes = await runRegistered(
          "obs.set-filter",
          { source: input.source, filter: input.target, to: call.on === undefined ? "toggle" : call.on ? "on" : "off" },
          from,
          app,
        );
        return notes.at(-1) ?? `${input.target} switched`;
      }
      case "obs.record": {
        const obs = await deps.call("obs.getState", {});
        if (obs.status !== "connected") throw new Refused("OBS is not connected.");
        const recording = obs.readings?.recording ?? false;
        if (already(recording)) return recording ? "OBS is already recording" : "OBS is not recording";
        await deps.call("obs.setRecording", { recording: !recording });
        return recording ? "Recording stopped" : "Recording started";
      }
      case "obs.chapter": {
        const notes = await runRegistered("obs.chapter", { name: "" }, from, app);
        return notes.at(-1) ?? "Chapter added";
      }
      case "obs.replay": {
        const notes = await runRegistered("obs.replay", { play: true, sound: true }, from, app);
        return notes.at(-1) ?? "Replay saved";
      }
      // ---- Twitch
      case "twitch.ad": {
        const seconds = Math.round(input.value ?? 90);
        const ad = await deps.call("ads.start", { seconds });
        return `Ad running for ${ad.lengthSeconds || seconds} seconds`;
      }
      case "twitch.snooze-ad":
        return deps.snoozeAd();
      case "twitch.clip": {
        const notes = await runRegistered("twitch.clip", {}, from, app);
        return notes.at(-1) ?? "Clip made";
      }
      case "twitch.marker": {
        // The note is sent as it is: runRegistered fills in no {placeholders}.
        await runRegistered("twitch.marker", { note: input.note ?? "" }, from, app);
        return "Marker added";
      }
      case "twitch.shoutout-raider": {
        const raid = deps.lastRaid();
        if (!raid) throw new Refused("Nobody has raided since ShowSteward started.");
        const notes = await runRegistered("twitch.shoutout", { who: "viewer" }, from, app, raid);
        return notes.at(-1) ?? "Shout-out sent";
      }
      case "twitch.welcome-raid": {
        const notes = await runRegistered("raid.welcome", {}, from, app);
        return notes.at(-1)?.replace(/\.$/, "") ?? "Welcoming them";
      }
      // ---- Chat modes
      case "chat.slow":
        return chatMode((m) => ({ slowSeconds: wanted(m.slowSeconds !== null) ? Math.round(input.value ?? 10) : null }));
      case "chat.followers-only":
        // Already on: kept as it is, with its own minutes.
        return chatMode((m) => ({ followersMinutes: wanted(m.followersMinutes !== null) ? (m.followersMinutes ?? 0) : null }));
      case "chat.subs-only":
        return chatMode((m) => ({ subscribersOnly: wanted(m.subscribersOnly) }));
      case "chat.emotes-only":
        return chatMode((m) => ({ emotesOnly: wanted(m.emotesOnly) }));
      case "chat.unique":
        return chatMode((m) => ({ uniqueChat: wanted(m.uniqueChat) }));
      // ---- Polls, predictions, shield, Read aloud
      case "polls.start": {
        const result = await deps.call("polls.start", input.poll!);
        if (!result.ok) throw new Refused(result.reason);
        return result.done;
      }
      case "polls.end": {
        const result = await deps.call("polls.end", { removeFromChat: false });
        if (!result.ok) throw new Refused(result.reason);
        return result.done;
      }
      case "predictions.start": {
        const result = await deps.call("predictions.start", input.prediction!);
        if (!result.ok) throw new Refused(result.reason);
        return result.done;
      }
      case "predictions.lock": {
        const result = await deps.call("predictions.lock", {});
        if (!result.ok) throw new Refused(result.reason);
        return result.done;
      }
      case "shield.toggle": {
        const shield = await deps.call("shield.get", {});
        // A press while the last one is still on its way starts from what that one asked for.
        const result = await deps.call("shield.set", { on: wanted(shield.changing ? shield.changing === "on" : shield.active === true) });
        if (!result.ok) throw new Refused(result.reason);
        return result.done;
      }
      case "chat.hide-highlight": {
        const { hidden } = await deps.call("chatHighlight.hide", {});
        return hidden ? "Chat highlight hidden" : "No chat highlight was showing";
      }
      case "read-aloud.skip": {
        const { skipped } = await deps.call("readAloud.skip", {});
        return skipped > 0 ? "Reading skipped" : "Nothing was being read";
      }
      case "read-aloud.pause": {
        const state = await deps.call("readAloud.get", {});
        const { paused } = await deps.call("readAloud.pause", { paused: wanted(state.paused === true) });
        return paused ? "Read aloud paused" : "Read aloud resumed";
      }
      // ---- Counters
      case "counters.add":
        return counter("add", input.target!, input.value, from);
      case "counters.subtract":
        return counter("subtract", input.target!, input.value, from);
      case "counters.set":
        return counter("set", input.target!, input.value, from);
      case "counters.reset":
        return counter("reset", input.target!, undefined, from);
      // ---- Wheels (S-44): the spin waits its turn; the answer says whether it spins now or after what is playing.
      case "wheels.spin": {
        const spun = await deps.call("wheels.spin", { id: input.target!, from: from === "hotkey" ? "hotkey" : "deck" });
        if (!spun.ok) throw new Refused(spun.message);
        return spun.message;
      }
      // ---- Giveaways (decision 68): the same Core methods as the dashboard, done as "a deck button" or "a hotkey".
      case "giveaways.run":
      case "giveaways.close":
      case "giveaways.draw":
      case "giveaways.accept":
      case "giveaways.redraw":
      case "giveaways.pick":
        return giveaway(call.action, input.target, actorOf(from, client));
      case "giveaways.raffle": {
        if (!deps.raffle) throw new Refused("That isn't available in this copy of ShowSteward.");
        const pot = input.value !== undefined ? Math.max(1, Math.round(input.value)) : null;
        const result = await deps.raffle({ pot, seconds: null }, actorOf(from, client));
        if (!result.ok) throw new Refused(result.reason);
        return result.message ?? "Raffle started";
      }
      case "windows.dashboard":
      case "windows.compact":
        throw new Refused("Window actions are hotkeys only.");
    }
  }

  /** Who pressed it, for a giveaway's Activity and History: a hotkey, an AI assistant (its client), or a deck button. */
  const actorOf = (from: RemoteOrigin, client: string): GiveawayActor =>
    from === "hotkey" ? { kind: "hotkey" } : client.startsWith("assistant:") ? { kind: "assistant" } : { kind: "deck" };

  async function giveaway(action: GiveawayAction, target: string | undefined, by: GiveawayActor): Promise<string> {
    const g = deps.giveaways;
    if (!g) throw new Refused("That isn't available in this copy of ShowSteward.");
    const now_ = g.state().now;
    const running = now_ && now_.phase !== "done" ? now_ : null;
    let result: GiveawaysResult;
    switch (action) {
      case "giveaways.run": {
        const saved = g.state().saved.find((s) => s.id === target);
        if (!saved) throw new Refused("That giveaway has been deleted. Choose another.");
        // A Run for the giveaway already open does nothing (S-22).
        if (running && running.giveaway === saved.id) return `${saved.name} is already open`;
        result = await g.run(saved.id, by);
        break;
      }
      case "giveaways.close":
        if (!running || running.phase !== "open") throw new Refused("No giveaway is open.");
        result = await g.close(by);
        break;
      case "giveaways.draw":
        if (!running) throw new Refused("No giveaway is running, so there is nobody to draw.");
        result = await g.draw({ look: null }, by);
        break;
      case "giveaways.accept":
        if (!running) throw new Refused("No giveaway is running.");
        result = await g.accept({ place: null }, by);
        break;
      case "giveaways.redraw":
        if (!running) throw new Refused("No giveaway is running.");
        result = await g.redraw({ place: null }, by);
        break;
      case "giveaways.pick":
        result = await g.pick({ prize: "", draw: true }, by);
        break;
    }
    if (!result.ok) throw new Refused(result.reason);
    return result.message;
  }

  return {
    async run(call, from, app, client = from) {
      const info = remoteAction(call.action);
      if (!info) return { ok: false, reason: "ShowSteward doesn't know that action." };
      if (isWindowAction(call.action)) return { ok: false, reason: "That is a hotkey for the window, not something a deck can do." };
      const problem = remoteInputProblem(info, call.input);
      if (problem) return { ok: false, reason: problem };
      if (info.askFirst && call.confirmed !== true && from !== "hotkey")
        return { ok: false, reason: `"${info.label}" asks before it runs. Confirm it, then send it again.`, needsConfirm: true };
      const about = { action: call.action, from, ...(app ? { app } : {}) };
      const finished: Promise<RemoteActionResult> = act(call, from, app, client).then(
        (done) => {
          log.info("ran an action", { ...about, group: REMOTE_ACTION_GROUP_LABELS[info.group] });
          return { ok: true, done: done.slice(0, 300) };
        },
        (err: unknown) => {
          const reason = err instanceof Error ? err.message : String(err);
          log.info("an action did not run", { ...about, reason: reason.slice(0, 200) });
          return { ok: false, reason: reason.slice(0, 500) || "That didn't work." };
        },
      );
      const long = LONG_ACTIONS[call.action];
      const quick = await Promise.race([finished, wait(long ? LONG_STARTED_MS : ANSWER_MS).then(() => null)]);
      if (quick) return quick;
      if (long?.report !== false) void finished.then((late) => deps.report?.({ ...about, ok: late.ok, text: late.ok ? late.done : late.reason }));
      return { ok: true, done: long?.started ?? `${info.label}: still working on it. Activity says how it went.` };
    },
    clientGone: (client) => holds.clientGone(client),
    lowered: () => holds.held(LOWER_KEY),
  };
}
