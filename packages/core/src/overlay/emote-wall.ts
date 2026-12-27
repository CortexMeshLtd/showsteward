/**
 * The emote wall (O-12, S-O14), Core side. Its emotes come from the chat lines the overlay already
 * forwards (overlay.ts sends chat to the page while a chat box or an emote wall is in the layout).
 * "The bots hidden from chat on stream are ignored": just before the overlay state is published,
 * `withEmoteWallValues` copies the names the chat boxes hide, in whichever layout, into each emote
 * wall's `hiddenNames` prop. They are never saved in the layout.
 * "overlay.emote-wall" turns the wall on or off from a deck button, a hotkey or a rule.
 */
import { withLive, type PlayerState, type PlayerWidget } from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import type { OverlaySettings } from "./area.js";
import type { Overlay } from "./overlay.js";

/** The widget type the player registers (packages/player/src/widgets/emote-wall.ts). */
export const EMOTE_WALL_WIDGET_TYPE = "emote-wall";

const MAX_NAMES = 200;

/** The names the chat boxes hide, in small letters: those of every layout, as the one showing may have no chat box. */
export function hiddenChatNames({ layouts, oldViews }: Pick<OverlaySettings, "layouts" | "oldViews">): string[] {
  const names = new Set<string>();
  for (const w of [...layouts, ...(oldViews?.views ?? [])].flatMap((l) => l.widgets)) {
    if (w.type !== "chat" || !Array.isArray(w.props.hiddenNames)) continue;
    for (const n of w.props.hiddenNames) if (typeof n === "string" && n.trim() !== "") names.add(n.trim().toLowerCase().slice(0, 64));
  }
  return [...names].slice(0, MAX_NAMES);
}

/** A copy of the state with each emote wall's hidden names (`hiddenChatNames`) filled in. Other widgets are untouched. */
export function withEmoteWallValues(state: PlayerState, names: () => string[]): PlayerState {
  if (!state.layout.widgets.some((w) => w.type === EMOTE_WALL_WIDGET_TYPE)) return state;
  const hiddenNames = names();
  return withLive(state, EMOTE_WALL_WIDGET_TYPE, () => ({ hiddenNames }));
}

/** "Emote wall on or off" (S-O14): for deck buttons, hotkeys and rules. */
export const EMOTE_WALL_ACTION = "overlay.emote-wall";

const TURN = ["on", "off", "toggle"] as const;
export interface EmoteWallActionParams {
  readonly to: (typeof TURN)[number];
}

/** Turns the emote wall on or off in every layout that has one, or the other way to how it is now. A test run changes nothing. */
export function createEmoteWallAction(overlay: Pick<Overlay, "find" | "updateEvery" | "cannotShow">): ActionDefinition<EmoteWallActionParams> {
  return {
    name: EMOTE_WALL_ACTION,
    label: "Emote wall on or off",
    outsideEffects: false,
    parse(params) {
      const to = params.to === undefined ? "toggle" : params.to;
      if (!TURN.includes(to as EmoteWallActionParams["to"])) throw new Error('to must be "on", "off" or "toggle"');
      return { to: to as EmoteWallActionParams["to"] };
    },
    async run(params, ctx) {
      if (ctx.signal.aborted) return;
      const isWall = (w: PlayerWidget): boolean => w.type === EMOTE_WALL_WIDGET_TYPE;
      const wall = overlay.find(isWall)?.widget;
      if (!wall) throw new Error("There is no emote wall on the overlay. Add one in Overlay layouts.");
      const on = params.to === "toggle" ? wall.props.on === false : params.to === "on";
      if (ctx.test) {
        ctx.note(`Test run: would turn the emote wall ${on ? "on" : "off"}`);
        return;
      }
      await overlay.updateEvery(isWall, (w) => ({ props: { ...w.props, on } }));
      const unseen = on ? overlay.cannotShow("emote-wall") : null;
      if (unseen) ctx.note(`The emote wall is on. ${unseen}.`);
    },
  };
}
