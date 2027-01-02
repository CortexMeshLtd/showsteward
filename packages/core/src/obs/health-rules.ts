/**
 * Health readings and warning rules (task 3.5). V1's readings (stream and record state, bitrate,
 * dropped frames, CPU, memory, disk, frame rate, render and encoder lag over the last minute,
 * muted microphones) plus warnings that switch on at one threshold and off at a lower one, so a
 * figure hovering at the line does not make a warning flicker.
 *
 * Pure: obs.ts feeds it one sample per poll.
 */

/** One poll of OBS: GetStats, GetStreamStatus and GetRecordStatus, as numbers. */
export interface ObsSample {
  /** Milliseconds since the Unix epoch. */
  at: number;
  streaming: boolean;
  reconnecting: boolean;
  streamDurationMs: number;
  /** Total bytes sent this stream. */
  streamBytes: number;
  /** Frames dropped on the way to the streaming service ("network"), and all frames sent. */
  streamDropped: number;
  streamTotal: number;
  /** 0 to 1, as OBS reports it. */
  congestion: number;
  recording: boolean;
  recordPaused: boolean;
  recordDurationMs: number;
  /** OBS's own CPU use, percent. */
  cpuPercent: number;
  memoryMb: number;
  /** Free space where OBS records, in megabytes. Null when OBS does not say. */
  diskFreeMb: number | null;
  fps: number;
  frameRenderMs: number;
  /** Render thread: frames skipped while drawing ("rendering lag") and all frames. */
  renderSkipped: number;
  renderTotal: number;
  /** Output thread: frames skipped while encoding ("encoding lag") and all frames. */
  encoderSkipped: number;
  encoderTotal: number;
}

/** A microphone-like input: V1's mic list. `live` means it is heard on stream now (in the scene on air, or a global audio device). */
export interface ObsMic {
  name: string;
  uuid: string;
  muted: boolean;
  live: boolean;
  /** The mixer keeps it out of the scene on air; `live` is false then. */
  notInScene?: boolean;
}

/** What the dashboard shows: the latest figures, with the lag and drop rates over the last minute. */
export interface ObsReadings {
  streaming: boolean;
  reconnecting: boolean;
  streamDurationMs: number;
  /** Upload rate, kilobits per second; 0 when not streaming or not yet known. */
  kbps: number;
  congestion: number;
  droppedFrames: number;
  totalFrames: number;
  recording: boolean;
  recordPaused: boolean;
  recordDurationMs: number;
  cpuPercent: number;
  memoryMb: number;
  diskFreeMb: number | null;
  fps: number;
  frameRenderMs: number;
  /** Percentages over the last minute. */
  networkDropPercent: number;
  renderLagPercent: number;
  encoderLagPercent: number;
}

export type ObsWarningCode = "network-drops" | "render-lag" | "encoder-lag" | "cpu-high" | "disk-low" | "reconnecting" | "mic-muted";

export interface ObsWarning {
  code: ObsWarningCode;
  message: string;
}

/** The three ways OBS loses frames: on the way to the streaming service, drawing them and encoding them. */
const LOST_FRAMES: readonly ObsWarningCode[] = ["network-drops", "render-lag", "encoder-lag"];

/** OBS says frames are being lost now, in any of the three ways: what can wait makes room (a backup, decision 67). */
export const losingFrames = (warnings: readonly ObsWarning[]): boolean => warnings.some((w) => LOST_FRAMES.includes(w.code));

/** Each warning's on and off thresholds. */
export const THRESHOLDS = {
  /** Lag and drop rates (percent over the last minute). */
  lagOnPercent: 1,
  lagOffPercent: 0.5,
  /** Fewer frames than this in the window is too little to judge. */
  minFramesToJudge: 120,
  /** OBS's CPU use, averaged over the last few polls. */
  cpuOnPercent: 80,
  cpuOffPercent: 65,
  cpuAveragePolls: 5,
  /** Free disk space while recording, megabytes. */
  diskOnMb: 5 * 1024,
  diskOffMb: 6 * 1024,
} as const;

/** How far back the lag and drop rates look. */
export const WINDOW_MS = 60_000;

/** Skipped and total frames over the window, from after the last counter reset (a new stream starts at 0). */
function windowRate(samples: readonly ObsSample[], skipped: keyof ObsSample, total: keyof ObsSample): { percent: number; frames: number } {
  let start = 0;
  for (let i = 1; i < samples.length; i++) if ((samples[i]![total] as number) < (samples[i - 1]![total] as number)) start = i;
  const first = samples[start]!;
  const last = samples[samples.length - 1]!;
  const frames = (last[total] as number) - (first[total] as number);
  const lost = (last[skipped] as number) - (first[skipped] as number);
  return { percent: frames > 0 && lost > 0 ? (lost / frames) * 100 : 0, frames: Math.max(0, frames) };
}

const pct = (value: number): string => `${value.toFixed(1)}%`;
const gb = (mb: number): string => `${(mb / 1024).toFixed(1)} GB`;

interface Context {
  readings: ObsReadings;
  network: { percent: number; frames: number };
  render: { percent: number; frames: number };
  encoder: { percent: number; frames: number };
  cpuAverage: number;
  mutedLiveMics: ObsMic[];
}

interface Rule {
  code: ObsWarningCode;
  on(c: Context): boolean;
  off(c: Context): boolean;
  message(c: Context): string;
}

const RULES: readonly Rule[] = [
  {
    code: "reconnecting",
    on: (c) => c.readings.reconnecting,
    off: (c) => !c.readings.reconnecting,
    message: () => "OBS lost its connection to the streaming service and is reconnecting. Viewers see a frozen or missing stream until it is back.",
  },
  {
    code: "network-drops",
    on: (c) => c.readings.streaming && c.network.frames >= THRESHOLDS.minFramesToJudge && c.network.percent >= THRESHOLDS.lagOnPercent,
    off: (c) => !c.readings.streaming || c.network.percent < THRESHOLDS.lagOffPercent,
    message: (c) =>
      `Frames are being dropped on the way to the streaming service (${pct(c.network.percent)} in the last minute). Your upload is struggling: lower the bitrate in OBS's output settings, or stop other uploads and downloads.`,
  },
  {
    code: "render-lag",
    on: (c) => c.render.frames >= THRESHOLDS.minFramesToJudge && c.render.percent >= THRESHOLDS.lagOnPercent,
    off: (c) => c.render.percent < THRESHOLDS.lagOffPercent,
    message: (c) =>
      `OBS is skipping frames while drawing your scenes (${pct(c.render.percent)} in the last minute). The graphics card is overloaded: lower your game's graphics settings or frame rate, or OBS's frame rate.`,
  },
  {
    code: "encoder-lag",
    on: (c) =>
      (c.readings.streaming || c.readings.recording) && c.encoder.frames >= THRESHOLDS.minFramesToJudge && c.encoder.percent >= THRESHOLDS.lagOnPercent,
    off: (c) => (!c.readings.streaming && !c.readings.recording) || c.encoder.percent < THRESHOLDS.lagOffPercent,
    message: (c) =>
      `OBS cannot encode video fast enough and is skipping frames (${pct(c.encoder.percent)} in the last minute). Choose a faster encoder preset or a lower resolution in OBS's output settings.`,
  },
  {
    code: "cpu-high",
    on: (c) => c.cpuAverage >= THRESHOLDS.cpuOnPercent,
    off: (c) => c.cpuAverage < THRESHOLDS.cpuOffPercent,
    message: (c) => `OBS is using a lot of the processor (${Math.round(c.cpuAverage)}%). The stream may stutter: close programs you are not using.`,
  },
  {
    code: "disk-low",
    on: (c) => c.readings.recording && c.readings.diskFreeMb !== null && c.readings.diskFreeMb < THRESHOLDS.diskOnMb,
    off: (c) => !c.readings.recording || c.readings.diskFreeMb === null || c.readings.diskFreeMb >= THRESHOLDS.diskOffMb,
    message: (c) =>
      `Only ${gb(c.readings.diskFreeMb ?? 0)} of disk space is left for the recording. Free some space, or the recording stops when the disk is full.`,
  },
  {
    code: "mic-muted",
    on: (c) => c.readings.streaming && c.mutedLiveMics.length > 0,
    off: (c) => !c.readings.streaming || c.mutedLiveMics.length === 0,
    message: (c) => {
      const names = c.mutedLiveMics.map((m) => `"${m.name}"`);
      return names.length === 1
        ? `Your microphone ${names[0]} is muted in OBS while you are live.`
        : `These microphones are muted in OBS while you are live: ${names.join(", ")}.`;
    },
  },
];

export interface HealthMonitor {
  /** Adds one poll and returns the readings and the warnings now active, in a fixed order. */
  add(sample: ObsSample, mics: readonly ObsMic[]): { readings: ObsReadings; warnings: ObsWarning[] };
  /** Re-judges the mic warning after a mute change, without a new poll. */
  recheckMics(mics: readonly ObsMic[]): ObsWarning[];
  /** Forget everything (after a disconnect). */
  reset(): void;
}

export function createHealthMonitor(): HealthMonitor {
  let samples: ObsSample[] = [];
  let lastContext: Context | null = null;
  const active = new Set<ObsWarningCode>();

  function judge(context: Context): ObsWarning[] {
    lastContext = context;
    const out: ObsWarning[] = [];
    for (const rule of RULES) {
      if (active.has(rule.code) ? !rule.off(context) : rule.on(context)) active.add(rule.code);
      else active.delete(rule.code);
      if (active.has(rule.code)) out.push({ code: rule.code, message: rule.message(context) });
    }
    return out;
  }

  const mutedLive = (mics: readonly ObsMic[]): ObsMic[] => mics.filter((m) => m.muted && m.live);

  return {
    add(sample, mics) {
      const previous = samples[samples.length - 1];
      samples.push(sample);
      // Samples "from the future" were taken before the clock was put back: they would never age out.
      samples = samples.filter((s) => s.at >= sample.at - WINDOW_MS && s.at <= sample.at);
      let kbps = 0;
      if (sample.streaming && previous?.streaming && sample.streamBytes >= previous.streamBytes && sample.at > previous.at) {
        kbps = Math.round(((sample.streamBytes - previous.streamBytes) * 8) / (sample.at - previous.at));
      }
      const network = windowRate(samples, "streamDropped", "streamTotal");
      const render = windowRate(samples, "renderSkipped", "renderTotal");
      const encoder = windowRate(samples, "encoderSkipped", "encoderTotal");
      const recent = samples.slice(-THRESHOLDS.cpuAveragePolls);
      const cpuAverage = recent.reduce((sum, s) => sum + s.cpuPercent, 0) / recent.length;
      const readings: ObsReadings = {
        streaming: sample.streaming,
        reconnecting: sample.reconnecting,
        streamDurationMs: sample.streamDurationMs,
        kbps,
        congestion: sample.congestion,
        droppedFrames: sample.streamDropped,
        totalFrames: sample.streamTotal,
        recording: sample.recording,
        recordPaused: sample.recordPaused,
        recordDurationMs: sample.recordDurationMs,
        cpuPercent: sample.cpuPercent,
        memoryMb: sample.memoryMb,
        diskFreeMb: sample.diskFreeMb,
        fps: sample.fps,
        frameRenderMs: sample.frameRenderMs,
        networkDropPercent: network.percent,
        renderLagPercent: render.percent,
        encoderLagPercent: encoder.percent,
      };
      return { readings, warnings: judge({ readings, network, render, encoder, cpuAverage, mutedLiveMics: mutedLive(mics) }) };
    },
    recheckMics(mics) {
      return lastContext ? judge({ ...lastContext, mutedLiveMics: mutedLive(mics) }) : [];
    },
    reset() {
      samples = [];
      lastContext = null;
      active.clear();
    },
  };
}
