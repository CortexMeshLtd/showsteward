/**
 * Instant replay (decision record 38, mock-up O-14): "Save a replay and play it".
 *
 * Asks OBS to save its replay buffer (SaveReplayBuffer), learns where the file went (OBS's
 * ReplayBufferSaved event, or GetLastReplayBufferReplay when that does not come), and plays it on
 * the overlay: full screen on the effects lane, waiting its turn like a command animation, while
 * alerts keep their own lane and play in front of it. ShowSteward serves the saved file to the
 * overlay itself, at /assets/<id> under a random id made for that one file, so no extra OBS source
 * is needed and no other file can be reached that way. The few latest replays stay served.
 *
 * The clip's sound is off unless the step says otherwise; then the music dips while it plays.
 * Skip on the dashboard (the effects lane's skip) ends it at once. If OBS's replay buffer is not
 * running, nothing plays and the step fails saying how to turn it on; the recording activity says
 * so too.
 */
import { randomUUID } from "node:crypto";
import { open, stat } from "node:fs/promises";
import path from "node:path";
import {
  OVERLAY_WIDGET_SOURCE,
  REPLAY_FEED_EVENTS,
  REPLAY_MAX_MS,
  REPLAY_WIPE_MS,
  type ObsRecordingActivity,
  type ReplayPlayPayload,
  type StreamEvent,
} from "@showsteward/protocol";
import { showsTestTag, type ActionContext, type ActionDefinition } from "../engine/index.js";
import type { Obs, ObsData } from "../obs/index.js";
import { createDelivery, NOT_SHOWN_REASON, type AssetFile } from "../overlay-server/index.js";
import { takeTurn, type RequestPlay } from "../scheduler/index.js";
import { needObs, obsRequest } from "./requests.js";

export const REPLAY_ACTION_NAME = "obs.replay";
/** How long to wait for OBS to say the file is written before asking for the last replay's path. */
export const REPLAY_SAVED_WAIT_MS = 10_000;
/** How long a clip plays when its length cannot be read: OBS's replay buffer is usually 20 to 30 seconds. */
export const REPLAY_DEFAULT_MS = 30_000;
/** Saved replays kept served at once (the one playing, and the few before it). */
const SERVED_MAX = 3;

/** What the overlay page can play, by the file's extension. */
const PLAYABLE: Readonly<Record<string, string>> = {
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
};

/** The video codecs the overlay page can play, as FFprobe names them (the same ones the media library keeps as they are). */
const PLAYABLE_CODECS: ReadonlySet<string> = new Set(["h264", "vp8", "vp9", "av1"]);
/** How the streamer knows the others, in OBS's own encoder list. */
const CODEC_NAMES: Readonly<Record<string, string>> = { hevc: "HEVC (H.265)", prores: "ProRes" };

export const REPLAY_BUFFER_OFF =
  "OBS's replay buffer isn't running, so there is no replay to save. In OBS, click Start Replay Buffer under Controls (turn it on first in Settings › Output › Replay Buffer).";

const NO_PAGE_FOR_REPLAY = "No overlay page was open in OBS. Check that the scene on air holds its layout's source. The replay is in OBS's recording folder.";

export interface ReplayParams {
  /** Play it on stream; off: only save it. Default true. */
  play: boolean;
  /** Play the clip's own sound (and dip the music). Default false. */
  sound: boolean;
}

export interface ReplayDeps {
  obs: Obs | null;
  /** Sends an event to the overlay page. */
  publish: (event: StreamEvent) => unknown;
  newId: () => string;
  now: () => number;
  /** Waits for a turn on the effects lane. Without it the replay plays at once (tests). */
  requestPlay?: RequestPlay;
  /** Why nothing on the effects lane can be seen on stream now (the layout showing hides it); null when it can. */
  cannotShow?: () => string | null;
  duck?: (key: string) => void;
  restore?: (key: string) => void;
  /** The clip's length and what its video is (FFprobe's codec name), or null when they cannot be read. */
  probe?: (file: string) => Promise<ReplayProbe | null>;
  /** A line of recording and replay activity. */
  note?: (line: Omit<ObsRecordingActivity, "id" | "at">) => void;
  savedWaitMs?: number;
  /** A file's size, or null when it is not there. Default: the file system. */
  fileSize?: (file: string) => Promise<number | null>;
}

export interface ReplayProbe {
  durationMs: number | null;
  videoCodec: string | null;
}

/** How a replay's turn ended. */
type ReplayEnd = "played" | "stopped" | "not-shown";

export interface Replays {
  readonly action: ActionDefinition<ReplayParams>;
  /** For the overlay server's /assets/<id>: a saved replay, or null for any id that is not one. */
  resolve(id: string): Promise<AssetFile | null>;
  /** Serves a saved file under a new id (exported for tests). */
  serve(file: string): string;
}

export function parseReplay(p: Record<string, unknown>): ReplayParams {
  const play = p.play ?? true;
  const sound = p.sound ?? false;
  if (typeof play !== "boolean") throw new Error("play must be true or false");
  if (typeof sound !== "boolean") throw new Error("sound must be true or false");
  return { play, sound };
}

const defaultFileSize = async (file: string): Promise<number | null> => {
  try {
    const s = await stat(file);
    return s.isFile() ? s.size : null;
  } catch {
    return null;
  }
};

/** Reads a few bytes, so a file still being written by OBS is noticed as unreadable rather than half-played. */
export async function readable(file: string): Promise<boolean> {
  try {
    const handle = await open(file, "r");
    await handle.close();
    return true;
  } catch {
    return false;
  }
}

export function createReplays(deps: ReplayDeps): Replays {
  /** id -> the saved file, newest last. */
  const served = new Map<string, { file: string; contentType: string }>();
  const fileSize = deps.fileSize ?? defaultFileSize;

  function serve(file: string): string {
    const id = `replay-${randomUUID()}`;
    served.set(id, { file, contentType: PLAYABLE[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
    while (served.size > SERVED_MAX) served.delete(served.keys().next().value as string);
    return id;
  }

  /** One save at a time: OBS's "saved" message does not say which request it answers. */
  let saving: Promise<unknown> = Promise.resolve();
  function save(obs: Obs, signal: AbortSignal): Promise<string> {
    const mine = saving.then(() => {
      if (signal.aborted) throw new Error("The rule was stopped before OBS saved the replay.");
      return saveNow(obs, signal);
    });
    saving = mine.catch(() => undefined);
    return mine;
  }

  /** Saves the replay buffer and returns where OBS wrote it. */
  async function saveNow(obs: Obs, signal: AbortSignal): Promise<string> {
    const doing = "save the replay";
    const status = await obsRequest(obs, doing, "GetReplayBufferStatus");
    if (status.outputActive !== true) throw new Error(REPLAY_BUFFER_OFF);
    let resolveSaved: (file: string | null) => void = () => undefined;
    const saved = new Promise<string | null>((resolve) => (resolveSaved = resolve));
    const stopEvents = obs.onEvent((type: string, data: ObsData) => {
      if (type === "ReplayBufferSaved" && typeof data.savedReplayPath === "string" && data.savedReplayPath) resolveSaved(data.savedReplayPath);
    });
    const timer = setTimeout(() => resolveSaved(null), deps.savedWaitMs ?? REPLAY_SAVED_WAIT_MS);
    const onAbort = (): void => resolveSaved(null);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await obsRequest(obs, doing, "SaveReplayBuffer");
      const file = await saved;
      if (file) return file;
      if (signal.aborted) throw new Error("The rule was stopped before OBS saved the replay.");
      const last = await obsRequest(obs, doing, "GetLastReplayBufferReplay");
      if (typeof last.savedReplayPath === "string" && last.savedReplayPath) return last.savedReplayPath;
      throw new Error("ShowSteward could not save the replay. OBS did not say where it saved it; check OBS's recording folder.");
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      stopEvents();
    }
  }

  const deliver = createDelivery(deps.now);

  async function play(file: string, measured: number | null, params: ReplayParams, ctx: ActionContext, stop: AbortSignal, duck: boolean): Promise<ReplayEnd> {
    const id = serve(file);
    const durationMs = Math.max(500, Math.min(REPLAY_MAX_MS, Math.round(measured ?? REPLAY_DEFAULT_MS)));
    const payload: ReplayPlayPayload = { id: deps.newId(), asset: id, durationMs, sound: params.sound, test: showsTestTag(ctx) };
    const send = (): unknown => {
      const sent = deps.publish({ id: deps.newId(), type: REPLAY_FEED_EVENTS.play, timestamp: deps.now(), source: OVERLAY_WIDGET_SOURCE, payload });
      if (typeof sent === "object" && sent !== null && (sent as { ok?: unknown }).ok === false)
        throw new Error("The replay could not be sent to the overlay: it is not running.");
      return sent;
    };
    if (!(await deliver(send, (ms, signal) => ctx.sleepWith(ms, signal), stop))) return stop.aborted ? "stopped" : "not-shown";
    const duckKey = duck && params.sound ? `replay:${payload.id}` : null;
    if (duckKey) deps.duck?.(duckKey);
    let finished: boolean;
    try {
      // In, the clip, then out.
      finished = stop.aborted ? false : await ctx.sleepWith(durationMs + 2 * REPLAY_WIPE_MS, stop);
    } finally {
      if (duckKey) deps.restore?.(duckKey);
    }
    if (!finished) {
      deps.publish({ id: deps.newId(), type: REPLAY_FEED_EVENTS.stop, timestamp: deps.now(), source: OVERLAY_WIDGET_SOURCE, payload: { id: payload.id } });
      return "stopped";
    }
    return "played";
  }

  const action: ActionDefinition<ReplayParams> = {
    name: REPLAY_ACTION_NAME,
    label: "Save a replay and play it",
    outsideEffects: true,
    // Saving, and the longest clip. Waiting for its turn on the effects lane is not counted.
    timeoutMs: REPLAY_SAVED_WAIT_MS + REPLAY_MAX_MS + 30_000,
    parse: parseReplay,
    async run(p, ctx) {
      if (ctx.test) return ctx.note(p.play ? "Test run: would save OBS's replay and play it on stream." : "Test run: would save OBS's replay.");
      const obs = needObs(deps.obs);
      const from = `from "${ctx.rule.name}"`;
      let file: string;
      try {
        file = await save(obs, ctx.signal);
      } catch (err) {
        deps.note?.({ kind: "replay", outcome: "failed", title: "Replay not saved", detail: err instanceof Error ? err.message : String(err), offer: null });
        throw err;
      }
      if (!p.play) {
        deps.note?.({ kind: "replay", outcome: "done", title: "Replay saved", detail: from, offer: null });
        return ctx.note(`Saved the replay as "${path.basename(file)}".`);
      }
      const extension = path.extname(file).toLowerCase();
      let why: string | null = null;
      let measured: number | null = null;
      if (!PLAYABLE[extension])
        why = `OBS saved the replay as a ${extension || "file with no"} file, which the overlay can't play. In OBS, choose MP4, Hybrid MP4 or MKV under Settings › Output › Recording › Recording Format.`;
      else if ((await fileSize(file)) === null || !(await readable(file)))
        why = `ShowSteward can't read the replay OBS saved (${path.basename(file)}). Check OBS's recording folder.`;
      else {
        // Looked at before it takes a turn: a video the page can't decode would cover the game with black.
        const probed = await deps.probe?.(file).catch(() => null);
        const codec = probed?.videoCodec ?? null;
        measured = probed?.durationMs ?? null;
        if (codec !== null && !PLAYABLE_CODECS.has(codec))
          why = `OBS recorded the replay as ${CODEC_NAMES[codec] ?? codec} video, which the overlay can't play. In OBS, choose an H.264 or AV1 video encoder under Settings › Output › Recording.`;
      }
      if (why) {
        deps.note?.({ kind: "replay", outcome: "failed", title: "Replay saved but not played", detail: why, offer: null });
        throw new Error(why);
      }
      let end: ReplayEnd;
      let unseen: string | null = null;
      if (!deps.requestPlay) end = await play(file, measured, p, ctx, ctx.signal, true);
      else {
        const answer = await takeTurn(deps.requestPlay, ctx, {
          lane: "effects",
          label: "Instant replay",
          maxRunMs: REPLAY_MAX_MS + 10_000,
          alertsInFront: true,
        });
        if (!answer.ok) {
          deps.note?.({ kind: "replay", outcome: "not-done", title: "Replay saved but not played", detail: answer.reason, offer: null });
          return ctx.note(answer.reason);
        }
        let missed: string | undefined;
        try {
          unseen = deps.cannotShow?.() ?? null;
          end = unseen ? "not-shown" : await play(file, measured, p, ctx, AbortSignal.any([ctx.signal, answer.grant.signal]), answer.grant.duck);
          if (end === "not-shown") missed = unseen ?? NOT_SHOWN_REASON;
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          deps.note?.({ kind: "replay", outcome: "failed", title: "Replay saved but not played", detail: reason, offer: null });
          throw err;
        } finally {
          answer.grant.release(missed);
        }
      }
      switch (end) {
        case "played":
          deps.note?.({ kind: "replay", outcome: "done", title: "Replay played on stream", detail: from, offer: null });
          return ctx.note("Played the replay on stream.");
        case "stopped":
          deps.note?.({ kind: "replay", outcome: "not-done", title: "Replay stopped", detail: from, offer: null });
          return ctx.note("The replay was stopped.");
        case "not-shown": {
          const reason = unseen ? `${unseen}. The replay is in OBS's recording folder.` : NO_PAGE_FOR_REPLAY;
          deps.note?.({ kind: "replay", outcome: unseen ? "not-done" : "failed", title: "Replay saved but not played", detail: reason, offer: null });
          return ctx.note(reason);
        }
      }
    },
  };

  return {
    action,
    serve,
    resolve(id) {
      const found = served.get(id);
      if (!found) return Promise.resolve(null);
      // The folder it must be inside is its own: nothing else in OBS's recording folder can be reached.
      return Promise.resolve({ root: path.dirname(found.file), file: found.file, contentType: found.contentType, immutable: false });
    },
  };
}
