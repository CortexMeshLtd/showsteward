/**
 * A page's sound on its way to the mixer, without a browser: the real page/mixer-sound.js on a stand-in audio thread, joined to
 * the real page/mixer-socket.js with a stand-in engine. What must hold for a stream: never silent, never heard twice.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const RATE = 48_000;
const QUANTUM = 128;
const LINK = "ws://127.0.0.1:8318/sound/in/alerts?key=the-input-key";

type Listener = ((event: { data: unknown }) => void) | null;
interface End {
  onmessage: Listener;
  postMessage(data: unknown, transfer?: Transferable[]): void;
}
interface Processor {
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

/** Both ends of a MessageChannel: what is handed over is gone from the sender, as in a browser. */
function channel(): [End, End] {
  const end = (other: () => End): End => ({
    onmessage: null,
    postMessage: (data, transfer = []) => other().onmessage?.({ data: structuredClone(data, { transfer }) }),
  });
  const a: End = end(() => b);
  const b: End = end(() => a);
  return [a, b];
}

/** The engine's end of a connection. */
class Engine {
  static all: Engine[] = [];
  static readonly OPEN = 1;
  readyState = 0;
  bufferedAmount = 0;
  binaryType = "";
  got: number[] = [];
  onopen: (() => void) | null = null;
  onmessage: Listener = null;
  onclose: (() => void) | null = null;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    Engine.all.push(this);
  }
  send(block: ArrayBuffer): void {
    this.got.push(...new Float32Array(block).filter((_, i) => i % 2 === 0));
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
}

let loads = 0;
async function page() {
  let Made: (new () => Processor) | undefined;
  const [mine, processorPort] = channel();
  vi.stubGlobal(
    "AudioWorkletProcessor",
    class {
      port = processorPort;
    },
  );
  vi.stubGlobal("registerProcessor", (_name: string, made: typeof Made) => void (Made = made));
  const self: { onmessage: Listener } = { onmessage: null };
  vi.stubGlobal("self", self);
  vi.stubGlobal("WebSocket", Engine);
  // Each load is a page of its own: the worker keeps what it knows beside its functions.
  loads++;
  for (const file of ["mixer-sound.js", "mixer-socket.js"]) await import(/* @vite-ignore */ new URL(`../../page/${file}?${loads}`, import.meta.url).href);
  const processor = new Made!();
  const [forWorker, forSound] = channel();
  self.onmessage?.({ data: { port: forWorker } });
  // As a transferred port arrives: itself, not a copy.
  processorPort.onmessage?.({ data: { port: forSound } });
  void mine;

  let at = 0;
  const went = { in: [] as number[], out: [] as number[] };
  return {
    went,
    link: (url: string | null) => self.onmessage?.({ data: { url } }),
    /** The worker dies, or is held up: nothing it is given comes back. */
    freeze: () => void (forWorker.onmessage = () => undefined),
    /** The page plays for `ms`. null: nothing is connected, which a browser says with no channels at all. */
    play(ms: number, sound: ((t: number) => number) | null, full: ((t: number) => number) | null = null) {
      const out: number[] = [];
      for (let n = 0; n < Math.round((ms / 1000) * (RATE / QUANTUM)); n++) {
        const given = Float32Array.from({ length: QUANTUM }, (_, i) => (sound ? sound((at + i) / RATE) : 0));
        const [left, right] = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
        const whole = Float32Array.from({ length: QUANTUM }, (_, i) => (full ? full((at + i) / RATE) : 0));
        expect(processor.process([sound ? [given, given] : [], full ? [whole, whole] : []], [[left, right]])).toBe(true);
        expect(right).toEqual(left);
        out.push(...left);
        went.in.push(...given);
        at += QUANTUM;
      }
      went.out.push(...out);
      return out;
    },
  };
}
const tone = (hz: number) => (t: number) => 0.5 * Math.sin(2 * Math.PI * hz * t);
const steady = () => 0.5;
const most = (samples: readonly number[]) => samples.reduce((top, x) => Math.max(top, Math.abs(x)), 0);
const engine = () => Engine.all.at(-1)!;
/** The biggest step from one sample to the next: a click is one. */
const jump = (samples: readonly number[]) => samples.slice(1).reduce((top, x, i) => Math.max(top, Math.abs(x - samples[i]!)), 0);

beforeEach(() => {
  Engine.all = [];
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a page's sound and the mixer", () => {
  it("goes straight out until the connection is open, then to the mixer, and at no moment to both or to neither", async () => {
    const it = await page();
    const alone = it.play(100, tone(440));
    expect(alone).toEqual(it.went.in);
    it.link(LINK);
    it.play(100, tone(440)); // still being connected
    expect(it.went.out).toEqual(it.went.in);
    expect(engine().got).toEqual([]);

    const before = it.went.in.length;
    engine().open();
    it.play(200, steady);
    const { got } = engine();
    expect(got.length).toBeGreaterThan(9_000);
    // Every sample is shared out between the two, whole.
    for (let i = 0; i < got.length; i++) expect(got[i]! + it.went.out[before + i]!).toBeCloseTo(it.went.in[before + i]!, 5);
    expect(jump(it.went.out.slice(before))).toBeLessThan(0.001);
    // 50 ms, and from then on only the mixer has it.
    expect(most(it.went.out.slice(before + 2_401))).toBe(0);
    expect(got.at(-1)).toBeCloseTo(0.5, 5);
  });

  it("sends the music to the mixer before its volume, which the mixer gives it, and turns it down itself when it plays it", async () => {
    const it = await page();
    const quiet = () => 0.05;
    expect(it.play(50, quiet, steady).at(-1)).toBeCloseTo(0.05, 5);
    it.link(LINK);
    engine().open();
    it.play(200, quiet, steady);
    expect(engine().got.at(-1)).toBeCloseTo(0.5, 5);
    engine().close();
    const back = it.play(200, quiet, steady);
    expect(back.at(-1)).toBeCloseTo(0.05, 5);
    expect(most(back)).toBeLessThan(0.051);
    // Turned right down, it is still there for the mixer.
    engine();
    vi.advanceTimersByTime(2_000);
    engine().open();
    it.play(200, () => 0, steady);
    expect(engine().got.at(-1)).toBeCloseTo(0.5, 5);
  });

  it("plays its own sound again as soon as the connection goes, tries every two seconds, and goes back to the mixer by itself", async () => {
    const it = await page();
    it.link(LINK);
    engine().open();
    it.play(200, steady);
    const { got } = engine();
    engine().close();
    const back = it.play(200, steady);
    expect(jump(back)).toBeLessThan(0.001);
    expect(back.slice(2_401).every((x) => x === 0.5)).toBe(true);
    const sent = got.length;

    expect(Engine.all).toHaveLength(1);
    vi.advanceTimersByTime(1_999);
    expect(Engine.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(Engine.all).toHaveLength(2);
    engine().close(); // refused: the engine isn't back yet
    expect(it.play(100, steady).every((x) => x === 0.5)).toBe(true);
    vi.advanceTimersByTime(2_000);
    vi.advanceTimersByTime(2_000); // the third never answers, and is given up on too
    vi.advanceTimersByTime(2_000);
    expect(Engine.all).toHaveLength(4);
    engine().open();
    vi.advanceTimersByTime(10_000);
    expect(it.play(200, steady).at(-1)).toBe(0);
    expect(engine().got.length).toBeGreaterThan(9_000);
    expect(got).toHaveLength(sent); // nothing more to the one that had gone
    expect(Engine.all).toHaveLength(4);
  });

  it("plays its own sound within 200 ms when the engine stops reading, or the worker stands still", async () => {
    const it = await page();
    it.link(LINK);
    engine().open();
    it.play(100, steady);
    engine().bufferedAmount = 100_000;
    expect(it.play(200, steady).at(-1)).toBe(0.5);
    vi.advanceTimersByTime(2_000);
    engine().open();
    expect(it.play(100, steady).at(-1)).toBe(0);
    it.freeze();
    expect(it.play(200, steady).at(-1)).toBe(0.5);
  });

  it("with no link any more it leaves the mixer for good; another link is another connection", async () => {
    const it = await page();
    it.link(LINK);
    engine().open();
    it.play(100, steady);
    it.link(LINK); // said again with each state
    expect(Engine.all).toHaveLength(1);
    it.link(null);
    expect(engine().readyState).toBe(3);
    expect(it.play(100, steady).at(-1)).toBe(0.5);
    vi.advanceTimersByTime(60_000);
    expect(Engine.all).toHaveLength(1);
    it.link(LINK.replace("8318", "9000"));
    expect(Engine.all).toHaveLength(2);
    it.link("not an address");
    expect(it.play(100, steady).at(-1)).toBe(0.5);
  });

  it("an alert that begins once it is joined is whole at the mixer, and a page nothing plays in sends silence", async () => {
    const it = await page();
    it.link(LINK);
    it.play(20, null);
    engine().open();
    it.play(20, null);
    expect(most(it.play(100, tone(440)))).toBe(0);
    const heard = (samples: number[]) => samples.slice(samples.findIndex((x) => x !== 0));
    const got = heard(engine().got);
    expect(got.length).toBeGreaterThan(4_000);
    expect(got).toEqual(heard(it.went.in).slice(0, got.length));
  });

  it("gives the key beside the address, which a browser writes to its console when a connection fails", async () => {
    const it = await page();
    it.link(LINK);
    expect([engine().url, engine().protocols]).toEqual(["ws://127.0.0.1:8318/sound/in/alerts", ["the-input-key"]]);
  });
});

describe("the music that comes back from the mixer", () => {
  /** 10 ms blocks of a tone from the engine's own clock, `ppm` fast. */
  function sends(hz: number, ppm = 0) {
    let owed = 0;
    let n = 0;
    return () => {
      owed += 480 * (1 + ppm / 1e6);
      const frames = Math.floor(owed);
      owed -= frames;
      const block = new Float32Array(frames * 2);
      for (let i = 0; i < frames; i++, n++) block[i * 2] = block[i * 2 + 1] = tone(hz)(n / RATE);
      engine().onmessage?.({ data: block.buffer });
    };
  }

  /** The page plays 10 ms at a time, in whole quanta, as each block comes. */
  function steps(it: Awaited<ReturnType<typeof page>>, send: () => void) {
    let owed = 0;
    return () => {
      send();
      owed += 480;
      const quanta = Math.floor(owed / QUANTUM);
      owed -= quanta * QUANTUM;
      return it.play((quanta * QUANTUM * 1000) / RATE, null);
    };
  }

  it("is heard with nothing of the page's own playing, about 40 ms behind, and is gone with the connection", async () => {
    const it = await page();
    it.link(LINK);
    engine().open();
    const step = steps(it, sends(1_000));
    const out: number[] = [];
    for (let i = 0; i < 100; i++) out.push(...step());
    const from = out.findIndex((x) => x !== 0);
    expect(from / 48).toBeGreaterThan(20);
    expect(from / 48).toBeLessThan(60);
    const loud = Math.sqrt(out.slice(-24_000).reduce((sum, x) => sum + x * x, 0) / 24_000);
    expect(20 * Math.log10(loud / (0.5 / Math.SQRT2))).toBeCloseTo(0, 1);
    engine().close();
    const after = it.play(200, null);
    expect(jump(after)).toBeLessThan(0.08); // the tone's own steps, and no more
    expect(most(after.slice(-4_800))).toBeLessThan(1e-4);
  });

  // Two minutes of sound worked out sample by sample: 3 s on a free PC, longer on a busy one.
  it("follows the engine's clock, fast or slow, without a gap", async () => {
    // Far enough out that a page keeping its own time runs dry, or falls far behind, within the minute.
    for (const ppm of [-1_500, 1_500]) {
      const it = await page();
      it.link(LINK);
      engine().open();
      const step = steps(it, sends(1_000, ppm));
      for (let i = 0; i < 6_000; i++) {
        const out = step();
        if (i < 20) continue;
        expect(jump(out)).toBeLessThan(0.08);
        expect(most(out)).toBeGreaterThan(0.45);
      }
      // What it still has once nothing more comes is how far behind it is.
      const behindMs = (it.play(200, null).findLastIndex((x) => Math.abs(x) > 0.1) + 1) / 48;
      expect(behindMs, `${ppm}`).toBeGreaterThan(20);
      expect(behindMs, `${ppm}`).toBeLessThan(60);
    }
  }, 30_000);
});
