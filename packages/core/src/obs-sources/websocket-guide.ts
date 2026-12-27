/**
 * Helping the streamer switch on OBS's WebSocket server (roadmap 3.2), the official way: OBS has
 * no request, setting or command-line switch that turns the server on from outside, so the
 * streamer ticks one box in OBS. This turns the connection's diagnosis into that click, one step
 * at a time, in OBS's own menu words.
 *
 * ShowSteward can also do it for the streamer, when they press the button that says so: OBS is asked to close, the
 * setting is changed in its own file, and OBS is opened again (decision record 53, obs-setup/). These steps are for
 * those who would rather do it themselves, and for when that did not work.
 */
import type { ObsProblem } from "../obs/index.js";

export interface WebSocketServerGuide {
  title: string;
  /** In order; show one at a time. */
  steps: string[];
  /** What happens afterwards. */
  after: string;
}

/**
 * The steps for switching on OBS's WebSocket server, or null when the problem is something else
 * (OBS closed with the server on, a wrong password, OBS too old, and so on). `port` is the port
 * ShowSteward tries (ObsState.connection.port).
 */
export function webSocketServerGuide(problem: ObsProblem | null, port: number): WebSocketServerGuide | null {
  if (!problem || (problem.code !== "server-off" && problem.code !== "not-reachable")) return null;
  return {
    title: "Switch on OBS's remote control",
    steps: [
      ...(problem.code === "not-reachable" ? ["Open OBS, if it is not open already."] : []),
      "In OBS, open the Tools menu and choose WebSocket Server Settings.",
      "Tick Enable WebSocket server.",
      `Check that the server port is ${port}.`,
      "Leave Enable Authentication as it is. ShowSteward reads the password from OBS on this computer, so there is nothing to copy.",
      "Click OK.",
    ],
    after: "ShowSteward connects by itself within a few seconds.",
  };
}
