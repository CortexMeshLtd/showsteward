/**
 * The chat highlight (O-11): one chat message on a card in its own spot, picked in the dashboard
 * with "Show on stream" (D-30): the name, the badges and the message. How it is drawn is the theme's
 * HTML (../themes/classic/chat-highlight.ts).
 *
 * - The Core puts the message to show into the props as `message` (core chat-highlight module),
 *   as it does for counters' numbers, so a page that loads or reconnects shows it at once. No
 *   `message`: nothing shows.
 * - A new message replaces the one showing: the old card goes (0.4 s) as the new one comes in from
 *   the nearest side (0.4 s).
 * - A long message is drawn smaller. One there still isn't room for in the box is drawn smaller again until it
 *   fits, and ends in "…" if it can't (../look-frame/fit-box.ts).
 * - Badges, emotes and cheers are Twitch's pictures from the Core's own server, with their words until one is
 *   in, as in the chat box (chat-items.ts).
 * - Never makes a sound and never queues.
 *
 * Props (S-O13; all optional):
 *   message       the chat line to show (from the Core), with `test` for a rule's test run
 *   showBadges    moderator, VIP and subscriber badges, default true
 *   showEmotes    emotes as pictures; off shows their names; default true
 *   nameColours   "theme" (default) or "viewer": the viewer's own Twitch colour, kept readable
 *   fontSize      the message's size in canvas pixels, 20 to 80, default 44
 *   autoHide, autoHideSeconds   used by the Core, which hides the card; checked here too
 */
import {
  CHAT_HIGHLIGHT_DEFAULTS,
  chatHighlightMessageSchema,
  parseChatHighlightSettings,
  type ChatHighlightMessage,
  type ChatHighlightSettings,
  type DrawnTheme,
  type Result,
} from "@showsteward/protocol";
import { themeDrawn } from "../looks/drawings.js";
import { messageItem, wordsOf } from "./chat-items.js";
import { LIVE_CARD_MOVE_MS, mountLiveCard } from "./live-card.js";
import { parseLook, plainTheme, surfaceOf, type OverlayLook } from "./look.js";
import { classesOf, type CardNow } from "./on-show.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ChatHighlightProps extends ChatHighlightSettings {
  readonly look: OverlayLook;
  readonly message: ChatHighlightMessage | null;
}

/** How long the card takes to come in and to go (O-11: 0.4 s each). */
export const CHAT_HIGHLIGHT_MOVE_MS = LIVE_CARD_MOVE_MS;
/** A message longer than this gets the smaller text (O-11 "Long message"). */
export const LONG_MESSAGE_CHARACTERS = 120;

export function parseChatHighlightProps(raw: RawProps): Result<ChatHighlightProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const { message: rawMessage, ...rest } = raw;
  const settings = parseChatHighlightSettings(rest);
  if (!settings.ok) return settings;
  let message: ChatHighlightMessage | null = null;
  if (rawMessage !== undefined && rawMessage !== null) {
    const parsed = chatHighlightMessageSchema.safeParse(rawMessage);
    if (!parsed.success) return { ok: false, error: "message must be a chat line" };
    message = parsed.data;
  }
  return { ok: true, value: { ...settings.value, look: look.value, message } };
}

/** No smaller than this, however long the message. */
const LEAST_PX = 16;

/** What the card says. `align`: the side its spot is nearer. `theme`: what it is drawn in, for a viewer's own colour. */
export function highlightNow(
  message: ChatHighlightMessage,
  props: ChatHighlightProps,
  align: string,
  theme: DrawnTheme = themeDrawn(plainTheme(props.look)),
): CardNow {
  const { texts, classes, ...rest } = messageItem(message, { ...props, surface: surfaceOf(theme, "widgets") });
  return {
    ...rest,
    texts: { ...texts, test: message.test ? "Test" : "" },
    vars: {},
    classes: [...classes, ...classesOf({ action: message.action, long: wordsOf(message).length > LONG_MESSAGE_CHARACTERS })],
    newness: null,
    size: props.fontSize === CHAT_HIGHLIGHT_DEFAULTS.fontSize ? null : props.fontSize / CHAT_HIGHLIGHT_DEFAULTS.fontSize,
    align,
    fit: { words: "message", beside: "name", leastPx: LEAST_PX },
  };
}

/** The side of the canvas a spot is nearer: the card comes in from there and hugs that side. */
function sideOf(spot: HTMLElement): "left" | "right" {
  const width = spot.parentElement?.clientWidth ?? 0;
  return width > 0 && spot.offsetLeft + spot.offsetWidth / 2 > width / 2 ? "right" : "left";
}

function mountChatHighlight(ctx: WidgetContext, initial: ChatHighlightProps) {
  const card = mountLiveCard<ChatHighlightProps>(ctx, initial, {
    key: ({ message }) => (message ? `${message.id}\n${message.test ? "t" : ""}` : null),
    nextTick: () => null,
    says: (props, _now, theme) => highlightNow(props.message!, props, sideOf(ctx.element), theme),
  });
  return { ...card, moved: () => ctx.listsChanged() };
}

export const chatHighlight: WidgetDefinition<ChatHighlightProps> = {
  type: "chat-highlight",
  props: parseChatHighlightProps,
  mount: mountChatHighlight,
};
