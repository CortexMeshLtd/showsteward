/** Putting the way to the mixer in, and what happens where it can't be, or breaks. The changing over itself is in mixer-sound.unit.test.ts. */
import { describe, expect, it } from "vitest";
import { createAudioGraph } from "../audio/audio-graph.js";
import { FakeAudioContext, FakeParam, fakeTimers } from "../testing/fakes.js";
import { createMixerOutlet, type OutletParts } from "./outlet.js";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

class Node {
  readonly gain = new FakeParam();
  to: unknown[] = [];
  readonly heard = new Map<string, () => void>();
  readonly said: unknown[] = [];
  readonly port = { postMessage: (data: unknown) => void this.said.push(data) };
  connect(to: unknown): unknown {
    this.to.push(to);
    return to;
  }
  disconnect(): void {
    this.to = [];
  }
  addEventListener(type: string, run: () => void): void {
    this.heard.set(type, run);
  }
}

function setup() {
  const timers = fakeTimers();
  const speakers = { name: "speakers" };
  const gains: Node[] = [];
  const sounds: Node[] = [];
  const workers: { said: unknown[]; over: boolean; fail(): void }[] = [];
  const reports: string[] = [];
  let works = true;
  const context = {
    currentTime: 10,
    destination: speakers,
    createGain() {
      const node = new Node();
      gains.push(node);
      return node;
    },
  } as unknown as AudioContext;
  const parts: OutletParts = {
    sound() {
      if (!works) return Promise.reject(new Error("no worklet here"));
      const node = new Node();
      sounds.push(node);
      return Promise.resolve(node as unknown as AudioWorkletNode);
    },
    worker() {
      const listeners = new Map<string, () => void>();
      const worker = { said: [] as unknown[], over: false, fail: () => listeners.get("error")?.() };
      workers.push(worker);
      return {
        addEventListener: (type: string, run: () => void) => void listeners.set(type, run),
        postMessage: (data: unknown) => void worker.said.push(data),
        terminate: () => void (worker.over = true),
      } as unknown as Worker;
    },
    channel: () => ({ port1: "one end", port2: "the other" }) as unknown as MessageChannel,
  };
  const outlet = createMixerOutlet({ timers, parts, report: (message) => void reports.push(message) });
  const last = new Node();
  outlet.connect(last as unknown as AudioNode, context);
  /** How much of the page's sound gets to the speakers now, by either way: the worklet hands on what it doesn't send. */
  const reaches = (at: number): number => gains.filter((g) => g.to.includes(speakers)).reduce((sum, g) => sum + g.gain.at(at), 0);
  return { outlet, timers, last, gains, sounds, workers, reports, reaches, break: () => (works = false), mend: () => (works = true) };
}

describe("where a page's sound leaves it", () => {
  it("without a link there is nothing but the plain way out; with one the worklet is put in unheard, and the worker told", async () => {
    const { outlet, last, sounds, workers, reaches } = setup();
    expect([reaches(10), last.to.length, sounds.length, workers.length]).toEqual([1, 1, 0, 0]);
    outlet.link({ url: "ws://a" });
    await settle();
    expect(last.to).toHaveLength(2);
    for (const at of [10, 10.005, 10.01, 10.02, 11]) expect(reaches(at)).toBeCloseTo(1, 9);
    expect(sounds[0]!.said).toEqual([{ port: "the other" }]);
    expect(workers[0]!.said).toEqual([{ port: "one end" }, { url: "ws://a" }]);
    outlet.link({ url: "ws://a" });
    outlet.link(null);
    outlet.link({ url: "ws://b" });
    expect(workers[0]!.said.slice(2)).toEqual([{ url: null }, { url: "ws://b" }]);
    expect([sounds.length, workers.length]).toEqual([1, 1]);
  });

  it("where there can be no worklet the page goes on playing by itself, and tries again", async () => {
    const it = setup();
    it.break();
    it.outlet.link({ url: "ws://a" });
    await settle();
    expect([it.reaches(11), it.reports.length, it.workers.length]).toEqual([1, 1, 0]);
    it.mend();
    it.timers.advance(2_000);
    await settle();
    expect(it.workers[0]!.said.at(-1)).toEqual({ url: "ws://a" });
  });

  it("a worklet or a worker that dies is replaced, and the page is heard meanwhile", async () => {
    const it = setup();
    it.outlet.link({ url: "ws://a" });
    await settle();
    it.workers[0]!.fail();
    expect(it.workers[0]!.over).toBe(true);
    expect(it.sounds[0]!.said.at(-1)).toEqual({ port: null });
    it.timers.advance(2_000);
    expect(it.workers[1]!.said).toEqual([{ port: "one end" }, { url: "ws://a" }]);

    it.sounds[0]!.heard.get("processorerror")!();
    expect([it.reaches(10), it.workers[1]!.over]).toEqual([1, true]);
    it.timers.advance(2_000);
    await settle();
    expect([it.sounds.length, it.workers.length]).toEqual([2, 3]);
    expect(it.reaches(11)).toBeCloseTo(1, 9);
  });

  it("the overlay's graph sends everything there, and nothing to the speakers by itself", () => {
    const context = new FakeAudioContext();
    const got: object[] = [];
    const graph = createAudioGraph({ createContext: () => context, timers: fakeTimers(), connectOut: (last) => void got.push(last) });
    graph.input("alerts");
    graph.input("something new");
    expect(got).toHaveLength(1);
    expect(context.gains.some((g) => g.connections.includes(context.destination))).toBe(false);
  });
});
