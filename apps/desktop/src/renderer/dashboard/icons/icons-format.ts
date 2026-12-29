/** What the main window's icons say (D-62 to D-70): their names with what is going on in them. Pure, so they are tested alone. */
import type { MainIconId, MusicRouting, MusicStateView } from "@showsteward/protocol";
import { musicWarnings, onlyYou, positionNow } from "../music-format.js";
import { titleShown } from "../stream-panels-format.js";

/** An icon that does nothing yet: "Running order. Wakes up when you go live". */
export const asleepLabel = (title: string): string => `${title}. Wakes up when you go live`;

export const rewardsLabel = (waiting: number): string => (waiting > 0 ? `Reward requests, ${waiting} waiting` : "Reward requests");

/** The stream's title, once Twitch has said it. */
export function infoLabel(title: string | null): string {
  const shown = title === null ? null : titleShown(title);
  return shown ? `Stream info: ${shown}` : "Stream info";
}

// ---------- the music icon (D-63) ----------

export interface MusicLook {
  /** The bars move while it plays, a pause sign stands for them while it doesn't, and nothing playing is the plain icon. */
  mark: "none" | "playing" | "paused";
  /** "me": only the streamer hears it. "bad": it should reach the stream and doesn't. */
  badge: "me" | "bad" | null;
  label: string;
}

/** Why viewers don't hear what should reach them; null when they do, or when that is the streamer's own doing. */
export function notReaching(state: MusicStateView | null, routing: MusicRouting | null): string | null {
  if (!state?.track || !state.sendToStream || (state.status !== "playing" && state.status !== "loading") || onlyYou(state)) return null;
  const missing = musicWarnings(routing, state).find((w) => w.code === "music-missing");
  return missing ? missing.title : state.onStream ? null : (routing?.problem ?? null);
}

export function musicLook(state: MusicStateView | null, routing: MusicRouting | null, connected: boolean): MusicLook {
  if (!connected || !state?.track || state.status === "idle" || state.status === "stopped") return { mark: "none", badge: null, label: "Music" };
  const song = [state.track.title, state.track.artist].filter(Boolean).join(", ");
  if (state.status === "paused") return { mark: "paused", badge: null, label: `Music. Paused: ${song}` };
  const playing = `Music. Playing: ${song}`;
  if (notReaching(state, routing) !== null) return { mark: "playing", badge: "bad", label: `${playing}. It isn't reaching your stream` };
  if (onlyYou(state) !== null) return { mark: "playing", badge: "me", label: `${playing}. Only you hear it` };
  return { mark: "playing", badge: null, label: playing };
}

/** How much of the song has gone, 0 to 100; 0 for one with no length (a site, a radio stream). */
export const songPercent = (state: MusicStateView, now: number): number =>
  state.durationSec > 0 ? Math.min(100, Math.round((positionNow(state, now) / state.durationSec) * 1000) / 10) : 0;

// ---------- the menu that chooses them (D-62) ----------

export const CHOOSE_LABEL = "Choose the icons";
export const CHOOSE_HEADING = "Icons in this bar";

/** Beside an icon in the menu: when it wakes up. */
export const choiceHint = (id: MainIconId, whileLive: readonly MainIconId[]): string | undefined => (whileLive.includes(id) ? "When live" : undefined);
