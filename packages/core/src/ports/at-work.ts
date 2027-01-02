/**
 * "I have finished", said by ShowSteward itself (decision 101). A thread or a program of ours works where nothing in this process
 * can see it, so whoever sends it work says so here, until its answer is back. Nobody listens in the app, and then it costs
 * nothing; a test does, and never lets time pass while something is being worked on (testing.ts).
 */
import { channel } from "node:diagnostics_channel";

const atWork = channel("showsteward:at-work");

export interface AtWork {
  /** What is being done, for a test that waited too long: "reading a song". */
  readonly what: string;
  readonly done: boolean;
}

/** The answer to some work another thread or program does, known to be on its way until it comes. */
export function atWorkOn<T>(what: string, work: Promise<T>): Promise<T> {
  if (!atWork.hasSubscribers) return work;
  const job = { what, done: false };
  atWork.publish(job);
  return work.finally(() => (job.done = true));
}
