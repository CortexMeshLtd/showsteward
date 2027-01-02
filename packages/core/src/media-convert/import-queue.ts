/**
 * S-A04's list of files being added: each file is a job that waits its turn, is checked, converted
 * when it needs to be, and ends added, not added (with the reason) or cancelled.
 *
 * - One job works at a time, in the order they were started ("Next in line"). That no two
 *   conversions ever run at once, from here or anywhere else, is the gate's work (gate.ts).
 * - "Wait to convert videos while I am live": a video that needs converting waits, holding its
 *   checked copy, until the stream ends; jobs behind it carry on. A video conversion already
 *   running when the stream starts is stopped and waits too (FFmpeg cannot be paused everywhere),
 *   then starts again from the file the streamer picked.
 * - Every change goes to subscribers (the `assets.imports` topic); progress at most four times a
 *   second.
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import { MAX_IMPORT_JOBS, type AssetImportJob, type AssetImportJobs, type AssetImportResult, type StreamSafety } from "@showsteward/protocol";
import { AssetsError, IMPORT_CANCELLED, type AssetStore, type PreparedImport } from "../assets/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { ConverterStatus } from "./converter.js";

export interface ImportJobInput {
  path: string;
  name?: string;
  streamSafety?: StreamSafety;
  /** S-A14: re-save every file (a shared animation's). */
  resave?: boolean;
  /** S-O07: added for a theme of the streamer's own, and goes with it. */
  forTheme?: boolean;
}

export interface ImportQueueDeps {
  store: Pick<AssetStore, "prepare">;
  converterStatus: () => ConverterStatus;
  /** The saved "Wait to convert videos while I am live" (settings area "media-import"), asked each time: it counts for what waits already. */
  waitWhileLive: () => boolean;
  clock: Clock;
  logger: Logger;
  /** Default: random UUIDs. */
  newId?: () => string;
  /** Least time between two progress-only messages, ms. Default 250. */
  progressIntervalMs?: number;
}

export interface ImportQueue {
  /** Adds a job and answers at once with it. */
  start(input: ImportJobInput): AssetImportJob;
  /** Adds a job and waits for its outcome (`assets.import`). */
  run(input: ImportJobInput): Promise<AssetImportResult>;
  /** False when there is no such job or it has finished. */
  cancel(id: string): boolean;
  /** Takes a job off the list, cancelling it first if it is still working. */
  dismiss(id: string): void;
  state(): AssetImportJobs;
  subscribe(listener: (state: AssetImportJobs) => void): () => void;
  /** Whether the channel is live now. */
  setLive(live: boolean): void;
  /** The saved choice changed: looks again at what must wait. */
  recheck(): void;
  /** Cancels everything and drops held copies (Core stopping). */
  stop(): Promise<void>;
}

interface Entry {
  job: AssetImportJob;
  input: ImportJobInput;
  prepared: PreparedImport | null;
  /** Known once checked: it needs a video conversion (the kind that waits while live). */
  video: boolean;
  abort: AbortController | null;
  /** Set when this video has to wait after all, during its conversion: it waits again instead of ending. */
  requeue: boolean;
  cancelled: boolean;
  waiters: ((result: AssetImportResult) => void)[];
}

const NEXT_IN_LINE = "Next in line.";
const HELD = "This video will be converted when your stream ends, so the stream keeps all of the computer's power.";
const FINISHED = new Set<AssetImportJob["state"]>(["added", "not-added", "cancelled"]);

const cleanFileName = (file: string) =>
  (
    path
      .basename(file)
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, "")
      .trim() || "file"
  ).slice(0, 260);

/** The line under a file that was in the library before Cancel could stop it. */
export const ADDED_BEFORE_CANCEL = "This file was added just before you pressed Cancel. If you don't want it, remove it from Your files, on Themes.";

/** The line under an added file (S-A04). */
export function addedMessage(result: Extract<AssetImportResult, { added: true }>): string {
  if (result.duplicate) return "This file is already in your media library, so it is kept once.";
  const lead = result.conversion?.summary ?? (result.asset.kind === "sound" ? "Ready to use." : "No changes needed.");
  return [lead, ...result.warnings].join(" ").slice(0, 600);
}

export function createImportQueue(deps: ImportQueueDeps): ImportQueue {
  const log = deps.logger.child("imports");
  const newId = deps.newId ?? randomUUID;
  const interval = deps.progressIntervalMs ?? 250;
  const entries: Entry[] = [];
  const listeners = new Set<(state: AssetImportJobs) => void>();
  let live = false;
  let running: Entry | null = null;
  let stopped = false;
  let lastProgressAt = 0;
  let pendingProgress: ReturnType<typeof setTimeout> | null = null;

  const now = () => deps.clock.now().getTime();

  function state(): AssetImportJobs {
    const jobs = entries.map((e) => ({ ...e.job }));
    const status = deps.converterStatus();
    return {
      jobs,
      working: jobs.filter((j) => !FINISHED.has(j.state)).length,
      total: jobs.length,
      converter: { available: status.available, reason: status.reason },
    };
  }

  function emit(): void {
    if (pendingProgress) {
      clearTimeout(pendingProgress);
      pendingProgress = null;
    }
    lastProgressAt = now();
    const snapshot = state();
    for (const listener of listeners) {
      try {
        listener(snapshot);
      } catch (err) {
        log.warn("an import listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  function emitProgress(): void {
    const wait = interval - (now() - lastProgressAt);
    if (wait <= 0) emit();
    else pendingProgress ??= setTimeout(emit, wait);
  }

  function update(entry: Entry, patch: Partial<AssetImportJob>): void {
    entry.job = { ...entry.job, ...patch };
  }

  /** What the store says is what happened: a file it had added by the time Cancel was pressed is said to be added. */
  function finish(entry: Entry, result: AssetImportResult): void {
    const cancelled = entry.cancelled && !result.added;
    const message = result.added ? (entry.cancelled && !result.duplicate ? ADDED_BEFORE_CANCEL : addedMessage(result)) : result.reason.slice(0, 600);
    update(entry, {
      state: cancelled ? "cancelled" : result.added ? "added" : "not-added",
      heldWhileLive: false,
      progress: null,
      secondsLeft: null,
      message: cancelled ? IMPORT_CANCELLED : message,
      conversion: result.added ? (result.conversion ?? null) : null,
      result,
      ...(result.added ? { kind: result.asset.kind } : {}),
      finishedAt: now(),
    });
    for (const waiter of entry.waiters.splice(0)) waiter(result);
    trim();
  }

  function trim(): void {
    while (entries.length > MAX_IMPORT_JOBS) {
      const index = entries.findIndex((e) => FINISHED.has(e.job.state));
      if (index < 0) break;
      entries.splice(index, 1);
    }
  }

  const held = (entry: Entry) => live && entry.video && deps.waitWhileLive();

  /** The stream started or ended, or the saved choice changed: stops a video that must wait now, says which wait, and goes on with the rest. */
  function look(): void {
    if (running && !running.requeue && held(running) && running.job.state === "converting") {
      log.info("a video conversion waits until the stream ends");
      running.requeue = true;
      running.abort?.abort();
    }
    for (const entry of entries) {
      if (entry.job.state !== "waiting" || entry.job.heldWhileLive === held(entry)) continue;
      update(entry, held(entry) ? { heldWhileLive: true, message: HELD } : { heldWhileLive: false, message: NEXT_IN_LINE });
    }
    emit();
    pump();
  }

  async function work(entry: Entry): Promise<void> {
    const abort = new AbortController();
    entry.abort = abort;
    try {
      if (!entry.prepared) {
        update(entry, { state: "checking", message: "Checking the file.", heldWhileLive: false });
        emit();
        const prepared = await deps.store.prepare(
          {
            path: entry.input.path,
            ...(entry.input.name !== undefined ? { name: entry.input.name } : {}),
            ...(entry.input.streamSafety ? { streamSafety: entry.input.streamSafety } : {}),
            ...(entry.input.resave ? { resave: true } : {}),
            ...(entry.input.forTheme ? { forTheme: true } : {}),
          },
          { signal: abort.signal },
        );
        if ("result" in prepared) {
          finish(entry, prepared.result);
          return;
        }
        entry.prepared = prepared.ready;
        entry.video = prepared.ready.conversion?.video === true;
        update(entry, { bytes: prepared.ready.bytes, kind: prepared.ready.kind });
        if (entry.cancelled) {
          await prepared.ready.discard();
          finish(entry, { added: false, reason: IMPORT_CANCELLED });
          return;
        }
        if (held(entry)) {
          update(entry, { state: "waiting", heldWhileLive: true, message: HELD });
          return;
        }
      }
      const prepared = entry.prepared;
      if (prepared.conversion) update(entry, { state: "converting", heldWhileLive: false, progress: 0, secondsLeft: null, message: prepared.conversion.doing });
      else update(entry, { state: "checking", heldWhileLive: false, message: "Adding the file." });
      emit();
      const result = await prepared.finish({
        signal: abort.signal,
        // Held while live here, not at the gate, so the jobs behind it carry on.
        whileLive: true,
        onProgress: (p) => {
          update(entry, { progress: p.fraction, secondsLeft: p.secondsLeft });
          emitProgress();
        },
      });
      entry.prepared = null;
      if (entry.requeue && !entry.cancelled && !result.added) {
        // It had to wait before it was added: it starts again from the streamer's file, when the stream ends or at once if it needn't wait by now.
        entry.requeue = false;
        update(entry, {
          state: "waiting",
          progress: null,
          secondsLeft: null,
          ...(held(entry) ? { heldWhileLive: true, message: HELD } : { message: NEXT_IN_LINE }),
        });
        return;
      }
      finish(entry, result);
    } catch (err) {
      if (entry.prepared) await entry.prepared.discard().catch(() => undefined);
      entry.prepared = null;
      log.error("a file could not be added", { error: err instanceof Error ? err.message : String(err) });
      const reason = err instanceof AssetsError ? err.message : "ShowSteward could not add this file. Try again; if it keeps happening, the log says more.";
      finish(entry, { added: false, reason });
    } finally {
      entry.abort = null;
    }
  }

  function pump(): void {
    if (running || stopped) return;
    const next = entries.find((e) => e.job.state === "waiting" && !held(e));
    if (!next) {
      emit();
      return;
    }
    running = next;
    void work(next).finally(() => {
      running = null;
      emit();
      pump();
    });
  }

  function start(input: ImportJobInput): AssetImportJob {
    const entry: Entry = {
      job: {
        id: newId(),
        fileName: cleanFileName(input.path),
        bytes: null,
        kind: null,
        state: "waiting",
        heldWhileLive: false,
        progress: null,
        secondsLeft: null,
        message: NEXT_IN_LINE,
        conversion: null,
        result: null,
        createdAt: now(),
        finishedAt: null,
      },
      input,
      prepared: null,
      video: false,
      abort: null,
      requeue: false,
      cancelled: false,
      waiters: [],
    };
    if (stopped) {
      entries.push(entry);
      finish(entry, { added: false, reason: "ShowSteward is closing, so the file was not added." });
      emit();
      return { ...entry.job };
    }
    entries.push(entry);
    trim();
    emit();
    pump();
    return { ...entry.job };
  }

  function cancel(id: string): boolean {
    const entry = entries.find((e) => e.job.id === id);
    if (!entry || FINISHED.has(entry.job.state)) return false;
    entry.cancelled = true;
    if (entry === running) {
      entry.abort?.abort();
      return true;
    }
    // Waiting: nothing is running for it.
    const prepared = entry.prepared;
    entry.prepared = null;
    if (prepared) void prepared.discard();
    finish(entry, { added: false, reason: IMPORT_CANCELLED });
    emit();
    return true;
  }

  return {
    start,
    run(input) {
      return new Promise<AssetImportResult>((resolve) => {
        const job = start(input);
        const entry = entries.find((e) => e.job.id === job.id);
        if (!entry || entry.job.result) resolve(entry?.job.result ?? { added: false, reason: IMPORT_CANCELLED });
        else entry.waiters.push(resolve);
      });
    },
    cancel,
    dismiss(id) {
      cancel(id);
      const index = entries.findIndex((e) => e.job.id === id);
      if (index < 0) return;
      const entry = entries[index];
      // A running job leaves the list once it has stopped.
      if (entry && entry === running) {
        entry.waiters.push(() => {
          const at = entries.indexOf(entry);
          if (at >= 0) entries.splice(at, 1);
        });
        return;
      }
      entries.splice(index, 1);
      emit();
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setLive(value) {
      if (live === value) return;
      live = value;
      look();
    },
    recheck: look,
    async stop() {
      stopped = true;
      if (pendingProgress) clearTimeout(pendingProgress);
      for (const entry of [...entries]) {
        if (!FINISHED.has(entry.job.state)) cancel(entry.job.id);
      }
      // Give a running FFmpeg its moment to be killed and its copy removed.
      const current = running;
      if (current) await new Promise<void>((resolve) => current.waiters.push(() => resolve()));
    },
  };
}
