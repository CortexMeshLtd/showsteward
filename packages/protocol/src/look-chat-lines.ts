/**
 * The made-up chat the Studio's preview of a chat look shows (S-O34). Everything that asks for the preview names these lines
 * by their ids, so there is no way to put a viewer's own words in it: neither a window's request nor the overlay server's
 * way to the preview's page has a field that could hold any.
 */
import { z } from "zod";
import { OVERLAY_WIDGET_EVENTS, PRETEND_TWITCH_BADGES, type ChatLinePayload } from "./overlay-widgets.js";

interface MadeUpLine {
  readonly name: string;
  readonly text: string;
  /** Their own colour on Twitch, for `--name-colour`. */
  readonly colour: string;
  readonly mod?: true;
}

export const LOOK_CHAT_LINES = {
  welcome: { name: "PixelWarden", text: "welcome in everyone", colour: "#5fd38d", mod: true },
  creeper: { name: "alexplays", text: "that creeper had a plan", colour: "#ffb347" },
  nether: { name: "DeeDeeBricks", text: "are we doing the nether tonight?", colour: "#ff7eb6" },
  cosiest: { name: "mossy_owl", text: "this is the cosiest stream", colour: "#8fd16f" },
  found: { name: "Rookwood", text: "hi, just found the stream", colour: "#6fb7ff" },
  gg: { name: "new_neighbour", text: "GG", colour: "#c9a0ff" },
  seed: { name: "mossy_owl", text: "what's the seed?", colour: "#8fd16f" },
  pinned: { name: "PixelWarden", text: "the plan is in the pinned message", colour: "#5fd38d", mod: true },
  long: {
    name: "Rookwood",
    text: "it's Create with a few extras, and the whole base runs off one very large water wheel that took me three evenings to line up",
    colour: "#6fb7ff",
  },
} as const satisfies Record<string, MadeUpLine>;
export type LookChatLineId = keyof typeof LOOK_CHAT_LINES;

/** As many as the chat box itself shows until "Lines shown" is changed. */
export const LOOK_CHAT_MOST = 16;

/** One line on show: which, and a number of its own, as the same words can be said twice. */
export const lookChatLineSchema = z
  .object({ n: z.number().int().min(1).max(1_000_000), line: z.enum(Object.keys(LOOK_CHAT_LINES) as [LookChatLineId, ...LookChatLineId[]]) })
  .strict();
export type LookChatLine = z.output<typeof lookChatLineSchema>;

/** What is there before anything is tried, oldest first. */
export const LOOK_CHAT_START: readonly LookChatLine[] = [
  { n: 1, line: "welcome" },
  { n: 2, line: "creeper" },
  { n: 3, line: "nether" },
];

const idOf = ({ n, line }: LookChatLine): string => `made-up-${n}-${line}`;
const payloadOf = (at: LookChatLine): ChatLinePayload => {
  const { name, text, colour, mod }: MadeUpLine = LOOK_CHAT_LINES[at.line];
  return {
    id: idOf(at),
    userId: `made-up-${name}`,
    name,
    color: colour,
    badges: mod ? ["moderator"] : [],
    // Twitch's picture for it once signed in, as in the other previews; until then its word.
    ...(mod ? { badgePictures: [{ badge: "moderator", ...PRETEND_TWITCH_BADGES.moderator }] } : {}),
    action: false,
    fragments: [{ text }],
  };
};

export interface LookChatEvent {
  readonly type: (typeof OVERLAY_WIDGET_EVENTS)["chatMessage" | "chatDelete" | "chatClear"];
  readonly payload: object;
}

/** What the preview's chat boxes are told to go from one set of lines to another. All of them again when they can't be got to one by one. */
export function lookChatEvents(before: readonly LookChatLine[], after: readonly LookChatLine[]): LookChatEvent[] {
  const [had, wanted] = [before.map(idOf), after.map(idOf)];
  const kept = had.filter((id) => wanted.includes(id));
  if (had.length === 0 && wanted.length === 0) return [];
  const inOrder = kept.every((id, i) => wanted[i] === id);
  const said = (lines: readonly LookChatLine[]): LookChatEvent[] => lines.map((l) => ({ type: OVERLAY_WIDGET_EVENTS.chatMessage, payload: payloadOf(l) }));
  if (!inOrder || kept.length === 0) return [{ type: OVERLAY_WIDGET_EVENTS.chatClear, payload: {} }, ...said(after)];
  return [
    ...had.filter((id) => !wanted.includes(id)).map((id) => ({ type: OVERLAY_WIDGET_EVENTS.chatDelete, payload: { id } })),
    ...said(after.slice(kept.length)),
  ];
}
