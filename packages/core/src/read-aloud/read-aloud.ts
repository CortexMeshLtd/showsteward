/**
 * Read aloud (decision record 40; S-31, S-32, X-18, X-19): the voices, the readings and the
 * Read aloud page's state.
 *
 * A reading: the step's text is cleaned up (text.ts), its voice found (the step's, else the usual
 * one, else the first there is), and its audio made at once on this PC while it waits for its turn
 * in the alerts lane, after any alert in front of it. An alert's own reading follows its alert
 * before the next one. Its turn come, the WAV is served to the overlay under a one-off id
 * (/assets/tts-<uuid>) and the overlay plays it at the Read aloud volume; the rule waits for it to
 * finish. Skip ends it at once. Pause (the dashboard, a deck or hotkey, a mod) stops what is heard and
 * holds every reading until Resume, when the one cut off is read again from the start; it is not kept
 * across a restart. A reading is skipped, and Activity lists it, when too many are
 * waiting, when the overlay isn't connected, or when there are no voices.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  OVERLAY_WIDGET_SOURCE,
  READ_ALOUD_ACTION,
  READ_ALOUD_ASSET_ID,
  READ_ALOUD_FEED_EVENTS,
  READ_ALOUD_LIMITS,
  READ_ALOUD_SKIP_ACTION,
  readAloudParamsSchema,
  voiceIdSchema,
  type ActionNode,
  type GoneVoice,
  type ReadAloudActivity,
  type ReadAloudOverlayState,
  type ReadAloudParams,
  type ReadAloudPlayPayload,
  type ReadAloudSettings,
  type ReadAloudSettingsPatch,
  type ReadAloudSkipReason,
  type ReadAloudState,
  type ReadAloudUse,
  type ReadAloudVoice,
  type Rule,
  type StreamEvent,
  type TakeCheck,
  type VoiceGroupState,
  type VoiceId,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { amountOf, personOf, showsTestTag, type ActionContext, type ActionDefinition, type RunRuleRef } from "../engine/index.js";
import type { AssetFile } from "../overlay-server/index.js";
import { AS_WRITTEN, type RunWords } from "../on-stream/index.js";
import type { Logger } from "../ports/index.js";
import { takeTurn, type RequestPlay } from "../scheduler/index.js";
import type { Settings } from "../settings/index.js";
import type { WordList } from "../words/index.js";
import { readAloudArea } from "./area.js";
import type { EngineVoice, SpeechEngines } from "./engines.js";
import { OwnVoiceError, type OwnVoiceStore } from "./own-voices.js";
import { createTakes, trimSilence, type Takes } from "./takes.js";
import { cleanUp, prepareSpeech } from "./text.js";
import { encodeWav, level, secondsOf, type Audio } from "./wav.js";

/** Readings kept served at once (the one playing, the few before it, and Listen in the window). */
const SERVED_MAX = 6;
/** A little after the audio before the turn ends, for the overlay to start it. */
const TAIL_MS = 250;

export const SKIP_WORDS: Readonly<Record<ReadAloudSkipReason, string>> = {
  "too-many": "too many waiting",
  "overlay-away": "the overlay isn't connected",
  "overlay-hidden": "the overlay was hidden",
  "no-voices": "no voices",
  "nothing-left": "nothing left to read",
  failed: "the voice couldn't read it",
};

export const OVERLAY_AWAY_REASON = "The overlay isn't connected, so OBS can't play the reading. Check the ShowSteward Overlay source in OBS.";
export const NO_VOICES_REASON = "There are no voices to read with. Try Look again on the Read aloud page.";
/** A turn given back because Read aloud was paused while the reading waited for it. */
const PAUSED_NOTE = "Read aloud was paused. It is read once Read aloud is resumed.";

export interface ReadAloudOverlay {
  /** An overlay page is connected. */
  connected: boolean;
  muted: boolean | null;
  onAir: { scene: string; hasOverlay: boolean; hidden?: boolean } | null;
}

export interface ReadAloudDeps {
  /** With readAloudArea registered. */
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  rules: { list(): readonly Rule[]; update(id: string, changes: { actions: ActionNode }): Promise<unknown>; subscribe(listener: () => void): () => void };
  engines: SpeechEngines;
  voices: OwnVoiceStore;
  /** Where readings' WAVs are kept while served. Cleared at start. */
  tempDir: string;
  /** The alerts lane. Without it a reading plays at once (tests). */
  requestPlay?: RequestPlay;
  /** The Alerts lane is held, so readings wait however many they are. */
  holding?: () => boolean;
  /**
   * How the run's alert ended in the alerts lane (the scheduler's runOutcome). An alert's reading is
   * read only after its alert played: not when it was counted in a catch-up (O-09), skipped or dropped.
   */
  alertOutcome?: (runId: string) => string | null;
  /** To the overlay page. `{ ok: false }` means it isn't running. */
  publish: (event: StreamEvent) => unknown;
  /** X-19: what the overlay and OBS say now. */
  overlay: () => ReadAloudOverlay;
  /** Why viewers can't hear the overlay now (the overlay module's `cannotShow`); null when they can. Asked once a reading's turn comes. */
  cannotShow?: () => string | null;
  /** The same for "Test in OBS", with what to do about it (`notOnStream`). */
  notOnStream?: () => string | null;
  duck?: (key: string) => void;
  restore?: (key: string) => void;
  /** Words never read (the chat filter's and family-friendly list's). */
  blockedWords: () => readonly string[] | WordList;
  /** Names as they go on stream (O-23): read aloud, one with a swear word in it is "A viewer" too. Default: as they are. */
  words?: Pick<RunWords, "of">;
  now: () => number;
  newId?: () => string;
  /** Waits; true when the time is up, false when `signal` fired first. Default: timers. */
  sleepWith?: (ms: number, signal: AbortSignal) => Promise<boolean>;
  logger: Logger;
  /** The state changed (a new one is published only when it differs). */
  onChange?: (state: ReadAloudState) => void;
}

export interface ReadAloud {
  readonly action: ActionDefinition<ReadAloudParams>;
  readonly skipAction: ActionDefinition<Record<string, never>>;
  /** Reads Your voices, clears old readings and drafts, and starts looking for voices. */
  /** `look: false`: leave looking for voices to a later lookAgain() (the Core does so once it is serving). */
  start(options?: { look?: boolean }): Promise<void>;
  stop(): Promise<void>;
  state(): ReadAloudState;
  /** Publishes the state if it changed (the overlay or OBS changed). */
  refresh(): void;
  /** The stream went live or offline: "Leave it muted" lasts until the next time it goes live. */
  setLive(live: boolean | null): void;
  lookAgain(): Promise<ReadAloudState>;
  saveSettings(patch: ReadAloudSettingsPatch): Promise<ReadAloudState>;
  cleanUp(text: string, cheer?: boolean): string;
  say(params: { text: string; voice: VoiceId | null; speed: number | null; where: "here" | "obs"; volume?: number; clean?: boolean }): Promise<SayResult>;
  skip(): number;
  /**
   * Pauses or resumes. Paused, nothing is read: a reading being read stops and is read again from the start once resumed,
   * and the others wait (however many). Skip still stops the one being read. Returns whether it is paused now.
   */
  pause(paused: boolean): boolean;
  keepUsualFor(voice: VoiceId): Promise<ReadAloudState>;
  dismiss(card: { card: "gone"; voice: VoiceId } | { card: "muted" } | { card: "not-in-scene"; scene: string }): Promise<ReadAloudState>;
  takeBegin(sampleRate: number): string;
  takeAppend(take: string, pcm: string): number;
  takeCheck(take: string): TakeCheck;
  takeDiscard(take: string): void;
  voiceMake(take: string): Promise<{ ok: true; voice: VoiceId; ms: number } | { ok: false; reason: string }>;
  voiceSave(voice: VoiceId, name: string): Promise<ReadAloudVoice>;
  voiceRename(voice: VoiceId, name: string): Promise<ReadAloudVoice>;
  voiceDelete(voice: VoiceId): Promise<void>;
  /** For the overlay server's /assets/<id>: a reading, or null for any id that is not one. */
  resolve(id: string): Promise<AssetFile | null>;
  health(): HealthStatus;
}

export type SayResult = { ok: true; asset: string | null; said: string; seconds: number; ms: number } | { ok: false; reason: string };

/** Each Read aloud step in an action tree. */
export function readAloudSteps(node: ActionNode): Record<string, unknown>[] {
  if (node.type === "action") return node.action === READ_ALOUD_ACTION ? [node.params] : [];
  switch (node.type) {
    case "sequence":
      return node.steps.flatMap(readAloudSteps);
    case "parallel":
      return node.branches.flatMap(readAloudSteps);
    case "random":
      return node.choices.flatMap((c) => readAloudSteps(c.action));
    case "first":
      return [...node.cases.flatMap((c) => readAloudSteps(c.action)), ...(node.otherwise ? readAloudSteps(node.otherwise) : [])];
    default:
      return [];
  }
}

/** The tree with each Read aloud step's params changed by `change` (the same object back: unchanged). */
export function mapReadAloudSteps(node: ActionNode, change: (params: Record<string, unknown>) => Record<string, unknown>): ActionNode {
  switch (node.type) {
    case "action":
      return node.action === READ_ALOUD_ACTION ? { ...node, params: change(node.params) } : node;
    case "sequence":
      return { ...node, steps: node.steps.map((s) => mapReadAloudSteps(s, change)) };
    case "parallel":
      return { ...node, branches: node.branches.map((b) => mapReadAloudSteps(b, change)) };
    case "random":
      return { ...node, choices: node.choices.map((c) => ({ ...c, action: mapReadAloudSteps(c.action, change) })) };
    case "first":
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: mapReadAloudSteps(c.action, change) })),
        otherwise: node.otherwise ? mapReadAloudSteps(node.otherwise, change) : null,
      };
    default:
      return node;
  }
}

const stepVoice = (params: Record<string, unknown>): VoiceId | null => {
  const parsed = voiceIdSchema.safeParse(params.voice);
  return parsed.success ? parsed.data : null;
};

/** S-31 "Used by": each rule with a Read aloud step, once per voice it uses. */
export function readAloudUses(rules: readonly Rule[]): ReadAloudUse[] {
  const uses: ReadAloudUse[] = [];
  for (const rule of rules) {
    const voices = new Set(readAloudSteps(rule.actions).map(stepVoice));
    const kind = rule.kind === "command" ? "command" : rule.kind === "alert" ? "alert" : "rule";
    for (const voice of voices) uses.push({ ruleId: rule.id.slice(0, 64), name: rule.name.slice(0, 120), kind, voice });
  }
  return uses.slice(0, 1000);
}

/** A voice's name from its id, for a voice that has gone ("onecore:...MSTTS_V110_enGB_HazelM" -> "Microsoft Hazel"). */
export function nameFromVoiceId(id: string): string {
  const value = id.slice(id.indexOf(":") + 1);
  const token = /MSTTS_V\d+_[a-z]{2}[A-Z]{2}_([A-Za-z]+?)M?$/.exec(value);
  if (token?.[1]) return `Microsoft ${token[1]}`;
  return (value.split(/[\\/]/).pop() ?? value).slice(0, 80) || "A voice";
}

/** Every voice there was has gone. */
class NoVoicesError extends Error {}

/** Voice ids X-18 watches: the ones from this PC (Your voices and the bundled ones are ShowSteward's own). */
const systemVoiceId = (id: string): boolean => !/^(bundled|own|draft):/.test(id);

export function createReadAloud(deps: ReadAloudDeps): ReadAloud {
  const log = deps.logger.child("read-aloud");
  const newId = deps.newId ?? randomUUID;
  const takes: Takes = createTakes({ now: deps.now });
  const sleepWith =
    deps.sleepWith ??
    ((ms: number, signal: AbortSignal) =>
      new Promise<boolean>((resolve) => {
        if (signal.aborted) return resolve(false);
        const timer = setTimeout(() => {
          signal.removeEventListener("abort", onAbort);
          resolve(true);
        }, ms);
        const onAbort = (): void => {
          clearTimeout(timer);
          resolve(false);
        };
        signal.addEventListener("abort", onAbort, { once: true });
      }));

  let listed: EngineVoice[] = [];
  let groups: { bundled: VoiceGroupState; system: VoiceGroupState } = {
    bundled: { available: false, reason: "Looking for voices." },
    system: { available: false, reason: "Looking for voices." },
  };
  let looked = false;
  let looking: Promise<void> | null = null;
  /** Names of voices seen this run, so a voice that goes keeps its name on the X-18 card. */
  const seenNames = new Map<string, string>();
  const dismissed = new Set<string>();
  let mutedWarningOff = false;
  let wasLive = false;
  let waiting = 0;
  /** What stopped the reading being read: Skip, or a pause (it is read again once resumed). */
  let current: { label: string; test: boolean; stop: AbortController; cut: "skip" | "pause" | null; holds: boolean } | null = null;
  /** Paused: readings wait for `resumed`, which is settled (and made again) at each resume. */
  let paused = false;
  let resume: (() => void) | null = null;
  let resumed: Promise<void> = Promise.resolve();
  const activity: ReadAloudActivity[] = [];
  const served = new Map<string, string>();
  let lastPublished = "";
  let stopped = false;
  /** Readings are made one at a time, in the order they were asked for. */
  let making: Promise<unknown> = Promise.resolve();

  const settings = (): ReadAloudSettings => deps.settings.get(readAloudArea);

  // ---- Voices ----

  function allVoices(): ReadAloudVoice[] {
    const cloning = deps.engines.cloning();
    const out: ReadAloudVoice[] = [];
    for (const v of listed.filter((l) => l.group === "bundled"))
      out.push({ id: v.id, name: v.name, group: "bundled", language: v.language, madeAt: null, available: groups.bundled.available });
    for (const v of listed.filter((l) => l.group === "system"))
      out.push({ id: v.id, name: v.name, group: "system", language: v.language, madeAt: null, available: groups.system.available });
    for (const v of deps.voices.list()) out.push({ id: v.id, name: v.name, group: "own", language: "", madeAt: v.madeAt, available: cloning.available });
    return out.slice(0, 500);
  }

  function ownGroup(): VoiceGroupState {
    const cloning = deps.engines.cloning();
    if (!cloning.available) return cloning;
    return { available: true, reason: null };
  }

  function usualVoice(voices = allVoices()): ReadAloudVoice | null {
    const wanted = settings().usualVoice;
    const usable = voices.filter((v) => v.available);
    return (wanted ? usable.find((v) => v.id === wanted) : undefined) ?? usable[0] ?? null;
  }

  /** The step's voice if it can read, else the usual one, else the first there is. A draft (S-32) reads as itself. */
  function voiceFor(id: VoiceId | null): ReadAloudVoice | null {
    const voices = allVoices();
    if (id?.startsWith("draft:") && deps.voices.isDraft(id) && deps.engines.cloning().available)
      return { id, name: "New voice", group: "own", language: "", madeAt: null, available: true };
    const chosen = id ? voices.find((v) => v.id === id && v.available) : undefined;
    return chosen ?? usualVoice(voices);
  }

  /**
   * What reads instead of a voice of this PC's that couldn't: nothing says so when somebody takes one off, so only now is it
   * looked for again. Null when it is there after all, and something else was wrong.
   */
  async function insteadOf(voice: ReadAloudVoice, asked: VoiceId | null): Promise<ReadAloudVoice | null> {
    if (voice.group === "own") return null;
    await lookAgain();
    if (allVoices().some((v) => v.id === voice.id && v.available)) return null;
    const other = voiceFor(asked);
    if (!other) throw new NoVoicesError(NO_VOICES_REASON);
    return other;
  }

  function goneVoices(uses: readonly ReadAloudUse[]): GoneVoice[] {
    if (!looked || looking || !groups.system.available) return [];
    const there = new Set(listed.map((v) => v.id));
    const gone = new Map<string, GoneVoice>();
    for (const use of uses) {
      const id = use.voice;
      if (!id || !systemVoiceId(id) || there.has(id) || dismissed.has(id)) continue;
      const entry = gone.get(id) ?? { id, name: (seenNames.get(id) ?? nameFromVoiceId(id)).slice(0, 80), uses: [] };
      if (entry.uses.length < 500) entry.uses.push(use);
      gone.set(id, entry);
    }
    return [...gone.values()].slice(0, 50);
  }

  function lookAgain(): Promise<void> {
    looking ??= (async () => {
      changed();
      try {
        const found = await deps.engines.list();
        listed = found.voices;
        groups = { bundled: found.bundled, system: found.system };
        for (const v of listed) seenNames.set(v.id, v.name);
      } catch (err) {
        log.warn("could not look for voices", { error: err });
        groups = {
          bundled: { available: false, reason: "ShowSteward couldn't look for voices. Try Look again." },
          system: { available: false, reason: "ShowSteward couldn't look for voices. Try Look again." },
        };
      } finally {
        looked = true;
        looking = null;
        changed();
      }
    })();
    return looking;
  }

  // ---- State ----

  function overlayState(): ReadAloudOverlayState {
    const now = deps.overlay();
    return {
      connected: now.connected,
      muted: now.muted,
      onAir: now.onAir ? { scene: now.onAir.scene.slice(0, 200), hasOverlay: now.onAir.hasOverlay, ...(now.onAir.hidden ? { hidden: true } : {}) } : null,
      mutedWarningOff,
      sceneWarningOff: now.onAir !== null && settings().notForScenes.includes(now.onAir.scene.slice(0, 200)),
    };
  }

  function state(): ReadAloudState {
    const voices = allVoices();
    const uses = readAloudUses(deps.rules.list());
    return {
      settings: settings(),
      voices,
      groups: { bundled: groups.bundled, system: groups.system, own: ownGroup() },
      usualVoice: usualVoice(voices),
      looking: looking !== null || !looked,
      uses,
      gone: goneVoices(uses),
      overlay: overlayState(),
      reading: current ? { label: current.label.slice(0, 200), test: current.test } : null,
      waiting,
      paused,
      activity: activity.slice(0, READ_ALOUD_LIMITS.maxActivity),
    };
  }

  function changed(): void {
    if (stopped || !deps.onChange) return;
    const next = state();
    const key = JSON.stringify(next);
    if (key === lastPublished) return;
    lastPublished = key;
    deps.onChange(next);
  }

  function addActivity(reason: ReadAloudSkipReason, what: string): void {
    activity.unshift({ id: newId().slice(0, 64), at: deps.now(), reason, text: `Didn't read ${what}: ${SKIP_WORDS[reason]}`.slice(0, 300) });
    activity.length = Math.min(activity.length, READ_ALOUD_LIMITS.maxActivity);
    changed();
  }

  // ---- Making and serving audio ----

  /** With the voice asked for (null: the usual one), or another when that one has gone since ShowSteward last looked. */
  async function make(text: string, voice: ReadAloudVoice, asked: VoiceId | null, speed: number, signal?: AbortSignal): Promise<Audio> {
    try {
      return await makeWith(text, voice, speed, signal);
    } catch (err) {
      const other = signal?.aborted ? null : await insteadOf(voice, asked);
      if (!other) throw err;
      return makeWith(text, other, speed, signal);
    }
  }

  function makeWith(text: string, voice: ReadAloudVoice, speed: number, signal?: AbortSignal): Promise<Audio> {
    const run = making.then(async () => {
      if (signal?.aborted) throw new Error("The reading was stopped.");
      const reference = voice.group === "own" ? await deps.voices.reference(voice.id) : undefined;
      // The last look at the exact words the voice gets: nothing changes them after this.
      const spoken = prepareSpeech(text, deps.blockedWords());
      if (!spoken) throw new Error("Nothing was left to read once blocked words were left out.");
      const started = deps.now();
      const made = await deps.engines.speak({
        voice: voice.id,
        text: spoken,
        speed,
        ...(reference ? { reference } : {}),
        ...(signal ? { signal } : {}),
      });
      log.debug("reading made", { voice: voice.group, ms: deps.now() - started, seconds: secondsOf(made.audio), retries: made.retries });
      return level(made.audio);
    });
    making = run.catch(() => undefined);
    return run;
  }

  async function serve(audio: Audio): Promise<string> {
    const id = `tts-${newId()}`;
    if (!READ_ALOUD_ASSET_ID.test(id)) throw new Error("could not name the reading");
    await mkdir(deps.tempDir, { recursive: true });
    const file = path.join(deps.tempDir, `${id}.wav`);
    await writeFile(file, encodeWav(audio));
    served.set(id, file);
    while (served.size > SERVED_MAX) {
      const [oldest, oldFile] = served.entries().next().value as [string, string];
      served.delete(oldest);
      void rm(oldFile, { force: true }).catch(() => undefined);
    }
    return id;
  }

  /** Audio at most READ_ALOUD_LIMITS.maxReadingMs long. */
  function capped(audio: Audio): Audio {
    const max = Math.floor((READ_ALOUD_LIMITS.maxReadingMs / 1000) * audio.sampleRate);
    return audio.samples.length <= max ? audio : { samples: audio.samples.slice(0, max), sampleRate: audio.sampleRate };
  }

  // ---- Readings ----

  interface Reading extends Pick<ActionContext, "replay" | "rehearsal" | "again" | "whileQueued"> {
    label: string;
    /** "!tts from alexplays", for Activity. */
    what: string;
    test: boolean;
    rule: RunRuleRef;
    event: StreamEvent;
    runId: string;
    follows: boolean;
    signal: AbortSignal;
    volume: number;
    /** Asked for once, when its turn comes. One already being made by then starts sooner. */
    audio: () => Promise<Audio>;
    sleepWith: (ms: number, signal: AbortSignal) => Promise<boolean>;
    /** The Read aloud page's own Test in OBS: the streamer asked for it, so a pause doesn't hold it. */
    ignoresPause?: boolean;
  }

  type ReadingOutcome = { played: boolean; note: string };

  /** Waits for the turn, plays, and waits for it to finish; a reading cut off by a pause waits and is read again. */
  async function perform(r: Reading): Promise<ReadingOutcome> {
    for (;;) {
      const outcome = await performOnce(r);
      if (outcome !== "again") return outcome;
    }
  }

  /** While paused, waits for the resume (or the reading being stopped). The wait doesn't count against the step's time. */
  async function untilResumed(r: Reading): Promise<void> {
    while (paused && !r.signal.aborted) {
      const wait = new Promise<void>((resolve) => {
        const done = (): void => {
          r.signal.removeEventListener("abort", done);
          resolve();
        };
        void resumed.then(done);
        r.signal.addEventListener("abort", done, { once: true });
      });
      await (r.whileQueued ? r.whileQueued(wait) : wait);
    }
  }

  /** One go: "again" when a pause cut it off (or came while it waited for its turn), so it is read again once resumed. */
  async function performOnce(r: Reading): Promise<ReadingOutcome | "again"> {
    const holds = r.ignoresPause !== true;
    waiting++;
    changed();
    let answer: Awaited<ReturnType<RequestPlay>> | null = null;
    try {
      if (holds) await untilResumed(r);
      if (r.signal.aborted) return { played: false, note: "The reading was skipped." };
      if (deps.requestPlay)
        answer = await takeTurn(deps.requestPlay, r, {
          lane: "alerts",
          label: r.label.slice(0, 120),
          maxRunMs: READ_ALOUD_LIMITS.maxReadingMs + 60_000,
          skipApproval: true,
          ...(r.follows ? { follows: true } : {}),
        });
    } finally {
      waiting--;
      changed();
    }
    if (answer && !answer.ok) return { played: false, note: answer.reason };
    const grant = answer?.ok ? answer.grant : null;
    // Paused while it waited for its turn: the turn goes to whatever is next, and this one waits again.
    if (holds && paused) {
      grant?.release(PAUSED_NOTE);
      return "again";
    }
    const stop = new AbortController();
    const signal = AbortSignal.any([r.signal, stop.signal, ...(grant ? [grant.signal] : [])]);
    const me: NonNullable<typeof current> = { label: r.label, test: showsTestTag(r), stop, cut: null, holds };
    current = me;
    /** Cut off by a pause, and nothing else stopped it: read it again once resumed. */
    const again = (): boolean => me.cut === "pause" && !r.signal.aborted && grant?.signal.aborted !== true;
    let duckKey: string | null = null;
    let missed: string | undefined;
    try {
      let audio: Audio;
      try {
        audio = capped(await abortable(r.audio(), signal));
      } catch (err) {
        if (signal.aborted) return again() ? "again" : { played: false, note: "The reading was skipped." };
        if (!r.test) addActivity(err instanceof NoVoicesError ? "no-voices" : "failed", r.what);
        log.warn("a reading could not be made", { error: err });
        throw new Error(`The voice couldn't read it: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
      }
      const asset = await serve(audio);
      missed = deps.cannotShow?.() ?? undefined;
      if (missed) {
        if (!r.test) addActivity("overlay-hidden", r.what);
        return { played: false, note: missed };
      }
      const durationMs = Math.max(1, Math.min(READ_ALOUD_LIMITS.maxReadingMs, Math.round(secondsOf(audio) * 1000)));
      const payload: ReadAloudPlayPayload = { id: newId(), asset, durationMs, volume: clamp01(settings().volume * r.volume), test: showsTestTag(r) };
      const sent = deps.publish({ id: newId(), type: READ_ALOUD_FEED_EVENTS.play, timestamp: deps.now(), source: OVERLAY_WIDGET_SOURCE, payload });
      if (notSent(sent)) {
        if (!r.test) addActivity("overlay-away", r.what);
        missed = OVERLAY_AWAY_REASON;
        return { played: false, note: missed };
      }
      changed();
      if (settings().duckMusic) {
        duckKey = `read-aloud:${payload.id}`;
        deps.duck?.(duckKey);
      }
      const finished = signal.aborted ? false : await r.sleepWith(durationMs + TAIL_MS, signal);
      if (!finished) {
        deps.publish({ id: newId(), type: READ_ALOUD_FEED_EVENTS.stop, timestamp: deps.now(), source: OVERLAY_WIDGET_SOURCE, payload: { id: payload.id } });
        if (again()) return "again";
        return { played: true, note: "The reading was skipped." };
      }
      return { played: true, note: showsTestTag(r) ? "Test run: read it aloud on stream, marked as a test." : "Read it aloud on stream." };
    } finally {
      if (duckKey) deps.restore?.(duckKey);
      grant?.release(missed);
      if (current?.stop === stop) current = null;
      changed();
    }
  }

  /** The checks before a reading waits: voices, the overlay, how many are waiting. A reason when it is skipped. */
  function refusal(test: boolean): ReadAloudSkipReason | null {
    if (!voiceFor(null)) return "no-voices";
    if (!deps.overlay().connected) return "overlay-away";
    // While alerts are held, or Read aloud is paused, everything waits, and nothing is lost for it.
    if (waiting >= settings().maxWaiting && !test && deps.holding?.() !== true && !paused) return "too-many";
    return null;
  }

  const REFUSAL_NOTES: Readonly<Record<ReadAloudSkipReason, string>> = {
    "too-many": "Not read: too many readings are waiting (Most waiting at once, on the Read aloud page).",
    "overlay-away": OVERLAY_AWAY_REASON,
    "overlay-hidden": "Not played: the overlay was hidden",
    "no-voices": NO_VOICES_REASON,
    "nothing-left": "Nothing was left to read after the clean-up.",
    failed: "The voice couldn't read it.",
  };

  function textFor(p: ReadAloudParams, ctx: ActionContext): string {
    if (p.read === "words") return (deps.words ?? AS_WRITTEN).of(ctx, "names").render(p.text);
    const vars = ctx.variables;
    if (ctx.rule.kind === "command") return vars.input ?? vars.args ?? "";
    return vars.message || vars.input || "";
  }

  const action: ActionDefinition<ReadAloudParams> = {
    name: READ_ALOUD_ACTION,
    label: "Read aloud",
    // Making the audio, and the longest reading. Waiting its turn behind alerts is not counted.
    timeoutMs: 10 * 60_000,
    parse(params) {
      const parsed = readAloudParamsSchema.safeParse({ voice: null, speed: 1, volume: 1, read: "message", text: "", ...params });
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`Read aloud: ${issue ? `${issue.path.join(".") || "the step"} ${issue.message}` : "the step isn't right"}`);
      }
      return parsed.data;
    },
    async run(p, ctx) {
      if (p.minAmount) {
        const amount = amountOf(ctx.event, p.minAmount.field)?.value;
        if (amount === undefined || amount < p.minAmount.min) return ctx.note(`Not read: only ${String(p.minAmount.min)} or more are read.`);
      }
      const s = settings();
      const said = cleanUp(textFor(p, ctx), {
        leaveOutLinks: s.leaveOutLinks,
        shortenRepeats: s.shortenRepeats,
        cutAt: s.cutAt,
        blockedWords: deps.blockedWords(),
        cheer: ctx.event.type === "twitch.cheer",
      });
      if (!said) return ctx.note(REFUSAL_NOTES["nothing-left"]);
      const person = personOf(ctx.event);
      const user = person?.displayName ?? (typeof ctx.variables.user === "string" && ctx.variables.user !== "Anonymous" ? ctx.variables.user : "");
      const what = user ? `${ctx.rule.name} from ${user}` : ctx.rule.name;
      const refused = refusal(ctx.test);
      if (refused) {
        if (!ctx.test) addActivity(refused, what);
        return ctx.note(REFUSAL_NOTES[refused]);
      }
      // S-10: in a catch-up nothing is read, and an alert that didn't play isn't read either.
      const alertEnded = ctx.rule.kind === "alert" ? (deps.alertOutcome?.(ctx.runId) ?? null) : null;
      if (alertEnded !== null && alertEnded !== "played") return ctx.note("The alert didn't play on its own, so nothing was read.");
      const voice = voiceFor(p.voice);
      if (!voice) return ctx.note(NO_VOICES_REASON);
      // Made now, while it waits its turn; past the most that usually wait (alerts are held), only once its turn comes.
      const speak = (): Promise<Audio> => make(said, voice, p.voice, p.speed, ctx.signal);
      const ready = waiting < s.maxWaiting ? speak() : null;
      ready?.catch(() => undefined);
      const outcome = await perform({
        ...(ctx.replay ? { replay: true } : {}),
        ...(ctx.rehearsal === true ? { rehearsal: true } : {}),
        ...(ctx.again ? { again: ctx.again } : {}),
        ...(ctx.whileQueued ? { whileQueued: (turn) => (ctx.whileQueued as NonNullable<typeof ctx.whileQueued>)(turn) } : {}),
        label: user ? `${ctx.rule.name} · ${user}` : ctx.rule.name,
        what,
        test: ctx.test,
        rule: ctx.rule,
        event: ctx.event,
        runId: ctx.runId,
        follows: ctx.rule.kind === "alert",
        signal: ctx.signal,
        volume: p.volume,
        audio: () => ready ?? speak(),
        sleepWith: (ms, signal) => ctx.sleepWith(ms, signal),
      });
      ctx.note(outcome.note);
    },
  };

  function skip(): number {
    if (!current) return 0;
    current.cut = "skip";
    current.stop.abort();
    return 1;
  }

  function pause(next: boolean): boolean {
    if (next === paused) return paused;
    paused = next;
    if (next) {
      resumed = new Promise<void>((resolve) => {
        resume = resolve;
      });
      // What is heard stops now (lesson 132), and is read again from the start once resumed.
      if (current?.holds) {
        current.cut = "pause";
        current.stop.abort();
      }
    } else {
      resume?.();
      resume = null;
    }
    log.info(next ? "Read aloud paused" : "Read aloud resumed");
    changed();
    return paused;
  }

  const skipAction: ActionDefinition<Record<string, never>> = {
    name: READ_ALOUD_SKIP_ACTION,
    label: "Skip what is being read aloud",
    parse: () => ({}),
    run(_p, ctx) {
      if (ctx.test) return ctx.note("Test run: would stop what is being read aloud.");
      ctx.note(skip() > 0 ? "Stopped what was being read aloud." : "Nothing was being read aloud.");
    },
  };

  function ownVoiceView(id: VoiceId): ReadAloudVoice {
    const v = allVoices().find((x) => x.id === id);
    if (!v) throw new OwnVoiceError("That voice isn't there any more.");
    return v;
  }

  return {
    action,
    skipAction,

    async start(options = {}) {
      stopped = false;
      await rm(deps.tempDir, { recursive: true, force: true }).catch((err: unknown) => log.warn("could not clear old readings", { error: err }));
      await deps.voices.open();
      if (options.look !== false) void lookAgain();
    },

    async stop() {
      stopped = true;
      current?.stop.abort();
      await deps.engines.stop().catch((err: unknown) => log.warn("could not stop the speech engines", { error: err }));
    },

    state,
    refresh: changed,

    setLive(live) {
      const now = live === true;
      if (now && !wasLive && mutedWarningOff) {
        mutedWarningOff = false;
        changed();
      }
      wasLive = now;
    },

    async lookAgain() {
      await lookAgain();
      return state();
    },

    async saveSettings(patch) {
      const defined = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as Partial<ReadAloudSettings>;
      await deps.settings.update(readAloudArea, (now) => ({ ...now, ...defined }));
      changed();
      return state();
    },

    cleanUp(text, cheer) {
      const s = settings();
      return cleanUp(text, {
        leaveOutLinks: s.leaveOutLinks,
        shortenRepeats: s.shortenRepeats,
        cutAt: s.cutAt,
        blockedWords: deps.blockedWords(),
        cheer: cheer === true,
      });
    },

    async say(params) {
      const s = settings();
      const said =
        params.clean === false
          ? params.text.replace(/\s+/g, " ").trim()
          : cleanUp(params.text, { leaveOutLinks: s.leaveOutLinks, shortenRepeats: s.shortenRepeats, cutAt: s.cutAt, blockedWords: deps.blockedWords() });
      if (!said) return { ok: false, reason: REFUSAL_NOTES["nothing-left"] };
      const voice = voiceFor(params.voice);
      if (!voice) return { ok: false, reason: NO_VOICES_REASON };
      if (params.where === "obs" && !deps.overlay().connected) return { ok: false, reason: OVERLAY_AWAY_REASON };
      const unheard = params.where === "obs" ? deps.notOnStream?.() : null;
      if (unheard) return { ok: false, reason: unheard };
      const started = deps.now();
      let audio: Audio;
      try {
        audio = capped(await make(said, voice, params.voice, params.speed ?? s.usualSpeed));
      } catch (err) {
        log.warn("a test reading could not be made", { error: err });
        return { ok: false, reason: `The voice couldn't read it. ${err instanceof Error ? err.message : ""}`.trim().slice(0, 600) };
      }
      const ms = Math.max(0, Math.round(deps.now() - started));
      const seconds = Math.round(secondsOf(audio) * 100) / 100;
      if (params.where === "here") return { ok: true, asset: await serve(audio), said, seconds, ms };
      const runId = `read-aloud-test-${newId()}`;
      const rule: RunRuleRef = { id: "read-aloud-test", name: "Read aloud test", kind: "custom" };
      const event: StreamEvent = { id: newId(), type: "read_aloud.test", timestamp: deps.now(), source: "showsteward", payload: {} };
      void perform({
        label: "Test reading",
        what: "a test",
        test: true,
        rule,
        event,
        runId,
        follows: false,
        signal: new AbortController().signal,
        volume: params.volume ?? 1,
        audio: () => Promise.resolve(audio),
        sleepWith,
        ignoresPause: true,
      }).catch((err: unknown) => log.warn("a test reading in OBS did not play", { error: err }));
      return { ok: true, asset: null, said, seconds, ms };
    },

    skip,
    pause,

    async keepUsualFor(voice) {
      for (const rule of deps.rules.list()) {
        if (!readAloudSteps(rule.actions).some((p) => stepVoice(p) === voice)) continue;
        const actions = mapReadAloudSteps(rule.actions, (params) => (stepVoice(params) === voice ? { ...params, voice: null } : params));
        await deps.rules.update(rule.id, { actions });
      }
      dismissed.add(voice);
      changed();
      return state();
    },

    async dismiss(card) {
      if (card.card === "gone") dismissed.add(card.voice);
      else if (card.card === "muted") mutedWarningOff = true;
      else {
        const scene = card.scene.slice(0, 200);
        await deps.settings.update(readAloudArea, (now) =>
          now.notForScenes.includes(scene) ? now : { ...now, notForScenes: [...now.notForScenes, scene].slice(-200) },
        );
      }
      changed();
      return state();
    },

    takeBegin: (sampleRate) => takes.begin(sampleRate),
    takeAppend: (take, pcm) => takes.append(take, pcm),
    takeCheck: (take) => takes.check(take),
    takeDiscard: (take) => takes.discard(take),

    async voiceMake(take) {
      const cloning = deps.engines.cloning();
      if (!cloning.available) return { ok: false, reason: cloning.reason ?? "Voices can't be made on this computer." };
      const started = deps.now();
      const check = takes.check(take);
      if (check.problem === "quiet" || check.problem === "short")
        return { ok: false, reason: "The recording needs at least 10 seconds of talking, loud enough. Record again." };
      try {
        const voice = await deps.voices.draft(trimSilence(takes.audio(take)));
        await deps.engines.warm();
        return { ok: true, voice, ms: Math.max(0, Math.round(deps.now() - started)) };
      } catch (err) {
        log.warn("a voice could not be made from a recording", { error: err });
        return { ok: false, reason: err instanceof Error ? err.message.slice(0, 600) : "The voice couldn't be made." };
      }
    },

    async voiceSave(voice, name) {
      const saved = await deps.voices.save(voice, name);
      changed();
      return ownVoiceView(saved.id);
    },

    async voiceRename(voice, name) {
      const renamed = await deps.voices.rename(voice, name);
      changed();
      return ownVoiceView(renamed.id);
    },

    async voiceDelete(voice) {
      await deps.voices.remove(voice);
      // Steps that used it read with the usual voice; if it was the usual voice, the first voice there is.
      if (settings().usualVoice === voice) await deps.settings.update(readAloudArea, (now) => ({ ...now, usualVoice: null }));
      changed();
    },

    resolve(id) {
      const file = READ_ALOUD_ASSET_ID.test(id) ? served.get(id) : undefined;
      return Promise.resolve(file ? { root: deps.tempDir, file, contentType: "audio/wav", immutable: true } : null);
    },

    health() {
      if (!looked || looking) return { state: "ok", reason: "Looking for voices." };
      const usable = allVoices().some((v) => v.available);
      if (usable) return { state: "ok" };
      return readAloudUses(deps.rules.list()).length > 0
        ? { state: "degraded", reason: "Read aloud: no voices" }
        : { state: "off", off: "not-set-up", reason: "No voices; nothing reads aloud." };
    },
  };
}

/** The overlay server said no, or no overlay page got it (publishEvent answers with how many pages did). */
function notSent(sent: unknown): boolean {
  if (typeof sent !== "object" || sent === null) return false;
  const result = sent as { ok?: unknown; value?: unknown };
  return result.ok === false || result.value === 0;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

/** The promise, or a rejection as soon as the signal fires. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new Error("stopped"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(new Error("stopped"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}
