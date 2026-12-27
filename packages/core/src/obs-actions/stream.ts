/**
 * Starting and stopping the stream in OBS, for the running order (decision record 55). Only ever
 * after the streamer has said yes to it (D-43).
 *
 * StartStream and StopStream (obs-websocket 5) answer once OBS has taken the request, before anything
 * has happened, and the reference lists no results or errors for them. So what counts is what OBS says
 * afterwards: the StreamStateChanged event, or GetStreamStatus when the event did not arrive.
 */
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import { systemSchedule, type Schedule } from "../ports/index.js";
import { needObs, obsRequest } from "./requests.js";

/** How long OBS gets to go live, or to stop. Connecting to Twitch takes a few seconds. */
export const STREAM_CHANGE_MS = 20_000;
/** How often GetStreamStatus is asked while waiting. */
const STREAM_ASK_MS = 1_000;

const WORDS = {
  start: {
    doing: "start the stream",
    gaveUp: "OBS tried to go live and stopped again. Check its stream settings, then try again.",
    nothing: "OBS didn't go live within 20 seconds. Look at OBS: it may be asking you something.",
  },
  stop: {
    doing: "end the stream",
    gaveUp: "",
    nothing: "OBS is still streaming. Look at OBS: it may be asking you something, or still sending a delayed stream.",
  },
} as const;

async function isStreaming(obs: Obs, doing: string): Promise<boolean> {
  return (await obsRequest(obs, doing, "GetStreamStatus")).outputActive === true;
}

/** Resolves once OBS streams (or no longer does). Throws with the streamer's words when it doesn't happen. */
export async function setStreaming(from: Obs | null, on: boolean, schedule: Schedule = systemSchedule): Promise<void> {
  const obs = needObs(from);
  const words = on ? WORDS.start : WORDS.stop;
  if ((await isStreaming(obs, words.doing)) === on) return;

  let settle: (problem: string | null) => void = () => undefined;
  const happened = new Promise<string | null>((resolve) => (settle = resolve));
  let trying = false;
  const stopEvents = obs.onEvent((type: string, data: ObsData) => {
    if (type !== "StreamStateChanged") return;
    const state = typeof data.outputState === "string" ? data.outputState.replace("OBS_WEBSOCKET_OUTPUT_", "") : "";
    if (state === (on ? "STARTED" : "STOPPED")) settle(null);
    else if (on && state === "STARTING") trying = true;
    else if (on && trying && state === "STOPPED") settle(words.gaveUp);
  });
  const stopLimit = schedule(() => settle(words.nothing), STREAM_CHANGE_MS);
  let over = false;
  let stopAsking = (): void => undefined;
  const ask = (): void => {
    if (over) return;
    stopAsking = schedule(() => {
      isStreaming(obs, words.doing).then(
        (now) => (now === on ? settle(null) : ask()),
        // OBS closed, or did not answer just now: the limit decides.
        () => ask(),
      );
    }, STREAM_ASK_MS);
  };
  try {
    await obsRequest(obs, words.doing, on ? "StartStream" : "StopStream");
    ask();
    const problem = await happened;
    if (problem !== null) throw new ObsError("failed", problem);
  } finally {
    over = true;
    stopEvents();
    stopLimit();
    stopAsking();
  }
}
