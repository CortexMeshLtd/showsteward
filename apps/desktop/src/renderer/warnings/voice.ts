/**
 * A warning's voice (D-45): Read aloud's words, made on this PC by the Core, played in this window on the
 * Listen sound device. It never goes to OBS. One at a time: a second waits for the first to finish.
 *
 * The device is found by its name, as the ids the browser gives differ from one page to another. Never the
 * computer's default device, which OBS's Desktop Audio records (WARN4-1): a device that is gone, or can't be
 * chosen, means the voice is not played, and S-42 says so.
 */
import { useEffect, useRef } from "react";
import { assetPath, findSoundDevice } from "@showsteward/protocol";
import { useBridge } from "../bridge.js";
import { voiceToPlay } from "./warnings-format.js";

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

/** The device's id in this page, by its name; null when it isn't there (or its names can't be read). */
async function deviceId(name: string): Promise<string | null> {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices())
      .filter((d) => d.kind === "audiooutput" && !["", "default", "communications"].includes(d.deviceId))
      .map((d) => ({ id: d.deviceId, name: d.label }));
    return findSoundDevice(devices, { id: "", name })?.id ?? null;
  } catch {
    return null;
  }
}

/** "played", or "missing": the device couldn't be found or chosen, so nothing was played. */
export type VoicePlayed = "played" | "missing";

/** Plays a reading of the Core's on the named sound device only, after any before it. */
export async function playOnDevice(asset: string, device: string, sink: SinkAudio = new Audio()): Promise<VoicePlayed> {
  const play = async (): Promise<VoicePlayed> => {
    if (!sink.setSinkId) return "missing";
    const id = await deviceId(device);
    if (!id) return "missing";
    try {
      await sink.setSinkId(id);
    } catch {
      return "missing";
    }
    sink.src = assetPath(asset);
    await new Promise<void>((resolve) => {
      sink.addEventListener("ended", () => resolve());
      sink.addEventListener("error", () => resolve());
      sink.play().catch(() => resolve());
    });
    return "played";
  };
  const mine = queue.then(play, play);
  queue = mine.then(
    () => undefined,
    () => undefined,
  );
  return mine;
}
let queue: Promise<void> = Promise.resolve();

/** Plays each warning's voice the Core sends to this window, once, while it is fresh. */
export function useWarningVoice(window: "dashboard" | "studio"): void {
  const bridge = useBridge();
  const played = useRef(new Set<string>());
  useEffect(
    () =>
      bridge.subscribe("warnings.voice", ({ voice }) => {
        const play = voiceToPlay(voice, window, played.current, Date.now());
        if (!play) {
          // The last one said, sent again when this window started following: never played late.
          if (voice) played.current.add(voice.id);
          return;
        }
        played.current.add(play.id);
        void playOnDevice(play.asset, play.device).then((result) => {
          if (result === "missing") console.warn(`A warning wasn't said aloud: the Listen sound device "${play.device}" isn't plugged in, or can't be chosen.`);
        });
      }),
    [bridge, window],
  );
}
