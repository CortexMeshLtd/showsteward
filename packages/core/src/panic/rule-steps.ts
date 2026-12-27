/**
 * What the panic button keeps the streamer's rules from doing while it is on (decision record 69, lesson 142): the
 * steps that would undo it. A raid, a follow or a timer sets a rule off as ever, but it can't switch away from the
 * panic scene, show a hidden source, take a filter off, unmute, start the music or turn Shield Mode off. The step says so.
 * A press of the streamer's own (the dashboard, a deck, a hotkey) always does what it says.
 */
import { SHIELD_MODE_ACTION, type StreamEvent } from "@showsteward/protocol";
import { ENGINE_EVENTS } from "../engine/index.js";
import { MUSIC_ACTIONS } from "../music-ipc/index.js";

type Params = Readonly<Record<string, unknown>>;

const UNDOES: Readonly<Record<string, (p: Params) => boolean>> = {
  "obs.switch-scene": () => true,
  "obs.set-source-visible": () => true,
  "obs.set-filter": () => true,
  "obs.set-muted": (p) => p.muted === false,
  [MUSIC_ACTIONS.control]: (p) => p.do === "raise" || p.do === "volume" || p.do === "play" || p.do === "toggle",
  [MUSIC_ACTIONS.play]: (p) => p.when === "now",
  [SHIELD_MODE_ACTION]: (p) => p.to !== "on",
};

/** The note for a rule's step that isn't done while panic is on, or null when it may go on. */
export function heldBackByPanic(action: string, params: unknown, event: Pick<StreamEvent, "type">): string | null {
  if (event.type === ENGINE_EVENTS.manualFired) return null;
  const p = typeof params === "object" && params !== null ? (params as Params) : {};
  return Object.hasOwn(UNDOES, action) && UNDOES[action]?.(p) ? "The panic button is on, so this was left as it is." : null;
}
