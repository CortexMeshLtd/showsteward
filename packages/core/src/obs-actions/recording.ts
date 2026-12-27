/**
 * Recording in OBS (decision records 17 and 38, mock-up D-31).
 *
 * - "Start or stop recording" from a rule always asks in the dashboard first: the rule waits and
 *   the question opens in every dashboard window. The first answer counts. With no answer in 60
 *   seconds (or Esc, or Not now) it is not done, and the rule carries on. Several questions wait
 *   in a line, oldest first; each has its 60 seconds once it shows. If OBS is already as asked,
 *   nothing is asked. With every window closed to the tray, the dashboard opens on the question.
 * - The streamer's own press (the dashboard, a deck button, a hotkey) does not ask: `press`.
 * - "Add a recording chapter" never asks. Chapters need obs-websocket 5.5 or later and the
 *   Hybrid MP4 recording format; anything else fails with a plain message saying so.
 *
 * Every outcome is a line of recording activity (D-31 "What Activity shows afterwards"); a line
 * for something not done offers to do it now.
 */
import {
  OBS_RECORDING_ACTIVITY_MAX,
  OBS_RECORDING_ASK_MS,
  OBS_RECORDING_MAX_QUESTIONS,
  type ObsRecordingActivity,
  type ObsRecordingQuestion,
  type ObsRecordingState,
  type StreamEvent,
} from "@showsteward/protocol";
import type { ActionContext, ActionDefinition } from "../engine/index.js";
import { ObsError, type Obs } from "../obs/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { PretendObs } from "./pretend.js";
import { needObs, obsReason, obsRequest, recordStatus } from "./requests.js";

export interface RecordingParams {
  /** true: start recording; false: stop. */
  start: boolean;
}

export interface ChapterParams {
  /** The chapter's name, a template ("Boss: {args}"). Empty: OBS names it. */
  name: string;
}

export const MAX_CHAPTER_NAME = 200;

export interface RecordingControlDeps {
  obs: Obs | null;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  newId: () => string;
  /** Whether any ShowSteward window is open; with none, `openWindow` brings the dashboard up to ask. */
  windowOpen?: () => boolean;
  openWindow?: () => void;
  /** The catalogue's name for an event type, for a rule's "runs when …" words. */
  eventLabel?: (type: string) => string | undefined;
  /** How long a question waits once it shows. Default OBS_RECORDING_ASK_MS ; a test of the whole app may shorten it. */
  askMs?: () => number;
  /** Told of what a rehearsal's run asks OBS for. */
  pretend?: Pick<PretendObs, "expect">;
}

export interface RecordingControl {
  state(): ObsRecordingState;
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: (state: ObsRecordingState) => void): () => void;
  /** Allow or Not now. The first answer counts. */
  answer(question: string, allow: boolean): { ok: boolean; message: string };
  /** The streamer's own press: starts or stops recording without asking. Throws with a plain reason. */
  press(recording: boolean, from?: string): Promise<void>;
  /** Adds a line of activity (the replay uses it too). */
  note(line: Omit<ObsRecordingActivity, "id" | "at">): void;
  /** Lets go every question (ShowSteward stopping): none was allowed. */
  dropAll(): void;
  readonly recordAction: ActionDefinition<RecordingParams>;
  readonly chapterAction: ActionDefinition<ChapterParams>;
}

type Answer = "allow" | "no" | "timeout" | "cancelled";

interface Waiting {
  view: ObsRecordingQuestion;
  settle: (answer: Answer) => void;
  cancelTimer: (() => void) | null;
  /** How long it waits once it shows. */
  waitMs: number;
}

/** "runs when the stream starts" for the event that started a run. */
export function ruleWhen(event: StreamEvent, label?: string): string {
  switch (event.type) {
    case "stream.started":
      return "runs when the stream starts";
    case "stream.ended":
      return "runs when the stream ends";
    case "obs.stream.started":
      return "runs when OBS starts streaming";
    case "obs.stream.stopped":
      return "runs when OBS stops streaming";
    case "obs.scene.changed": {
      const scene = (event.payload as { scene?: unknown } | null)?.scene;
      return typeof scene === "string" && scene ? `runs when OBS switches to "${scene}"` : "runs when the OBS scene changes";
    }
    case "chat.command": {
      const command = (event.payload as { command?: unknown } | null)?.command;
      return typeof command === "string" && command ? `runs when someone types !${command}` : "runs when someone types a command";
    }
    case "manual.fired":
      return "runs when you play it by hand";
    case "timer.fired":
      return "runs on a timer";
    default:
      return label ? `runs on "${label}"` : "runs now";
  }
}

/** "3:12:40" or "4:05". */
export function clockWords(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export function parseRecording(p: Record<string, unknown>): RecordingParams {
  if (typeof p.start !== "boolean") throw new Error("start must be true (start recording) or false (stop recording)");
  return { start: p.start };
}

export function parseChapter(p: Record<string, unknown>): ChapterParams {
  const name = p.name ?? "";
  if (typeof name !== "string" || name.length > MAX_CHAPTER_NAME) throw new Error(`name must be text of up to ${MAX_CHAPTER_NAME} characters`);
  return { name };
}

/** obs-websocket 5.5 or later: CreateRecordChapter exists. Unknown versions count as new enough. */
export function hasChapters(webSocketVersion: string | undefined): boolean {
  if (!webSocketVersion) return true;
  const [major = 0, minor = 0] = webSocketVersion.split(".").map((n) => Number.parseInt(n, 10));
  return major > 5 || (major === 5 && minor >= 5);
}

export const CHAPTER_TOO_OLD = "Recording chapters need a newer OBS, with its WebSocket server at version 5.5 or later. Update OBS to add chapters.";
export const CHAPTER_NOT_HYBRID =
  "OBS adds chapters only while it records as Hybrid MP4. In OBS, choose Hybrid MP4 under Settings › Output › Recording › Recording Format.";
export const CHAPTER_NOT_RECORDING = "OBS isn't recording, so there is no recording to add a chapter to.";

export function createRecordingControl(deps: RecordingControlDeps): RecordingControl {
  const log = deps.logger.child("obs-recording");
  const schedule = deps.schedule ?? systemSchedule;
  const askMs = deps.askMs ?? (() => OBS_RECORDING_ASK_MS);
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: ObsRecordingState) => void>();
  /** Oldest first; the first is the one shown. */
  const line: Waiting[] = [];
  let activity: ObsRecordingActivity[] = [];

  const state = (): ObsRecordingState => ({ questions: line.map((w) => ({ ...w.view })), activity: activity.map((a) => ({ ...a })) });

  function changed(): void {
    const current = state();
    for (const listener of [...listeners]) {
      try {
        listener(current);
      } catch (err) {
        log.error("a recording state listener failed", { error: err });
      }
    }
  }

  function note(entry: Omit<ObsRecordingActivity, "id" | "at">): void {
    activity = [{ ...entry, id: deps.newId(), at: now() }, ...activity].slice(0, OBS_RECORDING_ACTIVITY_MAX);
    changed();
  }

  /** Shows the first question in the line: its 60 seconds start now. */
  function showFirst(): void {
    const first = line[0];
    if (!first || first.cancelTimer) return;
    const wait = askMs();
    first.waitMs = wait;
    first.view.expiresAt = now() + wait;
    first.cancelTimer = schedule(() => first.settle("timeout"), wait);
  }

  function ask(view: Omit<ObsRecordingQuestion, "id" | "askedAt" | "expiresAt">, signal: AbortSignal): Promise<{ answer: Answer; seconds: number }> {
    return new Promise((resolve) => {
      const waiting: Waiting = {
        view: { ...view, id: deps.newId(), askedAt: now(), expiresAt: null },
        cancelTimer: null,
        waitMs: 0,
        settle(answer) {
          const index = line.indexOf(waiting);
          if (index < 0) return;
          line.splice(index, 1);
          waiting.cancelTimer?.();
          signal.removeEventListener("abort", onAbort);
          showFirst();
          changed();
          resolve({ answer, seconds: Math.round(waiting.waitMs / 1000) });
        },
      };
      const onAbort = (): void => waiting.settle("cancelled");
      signal.addEventListener("abort", onAbort, { once: true });
      line.push(waiting);
      showFirst();
      changed();
      if (deps.windowOpen && !deps.windowOpen()) deps.openWindow?.();
    });
  }

  const words = (start: boolean) =>
    start
      ? { verb: "start", done: "Recording started", notDone: "Recording not started", failed: "Recording didn't start", already: "OBS was already recording" }
      : { verb: "stop", done: "Recording stopped", notDone: "Recording not stopped", failed: "Recording didn't stop", already: "OBS wasn't recording" };

  async function setRecording(obs: Obs, start: boolean): Promise<void> {
    await obsRequest(obs, start ? "start recording" : "stop recording", start ? "StartRecord" : "StopRecord");
  }

  const recordAction: ActionDefinition<RecordingParams> = {
    name: "obs.recording",
    label: "Start or stop recording in OBS",
    outsideEffects: true,
    // Its own wait in the line, plus up to a full line ahead of it, plus OBS's answers.
    timeoutMs: OBS_RECORDING_ASK_MS * (OBS_RECORDING_MAX_QUESTIONS + 1) + 30_000,
    parse: parseRecording,
    async run(p, ctx: ActionContext) {
      const w = words(p.start);
      if (ctx.test) return ctx.note(`Test run: would ask you on the dashboard to ${w.verb} recording in OBS.`);
      const obs = needObs(deps.obs);
      const status = await recordStatus(obs, `${w.verb} recording`);
      if (status.active === p.start) {
        const text = `"${ctx.rule.name}" asked to ${w.verb} recording, but ${w.already}, so nothing was asked`;
        note({ kind: "recording", outcome: "not-done", title: text, detail: null, offer: null });
        return ctx.note(`Nothing to do: ${w.already}.`);
      }
      if (line.length >= OBS_RECORDING_MAX_QUESTIONS)
        throw new Error(`ShowSteward is already asking you about ${line.length} recording changes. Answer those on the dashboard first.`);
      const { answer, seconds } = await ask(
        {
          start: p.start,
          ruleName: ctx.rule.name.slice(0, 200),
          ruleWhen: ruleWhen(ctx.event, deps.eventLabel?.(ctx.event.type)).slice(0, 300),
          recordingForMs: p.start ? null : status.durationMs,
        },
        ctx.signal,
      );
      log.info("a recording question was answered", { rule: ctx.rule.id, start: p.start, answer });
      if (answer === "allow") {
        const notAfterAll = ctx.rehearsal === true ? deps.pretend?.expect(p.start ? "obs.recording.started" : "obs.recording.stopped") : undefined;
        try {
          await setRecording(obs, p.start);
        } catch (err) {
          notAfterAll?.();
          note({ kind: "recording", outcome: "failed", title: w.failed, detail: obsReason(err), offer: null });
          throw err;
        }
        note({ kind: "recording", outcome: "done", title: w.done, detail: `you allowed "${ctx.rule.name}"`, offer: null });
        return ctx.note(`You allowed it: ${w.done.toLowerCase()}.`);
      }
      if (answer === "cancelled") return ctx.note("Not done: the rule was stopped before you answered.");
      const offer = p.start ? "start" : "stop";
      if (answer === "no") {
        note({ kind: "recording", outcome: "not-done", title: w.notDone, detail: `you chose Not now for "${ctx.rule.name}"`, offer });
        return ctx.note("Not done: you chose Not now.");
      }
      note({
        kind: "recording",
        outcome: "not-done",
        title: w.notDone,
        detail: `no answer to "${ctx.rule.name}" in ${seconds} seconds`,
        offer,
      });
      ctx.note(`Not done: no answer in ${seconds} seconds.`);
    },
  };

  const chapterAction: ActionDefinition<ChapterParams> = {
    name: "obs.chapter",
    label: "Add a recording chapter in OBS",
    outsideEffects: true,
    parse: parseChapter,
    async run(p, ctx) {
      const name = ctx.render(p.name).trim().slice(0, MAX_CHAPTER_NAME);
      const called = name ? ` "${name}"` : "";
      if (ctx.test) return ctx.note(`Test run: would add a chapter${called} to OBS's recording.`);
      const obs = needObs(deps.obs);
      const fail = (reason: string): never => {
        note({ kind: "chapter", outcome: "failed", title: `Chapter${called} not added`, detail: reason, offer: null });
        throw new Error(`ShowSteward could not add the chapter. ${reason}`);
      };
      if (!hasChapters(obs.state().version?.webSocket)) fail(CHAPTER_TOO_OLD);
      const status = await recordStatus(obs, "add the chapter");
      if (!status.active) fail(CHAPTER_NOT_RECORDING);
      try {
        await obsRequest(obs, "add the chapter", "CreateRecordChapter", name ? { chapterName: name } : {});
      } catch (err) {
        const text = err instanceof Error ? err.message : String(err);
        // OBS closed or did not answer: that is the reason, not the format.
        if (!(err instanceof ObsError) || err.code !== "failed") fail(text.replace(/^ShowSteward could not add the chapter\.\s*/, ""));
        // OBS says no to a chapter for one reason while it records: the format has no chapters.
        fail(/not valid|unknown request/i.test(text) ? CHAPTER_TOO_OLD : CHAPTER_NOT_HYBRID);
      }
      note({ kind: "chapter", outcome: "done", title: `Chapter${called} added to the recording`, detail: `from "${ctx.rule.name}"`, offer: null });
    },
  };

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    answer(question, allow) {
      const waiting = line.find((w) => w.view.id === question);
      if (!waiting) return { ok: false, message: "That question has already been answered or has run out of time." };
      waiting.settle(allow ? "allow" : "no");
      return { ok: true, message: allow ? "Allowed." : "Not done." };
    },
    async press(recording, from = "you pressed") {
      const w = words(recording);
      const obs = needObs(deps.obs);
      const status = await recordStatus(obs, `${w.verb} recording`);
      if (status.active === recording) throw new Error(recording ? "OBS is already recording." : "OBS isn't recording.");
      try {
        await setRecording(obs, recording);
      } catch (err) {
        note({ kind: "recording", outcome: "failed", title: w.failed, detail: obsReason(err), offer: null });
        throw err;
      }
      note({ kind: "recording", outcome: "done", title: w.done, detail: `${from} ${recording ? "Start" : "Stop"} recording`, offer: null });
    },
    note,
    dropAll() {
      for (const waiting of [...line]) waiting.settle("cancelled");
    },
    recordAction,
    chapterAction,
  };
}
