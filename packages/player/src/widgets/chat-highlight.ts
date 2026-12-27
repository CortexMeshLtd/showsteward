/**
 * The chat highlight (O-11): one chat message on a card in its own spot, picked in the dashboard
 * with "Show on stream" (D-30). Name, badges and the message, drawn in the theme's look.
 *
 * - The Core puts the message to show into the props as `message` (core chat-highlight module),
 *   as it does for counters' numbers, so a page that loads or reconnects shows it at once. No
 *   `message`: nothing shows.
 * - A new message replaces the one showing: the old card drops and fades (0.4 s) as the new one
 *   slides in from the nearest side (0.4 s). CSS only, no animation frames.
 * - A long message gets smaller text and wraps. One there still isn't room for in the box is drawn smaller again until it
 *   fits, and ends in "…" if it can't (chat-highlight-fit.ts).
 * - Every string from the feed is set as text, never as HTML. Emotes are Twitch's images by id,
 *   replaced by their text if an image fails (as the chat widget). Badges and cheers are Twitch's
 *   pictures from the Core's own server, with their words until one is in (chat-pictures.ts).
 * - Never makes a sound and never queues.
 *
 * Props (S-O13; all optional):
 *   message       the chat line to show (from the Core), with `test` for a rule's test run
 *   showBadges    moderator, VIP and subscriber badges, default true
 *   showEmotes    emotes as pictures; off shows their names; default true
 *   nameColours   "theme" (default) or "viewer": the viewer's own Twitch colour, kept readable
 *   fontSize      the message's size in canvas pixels, 20 to 80, default 44
 *   autoHide, autoHideSeconds   used by the Core, which hides the card; checked here too
 *   look          "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  CHAT_HIGHLIGHT_DEFAULTS,
  chatHighlightMessageSchema,
  parseChatHighlightSettings,
  type ChatHighlightMessage,
  type ChatHighlightSettings,
  type Result,
} from "@showsteward/protocol";
import { emoteUrl } from "./chat.js";
import { chatItem } from "./chat-items.js";
import { readableNameColour } from "./chat-colour.js";
import { fitHighlightCard, type HighlightFit } from "./chat-highlight-fit.js";
import { buildBadges, buildCheer } from "./chat-pictures.js";
import { parseLook, type OverlayLook } from "./look.js";
import { classesOf, onShow, type CardNow } from "./on-show.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ChatHighlightProps extends ChatHighlightSettings {
  readonly look: OverlayLook;
  readonly message: ChatHighlightMessage | null;
}

/** How long the card takes to come in and to go (O-11: 0.4 s each). */
export const CHAT_HIGHLIGHT_MOVE_MS = 400;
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

const textOf = (message: ChatHighlightMessage): string => message.fragments.map((f) => f.text).join("");

/** The card's markup. Every string from the feed goes in as text. */
export function buildHighlightCard(doc: Document, message: ChatHighlightMessage, props: ChatHighlightProps): HTMLElement {
  const card = doc.createElement("div");
  card.className = "ss-hl__card";
  if (message.action) card.classList.add("is-action");
  if (textOf(message).length > LONG_MESSAGE_CHARACTERS) card.dataset.long = "";

  const who = doc.createElement("div");
  who.className = "ss-hl__who";
  const mark = doc.createElement("span");
  mark.className = "ss-hl__mark";
  mark.setAttribute("aria-hidden", "true");
  who.append(mark);
  // Badges show as they do in the chat box on stream (O-11): Twitch's pictures, with the role's word until one is in.
  if (props.showBadges) who.append(...buildBadges(doc, message));
  const name = doc.createElement("span");
  name.className = "ss-hl__name";
  name.textContent = message.name;
  if (props.nameColours === "viewer")
    name.style.setProperty("color", readableNameColour(message.color, message.userId, props.look === "cosy" ? "light" : "dark"));
  who.append(name);
  if (message.test) {
    const tag = doc.createElement("span");
    tag.className = "ss-hl__test";
    tag.textContent = "Test";
    who.append(tag);
  }

  const body = doc.createElement("div");
  body.className = "ss-hl__msg";
  for (const part of message.fragments) {
    if ("emote" in part && props.showEmotes) {
      const img = doc.createElement("img");
      img.className = "ss-chat__emote";
      img.alt = part.text;
      img.decoding = "async";
      img.draggable = false;
      img.src = emoteUrl(part.emote);
      img.addEventListener("error", () => img.replaceWith(doc.createTextNode(part.text)), { once: true });
      body.append(img);
    } else if ("cheer" in part && props.showEmotes) {
      body.append(buildCheer(doc, part.text, part.cheer, props.look === "cosy" ? "light" : "dark", message.pictureChannel));
    } else if (part.text !== "") {
      body.append(doc.createTextNode(part.text));
    }
  }
  card.append(who, body);
  return card;
}

/**
 * What a look of the streamer's own is told of it: the message as the chat box tells one, and the card's own classes.
 * `fit`: the sizes to draw it at when the box has no room for it as it is.
 */
export function highlightNow(message: ChatHighlightMessage, props: ChatHighlightProps, align: string, fit: HighlightFit | null = null): CardNow {
  const { texts, classes, pieces, colours } = chatItem(message, { ...props, surface: props.look === "cosy" ? "light" : "dark" });
  return {
    texts: { ...texts, test: message.test ? "Test" : "" },
    vars: fit ? { "--message-px": fit.message, "--name-px": fit.name, "--message-lines": fit.lines } : {},
    classes: [...classes, ...classesOf({ action: message.action, long: textOf(message).length > LONG_MESSAGE_CHARACTERS, tight: fit !== null })],
    ...(pieces ? { pieces } : {}),
    ...(colours ? { colours } : {}),
    newness: null,
    size: props.fontSize === CHAT_HIGHLIGHT_DEFAULTS.fontSize ? null : props.fontSize / CHAT_HIGHLIGHT_DEFAULTS.fontSize,
    align,
  };
}

const keyOf = (message: ChatHighlightMessage | null): string | null => (message ? `${message.id}\n${message.test ? "t" : ""}` : null);

function mountChatHighlight(ctx: WidgetContext, initial: ChatHighlightProps) {
  const doc = ctx.element.ownerDocument;
  ctx.element.classList.add("ss-hl");
  let props = initial;
  let card: HTMLElement | null = null;
  let shown: string | null = null;
  const leaving = new Set<() => void>();
  const told = onShow<ChatHighlightProps & { readonly message: ChatHighlightMessage; readonly fit: HighlightFit | null }>(
    () => ctx.listsChanged(),
    (p) => highlightNow(p.message, p, ctx.element.dataset.side ?? "left", p.fit),
  );
  let fit: HighlightFit | null = null;
  /** The card is on the page: fitted to its box, then told to a look. */
  const drew = (message: ChatHighlightMessage): void => {
    if (!card) return;
    fit = fitHighlightCard(ctx.element, card, props.fontSize).look;
    told.drew({ ...props, message, fit }, ctx.now(), keyOf(message) ?? "");
  };
  /** Its box, a picture in it or its font has changed. A look hears of it only when the fit has. */
  const fitAgain = (): void => {
    const { message } = props;
    if (!card || !message) return;
    const { look } = fitHighlightCard(ctx.element, card, props.fontSize);
    if (look?.message === fit?.message && look?.name === fit?.name && look?.lines === fit?.lines) return;
    fit = look;
    told.drew({ ...props, message, fit }, ctx.now(), keyOf(message) ?? "");
  };
  const win = doc.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null;
  // Also when a hidden widget is shown, which gives its box a size.
  const box = win?.ResizeObserver ? new win.ResizeObserver(fitAgain) : null;
  box?.observe(ctx.element);
  const fonts = (doc as { fonts?: FontFaceSet }).fonts;
  fonts?.addEventListener("loadingdone", fitAgain);
  // Neither bubbles. An emote takes its room once it is in, and its words' if it never comes.
  for (const event of ["load", "error"]) ctx.element.addEventListener(event, fitAgain, true);

  /** The side the spot is nearer: the card comes in from there and hugs that side. */
  const side = (): "left" | "right" => {
    const parent = ctx.element.parentElement;
    const width = parent?.clientWidth ?? 0;
    if (width <= 0) return "left";
    return ctx.element.offsetLeft + ctx.element.offsetWidth / 2 > width / 2 ? "right" : "left";
  };

  const style = (): void => {
    ctx.element.dataset.look = props.look;
    ctx.element.dataset.side = side();
    ctx.element.style.setProperty("--ss-hl-font-size", `${props.fontSize}px`);
  };

  const goAway = (old: HTMLElement, gone: () => void): void => {
    old.classList.add("is-going");
    const cancel = ctx.later(() => {
      leaving.delete(cancel);
      old.remove();
      gone();
    }, CHAT_HIGHLIGHT_MOVE_MS);
    leaving.add(cancel);
  };

  const show = (animate: boolean): void => {
    const { message } = props;
    const key = keyOf(message);
    if (key !== null && key === shown && card && message) {
      // The same message with new settings: drawn again where it is, without moving.
      const next = buildHighlightCard(doc, message, props);
      card.replaceWith(next);
      card = next;
      drew(message);
      return;
    }
    const old = card;
    card = null;
    shown = key;
    if (key === null || !message) {
      if (old) goAway(old, told.left());
      return;
    }
    if (old) goAway(old, () => undefined);
    card = buildHighlightCard(doc, message, props);
    if (animate) card.classList.add("is-coming");
    ctx.element.append(card);
    drew(message);
  };

  style();
  show(false);

  return {
    update(next: ChatHighlightProps) {
      props = next;
      style();
      show(true);
    },
    unmount() {
      for (const cancel of [...leaving]) cancel();
      leaving.clear();
      box?.disconnect();
      fonts?.removeEventListener("loadingdone", fitAgain);
      for (const event of ["load", "error"]) ctx.element.removeEventListener(event, fitAgain, true);
      ctx.element.replaceChildren();
    },
    shows: told.shows,
  };
}

export const chatHighlight: WidgetDefinition<ChatHighlightProps> = {
  type: "chat-highlight",
  props: parseChatHighlightProps,
  mount: mountChatHighlight,
};
