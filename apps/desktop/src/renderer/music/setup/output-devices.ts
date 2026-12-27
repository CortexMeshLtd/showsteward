/** The devices "Play to" offers (S-M13), by name, kept up to date as headphones come and go. */
import { useEffect, useState } from "react";
import type { MusicOutputDevice } from "@showsteward/protocol";
import { useBridge } from "../../bridge.js";

/** No device chosen: the computer decides. S-M13 and S-64's "Listen on". */
export const DEFAULT_DEVICE = /Windows/.test(navigator.userAgent) ? "Windows default device" : "The computer's default device";

/** Null until they are known; `problem` when they could not be listed. */
export function useOutputDevices(): { devices: MusicOutputDevice[] | null; problem: boolean } {
  const { music } = useBridge();
  const [devices, setDevices] = useState<MusicOutputDevice[] | null>(null);
  const [problem, setProblem] = useState(false);
  useEffect(() => {
    let shown = true;
    const load = (): void =>
      void music.outputDevices().then(
        (list) => {
          if (!shown) return;
          setDevices(list);
          setProblem(false);
        },
        () => {
          if (shown) setProblem(true);
        },
      );
    load();
    const off = music.onOutputDevicesChange(load);
    return () => {
      shown = false;
      off();
    };
  }, [music]);
  return { devices, problem };
}
