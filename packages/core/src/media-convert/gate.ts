/**
 * The two rules every conversion keeps, in front of the converter itself, so nothing that adds a
 * file (the importer, a shared animation, a theme, one written later) can go round them:
 *
 * - One conversion runs at a time.
 * - "Wait to convert videos while I am live" (S-A04): a video's conversion does not start while
 *   live, and one already running when the stream starts, or when this is ticked, is stopped and starts again after it.
 *
 * The importer (import-queue.ts) holds its own jobs while live, so that the ones behind them carry
 * on and S-A04 can say so. It tells the gate with `whileLive`.
 */
import type { ImportConverter, PlannedConversion } from "../assets/index.js";
import type { Logger } from "../ports/index.js";

type RunOptions = Parameters<PlannedConversion["run"]>[0];
type RunOutcome = Awaited<ReturnType<PlannedConversion["run"]>>;

export interface ConversionGateDeps {
  converter: ImportConverter;
  /** The saved "Wait to convert videos while I am live" (settings area "media-import"). */
  waitWhileLive: () => boolean;
  logger: Logger;
}

export interface ConversionGate extends ImportConverter {
  /** Whether the channel is live now. */
  setLive(live: boolean): void;
  /** The saved choice changed: looks again at what may run. */
  recheck(): void;
}

interface Job {
  readonly conversion: PlannedConversion;
  readonly options: RunOptions;
  readonly resolve: (outcome: RunOutcome) => void;
  readonly reject: (err: unknown) => void;
  /** Said to the caller last: it waits for the stream to end. */
  held: boolean;
  /** Set while it runs. */
  stop: AbortController | null;
  again: boolean;
}

const CANCELLED: RunOutcome = { ok: false, reason: "Cancelled. Nothing was added.", cancelled: true };

export function createConversionGate(deps: ConversionGateDeps): ConversionGate {
  const log = deps.logger.child("media-convert");
  const waiting: Job[] = [];
  let running: Job | null = null;
  let live = false;

  const mustWait = (job: Job): boolean => live && job.conversion.video && job.options.whileLive !== true && deps.waitWhileLive();

  function sayHeld(job: Job, held: boolean): void {
    if (job.held === held) return;
    job.held = held;
    job.options.onHold?.(held);
  }

  function pump(): void {
    for (const job of waiting) sayHeld(job, mustWait(job));
    if (running) return;
    const at = waiting.findIndex((job) => !mustWait(job));
    const job = waiting[at];
    if (!job) return;
    waiting.splice(at, 1);
    running = job;
    void work(job).finally(() => {
      running = null;
      pump();
    });
  }

  async function work(job: Job): Promise<void> {
    const stop = new AbortController();
    const onAbort = (): void => stop.abort();
    job.stop = stop;
    job.options.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const outcome = await job.conversion.run({ ...job.options, signal: stop.signal });
      if (job.again && !outcome.ok && outcome.cancelled && !job.options.signal?.aborted) {
        job.again = false;
        waiting.unshift(job);
        watch(job);
        return;
      }
      job.resolve(outcome);
    } catch (err) {
      job.reject(err);
    } finally {
      job.stop = null;
      job.options.signal?.removeEventListener("abort", onAbort);
    }
  }

  /** Cancelled while it waits: it leaves the line at once. */
  function watch(job: Job): void {
    job.options.signal?.addEventListener(
      "abort",
      () => {
        const at = waiting.indexOf(job);
        if (at < 0) return;
        waiting.splice(at, 1);
        job.resolve(CANCELLED);
      },
      { once: true },
    );
  }

  function run(conversion: PlannedConversion, options: RunOptions): Promise<RunOutcome> {
    if (options.signal?.aborted) return Promise.resolve(CANCELLED);
    return new Promise<RunOutcome>((resolve, reject) => {
      const job: Job = { conversion, options, resolve, reject, held: false, stop: null, again: false };
      waiting.push(job);
      watch(job);
      pump();
    });
  }

  /** Stops a video that must wait now, and goes on with what needn't. */
  function look(): void {
    if (running && !running.again && mustWait(running)) {
      log.info("a video conversion waits until the stream ends");
      running.again = true;
      running.stop?.abort();
    }
    pump();
  }

  return {
    available: () => deps.converter.available(),
    async decide(input) {
      const decision = await deps.converter.decide(input);
      if (decision.action !== "convert") return decision;
      const { conversion } = decision;
      return { action: "convert", conversion: { ...conversion, run: (options) => run(conversion, options) } };
    },
    setLive(value) {
      if (live === value) return;
      live = value;
      look();
    },
    recheck: look,
  };
}
