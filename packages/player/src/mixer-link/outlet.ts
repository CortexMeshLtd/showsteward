/**
 * Where a page's sound leaves it (decision 81): out of the page, as OBS's source of its own; or, given a link by the Core, into
 * the mixer's engine. page/mixer-sound.js, in the audio thread, does the changing over and keeps it never in both places nor in
 * neither. page/mixer-socket.js, in a worker, has the connection. Here they are only started and told the link.
 *
 * Until there has been a link, and wherever either can't be started, the sound goes straight out as if none of this were here.
 */
import type { MixerPageLink } from "@showsteward/protocol";
import type { Timers } from "../ports.js";

/** As every context must be whose sound can go to the mixer: the engine takes no other rate. */
export const MIXER_CONTEXT = { sampleRate: 48_000 } as const;

/** Into the worklet's path and out of the plain one: the two carry the very same sound, so this is heard by nobody. */
const SWAP_SEC = 0.02;
const AGAIN_MS = 2_000;

/** The browser's parts, so the rest can be tested. */
export interface OutletParts {
  /** The node of page/mixer-sound.js. Rejects where there can be none. */
  sound(context: AudioContext): Promise<AudioWorkletNode>;
  /** page/mixer-socket.js. */
  worker(): Worker;
  channel(): MessageChannel;
}

export interface MixerOutlet {
  /**
   * In place of `from.connect(context.destination)`. Once. `full`: what the mixer gets instead, when that is not the same: the
   * music before its volume, which the engine gives it, with the other programs that count as music.
   */
  connect(from: AudioNode, context: AudioContext, full?: AudioNode): void;
  /** Where the Core says the sound goes now; null: out of the page. */
  link(link: MixerPageLink): void;
}

export const browserParts: OutletParts = {
  async sound(context) {
    await context.audioWorklet.addModule("mixer-sound.js");
    // Two channels whatever plays: a mono sound is heard on both sides.
    return new AudioWorkletNode(context, "mixer-sound", { numberOfInputs: 2, outputChannelCount: [2], channelCount: 2, channelCountMode: "explicit" });
  },
  worker: () => new Worker("mixer-socket.js"),
  channel: () => new MessageChannel(),
};

export function createMixerOutlet(deps: { timers: Timers; report?: (message: string) => void; parts?: OutletParts }): MixerOutlet {
  const { timers, report = () => undefined, parts = browserParts } = deps;
  let url: string | null = null;
  let out: { from: AudioNode; full: AudioNode | undefined; context: AudioContext; plain: GainNode } | null = null;
  let node: AudioWorkletNode | null = null;
  let worker: Worker | null = null;
  let starting = false;

  const later = (): void => void timers.set(start, AGAIN_MS);

  function glide(gain: AudioParam, to: number, at: number): void {
    gain.cancelScheduledValues(at);
    gain.setValueAtTime(1 - to, at);
    gain.linearRampToValueAtTime(to, at + SWAP_SEC);
  }

  /** The worklet's path, faded in as the plain one fades out. */
  async function putIn({ from, full, context, plain }: NonNullable<typeof out>): Promise<void> {
    const made = await parts.sound(context);
    const path = context.createGain();
    path.gain.value = 0;
    from.connect(made).connect(path).connect(context.destination);
    full?.connect(made, 0, 1);
    const at = context.currentTime;
    glide(path.gain, 1, at);
    glide(plain.gain, 0, at);
    made.addEventListener("processorerror", () => {
      if (node !== made) return;
      // It gives nothing but silence from now on.
      plain.gain.cancelScheduledValues(0);
      plain.gain.value = 1;
      made.disconnect();
      path.disconnect();
      node = null;
      stopWorker();
      report("The way to the mixer stopped, so this page plays its own sound");
      later();
    });
    node = made;
  }

  function stopWorker(): void {
    worker?.terminate();
    worker = null;
  }

  function startWorker(sound: AudioWorkletNode): void {
    const made = parts.worker();
    const { port1, port2 } = parts.channel();
    made.addEventListener("error", () => {
      if (worker !== made) return;
      stopWorker();
      sound.port.postMessage({ port: null });
      later();
    });
    made.postMessage({ port: port1 }, [port1]);
    sound.port.postMessage({ port: port2 }, [port2]);
    worker = made;
  }

  /** Whatever isn't there yet, once there is somewhere to send the sound. */
  function start(): void {
    if (url === null || !out || starting) return;
    if (!node) {
      starting = true;
      putIn(out).then(
        () => {
          starting = false;
          start();
        },
        (error: unknown) => {
          starting = false;
          report(`This page can't send its sound to the mixer: ${String(error)}`);
          later();
        },
      );
      return;
    }
    if (!worker) startWorker(node);
    worker?.postMessage({ url });
  }

  return {
    connect(from, context, full) {
      const plain = context.createGain();
      from.connect(plain).connect(context.destination);
      out = { from, full, context, plain };
      start();
    },
    link(link) {
      const next = link?.url ?? null;
      if (next === url) return; // every state repeats it
      url = next;
      if (url === null) worker?.postMessage({ url });
      else start();
    },
  };
}
