/**
 * An input's audio monitoring in OBS (Advanced Audio Properties): GetInputAudioMonitorType, "deprecated" from
 * obs-websocket 5.8.0, where GetInputAudioMonitorEnabled is tried if OBS refuses it.
 */
import type { InputTarget, Obs } from "./obs.js";

export const MONITORING = {
  off: "OBS_MONITORING_TYPE_NONE",
  /** Only the streamer hears it. */
  only: "OBS_MONITORING_TYPE_MONITOR_ONLY",
  on: "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT",
} as const;

export async function readMonitoring(obs: Pick<Obs, "call">, input: InputTarget): Promise<string> {
  try {
    return String((await obs.call("GetInputAudioMonitorType", { ...input })).monitorType);
  } catch {
    const { monitorEnabled } = await obs.call("GetInputAudioMonitorEnabled", { ...input });
    return monitorEnabled === true ? MONITORING.on : MONITORING.off;
  }
}
