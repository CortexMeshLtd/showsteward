/** The words and figures on the Music panel (D-15, D-16), compact mode's line (D-03) and the missing-source warning (D-18). Pure, so they are tested alone. */
import { spell } from "@showsteward/ui";
import type { MusicRouting, MusicStateView, MusicTrack } from "@showsteward/protocol";
import type { WarningLook } from "../status/stream-warnings.js";

/** Where the track is now: it was at `positionSec` at `at`, and goes on by itself while it plays. */
export function positionNow(state: MusicStateView, now: number): number {
  const since = state.status === "playing" ? Math.max(0, now - state.at) / 1000 : 0;
  const at = state.positionSec + since;
  return state.durationSec > 0 ? Math.min(at, state.durationSec) : at;
}

/** "Hold Music Heroes · Evening Light", and who asked for it. */
export function underTitle(track: MusicTrack, requestedBy: string | null): string {
  return [track.artist, track.album, requestedBy && `requested by ${requestedBy}`].filter(Boolean).join(" · ");
}

/** Why viewers don't hear what is playing, when that is the streamer's own doing; null otherwise. */
export function onlyYou(state: MusicStateView): string | null {
  if (!state.track || state.onStream || (state.status !== "playing" && state.status !== "loading")) return null;
  if (state.track.label === "listen-only") return spell('Only you hear this: it\'s labelled "Do not stream"');
  return state.sendToStream ? null : 'Only you hear this: "Send music to stream" is off';
}

/** The Repeat button: what it is set to, and what a press sets. */
export const REPEAT: Readonly<Record<MusicStateView["repeat"], { title: string; next: MusicStateView["repeat"] }>> = {
  off: { title: "Repeat", next: "all" },
  all: { title: "Repeat all", next: "one" },
  one: { title: "Repeat this track", next: "off" },
};

const quoted = (names: readonly string[]): string => {
  const q = names.map((n) => `"${n}"`);
  return q.length <= 1 ? (q[0] ?? "") : `${q.slice(0, -1).join(", ")} and ${q[q.length - 1]}`;
};

/**
 * D-18's lines about "ShowSteward Music", only for a streamer with music that goes to the stream (without any,
 * the source is not missed):
 *
 * - `"ShowSteward Music" is missing from OBS`: gone from OBS, unless the streamer removed it on S-05;
 * - X-05's `"ShowSteward Music" is missing from the scene "Gameplay"`: gone from scenes it was heard in;
 * - decision record 3's question for a scene made since: Add, or Not in this scene. One scene at a time.
 *
 * "Put it back" opens X-05's dialog (music-put-back.tsx).
 */
export function musicWarnings(routing: MusicRouting | null, state: MusicStateView | null): WarningLook[] {
  if (!routing || !state?.hasMusic || !state.sendToStream) return [];
  if (routing.source === "missing") {
    if (routing.removed) return [];
    return [
      {
        code: "music-missing",
        tone: "warn",
        icon: "layers",
        title: '"ShowSteward Music" is missing from OBS',
        text: "Music can't reach your stream until it's back.",
        action: "put-back",
        mics: [],
      },
    ];
  }
  if (routing.source === "unknown") return [];
  const looks: WarningLook[] = [];
  const takenOut = routing.takenOut ?? [];
  if (takenOut.length > 0)
    looks.push({
      code: "music-taken-out",
      tone: "warn",
      icon: "layers",
      title:
        takenOut.length === 1
          ? `"ShowSteward Music" is missing from the scene "${takenOut[0]}"`
          : `"ShowSteward Music" is missing from ${takenOut.length} scenes`,
      text: `Viewers don't hear your music in ${quoted(takenOut)}.`,
      action: "put-back",
      mics: [],
      scenes: takenOut,
    });
  const fresh = routing.newScenes?.[0];
  if (fresh !== undefined)
    looks.push({
      code: "music-new-scene",
      tone: "warn",
      icon: "music",
      title: `New scene "${fresh}": add your music to it?`,
      text: "Music is only heard in scenes that have ShowSteward Music.",
      action: "music-new-scene",
      mics: [],
      scenes: [fresh],
    });
  return looks;
}
