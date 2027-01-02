/**
 * More OBS actions for rules, deck buttons and hotkeys (decision record 38, S-17-actions):
 *
 *   obs.set-filter   turn a filter on a source on, off or the other way (SetSourceFilterEnabled),
 *                    optionally putting it back after a while
 *   obs.set-text     set a text source's text (SetInputSettings "text"), placeholders filled in
 *   obs.set-file     change an image source's picture or a media source's file (SetInputSettings);
 *                    the file stays where it is on this PC
 *   obs.media        play, pause, restart or stop a media source (TriggerMediaInputAction)
 *   obs.set-volume   set a source's volume, at once or over a few seconds (SetInputVolume)
 *
 * Sources and filters are named as the streamer sees them in OBS and looked up when the action
 * runs, so one renamed or removed since is a plain failure, never a crash. Test runs leave OBS
 * alone and say what they would have done.
 */
import { isAbsolute } from "node:path";
import { MAX_WAIT_MS, type ActionDefinition } from "../engine/index.js";
import type { Obs } from "../obs/index.js";
import { silentLogger, systemSchedule, type Schedule } from "../ports/index.js";
import { AS_WRITTEN, type RunWords } from "../on-stream/index.js";
import { isFarAway } from "./network-files.js";
import { createObsRestores, filterKey, type ObsRestores } from "./restores.js";
import { inputKind, isImageKind, isMediaKind, isTextKind, isVlcKind, needObs, obsRequest, sourceFilters } from "./requests.js";

const MAX_NAME = 256;
/** OBS text sources hold far more, but a rule's text is a line or two on stream. */
export const MAX_OBS_TEXT = 2000;
const MAX_PATH = 1024;
/** Longest fade a volume step may take. */
export const MAX_VOLUME_FADE_MS = 10_000;
/** How often a fade changes the volume. */
const FADE_STEP_MS = 100;

const FAR_AWAY = "Its file is on a computer outside your own network. Copy the file to this PC and choose it again in this rule.";

export type FilterTo = "on" | "off" | "toggle";
export type MediaDo = "play" | "pause" | "restart" | "stop";

export interface SetFilterParams {
  source: string;
  filter: string;
  to: FilterTo;
  /** Put it back as it was after this long. */
  backAfterMs?: number;
}
export interface SetTextParams {
  source: string;
  /** A template: {user}, {args} and the rest are filled in. */
  text: string;
}
export interface SetFileParams {
  source: string;
  /** A full path on this PC. */
  file: string;
}
export interface MediaParams {
  source: string;
  do: MediaDo;
}
export interface SetVolumeParams {
  source: string;
  /** 0 to 100: OBS's volume as a percentage of full. */
  percent: number;
  /** Fade to it over this long; 0 or missing: at once. */
  overMs?: number;
}

const MEDIA_ACTIONS: Readonly<Record<MediaDo, string>> = {
  play: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PLAY",
  pause: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_PAUSE",
  restart: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART",
  stop: "OBS_WEBSOCKET_MEDIA_INPUT_ACTION_STOP",
};
const MEDIA_WORDS: Readonly<Record<MediaDo, string>> = { play: "play", pause: "pause", restart: "restart", stop: "stop" };

function name(params: Record<string, unknown>, key: string, what: string): string {
  const value = params[key];
  if (typeof value !== "string" || value.trim() === "" || value.length > MAX_NAME)
    throw new Error(`${key} must be the name of ${what}, up to ${MAX_NAME} characters`);
  return value;
}

function oneOf<T extends string>(params: Record<string, unknown>, key: string, choices: readonly T[]): T {
  const value = params[key];
  if (typeof value !== "string" || !(choices as readonly string[]).includes(value)) throw new Error(`${key} must be ${choices.join(", ")}`);
  return value as T;
}

function wholeMs(params: Record<string, unknown>, key: string, max: number): number | undefined {
  const value = params[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max)
    throw new Error(`${key} must be a whole number of milliseconds from 0 to ${max}`);
  return value;
}

export function parseSetFilter(p: Record<string, unknown>): SetFilterParams {
  const parsed: SetFilterParams = {
    source: name(p, "source", "an OBS source"),
    filter: name(p, "filter", "a filter on that source"),
    to: oneOf(p, "to", ["on", "off", "toggle"] as const),
  };
  const back = wholeMs(p, "backAfterMs", MAX_WAIT_MS);
  if (back !== undefined && back > 0) parsed.backAfterMs = back;
  return parsed;
}

export function parseSetText(p: Record<string, unknown>): SetTextParams {
  const text = p.text ?? "";
  if (typeof text !== "string" || text.length > MAX_OBS_TEXT) throw new Error(`text must be text of up to ${MAX_OBS_TEXT} characters`);
  return { source: name(p, "source", "an OBS text source"), text };
}

export function parseSetFile(p: Record<string, unknown>): SetFileParams {
  const file = p.file;
  if (typeof file !== "string" || file.trim() === "" || file.length > MAX_PATH || !isAbsolute(file))
    throw new Error(
      `file must be the full path of a file on this computer, such as ${process.platform === "win32" ? "C:\\Stream\\logo-winter.png" : "/Users/you/Stream/logo-winter.png"}`,
    );
  return { source: name(p, "source", "an OBS image or media source"), file };
}

export function parseMedia(p: Record<string, unknown>): MediaParams {
  return { source: name(p, "source", "an OBS media source"), do: oneOf(p, "do", ["play", "pause", "restart", "stop"] as const) };
}

export function parseSetVolume(p: Record<string, unknown>): SetVolumeParams {
  const percent = p.percent;
  if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) throw new Error("percent must be a number from 0 to 100");
  const parsed: SetVolumeParams = { source: name(p, "source", "an OBS source with sound"), percent };
  const over = wholeMs(p, "overMs", MAX_VOLUME_FADE_MS);
  if (over !== undefined && over > 0) parsed.overMs = over;
  return parsed;
}

export interface ObsSourceActionDefinitions {
  setFilter: ActionDefinition<SetFilterParams>;
  setText: ActionDefinition<SetTextParams>;
  setFile: ActionDefinition<SetFileParams>;
  media: ActionDefinition<MediaParams>;
  setVolume: ActionDefinition<SetVolumeParams>;
}

/**
 * `obs` is null when this copy runs without OBS: each action then fails with the plain reason.
 * `schedule` puts a filter back later ("Turn it back after"), without holding up the rule's next steps.
 */
export function obsSourceActionDefinitions(
  obs: Obs | null,
  schedule: Schedule = systemSchedule,
  restores: ObsRestores = createObsRestores(obs, silentLogger),
  /** How a run's words go on stream (O-23). */
  words: RunWords = AS_WRITTEN,
): ObsSourceActionDefinitions {
  const setFilter: ActionDefinition<SetFilterParams> = {
    name: "obs.set-filter",
    label: "Turn an OBS filter on or off",
    outsideEffects: true,
    parse: parseSetFilter,
    async run(p, ctx) {
      const what = `"${p.filter}" on "${p.source}"`;
      const back = p.backAfterMs === undefined ? "" : `, then turn it back after ${Math.max(1, Math.round(p.backAfterMs / 1000))} s`;
      if (ctx.test) return ctx.note(`Test run: would turn ${p.to === "toggle" ? "the other way" : p.to} ${what}${back}.`);
      const live = needObs(obs);
      const doing = p.to === "toggle" ? `switch the filter ${what}` : `turn ${p.to} the filter ${what}`;
      const filter = (await sourceFilters(live, p.source)).find((f) => f.name === p.filter);
      if (!filter)
        throw new Error(
          `ShowSteward could not ${doing}. "${p.source}" has no filter called "${p.filter}"; it may have been renamed or removed. Choose it again in this rule.`,
        );
      const enabled = p.to === "toggle" ? !filter.enabled : p.to === "on";
      const key = filterKey(p.source, p.filter);
      const set = (on: boolean) =>
        obsRequest(
          live,
          doing,
          "SetSourceFilterEnabled",
          { sourceName: p.source, filterName: p.filter, filterEnabled: on },
          `"${p.source}" has no filter called "${p.filter}".`,
        );
      if (p.backAfterMs === undefined) {
        await restores.keep(key, () => set(enabled));
        return ctx.note(`Turned ${enabled ? "on" : "off"} ${what}.`);
      }
      const restore = restores.begin({ kind: "filter", source: p.source, filter: p.filter }, filter.enabled, enabled);
      try {
        await set(enabled);
      } catch (err) {
        restores.undo(restore);
        throw err;
      }
      if (!restore) return ctx.note(`Turned ${enabled ? "on" : "off"} ${what}.`);
      ctx.note(`Turned ${enabled ? "on" : "off"} ${what}; it turns back in ${Math.max(1, Math.round(p.backAfterMs / 1000))} s.`);
      // The rule carries on; the filter goes back on its own, even if the run is stopped (a red screen left on is the worse outcome).
      const logger = ctx.logger;
      schedule(() => {
        restores.finish(restore).catch((err: unknown) => logger.warn("could not put an OBS filter back", { filter: key, error: err }));
      }, p.backAfterMs);
    },
  };

  const setText: ActionDefinition<SetTextParams> = {
    name: "obs.set-text",
    label: "Set an OBS text source's text",
    outsideEffects: true,
    parse: parseSetText,
    async run(p, ctx) {
      const text = words.of(ctx).render(p.text).slice(0, MAX_OBS_TEXT);
      if (ctx.test) return ctx.note(`Test run: would set "${p.source}" to "${text}".`);
      const live = needObs(obs);
      const doing = `set the text of "${p.source}"`;
      const kind = await inputKind(live, p.source, doing);
      if (!isTextKind(kind)) throw new Error(`ShowSteward could not ${doing}. "${p.source}" is not a text source in OBS. Choose a Text source in this rule.`);
      await obsRequest(live, doing, "SetInputSettings", { inputName: p.source, inputSettings: { text } });
      ctx.note(`Set "${p.source}" to "${text}".`);
    },
  };

  const setFile: ActionDefinition<SetFileParams> = {
    name: "obs.set-file",
    label: "Change an OBS image or media file",
    outsideEffects: true,
    parse: parseSetFile,
    problem: (p) => (isFarAway(p.file) ? FAR_AWAY : null),
    async run(p, ctx) {
      const file = fileName(p.file);
      const doing = `change the file of "${p.source}"`;
      if (isFarAway(p.file)) throw new Error(`ShowSteward could not ${doing}. ${FAR_AWAY}`);
      if (ctx.test) return ctx.note(`Test run: would change "${p.source}" to "${file}".`);
      const live = needObs(obs);
      const kind = await inputKind(live, p.source, doing);
      // OBS shows nothing for a file that is not there, without saying why: say it here.
      const settings = isImageKind(kind) ? { file: p.file } : isMediaKind(kind) ? { local_file: p.file, is_local_file: true } : null;
      if (!settings)
        throw new Error(
          isVlcKind(kind)
            ? `ShowSteward could not ${doing}. "${p.source}" is a VLC Video Source, which plays a list. Use an Image or Media Source in OBS for this step.`
            : `ShowSteward could not ${doing}. "${p.source}" is not an image or media source in OBS. Choose an Image or Media Source in this rule.`,
        );
      await obsRequest(live, doing, "SetInputSettings", { inputName: p.source, inputSettings: settings });
      ctx.note(`Changed "${p.source}" to "${file}".`);
    },
  };

  const media: ActionDefinition<MediaParams> = {
    name: "obs.media",
    label: "Play, pause, restart or stop OBS media",
    outsideEffects: true,
    parse: parseMedia,
    async run(p, ctx) {
      if (ctx.test) return ctx.note(`Test run: would ${MEDIA_WORDS[p.do]} "${p.source}" in OBS.`);
      const live = needObs(obs);
      const doing = `${MEDIA_WORDS[p.do]} "${p.source}"`;
      const kind = await inputKind(live, p.source, doing);
      if (!isMediaKind(kind) && !isVlcKind(kind))
        throw new Error(`ShowSteward could not ${doing}. "${p.source}" is not a media source in OBS. Choose a Media Source in this rule.`);
      await obsRequest(live, doing, "TriggerMediaInputAction", { inputName: p.source, mediaAction: MEDIA_ACTIONS[p.do] });
    },
  };

  const setVolume: ActionDefinition<SetVolumeParams> = {
    name: "obs.set-volume",
    label: "Set an OBS source's volume",
    outsideEffects: true,
    timeoutMs: MAX_VOLUME_FADE_MS + 30_000,
    parse: parseSetVolume,
    async run(p, ctx) {
      const over = p.overMs === undefined ? "" : ` over ${seconds(p.overMs)}`;
      if (ctx.test) return ctx.note(`Test run: would set "${p.source}" to ${round(p.percent)}%${over}.`);
      const live = needObs(obs);
      const doing = `set the volume of "${p.source}"`;
      const missing = `OBS has no source with sound called "${p.source}"; it may have been renamed or removed.`;
      const target = p.percent / 100;
      const set = (mul: number) => obsRequest(live, doing, "SetInputVolume", { inputName: p.source, inputVolumeMul: mul }, missing);
      if (p.overMs === undefined) {
        await set(target);
        return;
      }
      const now = await obsRequest(live, doing, "GetInputVolume", { inputName: p.source }, missing);
      const from = typeof now.inputVolumeMul === "number" ? now.inputVolumeMul : 1;
      const steps = Math.max(1, Math.round(p.overMs / FADE_STEP_MS));
      for (let step = 1; step <= steps; step++) {
        // Stopped part-way: it goes straight to where it was heading, never left half-way.
        if (step < steps && !(await ctx.sleep(p.overMs / steps))) break;
        if (step < steps) await set(from + ((target - from) * step) / steps);
      }
      await set(target);
    },
  };

  return { setFilter, setText, setFile, media, setVolume };
}

/** The file's own name, for notes and titles: "logo-winter.png". */
export function fileName(file: string): string {
  return file.split(/[\\/]/).pop() ?? file;
}

const round = (n: number): number => Math.round(n * 10) / 10;
const seconds = (ms: number): string => {
  const s = round(ms / 1000);
  return `${s} ${s === 1 ? "second" : "seconds"}`;
};
