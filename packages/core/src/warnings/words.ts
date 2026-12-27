/**
 * D-45's words for each warning: the strip's title and line, the Windows message, and what the voice says.
 * Short, so they can be taken in at a glance in the middle of a game. Pure.
 */
import type { ObsWarning, WarningCode } from "@showsteward/protocol";

export interface Said {
  /** The strip's title and the Windows message's. */
  title: string;
  /** The Windows message's line. */
  text: string;
  /** What the voice says. */
  voice: string;
}

const minutes = (n: number): string => `${n} ${n === 1 ? "minute" : "minutes"}`;

export function micSilentWords(mic: string, silentMinutes: number): { title: string; text: string; said: Said } {
  const title = "Your microphone has gone silent";
  return {
    title,
    text: `OBS has heard nothing from "${mic}" for ${minutes(silentMinutes)}. Is it switched off, or unplugged?`,
    said: { title, text: `OBS has heard nothing for ${minutes(silentMinutes)}.`, voice: "Your microphone is silent." },
  };
}

export function waitingSceneWords(scene: string, upMinutes: number): { title: string; text: string; said: Said } {
  const title = `"${scene}" has been up for ${minutes(upMinutes)}`;
  const text = "Viewers are still waiting.";
  return { title, text, said: { title, text, voice: `${scene} has been up for ${minutes(upMinutes)}.` } };
}

/** Decision 81: the mixer has stopped, and what viewers hear now. */
export function mixerStoppedWords(): { title: string; text: string; said: Said } {
  const title = "The mixer stopped, so OBS is using your microphone directly";
  return {
    title,
    text: "Viewers can hear you. Game sound and alerts are back on their own sources too.",
    said: {
      title: "The mixer stopped",
      text: "Viewers can hear you: OBS is using your microphone directly.",
      voice: "The mixer stopped. Viewers can still hear you.",
    },
  };
}

/** OBS's own warnings, as the Windows message and the voice say them (the strip words them in the window, D-18). */
export const OBS_SAID: Readonly<Record<ObsWarning["code"], Said>> = {
  "mic-muted": { title: "Your microphone is muted in OBS", text: "Viewers can't hear you.", voice: "Your microphone is muted." },
  "network-drops": { title: "Frames are being dropped", text: "Viewers see the picture stutter.", voice: "Frames are being dropped." },
  reconnecting: { title: "The stream is cutting out", text: "OBS lost Twitch and is trying again.", voice: "The stream is cutting out." },
  "render-lag": { title: "Your PC can't keep up", text: "OBS is skipping frames while drawing your scenes.", voice: "Your PC can't keep up." },
  "encoder-lag": { title: "Your PC can't keep up", text: "OBS can't encode the video fast enough.", voice: "Your PC can't keep up." },
  "cpu-high": { title: "Your PC can't keep up", text: "OBS is using a lot of the processor.", voice: "Your PC can't keep up." },
  "disk-low": { title: "The disk is filling up", text: "The recording stops when it is full.", voice: "The disk is filling up." },
};

/** S-42's "Show me one" and "Hear it": the microphone, as D-45 draws it. */
export const SAMPLE: Said = micSilentWords("Mic/Aux", 2).said;

/** What a warning's Windows message and voice say. */
export function saidFor(code: WarningCode, own: ReadonlyMap<WarningCode, Said>): Said | null {
  if (code === "mic-silent" || code === "waiting-scene" || code === "mixer-stopped") return own.get(code) ?? null;
  return OBS_SAID[code];
}
