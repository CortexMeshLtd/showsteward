/**
 * S-A04's import jobs with a fake store: one at a time in order, progress, cancel (waiting and
 * running), "wait to convert videos while I am live", dismiss, and the words under each file.
 */
import { type AssetImportJobs, type AssetImportResult } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ConversionProgress, PlannedConversion, PreparedImport, PrepareResult } from "../assets/index.js";
import { silentLogger } from "../ports/index.js";
import { createImportQueue, type ImportJobInput } from "./import-queue.js";

const asset = (kind: "image" | "video" | "sound") => ({
  id: "0123456789abcdef0123456789abcdef.webm",
  name: "x",
  origin: "mine" as const,
  kind,
  format: "webm" as const,
  mime: "video/webm",
  bytes: 10,
  width: null,
  height: null,
  durationMs: null,
  alpha: null,
  streamSafety: "unchecked" as const,
  addedAt: 1,
  credits: null,
  useCount: 0,
});

interface Step {
  /** Resolves the finish() call. */
  release: (result?: AssetImportResult) => void;
  progress: (p: ConversionProgress) => void;
  signal: AbortSignal | undefined;
}

/** A store whose files finish only when the test says so. */
function fakeStore(plan: Record<string, { kind?: "image" | "video" | "sound"; video?: boolean; refuse?: string; slowCopy?: boolean }>) {
  const steps = new Map<string, Step>();
  const prepared: string[] = [];
  const discarded: string[] = [];
  const store = {
    prepare(input: { path: string }, options: { signal?: AbortSignal } = {}): Promise<PrepareResult> {
      prepared.push(input.path);
      const p = plan[input.path] ?? {};
      // A file still being copied in: it ends only when it is told to stop.
      if (p.slowCopy)
        return new Promise((resolve) => {
          options.signal?.addEventListener("abort", () => resolve({ result: { added: false, reason: "Cancelled. Nothing was added." } }));
        });
      if (p.refuse) return Promise.resolve({ result: { added: false, reason: p.refuse } });
      const conversion = p.video !== undefined ? ({ kind: "video", video: p.video, doing: `Converting ${input.path}.` } as unknown as PlannedConversion) : null;
      const ready: PreparedImport = {
        bytes: 100,
        kind: p.kind ?? "image",
        conversion,
        discard: () => {
          discarded.push(input.path);
          return Promise.resolve();
        },
        finish: (options = {}) =>
          new Promise<AssetImportResult>((resolve) => {
            const done: Step["release"] = (result) =>
              resolve(result ?? { added: true, asset: asset(p.kind ?? "image"), duplicate: false, warnings: [], conversion: null });
            options.signal?.addEventListener("abort", () => resolve({ added: false, reason: "Cancelled. Nothing was added." }));
            steps.set(input.path, { release: done, progress: (x) => options.onProgress?.(x), signal: options.signal });
          }),
      };
      return Promise.resolve({ ready });
    },
  };
  return { store, steps, prepared, discarded };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

function boot(plan: Parameters<typeof fakeStore>[0]) {
  const fake = fakeStore(plan);
  let waitWhileLive = true;
  let now = 1_000;
  const states: AssetImportJobs[] = [];
  let id = 0;
  const queue = createImportQueue({
    store: fake.store,
    converterStatus: () => ({ available: true, reason: null }),
    waitWhileLive: () => waitWhileLive,
    clock: { now: () => new Date((now += 10)) },
    logger: silentLogger,
    newId: () => `job-${String(++id).padStart(4, "0")}`,
    progressIntervalMs: 0,
  });
  queue.subscribe((s) => states.push(s));
  const job = (path: string) => queue.state().jobs.find((j) => j.fileName === path);
  const start = (path: string, extra: Partial<ImportJobInput> = {}) => queue.start({ path, ...extra });
  /** Ticks or unticks "Wait to convert videos while I am live". */
  const setWait = (wait: boolean): void => {
    waitWhileLive = wait;
    queue.recheck();
  };
  return { ...fake, queue, states, job, start, setWait };
}

describe("import jobs", () => {
  it("cancels a file that is still being copied in, and goes on to the next at once (REL-24)", async () => {
    const t = boot({ "huge.mov": { slowCopy: true }, "b.png": {} });
    const huge = t.start("huge.mov");
    t.start("b.png");
    await tick();
    expect(t.prepared).toEqual(["huge.mov"]);
    expect(t.queue.cancel(huge.id)).toBe(true);
    await tick();
    await tick();
    expect(t.job("huge.mov")).toMatchObject({ state: "cancelled", message: "Cancelled. Nothing was added." });
    expect(t.prepared).toEqual(["huge.mov", "b.png"]);
  });

  it("does not convert a video again when the stream starts just after it went in", async () => {
    const t = boot({ "raid.mov": { kind: "video", video: true } });
    t.start("raid.mov");
    await tick();
    t.steps.get("raid.mov")?.release();
    t.queue.setLive(true);
    await tick();
    expect(t.job("raid.mov")).toMatchObject({ state: "added", heldWhileLive: false });
    t.queue.setLive(false);
    await tick();
    expect(t.prepared).toEqual(["raid.mov"]);
  });

  it("follows 'Wait to convert videos while I am live' for a video that is already waiting or being converted, not only for the next one", async () => {
    // Bug: each file kept the choice as it was when it was added.
    const t = boot({ "raid-4k.mp4": { kind: "video", video: true }, "party.mov": { kind: "video", video: true } });
    t.queue.setLive(true);
    t.start("raid-4k.mp4");
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "waiting", heldWhileLive: true });
    // Off: it is converted now, during the stream, and the next one is in line behind it.
    t.setWait(false);
    t.start("party.mov");
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "converting", heldWhileLive: false });
    expect(t.job("party.mov")).toMatchObject({ state: "waiting", heldWhileLive: false, message: "Next in line." });
    // On again: the one being converted stops and waits, and so does the one behind it once it is looked at.
    t.setWait(true);
    await tick();
    await tick();
    expect(t.steps.get("raid-4k.mp4")?.signal?.aborted).toBe(true);
    for (const file of ["raid-4k.mp4", "party.mov"]) expect(t.job(file), file).toMatchObject({ state: "waiting", heldWhileLive: true });
    // Off once more: each is converted, one at a time.
    t.setWait(false);
    for (const file of ["raid-4k.mp4", "party.mov"]) {
      await tick();
      await tick();
      expect(t.job(file), file).toMatchObject({ state: "converting", heldWhileLive: false });
      t.steps.get(file)?.release();
    }
    await tick();
    for (const file of ["raid-4k.mp4", "party.mov"]) expect(t.job(file), file).toMatchObject({ state: "added" });
  });

  it("run() waits for the outcome (assets.import); stop() cancels what is left and drops held copies", async () => {
    const t = boot({ "a.wav": { kind: "sound" }, "held.mov": { kind: "video", video: true } });
    const outcome = t.queue.run({ path: "a.wav" });
    await tick();
    t.steps.get("a.wav")?.release({ added: true, asset: asset("sound"), duplicate: false, warnings: ["This sound is very quiet."], conversion: null });
    await expect(outcome).resolves.toMatchObject({ added: true });
    expect(t.job("a.wav")?.message).toBe("Ready to use. This sound is very quiet.");
    t.queue.setLive(true);
    t.start("held.mov");
    await tick();
    await tick();
    expect(t.job("held.mov")).toMatchObject({ state: "waiting", heldWhileLive: true });
    await t.queue.stop();
    expect(t.job("held.mov")).toMatchObject({ state: "cancelled" });
    expect(t.discarded).toEqual(["held.mov"]);
    expect(t.queue.start({ path: "late.png" })).toMatchObject({ state: "not-added" });
  });
});
