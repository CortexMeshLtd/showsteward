/**
 * S-A04's import jobs with a fake store: one at a time in order, progress, cancel (waiting and
 * running), "wait to convert videos while I am live", dismiss, and the words under each file.
 */
import { appContract, type AssetImportJobs, type AssetImportResult } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ConversionProgress, PlannedConversion, PreparedImport, PrepareResult } from "../assets/index.js";
import { silentLogger } from "../ports/index.js";
import { ADDED_BEFORE_CANCEL, createImportQueue, type ImportJobInput } from "./import-queue.js";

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

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function boot(plan: Parameters<typeof fakeStore>[0], waitWhileLive = true) {
  const fake = fakeStore(plan);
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
  return { ...fake, queue, states, job, start };
}

describe("import jobs", () => {
  it("run one at a time in order, report progress, and end with S-A04's words", async () => {
    const t = boot({
      "creeper-pop.mov": { kind: "video", video: true },
      "channel-logo.png": {},
      "logo-layers.psd": { refuse: "Photoshop files cannot be used here." },
    });
    t.start("creeper-pop.mov");
    t.start("channel-logo.png");
    t.start("logo-layers.psd");
    await tick();
    expect(t.job("creeper-pop.mov")).toMatchObject({ state: "converting", progress: 0, message: "Converting creeper-pop.mov.", bytes: 100, kind: "video" });
    expect(t.job("channel-logo.png")).toMatchObject({ state: "waiting", message: "Next in line." });
    expect(t.queue.state()).toMatchObject({ working: 3, total: 3, converter: { available: true } });
    t.steps.get("creeper-pop.mov")?.progress({ fraction: 0.62, secondsLeft: 40 });
    expect(t.job("creeper-pop.mov")).toMatchObject({ progress: 0.62, secondsLeft: 40 });
    t.steps.get("creeper-pop.mov")?.release({
      added: true,
      asset: asset("video"),
      duplicate: false,
      warnings: [],
      conversion: {
        from: "MOV",
        to: "WebM",
        changes: [],
        summary: "Converted MOV to WebM so the transparent background works. 48 MB became 6.2 MB.",
        bytesBefore: 1,
        bytesAfter: 1,
      },
    });
    await tick();
    expect(t.job("creeper-pop.mov")).toMatchObject({
      state: "added",
      message: "Converted MOV to WebM so the transparent background works. 48 MB became 6.2 MB.",
      progress: null,
    });
    t.steps.get("channel-logo.png")?.release();
    await tick();
    await tick();
    expect(t.job("channel-logo.png")).toMatchObject({ state: "added", message: "No changes needed." });
    expect(t.job("logo-layers.psd")).toMatchObject({ state: "not-added", message: "Photoshop files cannot be used here." });
    expect(t.queue.state()).toMatchObject({ working: 0, total: 3 });
    // Every message a window gets is valid on the topic.
    for (const s of t.states) expect(appContract.parsePayload("assets.imports", s).ok).toBe(true);
  });

  it("cancels a waiting job without running it, and a running one through its signal", async () => {
    const t = boot({ "a.mov": { kind: "video", video: true }, "b.png": {} });
    const a = t.start("a.mov");
    const b = t.start("b.png");
    await tick();
    expect(t.queue.cancel(b.id)).toBe(true);
    expect(t.job("b.png")).toMatchObject({ state: "cancelled", message: "Cancelled. Nothing was added." });
    expect(t.queue.cancel(a.id)).toBe(true);
    expect(t.steps.get("a.mov")?.signal?.aborted).toBe(true);
    await tick();
    expect(t.job("a.mov")).toMatchObject({ state: "cancelled" });
    expect(t.queue.cancel(a.id)).toBe(false);
    expect(t.prepared).toEqual(["a.mov"]);
    t.queue.dismiss(a.id);
    expect(t.job("a.mov")).toBeUndefined();
  });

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

  it("says a file was added when Cancel comes just after it went in (IMPORT-CANCEL-END)", async () => {
    const t = boot({ "a.png": {}, "again.png": {} });
    const a = t.start("a.png");
    await tick();
    // In the library, and Cancel is pressed before the list has heard of it.
    t.steps.get("a.png")?.release();
    expect(t.queue.cancel(a.id)).toBe(true);
    await tick();
    expect(t.job("a.png")).toMatchObject({ state: "added", message: ADDED_BEFORE_CANCEL, result: { added: true } });
    // The same file as one that was in the library before: kept, and said so.
    const again = t.start("again.png");
    await tick();
    t.steps.get("again.png")?.release({ added: true, asset: asset("image"), duplicate: true, warnings: [], conversion: null });
    t.queue.cancel(again.id);
    await tick();
    expect(t.job("again.png")).toMatchObject({ state: "added", message: "This file is already in your media library, so it is kept once." });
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

  it("holds a video conversion while live, lets other files past, stops one already running when the stream starts, and starts again when it ends", async () => {
    const t = boot({ "raid-4k.mp4": { kind: "video", video: true }, "party.gif": { kind: "video", video: false }, "now.mov": { kind: "video", video: true } });
    t.queue.setLive(true);
    t.start("raid-4k.mp4");
    t.start("party.gif");
    t.start("now.mov", { waitWhileLive: false });
    await tick();
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "waiting", heldWhileLive: true, message: expect.stringContaining("when your stream ends") as unknown });
    expect(t.job("party.gif")).toMatchObject({ state: "converting" });
    t.steps.get("party.gif")?.release();
    await tick();
    await tick();
    // "Convert now" for one file: it does not wait.
    expect(t.job("now.mov")).toMatchObject({ state: "converting" });
    t.steps.get("now.mov")?.release();
    await tick();
    t.queue.setLive(false);
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "converting", heldWhileLive: false });
    // The stream starts again mid-conversion: it stops and waits, then starts again from the file.
    t.queue.setLive(true);
    await tick();
    expect(t.steps.get("raid-4k.mp4")?.signal?.aborted).toBe(true);
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "waiting", heldWhileLive: true });
    t.queue.setLive(false);
    await tick();
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "converting" });
    expect(t.prepared.filter((p) => p === "raid-4k.mp4")).toHaveLength(2);
    t.steps.get("raid-4k.mp4")?.release();
    await tick();
    expect(t.job("raid-4k.mp4")).toMatchObject({ state: "added" });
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
