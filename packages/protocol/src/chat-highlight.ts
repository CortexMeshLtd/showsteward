/**
 * Chat highlight (mock-ups O-11, S-O13 and D-30; decision record 38): "Show on stream" on a chat
 * message in the dashboard puts it on a card in its own spot on the overlay, in the theme's look
 * (name, badges and message). One at a time: a new one replaces the one showing. It stays until it
 * is hidden, or until the spot's auto-hide time runs out (off to start with). If the message is
 * deleted, or its sender is timed out or banned, it leaves the overlay at once.
 *
 * The spot is an overlay widget of type `chat-highlight` (one per overlay). Its settings are its
 * props (S-O13); the Core puts the message being shown into its props as `message` when it
 * publishes the overlay state, so a page that loads or reconnects shows it at once. Only what is
 * shown on stream goes there (decision record 24): the chat widget's line shape.
 */
import { z } from "zod";
import { chatPanelEntrySchema } from "./chat.js";
import { chatMessagePayloadForOverlaySchema } from "./overlay-widgets.js";
import { fail, ok, type Result } from "./validate.js";

/** The overlay widget type of the chat highlight spot. */
export const CHAT_HIGHLIGHT_WIDGET = "chat-highlight";

/** S-O13 "Hide by itself": 5 to 300 seconds. */
export const CHAT_HIGHLIGHT_LIMITS = { minHideSeconds: 5, maxHideSeconds: 300, minFontSize: 20, maxFontSize: 80 } as const;

/** The spot's own settings (S-O13), as saved in the layout. */
export interface ChatHighlightSettings {
  /** "Hide by itself": off at first. */
  readonly autoHide: boolean;
  /** After so many seconds; kept while auto-hide is off. */
  readonly autoHideSeconds: number;
  readonly showBadges: boolean;
  /** Twitch emotes as pictures; off shows their names. */
  readonly showEmotes: boolean;
  /** The theme's accent, or the viewer's own Twitch colour. */
  readonly nameColours: "theme" | "viewer";
  /** The message's size in canvas pixels; long messages get smaller to fit. */
  readonly fontSize: number;
}

export const CHAT_HIGHLIGHT_DEFAULTS: ChatHighlightSettings = {
  autoHide: false,
  autoHideSeconds: 20,
  showBadges: true,
  showEmotes: true,
  nameColours: "theme",
  fontSize: 44,
};

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** The spot's settings from its props, defaults filled in. Never throws. */
export function parseChatHighlightSettings(raw: Readonly<Record<string, unknown>>): Result<ChatHighlightSettings> {
  const p = { ...CHAT_HIGHLIGHT_DEFAULTS, ...raw } as Record<keyof ChatHighlightSettings, unknown>;
  const { minHideSeconds, maxHideSeconds, minFontSize, maxFontSize } = CHAT_HIGHLIGHT_LIMITS;
  if (typeof p.autoHide !== "boolean") return fail("autoHide must be true or false");
  if (!wholeIn(p.autoHideSeconds, minHideSeconds, maxHideSeconds))
    return fail(`autoHideSeconds must be a whole number from ${minHideSeconds} to ${maxHideSeconds}`);
  if (typeof p.showBadges !== "boolean") return fail("showBadges must be true or false");
  if (typeof p.showEmotes !== "boolean") return fail("showEmotes must be true or false");
  if (p.nameColours !== "theme" && p.nameColours !== "viewer") return fail('nameColours must be "theme" or "viewer"');
  if (!wholeIn(p.fontSize, minFontSize, maxFontSize)) return fail(`fontSize must be a whole number from ${minFontSize} to ${maxFontSize}`);
  return ok({
    autoHide: p.autoHide,
    autoHideSeconds: p.autoHideSeconds,
    showBadges: p.showBadges,
    showEmotes: p.showEmotes,
    nameColours: p.nameColours,
    fontSize: p.fontSize,
  });
}

/** What the Core puts in the spot's props while a message shows: the chat line, and whether it is a test. */
export const chatHighlightMessageSchema = chatMessagePayloadForOverlaySchema.extend({
  /** From a rule's test run: shown with a small "Test" tag. */
  test: z.boolean().optional(),
});
export type ChatHighlightMessage = z.output<typeof chatHighlightMessageSchema>;

/** The `chatHighlight.state` topic and `chatHighlight.get`. */
export const chatHighlightStateSchema = z.object({
  /** The message on stream now, or null. */
  current: z
    .object({
      /** The line as the chat panel draws it, for the dashboard's "On stream" bar. */
      entry: chatPanelEntrySchema,
      /** Milliseconds since the Unix epoch. */
      shownAt: z.number().int().nonnegative(),
      /** When it hides by itself; null: it stays until hidden. */
      hideAt: z.number().int().nonnegative().nullable(),
      /** From a rule's test run. */
      test: z.boolean(),
    })
    .nullable(),
  /** Whether the overlay has a chat highlight spot (S-O02 offers "Chat highlight" only while it has none). */
  hasSpot: z.boolean(),
});
export type ChatHighlightState = z.output<typeof chatHighlightStateSchema>;

export const chatHighlightShowParamsSchema = z.object({ messageId: z.string().min(1).max(64) });

/**
 * Never fails as a call. `placed`: the overlay had no spot, so one was added (D-30 "The first time
 * you show a message", O-11): `where` says where, "above your chat" or "bottom left".
 */
export const chatHighlightShowResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300), placed: z.boolean(), where: z.string().max(60).nullable() }),
  z.object({ ok: z.literal(false), reason: z.string().max(500) }),
]);
export type ChatHighlightShowResult = z.output<typeof chatHighlightShowResultSchema>;

/** `chatHighlight.hide`: whether something was showing. */
export const chatHighlightHideResultSchema = z.object({ hidden: z.boolean() });
