/**
 * S-32's microphone: the list of microphones, a live level for the meter, a recording kept in this
 * window (float samples) and played back here only. Sound only: video is never asked for, and the
 * window process allows the microphone to ShowSteward's own pages alone (window/policy.ts).
 *
 * A ScriptProcessorNode reads the samples, so no worklet module has to be loaded under the page's
 * content security policy. Play back uses an AudioBuffer, so no blob: address is needed either.
 */
import { levelOf, takeRate } from "./read-aloud-format.js";

export interface Microphone {
  id: string;
  label: string;
}

/** The microphones there are; their names show once the microphone has been allowed. */
export async function listMicrophones(): Promise<Microphone[]> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter((d) => d.kind === "audioinput");
  // Windows lists "Default" and "Communications" as well as the devices themselves: keep the devices.
  const real = inputs.filter((d) => d.deviceId !== "default" && d.deviceId !== "communications");
  const list = real.length ? real : inputs;
  return list.map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}

/** The microphone the system uses now (the device behind Windows' "Default"), or the first. */
export async function systemMicrophone(list: readonly Microphone[]): Promise<string | null> {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const usual = devices.find((x) => x.kind === "audioinput" && x.deviceId === "default");
  const same = usual?.groupId ? devices.find((x) => x.kind === "audioinput" && x.deviceId !== "default" && x.groupId === usual.groupId) : undefined;
  return (same && list.some((m) => m.id === same.deviceId) ? same.deviceId : null) ?? list[0]?.id ?? null;
}

export interface MicSession {
  readonly sampleRate: number;
  /** Starts keeping the samples. */
  record(): void;
  /** Stops keeping them, and returns what was kept. */
  stop(): Float32Array;
  close(): void;
}

/** Opens a microphone; `onLevel` hears the meter's fill (0 to 1) about 12 times a second. Throws getUserMedia's errors. */
export async function openMicrophone(deviceId: string | null, onLevel: (level: number) => void): Promise<MicSession> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
    video: false,
  });
  let context: AudioContext;
  try {
    context = new AudioContext({ sampleRate: 48000 });
  } catch {
    try {
      context = new AudioContext();
    } catch (err) {
      for (const track of stream.getTracks()) track.stop();
      throw err;
    }
  }
  const source = context.createMediaStreamSource(stream);

  const processor = context.createScriptProcessor(4096, 1, 1);
  const silent = context.createGain();
  silent.gain.value = 0;
  source.connect(processor);
  processor.connect(silent);
  silent.connect(context.destination);
  let recording = false;
  let parts: Float32Array[] = [];

  processor.onaudioprocess = (event) => {
    const samples = event.inputBuffer.getChannelData(0);
    onLevel(levelOf(samples));
    if (recording) parts.push(new Float32Array(samples));
  };
  const rate = takeRate(context.sampleRate);
  return {
    sampleRate: rate,
    record() {
      parts = [];
      recording = true;
    },
    stop() {
      recording = false;
      const total = parts.reduce((n, p) => n + p.length, 0);
      const all = new Float32Array(total);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      parts = [];
      return all;
    },
    close() {
      recording = false;
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      silent.disconnect();
      for (const track of stream.getTracks()) track.stop();
      void context.close().catch(() => undefined);
    },
  };
}

/** Plays a recording here, once; returns a stop function. Never on stream. */
export function playBack(samples: Float32Array, sampleRate: number, onEnd: () => void): () => void {
  const context = new AudioContext({ sampleRate });
  const buffer = context.createBuffer(1, Math.max(1, samples.length), sampleRate);
  buffer.copyToChannel(new Float32Array(samples), 0);
  const node = context.createBufferSource();
  node.buffer = buffer;
  node.connect(context.destination);
  let done = false;
  const finish = (): void => {
    if (done) return;
    done = true;
    void context.close().catch(() => undefined);
    onEnd();
  };
  node.onended = finish;
  node.start();
  return () => {
    try {
      node.stop();
    } catch {
      // Already stopped.
    }
    finish();
  };
}
