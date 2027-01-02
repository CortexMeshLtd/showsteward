/**
 * Hands files to the tag reader's worker thread (read-tags.ts). A file that takes too long, or brings
 * the thread down, is called unreadable and the thread is started again; where no thread can be
 * started the files are read here.
 */
import { Worker } from "node:worker_threads";
import { atWorkOn, type Logger } from "../ports/index.js";
import { readTags, UNREADABLE, WORKER_DATA, type ReadRequest, type ReadResult } from "./read-tags.js";

export interface TagReader {
  read(request: ReadRequest): Promise<ReadResult>;
  stop(): void;
}

export interface TagReaderDeps {
  logger: Logger;
  /** How long one file may take. Reading the tags of a file on a slow network takes a second or two. */
  timeoutMs?: number;
  idleMs?: number;
  startWorker?: () => Worker;
}

interface Job {
  request: ReadRequest;
  done: (result: ReadResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

const startThread = (): Worker =>
  // import.meta.url is this file: its neighbour has the same ending, .js when built and .ts in tests.
  new Worker(new URL(import.meta.url.replace(/reader(\.[cm]?[jt]s)(\?.*)?$/, "read-tags$1")), {
    workerData: WORKER_DATA,
    // A file built to fill the memory ends the thread and not the Core.
    resourceLimits: { maxOldGenerationSizeMb: 256 },
  });

export function createTagReader(deps: TagReaderDeps): TagReader {
  const log = deps.logger;
  const timeoutMs = deps.timeoutMs ?? 30_000;
  const jobs = new Map<number, Job>();
  let worker: Worker | null = null;
  /** The thread has answered at least once, so it can be started here. */
  let works = false;
  let unavailable = false;
  let stopped = false;
  let nextId = 0;
  let idle: ReturnType<typeof setTimeout> | undefined;

  const finish = (id: number, result: ReadResult): void => {
    const job = jobs.get(id);
    if (!job) return;
    jobs.delete(id);
    clearTimeout(job.timer);
    job.done(result);
    if (jobs.size === 0) {
      clearTimeout(idle);
      idle = setTimeout(() => end(), deps.idleMs ?? 15_000);
      idle.unref();
    }
  };

  function end(): void {
    const old = worker;
    worker = null;
    old?.removeAllListeners();
    old?.on("error", () => undefined);
    void old?.terminate();
  }

  /** The thread is gone with files still in it: the one that ended it is not read again, the rest are. */
  function restart(culprit: number | null): void {
    end();
    if (culprit !== null) finish(culprit, { result: "unplayable", format: UNREADABLE });
    if (stopped) return;
    for (const [id, job] of [...jobs]) {
      if (unavailable) void readTags(job.request).then((result) => finish(id, result));
      else send(id, job.request);
    }
  }

  function send(id: number, request: ReadRequest): void {
    if (!worker) {
      worker = (deps.startWorker ?? startThread)();
      worker.unref();
      worker.on("message", (answer: { id: number; result: ReadResult }) => {
        works = true;
        finish(answer.id, answer.result);
      });
      worker.on("error", (err) => {
        log.warn(works ? "the tag reader's thread ended, and is started again" : "the tag reader's thread could not be started", { error: err });
        // Which file did it is not known: with one left, that one; with more, the oldest.
        if (!works) unavailable = true;
        restart(works ? (jobs.keys().next().value ?? null) : null);
      });
    }
    worker.postMessage({ id, request });
  }

  return {
    read(request) {
      if (stopped) return Promise.resolve({ result: "busy", code: "ESTOPPED" });
      const answer = new Promise<ReadResult>((resolve) => {
        const id = ++nextId;
        clearTimeout(idle);
        const timer = setTimeout(() => {
          log.warn("a music file took too long to read", { seconds: timeoutMs / 1000 });
          // A slow disk or a file that goes round in circles: which is not known, so nothing is said about the file.
          finish(id, { result: "busy", code: "ETIMEDOUT" });
          if (!unavailable) restart(null);
        }, timeoutMs);
        timer.unref();
        jobs.set(id, { request, done: resolve, timer });
        if (unavailable) void readTags(request).then((result) => finish(id, result));
        else {
          try {
            send(id, request);
          } catch (err) {
            log.warn("the tag reader's thread could not be started", { error: err });
            unavailable = true;
            restart(null);
          }
        }
      });
      return atWorkOn("reading a song", answer);
    },
    stop() {
      stopped = true;
      clearTimeout(idle);
      for (const id of [...jobs.keys()]) finish(id, { result: "busy", code: "ESTOPPED" });
      clearTimeout(idle);
      end();
    },
  };
}
