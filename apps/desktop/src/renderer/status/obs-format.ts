/** Wording for the OBS panel (tasks 3.1, 3.5, 3.6; mock-up D-17). Pure. */
import type { AppContract, MethodResult, ObsProblem, ObsReadings, ObsWarning, ObsWindowState } from "@showsteward/protocol";

export type ObsTone = "neutral" | "good" | "warn" | "bad" | "accent";

/** What the OBS panel's body says while OBS is not connected. `action`: the one main button, if any. */
export interface ObsCardLook {
  title: string;
  text: string;
  tone: "neutral" | "good" | "warn";
  busy: boolean;
  /** The OBS 32 warning (decision record 21), or null. */
  versionWarning: string | null;
  action: { kind: "retry" | "switch-on"; label: string } | null;
  /** Offer "Get the latest OBS": this one is too old to use (X-16). */
  getObs: boolean;
  /** Show the password field: OBS asks for a password ShowSteward does not have, or refused the one it has. */
  askPassword: boolean;
  /** Connected only: the scene on air. */
  currentScene: string | null;
}

const PASSWORD_PROBLEMS: ReadonlySet<ObsProblem["code"]> = new Set(["password-needed", "wrong-password"]);
// "Try now", as the X-01 card says it (decision 62, UX-034: one name for one action).
const TRY_AGAIN = { kind: "retry", label: "Try now" } as const;

/** D-25: no OBS has been found on this computer yet, so that it is away is no news. */
export const obsNeverFound = (obs: ObsWindowState | null): boolean =>
  obs?.status === "waiting" && obs.problem?.code === "not-running" && obs.version === null && obs.foundBefore !== true;

export function obsCardLook(state: ObsWindowState): ObsCardLook {
  const look = (over: Partial<ObsCardLook> & Pick<ObsCardLook, "title">): ObsCardLook => ({
    text: "",
    tone: "neutral",
    busy: false,
    versionWarning: null,
    action: null,
    getObs: false,
    askPassword: false,
    currentScene: null,
    ...over,
  });

  if (!state.available) return look({ title: "OBS control is off", text: state.unavailableReason ?? "" });
  switch (state.status) {
    case "off":
      return look({
        title: "Not connecting to OBS",
        text: "The OBS connection is switched off in ShowSteward's settings.",
        action: { kind: "switch-on", label: "Connect to OBS" },
      });
    case "connecting":
      return look({ title: "Connecting to OBS…", busy: true });
    case "waiting": {
      const problem = state.problem;
      if (!problem) return look({ title: "Waiting to connect to OBS", text: "ShowSteward tries again by itself.", action: TRY_AGAIN });
      return look({
        title: problem.message,
        text: problem.fix,
        // OBS simply being closed is normal: ShowSteward connects when it opens.
        tone: problem.code === "not-running" ? "neutral" : "warn",
        action: problem.code === "too-old" ? { kind: "retry", label: "Check again" } : TRY_AGAIN,
        getObs: problem.code === "too-old",
        askPassword: PASSWORD_PROBLEMS.has(problem.code),
      });
    }
    case "connected": {
      const version = state.version?.obs ?? "";
      return look({
        title: version ? `Connected to OBS ${version}` : "Connected to OBS",
        text: state.scenes.length === 0 ? "OBS has no scenes yet." : "",
        tone: state.versionWarning || state.warnings.length > 0 ? "warn" : "good",
        versionWarning: state.versionWarning,
        currentScene: state.currentScene?.name ?? null,
      });
    }
  }
}

// ---------- D-18: how serious each warning the Core sends is ----------

/** Problems (red) stop viewers seeing or hearing the stream; the rest are warnings (amber). */
export const WARNING_TONE: Readonly<Record<ObsWarning["code"], "bad" | "warn">> = {
  "mic-muted": "bad",
  "network-drops": "bad",
  reconnecting: "bad",
  "encoder-lag": "warn",
  "render-lag": "warn",
  "cpu-high": "warn",
  "disk-low": "warn",
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** "2 problems" (any red) or "1 warning"; null when there is nothing. */
export function warningCount(tones: readonly ("bad" | "warn")[]): { label: string; tone: "bad" | "warn" } | null {
  const bad = tones.filter((t) => t === "bad").length;
  if (bad > 0) return { label: plural(bad, "problem", "problems"), tone: "bad" };
  return tones.length > 0 ? { label: plural(tones.length, "warning", "warnings"), tone: "warn" } : null;
}

/** One warning named in two or three words, for the OBS panel's head (UX-034): "Mic muted", not "1 problem". */
export const WARNING_CHIP: Readonly<Record<ObsWarning["code"], string>> = {
  "mic-muted": "Mic muted",
  "network-drops": "Frames dropping",
  reconnecting: "Reconnecting",
  "encoder-lag": "Encoder lag",
  "render-lag": "Render lag",
  "cpu-high": "CPU high",
  "disk-low": "Disk low",
};

// ---------- D-17: the panel's head ----------

/** The chip beside the panel's name: "Healthy", "2 problems", "Not found"… */
export function obsPanelChip(state: ObsWindowState, connected: boolean): { label: string; tone: ObsTone } {
  if (!connected) return { label: "Not known", tone: "neutral" };
  if (!state.available) return { label: "Off", tone: "neutral" };
  switch (state.status) {
    case "off":
      return { label: "Not connecting", tone: "neutral" };
    case "connecting":
      return { label: "Connecting…", tone: "neutral" };
    case "waiting":
      return state.problem && state.problem.code !== "not-running" ? { label: "Needs a look", tone: "warn" } : { label: "Not found", tone: "neutral" };
    case "connected": {
      const only = state.warnings.length === 1 ? state.warnings[0]! : null;
      if (only) return { label: WARNING_CHIP[only.code] ?? "Needs a look", tone: WARNING_TONE[only.code] ?? "warn" };
      return warningCount(state.warnings.map((w) => WARNING_TONE[w.code] ?? "warn")) ?? { label: "Healthy", tone: "good" };
    }
  }
}

/** 0:58:12, or 12:04 under an hour. */
export function stopwatch(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${String(m).padStart(2, "0")}:${s}`;
}

/**
 * The REC chip (D-17): shown while OBS records. `sinceMs`: how long ago the readings arrived, so
 * the time keeps counting between the Core's messages (not while paused).
 */
export function recordChip(readings: ObsReadings | null, sinceMs: number): { label: string; time: string; tone: "bad" | "warn" } | null {
  if (!readings?.recording) return null;
  if (readings.recordPaused) return { label: "REC paused", time: stopwatch(readings.recordDurationMs), tone: "warn" };
  return { label: "REC", time: stopwatch(readings.recordDurationMs + Math.max(0, sinceMs)), tone: "bad" };
}

/** "Streaming 1:42:07" (or "Reconnecting") for the Details line while OBS streams; the dashboard's top bar has the LIVE timer (D-01). */
export function streamChip(readings: ObsReadings | null, sinceMs: number): { label: string; time: string | null; tone: ObsTone } | null {
  if (!readings) return null;
  if (readings.reconnecting) return { label: "Reconnecting", time: null, tone: "warn" };
  if (!readings.streaming) return null;
  return { label: "Streaming", time: stopwatch(readings.streamDurationMs + Math.max(0, sinceMs)), tone: "accent" };
}

// ---------- D-17: Details ----------

const whole = (n: number): string => Math.round(n).toLocaleString("en-GB");

/** 0%, 0.1%, 6.2%, 12.5%. */
export function percent(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded <= 0 ? "0%" : `${rounded.toFixed(1)}%`;
}

/** 212 GB, 4.2 GB, 812 MB. */
export function diskSize(mb: number): string {
  if (mb < 1024) return `${whole(mb)} MB`;
  const gb = mb / 1024;
  return gb >= 10 ? `${whole(gb)} GB` : `${gb.toFixed(1)} GB`;
}

export interface DetailTile {
  label: string;
  value: string;
  note: string;
  tone: "neutral" | "warn" | "bad";
}

/** The six figures of D-17's Details, coloured when the Core warns about them. */
export function detailTiles(readings: ObsReadings, warnings: readonly ObsWarning[]): DetailTile[] {
  const on = new Set(warnings.map((w) => w.code));
  const tone = (code: ObsWarning["code"]): DetailTile["tone"] => (on.has(code) ? WARNING_TONE[code] : "neutral");
  const live = readings.streaming;
  return [
    { label: "Bitrate", value: live ? whole(readings.kbps) : "–", note: live ? "kbps" : "Not streaming", tone: on.has("reconnecting") ? "bad" : "neutral" },
    {
      label: "Dropped",
      value: live ? percent(readings.networkDropPercent) : "–",
      note: live ? `${whole(readings.droppedFrames)} ${readings.droppedFrames === 1 ? "frame" : "frames"}` : "Not streaming",
      tone: tone("network-drops"),
    },
    { label: "FPS", value: whole(readings.fps), note: `${readings.frameRenderMs.toFixed(1)} ms a frame`, tone: "neutral" },
    { label: "CPU", value: percent(readings.cpuPercent), note: `${diskSize(readings.memoryMb)} memory`, tone: tone("cpu-high") },
    { label: "Encoder lag", value: percent(readings.encoderLagPercent), note: "last minute", tone: tone("encoder-lag") },
    { label: "Render lag", value: percent(readings.renderLagPercent), note: "last minute", tone: tone("render-lag") },
  ];
}

/** The mic line: each microphone heard in the scene on air, live or muted, and one the mixer keeps out of it, in the mixer's own words. */
export function micLine(mics: ObsWindowState["mics"]): { text: string; tone: "neutral" | "bad" } {
  if (mics.length === 0) return { text: "No microphone found in OBS", tone: "neutral" };
  const heard = mics.filter((m) => m.live || m.notInScene);
  if (heard.length === 0) return { text: "No microphone in the scene on air", tone: "neutral" };
  return {
    text: heard.map((m) => `"${m.name}" ${m.notInScene ? "not in this scene" : m.muted ? "muted" : "live"}`).join(", "),
    tone: heard.some((m) => m.muted && m.live) ? "bad" : "neutral",
  };
}

export type ObsSourcesPlan = MethodResult<AppContract, "obs.planSources">;

/**
 * The sources line: whether ShowSteward's own source is in the scene on air. `canAdd` offers "Add
 * the overlay to this scene", which also repairs a source whose settings were changed.
 */
export function sourcesLine(
  plan: ObsSourcesPlan | null | "failed",
  sceneUuid: string | null,
): { text: string; tone: "neutral" | "good" | "warn"; canAdd: boolean } {
  if (plan === null) return { text: "Checking ShowSteward's source in OBS…", tone: "neutral", canAdd: false };
  if (plan === "failed") return { text: "ShowSteward could not check its source in OBS.", tone: "warn", canAdd: false };
  if (!plan.ok || !plan.source) return { text: plan.error ?? "ShowSteward could not check its source in OBS.", tone: "warn", canAdd: false };
  const name = `"${plan.source.name}"`;
  if (plan.source.status === "name-taken") return { text: plan.source.message ?? `Another source in OBS is called ${name}.`, tone: "warn", canAdd: false };
  if (plan.source.status === "missing") return { text: `${name} is not in OBS yet`, tone: "warn", canAdd: sceneUuid !== null };
  const inScene = sceneUuid === null ? undefined : plan.scenes.find((s) => s.sceneUuid === sceneUuid && s.contains);
  if (!inScene) return { text: `${name} is not in the scene on air`, tone: "warn", canAdd: sceneUuid !== null };
  if (plan.source.status === "needs-repair") return { text: `${name} needs fixing`, tone: "warn", canAdd: true };
  if (inScene.hidden) return { text: `${name} is hidden in this scene. Click the eye beside it in OBS to show it.`, tone: "warn", canAdd: false };
  return { text: `${name} connected`, tone: "good", canAdd: false };
}

export type ObsEnsureResult = MethodResult<AppContract, "obs.ensureSources">;

/** The message title when "Add the overlay to this scene" (the OBS panel, and Fix in Diagnostics) did not work. */
export const ADD_OVERLAY_FAILED = "ShowSteward could not add the overlay to OBS";

/**
 * What "Add the overlay to this scene" says once `obs.ensureSources` answers for one scene: the
 * message for success, or the Core's own words for what went wrong.
 */
export function addOverlayOutcome(result: ObsEnsureResult, sceneName: string): { ok: true; title: string } | { ok: false; problem: string } {
  const failed = result.scenes.find((s) => s.outcome === "failed" || s.outcome === "scene-missing");
  const problem =
    result.error ?? (result.source?.outcome === "failed" || result.source?.outcome === "not-created" ? result.source.message : null) ?? failed?.message ?? null;
  if (!result.ok || problem) return { ok: false, problem: problem ?? "OBS did not accept the change." };
  return { ok: true, title: result.changed ? `The overlay is now in "${sceneName}"` : `The overlay is already in "${sceneName}"` };
}

/**
 * UX-042: the OBS panel's one-line summary under its head, when it sits beside another panel and has the room:
 * "Streaming 1:15:04 · 0.0% dropped · 60 fps · CPU 5%", or "Not streaming · 60 fps · CPU 5%".
 */
export function summaryLine(readings: ObsReadings, sinceMs: number): string {
  const stream = streamChip(readings, sinceMs);
  const parts = [
    stream ? (stream.time ? `${stream.label} ${stream.time}` : stream.label) : "Not streaming",
    ...(readings.streaming ? [`${percent(readings.networkDropPercent)} dropped`] : []),
    `${whole(readings.fps)} fps`,
    `CPU ${whole(readings.cpuPercent)}%`,
  ];
  return parts.join(" · ");
}
