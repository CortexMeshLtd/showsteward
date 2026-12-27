/**
 * OBS requests for the actions of decision record 38 (filters, text, files, media, volume,
 * recording, replay), over the OBS module's `call`, with the streamer's words for what failed.
 * `call` says "could not complete the OBS request SetInputVolume"; these say what ShowSteward was
 * doing ("could not set the volume of "Game audio""), keeping OBS's own reason.
 */
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import { OBS_OFF_REASON } from "./state-feed.js";

const CALL_PREFIX = /^ShowSteward could not complete the OBS request \w+\.\s*/;

/** The connection, or a plain failure when this copy runs without OBS. */
export function needObs(obs: Obs | null): Obs {
  if (!obs) throw new Error(OBS_OFF_REASON);
  return obs;
}

/**
 * One request. `doing` completes "ShowSteward could not …"; `notFound` replaces OBS's own words
 * when OBS cannot find what was named.
 */
export async function obsRequest<T extends ObsData = ObsData>(obs: Obs, doing: string, requestType: string, data: ObsData = {}, notFound?: string): Promise<T> {
  try {
    return await obs.call<T>(requestType, data);
  } catch (err) {
    if (!(err instanceof ObsError)) throw err;
    if (err.code === "not-found" && notFound) throw new ObsError("not-found", `ShowSteward could not ${doing}. ${notFound}`);
    throw new ObsError(err.code, `ShowSteward could not ${doing}. ${err.message.replace(CALL_PREFIX, "")}`.trim());
  }
}

/** OBS's own reason in a failure ("OBS said no: The output is not running."), for an activity line; the whole message otherwise. */
export function obsReason(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const said = /OBS said no:\s*(.+)$/.exec(message);
  return said?.[1] ? `OBS says ${lowerFirst(said[1].replace(/\.$/, ""))}` : message;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** The filters on a source, top of OBS's list first. */
export async function sourceFilters(obs: Obs, sourceName: string): Promise<{ name: string; enabled: boolean; kind: string }[]> {
  const data = await obsRequest(obs, `read the filters on "${sourceName}"`, "GetSourceFilterList", { sourceName }, `OBS has no source called "${sourceName}".`);
  return (Array.isArray(data.filters) ? data.filters : [])
    .filter((f): f is ObsData => typeof f === "object" && f !== null)
    .map((f) => ({ name: str(f.filterName), enabled: f.filterEnabled === true, kind: str(f.filterKind) }));
}

/** Whether OBS records now, and for how long. */
export async function recordStatus(obs: Obs, doing: string): Promise<{ active: boolean; durationMs: number | null }> {
  const data = await obsRequest(obs, doing, "GetRecordStatus");
  return { active: data.outputActive === true, durationMs: typeof data.outputDuration === "number" ? data.outputDuration : null };
}

/** What kind of input a source is, and its settings. */
export async function inputKind(obs: Obs, inputName: string, doing: string): Promise<string> {
  const data = await obsRequest(obs, doing, "GetInputSettings", { inputName }, `OBS has no source called "${inputName}"; it may have been renamed or removed.`);
  return str(data.inputKind);
}

/** OBS's text sources (Text (GDI+) on Windows, Text (FreeType 2) elsewhere), whatever their version. */
export const isTextKind = (kind: string): boolean => kind.startsWith("text_gdiplus") || kind.startsWith("text_ft2_source");
export const isImageKind = (kind: string): boolean => kind === "image_source";
/** Media Source; VLC Video Source plays a list instead of one file. */
export const isMediaKind = (kind: string): boolean => kind === "ffmpeg_source";
export const isVlcKind = (kind: string): boolean => kind === "vlc_source";
