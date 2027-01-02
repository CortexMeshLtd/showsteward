/** The gate in front of the converter: one conversion at a time and videos wait while live, whoever asks. */
import { describe, expect, it } from "vitest";
import type { ImportConverter, PlannedConversion } from "../assets/index.js";
import { silentLogger } from "../ports/index.js";
import { createConversionGate } from "./gate.js";

type Outcome = Awaited<ReturnType<PlannedConversion["run"]>>;
const tick = () => new Promise((resolve) => setImmediate(resolve));

function boot() {
  const started: string[] = [];
  const finish = new Map<string, (outcome?: Outcome) => void>();
  let wait = true;
  const converter: ImportConverter = {
    available: () => true,
    decide: ({ file }) =>
      Promise.resolve({
        action: "convert",
        conversion: {
          video: file.endsWith(".mov"),
          run: ({ input, signal }: { input: string; signal?: AbortSignal }) =>
            new Promise<Outcome>((resolve) => {
              started.push(input);
              finish.set(input, (outcome = { ok: true }) => resolve(outcome));
              signal?.addEventListener("abort", () => resolve({ ok: false, reason: "stopped", cancelled: true }));
            }),
        } as unknown as PlannedConversion,
      }),
  };
  const gate = createConversionGate({ converter, waitWhileLive: () => wait, logger: silentLogger });
  const convert = async (file: string, options: Partial<Parameters<PlannedConversion["run"]>[0]> = {}): Promise<Outcome> => {
    const decision = await gate.decide({ file, sniffed: { ok: false, reason: "" }, bytes: 1, resave: false });
    if (decision.action !== "convert") throw new Error("not converted");
    return decision.conversion.run({ input: file, output: `${file}.out`, ...options });
  };
  return { gate, started, finish, convert, setWait: (v: boolean) => (wait = v) };
}

describe("conversion gate", () => {
  it("runs one conversion at a time, whoever asks, and lets a waiting one be cancelled", async () => {
    const t = boot();
    const first = t.convert("a.mov");
    const cancel = new AbortController();
    const second = t.convert("b.mov", { signal: cancel.signal });
    const third = t.convert("c.mov");
    await tick();
    expect(t.started).toEqual(["a.mov"]);
    cancel.abort();
    expect(await second).toMatchObject({ ok: false, cancelled: true });
    t.finish.get("a.mov")?.();
    expect(await first).toEqual({ ok: true });
    await tick();
    expect(t.started).toEqual(["a.mov", "c.mov"]);
    t.finish.get("c.mov")?.();
    expect(await third).toEqual({ ok: true });
  });

  it("holds videos while live, stops one that is running, and starts it again when the stream ends", async () => {
    const t = boot();
    const held: boolean[] = [];
    const video = t.convert("a.mov", { onHold: (h) => held.push(h) });
    await tick();
    t.gate.setLive(true);
    await tick();
    expect(held).toEqual([true]);
    // A sound is quick, and the importer holds its own videos.
    const sound = t.convert("b.flac");
    await tick();
    t.finish.get("b.flac")?.();
    expect(await sound).toEqual({ ok: true });
    const now = t.convert("c.mov", { whileLive: true });
    await tick();
    t.finish.get("c.mov")?.();
    expect(await now).toEqual({ ok: true });
    expect(t.started).toEqual(["a.mov", "b.flac", "c.mov"]);

    t.gate.setLive(false);
    await tick();
    expect(held).toEqual([true, false]);
    expect(t.started.at(-1)).toBe("a.mov");
    t.finish.get("a.mov")?.();
    expect(await video).toEqual({ ok: true });

    // Turning "Wait to convert videos while I am live" off lets a waiting one go.
    t.gate.setLive(true);
    const later = t.convert("d.mov");
    await tick();
    expect(t.started.at(-1)).toBe("a.mov");
    t.setWait(false);
    t.gate.recheck();
    await tick();
    expect(t.started.at(-1)).toBe("d.mov");
    // On again stops it, and it waits for the stream to end like any other.
    t.setWait(true);
    t.gate.recheck();
    await tick();
    const runs = t.started.length;
    t.gate.setLive(false);
    await tick();
    expect(t.started.slice(runs)).toEqual(["d.mov"]);
    t.finish.get("d.mov")?.();
    expect(await later).toEqual({ ok: true });
  });
});
