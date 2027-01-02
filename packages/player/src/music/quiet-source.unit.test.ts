/**
 * The Listen player's source and its cushion without a browser: a stand-in <audio> element, and the real cushion.js on a
 * stand-in audio thread. What it sounds like is measured in tests/features/music (`@real-sound`).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { quietSource } from "./quiet-source.js";

const RATE = 48_000;
const BLOCK = 128;

interface Port {
  onmessage: ((event: { data: unknown }) => void) | null;
  postMessage(data: unknown): void;
  close(): void;
}
interface Processor {
  port: Port;
  process(inputs: unknown, outputs: Float32Array[][]): boolean;
}
let Cushion: new (options: { processorOptions: unknown }) => Processor;
/** The thread's end of the cushion being made: the processor takes it as it is constructed. */
let threadEnd: Port;

/** Every cushion made, in order. */
let nodes: { processor: Processor; port: Port; connected: boolean; running: boolean; closed: boolean }[] = [];
let frame = 0;
/** What the last render gave, all cushions together. */
let gave: number[] = [];

/** The audio thread plays on. Answers how many samples that are not silence the connected cushions gave. */
function render(ms: number): number {
  let heard = 0;
  gave = [];
  for (let i = 0; i < Math.ceil((ms / 1000) * (RATE / BLOCK)); i++) {
    (globalThis as { currentFrame?: number }).currentFrame = frame;
    const mixed = new Float32Array(BLOCK);
    for (const node of nodes) {
      if (!node.running) continue;
      const out = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
      node.running = node.processor.process([], [out]);
      if (!node.connected) continue;
      heard += out[0]!.filter((s) => s !== 0).length;
      out[0]!.forEach((s, at) => (mixed[at]! += s));
    }
    gave.push(...mixed);
    frame += BLOCK;
  }
  return heard;
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function track() {
  const target = new EventTarget();
  const waiting: ((r: { value?: unknown }) => void)[] = [];
  let over = false;
  const audio = {
    getReader: () => ({
      read: () => new Promise((resolve) => (over ? resolve({}) : void waiting.push(resolve))),
      cancel() {
        over = true;
        for (const resolve of waiting.splice(0)) resolve({});
        return Promise.resolve();
      },
    }),
  };
  const stream = Object.assign(new EventTarget(), { getAudioTracks: () => [audio] });
  const media = Object.assign(target, {
    muted: false,
    paused: true,
    currentTime: 0,
    duration: 200,
    plays: 0,
    captureStream: () => stream,
    play() {
      media.plays++;
      media.paused = false;
      target.dispatchEvent(new Event("play"));
      return Promise.resolve();
    },
    pause: () => void (media.paused = true),
  });
  const context = {
    sampleRate: RATE,
    get currentTime() {
      return frame / RATE;
    },
    createGain: () => ({}),
  };
  const source = quietSource(context as unknown as AudioContext, media as unknown as HTMLAudioElement, Promise.resolve(true));
  target.dispatchEvent(new Event("canplay"));
  /** The element hands over this much sound. */
  const hand = async (ms: number, sampleRate = RATE, sound: (at: number) => number = () => 0.5): Promise<void> => {
    await settle();
    const numberOfFrames = (sampleRate * ms) / 1000;
    const copyTo = (to: Float32Array): void => to.forEach((_, at) => (to[at] = sound(at)));
    waiting.shift()!({ value: { sampleRate, numberOfFrames, numberOfChannels: 2, copyTo, close: () => undefined } });
    await settle();
  };
  return { media, source, hand, readerOver: () => over };
}

beforeAll(async () => {
  vi.stubGlobal(
    "AudioWorkletProcessor",
    class {
      port = threadEnd;
    },
  );
  vi.stubGlobal("registerProcessor", (_name: string, made: typeof Cushion) => void (Cushion = made));
  const file = new URL("../../page/cushion.js", import.meta.url).href;
  await import(/* @vite-ignore */ file);
  vi.unstubAllGlobals();
});

beforeEach(() => {
  nodes = [];
  frame = 0;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal(
    "MediaStreamTrackProcessor",
    class {
      readable: unknown;
      constructor(init: { track: unknown }) {
        this.readable = init.track;
      }
    },
  );
  vi.stubGlobal(
    "AudioWorkletNode",
    class {
      port: Port;
      private readonly made: (typeof nodes)[number];
      constructor(_context: unknown, _name: string, options: { processorOptions: unknown }) {
        const page: Port = { onmessage: null, postMessage: (data) => thread.onmessage?.({ data }), close: () => undefined };
        const thread: Port = {
          onmessage: null,
          postMessage: (data) => page.onmessage?.({ data }),
          close: () => void (this.made.closed = true),
        };
        threadEnd = thread;
        this.port = page;
        this.made = { processor: new Cushion(options), port: page, connected: false, running: true, closed: false };
        nodes.push(this.made);
      }
      connect(): void {
        this.made.connected = true;
      }
      disconnect(): void {
        this.made.connected = false;
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the Listen player's source", () => {
  it("lets its audio thread's part and its reader end when it is let go", async () => {
    // Bug: the part never ended, so the browser kept it, and the <audio> element with it, for every track until the window closed.
    const a = track();
    void a.source.play();
    await a.hand(300);
    expect(render(50)).toBeGreaterThan(0);
    a.source.dispose();
    await settle();
    expect(render(10)).toBe(0);
    expect([nodes[0]!.running, nodes[0]!.closed, nodes[0]!.port.onmessage, a.readerOver()]).toEqual([false, true, null, true]);
  });

  it("plays one 44,100 file on from another as if they were one", async () => {
    // Bug: the first one's last half millisecond was left out, which was a click at every join.
    const from = 44_100;
    /** 441 and some old samples: the first one ends between two new ones. */
    const ODD = (1000 * 450) / from;
    const pitch = (at: number): number => 0.5 * Math.cos((2 * Math.PI * 441 * at) / from);
    for (const silence of [0, 50]) {
      nodes = [];
      frame = 0;
      const a = track();
      void a.source.play();
      await a.hand(300, from, pitch);
      await a.hand(ODD, from, (at) => pitch(at + 300 * (from / 1000)));
      const b = track();
      b.source.lineUp(a.source);
      await b.hand(400, from, (at) => pitch(at + (300 + ODD) * (from / 1000)));
      a.media.currentTime = a.media.duration;
      if (silence > 0) await a.hand(silence, from, () => 0); // the element's own, before it says "ended"
      a.media.dispatchEvent(new Event("ended"));
      render(400);
      const begin = gave.findIndex((s) => Math.abs(s) > 0.4);
      const heard = gave.slice(begin + 100, begin + 100 + 350 * (RATE / 1000));
      const steps = heard.slice(1).map((s, i) => Math.abs(s - heard[i]!));
      // The pitch's own largest step is 0.029. The bug's was 0.2 to 0.5.
      expect(Math.max(...steps)).toBeLessThan(0.031);
      expect(Math.max(...heard)).toBeLessThan(0.502);
      a.source.dispose();
      b.source.dispose();
    }
  });

  it("stopped between the end of the one before and its own first sample, makes no sound until played, then plays from its beginning", async () => {
    // Bug: the cushion had been told its first sample already, so up to 360 ms came out after the pause.
    const a = track();
    void a.source.play();
    await a.hand(400);
    render(10);
    const b = track();
    b.source.lineUp(a.source);
    await b.hand(360);
    expect(b.media.paused).toBe(true); // full: it waits
    a.media.dispatchEvent(new Event("ended"));
    render(10); // the one before says at which sample it runs dry
    const stopped = expect(b.source.play()).rejects.toThrow("stopped before it began");
    b.source.pause();
    await vi.advanceTimersByTimeAsync(1000);
    await stopped;
    a.source.dispose();
    expect(render(1000)).toBe(0);
    expect([b.media.plays, b.media.paused]).toEqual([1, true]);

    b.media.dispatchEvent(new Event("seeking"));
    const again = b.source.play();
    await b.hand(300);
    await vi.advanceTimersByTimeAsync(300);
    await again;
    expect(b.media.plays).toBe(2);
    expect(render(500)).toBe((RATE * 300) / 1000);
  });
});
