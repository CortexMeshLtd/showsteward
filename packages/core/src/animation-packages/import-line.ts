/**
 * The line imports wait in: one at a time, as two must not both find a name free. An import can wait a long
 * while (a video is converted only once the stream has ended), so one waiting its turn can be cancelled at
 * once, without waiting behind the one before it, and closing ShowSteward stops them all together.
 * An animation file's "Add to library" and a command pack's "Add" each have a line (packages.ts,
 * command-pack-files/pack-files.ts).
 */
export interface ImportLine {
  /**
   * Runs `work` when its turn comes; `work` stops itself when its signal is aborted. Cancelled while it waits,
   * or asked for once stopped, it never runs and the answer is `cancelled()`. `outer` cancels it as `cancel` does.
   */
  run<T>(id: string, work: (signal: AbortSignal) => Promise<T>, cancelled: () => T | Promise<T>, outer?: AbortSignal): Promise<T>;
  /** Cancels the import with this id, waiting or running. False when there is none. */
  cancel(id: string): boolean;
  /** Whether the import with this id is waiting or running. */
  has(id: string): boolean;
  /** Whether any is waiting, running, or taking away what it had added. */
  busy(): boolean;
  /** Cancels them all, takes no more, and waits for the one running to take its things away. */
  stop(): Promise<void>;
}

interface Job {
  readonly id: string;
  /** Tells a running one to stop; answers a waiting one. */
  readonly cancel: () => void;
}

export function createImportLine(): ImportLine {
  const jobs = new Set<Job>();
  let last: Promise<void> = Promise.resolve();
  let stopped = false;
  return {
    async run<T>(id: string, work: (signal: AbortSignal) => Promise<T>, cancelled: () => T | Promise<T>, outer?: AbortSignal): Promise<T> {
      if (stopped || outer?.aborted) return cancelled();
      const abort = new AbortController();
      let answer!: (result: T | Promise<T>) => void;
      const result = new Promise<T>((resolve) => (answer = resolve));
      let begun = false;
      const job: Job = {
        id,
        cancel: () => {
          if (abort.signal.aborted) return;
          abort.abort();
          if (begun) return;
          jobs.delete(job);
          answer(Promise.resolve().then(cancelled));
        },
      };
      jobs.add(job);
      outer?.addEventListener("abort", job.cancel, { once: true });
      last = last.then(async () => {
        if (abort.signal.aborted) return;
        begun = true;
        const running = Promise.resolve().then(() => work(abort.signal));
        await running.then(
          () => undefined,
          () => undefined,
        );
        jobs.delete(job);
        answer(running);
      });
      try {
        return await result;
      } finally {
        outer?.removeEventListener("abort", job.cancel);
      }
    },
    cancel(id) {
      const found = [...jobs].filter((job) => job.id === id);
      for (const job of found) job.cancel();
      return found.length > 0;
    },
    has: (id) => [...jobs].some((job) => job.id === id),
    busy: () => jobs.size > 0,
    async stop() {
      stopped = true;
      for (const job of [...jobs]) job.cancel();
      await last;
    },
  };
}
