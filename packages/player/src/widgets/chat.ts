/**
 * The chat widget (roadmap 4.3): recent chat lines, newest at the bottom, as V1's chat overlay.
 *
 * - Lines come from "overlay.chat.message"; "overlay.chat.delete" (one message),
 *   "overlay.chat.clear_user" (a viewer's messages) and "overlay.chat.clear" (everything) take
 *   them off again, so a message a moderator removes disappears from the stream too.
 *   "overlay.chat.change" draws a line on show anew where it stands ("Cover swear words", O-23).
 * - Looks (O-03): Marquee, Clean, Neon or Cosy (look.ts), drawn by player.css from `data-look`.
 * - Names are drawn in the look's name colour, or (nameColours "viewer") in the viewer's own
 *   Twitch colour, adjusted for contrast (chat-colour.ts). Badges for broadcaster, moderator, VIP
 *   and subscriber are Twitch's own badge pictures when Twitch sent them (Stage 2), from the Core's
 *   own server, with the approved design's small word marks until a picture is in, or when there
 *   is none (chat-pictures.ts). Badges for no role (bits, sub gifter) are not drawn.
 * - Emotes are Twitch's images by id from static-cdn.jtvnw.net (as V1); an image that fails to
 *   load is replaced by the emote's text. With showEmotes off, every emote is its text.
 * - A cheer ("Cheer100") is Twitch's cheermote picture and the amount, from the Core's own server,
 *   for the surface the lines are on; the words until it is in. With showEmotes off it is its words.
 * - Every string from the feed is set as text (textContent or text nodes), never as HTML.
 * - A look of the streamer's own (decision 72) is given these very lines (`lists`, chat-items.ts), and this box goes on
 *   keeping them underneath it: so every rule here holds for a look too, and either can take over from the other at any time.
 * - A chat box that arrives with a change of layout starts with the lines still on show (chat-history.ts).
 * - No animation frames: lines slide in and fade out with CSS (transform and opacity).
 *
 * Props (all optional):
 *   maxLines           1 to 50, default 16 (V1)
 *   fadeAfterSeconds   0 (never) or 3 to 3600, default 30 (the approved design)
 *   fontSize           pixels on the canvas, 12 to 96, default 32
 *   align              "left", "center" or "right", default "left"
 *   surface            "dark" or "light": what the lines are drawn on, for name contrast; default
 *                      "light" for the Cosy look (paper cards), "dark" for the others
 *   hideCommands       leave out messages that start with "!", default true
 *   hiddenNames        names to leave out (bots), case ignored, up to 50, default none
 *   look               "marquee" (default), "clean", "neon" or "cosy"
 *   showBadges         moderator, VIP and subscriber badges, default true (S-O03)
 *   showEmotes         Twitch emotes and cheermotes as pictures; off shows their names as text; default true (S-O03)
 *   newest             where new messages appear: "bottom" (default) or "top" (S-O03 "Direction")
 *   nameColours        "theme" (default, S-O03) or "viewer": each viewer's own Twitch colour
 *
 * D-35: a line from another channel in Twitch's shared chat starts with a small tag: that
 * channel's picture (Twitch's picture server, as emotes are) and name. The Core sends such lines
 * only while "Show other channels" is on, and takes them off again when it is turned off.
 */
import { fail, LOOK_LEAVING_MS, ok, type LookItem, type Result } from "@showsteward/protocol";
import { readableNameColour, type ChatSurface } from "./chat-colour.js";
import { chatItem } from "./chat-items.js";
import { BADGE_LABELS, buildBadges, buildCheer } from "./chat-pictures.js";
import { parseChatClearUser, parseChatDelete, parseChatLine, WIDGET_EVENTS, type ChatLine } from "./feed-events.js";
import { applyLook, ownSize, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ChatProps {
  readonly maxLines: number;
  readonly fadeAfterSeconds: number;
  readonly fontSize: number;
  readonly align: "left" | "center" | "right";
  readonly surface: ChatSurface;
  readonly hideCommands: boolean;
  readonly hiddenNames: readonly string[];
  readonly look: OverlayLook;
  readonly showBadges: boolean;
  readonly showEmotes: boolean;
  readonly newest: "bottom" | "top";
  readonly nameColours: "theme" | "viewer";
}

export const CHAT_DEFAULTS: ChatProps = {
  maxLines: 16,
  fadeAfterSeconds: 30,
  fontSize: 32,
  align: "left",
  surface: "dark",
  hideCommands: true,
  hiddenNames: [],
  look: "marquee",
  showBadges: true,
  showEmotes: true,
  newest: "bottom",
  nameColours: "theme",
};

/**
 * Decision 37: a text size the streamer set (S-O03) is their own and wins over an own theme's size
 * percentage; on the default size the theme scales it. One rule for the page and S-O03's preview.
 */
export const chatSizeIsOwn = (fontSize: number): boolean => fontSize !== CHAT_DEFAULTS.fontSize;

/** How one line is drawn. */
export type ChatLineOptions = Pick<ChatProps, "surface" | "showBadges" | "showEmotes" | "nameColours">;

/** How long a fading line takes to go (the CSS transition is a little shorter). */
export const CHAT_FADE_OUT_MS = LOOK_LEAVING_MS;

export { BADGE_LABELS };

/** Twitch's emote image, dark theme, 2x (as V1). */
export function emoteUrl(id: string): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/2.0`;
}

const ALIGNS = ["left", "center", "right"] as const;
const SURFACES = ["dark", "light"] as const;
const NEWEST = ["bottom", "top"] as const;
const NAME_COLOURS = ["theme", "viewer"] as const;

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parseChatProps(raw: RawProps): Result<ChatProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  // The Cosy look draws on paper cards: names need the light surface's contrast.
  const surface = raw.surface ?? (look.value === "cosy" ? "light" : "dark");
  const p = { ...CHAT_DEFAULTS, ...raw, surface } as Record<keyof ChatProps, unknown>;
  if (!wholeIn(p.maxLines, 1, 50)) return fail("maxLines must be a whole number from 1 to 50");
  if (!(p.fadeAfterSeconds === 0 || wholeIn(p.fadeAfterSeconds, 3, 3600))) return fail("fadeAfterSeconds must be 0 (never) or from 3 to 3600");
  if (!wholeIn(p.fontSize, 12, 96)) return fail("fontSize must be a whole number from 12 to 96");
  if (!ALIGNS.includes(p.align as ChatProps["align"])) return fail('align must be "left", "center" or "right"');
  if (!SURFACES.includes(p.surface as ChatSurface)) return fail('surface must be "dark" or "light"');
  if (typeof p.hideCommands !== "boolean") return fail("hideCommands must be true or false");
  const names = p.hiddenNames;
  if (!Array.isArray(names) || names.length > 50 || !names.every((n) => typeof n === "string" && n.length <= 64)) {
    return fail("hiddenNames must be a list of up to 50 names");
  }
  if (typeof p.showBadges !== "boolean") return fail("showBadges must be true or false");
  if (typeof p.showEmotes !== "boolean") return fail("showEmotes must be true or false");
  if (!NEWEST.includes(p.newest as ChatProps["newest"])) return fail('newest must be "bottom" or "top"');
  if (!NAME_COLOURS.includes(p.nameColours as ChatProps["nameColours"])) return fail('nameColours must be "theme" or "viewer"');
  return ok({
    maxLines: p.maxLines,
    fadeAfterSeconds: p.fadeAfterSeconds,
    fontSize: p.fontSize,
    align: p.align as ChatProps["align"],
    surface: p.surface as ChatSurface,
    hideCommands: p.hideCommands,
    hiddenNames: (names as string[]).map((n) => n.trim().toLowerCase()).filter((n) => n !== ""),
    look: look.value,
    showBadges: p.showBadges,
    showEmotes: p.showEmotes,
    newest: p.newest as ChatProps["newest"],
    nameColours: p.nameColours as ChatProps["nameColours"],
  });
}

/** The line's markup. Every string from the feed goes in as text. */
export function buildChatLine(doc: Document, line: ChatLine, options: ChatLineOptions): HTMLElement {
  const root = doc.createElement("div");
  root.className = line.action ? "ss-chat__line is-action" : "ss-chat__line";
  if (line.source) {
    root.classList.add("is-other");
    const tag = doc.createElement("span");
    tag.className = "ss-chat__source";
    if (line.source.picture) {
      const pic = doc.createElement("img");
      pic.className = "ss-chat__source-pic";
      pic.alt = "";
      pic.decoding = "async";
      pic.draggable = false;
      pic.src = line.source.picture;
      pic.addEventListener("error", () => pic.remove(), { once: true });
      tag.append(pic);
    }
    tag.append(doc.createTextNode(line.source.name));
    root.append(tag);
  }
  // O-03: Twitch's badge picture for each role, with the role's word until it is in (chat-pictures.ts).
  if (options.showBadges) root.append(...buildBadges(doc, line));
  const name = doc.createElement("span");
  name.className = "ss-chat__name";
  name.textContent = line.name;
  // "theme": the look's name colour (player.css); "viewer": their own, readable on this surface.
  if (options.nameColours === "viewer") name.style.setProperty("color", readableNameColour(line.color, line.userId, options.surface));
  root.append(name);
  if (!line.action) {
    const sep = doc.createElement("span");
    sep.className = "ss-chat__sep";
    sep.textContent = ":";
    root.append(sep);
  }
  root.append(doc.createTextNode(" "));

  const body = doc.createElement("span");
  body.className = "ss-chat__text";
  for (const part of line.fragments) {
    if ("emote" in part && options.showEmotes) {
      const img = doc.createElement("img");
      img.className = "ss-chat__emote";
      img.alt = part.text;
      img.title = part.text;
      img.decoding = "async";
      img.draggable = false;
      img.src = emoteUrl(part.emote);
      img.addEventListener("error", () => img.replaceWith(doc.createTextNode(part.text)), { once: true });
      body.append(img);
    } else if ("cheer" in part && options.showEmotes) {
      // Twitch's cheermote for the surface the line is drawn on, then the amount; the words until it is in.
      body.append(buildCheer(doc, part.text, part.cheer, options.surface, line.pictureChannel));
    } else if (part.text !== "") {
      body.append(doc.createTextNode(part.text));
    }
  }
  root.append(body);
  return root;
}

const plainText = (line: ChatLine) => line.fragments.map((f) => f.text).join("");

interface Live {
  element: HTMLElement;
  readonly userId: string;
  readonly cancels: (() => void)[];
  /** For a look: a number of its own, not Twitch's id, and what it says, made when it is first asked for. */
  readonly key: string;
  item: () => LookItem;
}

function mountChat(ctx: WidgetContext, initial: ChatProps) {
  const doc = ctx.element.ownerDocument;
  let props = initial;
  ctx.element.classList.add("ss-chat");
  const list = doc.createElement("div");
  list.className = "ss-chat__lines";
  ctx.element.append(list);
  /** In arrival order (a Map keeps insertion order), oldest first. */
  const lines = new Map<string, Live>();

  const style = () => {
    applyLook(ctx.element, props.look);
    ctx.element.dataset.align = props.align;
    ctx.element.dataset.surface = props.surface;
    ctx.element.dataset.newest = props.newest;
    ctx.element.style.setProperty("--ss-chat-font-size", `${props.fontSize}px`);
    // Decision 37: a text size of its own (S-O03) wins over an own theme's size percentage (player.css).
    ownSize(ctx.element, chatSizeIsOwn(props.fontSize));
  };

  let made = 0;
  /** Drawn with the settings of now, as the line itself is. */
  const itemOf = (line: ChatLine, key: string): Live["item"] => {
    const options = props;
    const turn = ++made;
    let item: LookItem | null = null;
    return () => (item ??= { ...chatItem(line, options), key, turn });
  };

  const remove = (id: string) => {
    const live = lines.get(id);
    if (!live) return;
    lines.delete(id);
    for (const cancel of live.cancels.splice(0)) cancel();
    live.element.remove();
  };

  const trim = () => {
    while (lines.size > props.maxLines) {
      const oldest = lines.keys().next();
      if (oldest.done) return;
      remove(oldest.value);
    }
  };

  const hidden = (line: ChatLine) =>
    (props.hideCommands && plainText(line).trimStart().startsWith("!")) || props.hiddenNames.includes(line.name.trim().toLowerCase());

  /** `age`: how long ago it came, for one that was on show before this box was. It does not slide in again. */
  const add = (line: ChatLine, age = 0) => {
    const left = props.fadeAfterSeconds * 1000 - age;
    if (lines.has(line.id) || hidden(line) || (props.fadeAfterSeconds > 0 && left <= 0)) return;
    const element = buildChatLine(doc, line, props);
    if (age > 0) element.classList.add("is-still");
    // Newest at the top: in at the top, and the oldest leave from the bottom (player.css lines them up from the top).
    if (props.newest === "top") list.prepend(element);
    else list.append(element);
    const key = String(++made);
    const live: Live = { element, userId: line.userId, cancels: [], key, item: itemOf(line, key) };
    lines.set(line.id, live);
    if (props.fadeAfterSeconds > 0) {
      live.cancels.push(
        ctx.later(() => {
          live.element.classList.add("is-fading");
          live.cancels.push(
            ctx.later(() => {
              remove(line.id);
              ctx.listsChanged();
            }, CHAT_FADE_OUT_MS),
          );
          ctx.listsChanged();
        }, left),
      );
    }
    trim();
  };

  style();
  for (const { line, at } of ctx.recentChat()) add(line, Math.max(1, ctx.now() - at));

  ctx.on(WIDGET_EVENTS.chatMessage, (event) => {
    const line = parseChatLine(event.payload);
    if (!line.ok) return;
    add(line.value);
    ctx.listsChanged();
  });
  ctx.on(WIDGET_EVENTS.chatChange, (event) => {
    const line = parseChatLine(event.payload);
    const live = line.ok ? lines.get(line.value.id) : undefined;
    if (!line.ok || !live) return;
    if (hidden(line.value)) {
      remove(line.value.id);
      return ctx.listsChanged();
    }
    const element = buildChatLine(doc, line.value, props);
    // It has been here a while: it does not slide in again, and goes on fading if it was.
    element.classList.add("is-still");
    if (live.element.classList.contains("is-fading")) element.classList.add("is-fading");
    live.element.replaceWith(element);
    live.element = element;
    live.item = itemOf(line.value, live.key);
    ctx.listsChanged();
  });
  ctx.on(WIDGET_EVENTS.chatDelete, (event) => {
    const id = parseChatDelete(event.payload);
    if (!id.ok) return;
    remove(id.value);
    ctx.listsChanged();
  });
  ctx.on(WIDGET_EVENTS.chatClearUser, (event) => {
    const userId = parseChatClearUser(event.payload);
    if (!userId.ok) return;
    for (const [id, live] of [...lines]) if (live.userId === userId.value) remove(id);
    ctx.listsChanged();
  });
  ctx.on(WIDGET_EVENTS.chatClear, () => {
    for (const id of [...lines.keys()]) remove(id);
    ctx.listsChanged();
  });

  return {
    lists() {
      const message = [...lines.values()].map((live) => (live.element.classList.contains("is-fading") ? { ...live.item(), leaving: true } : live.item()));
      return { message: props.newest === "top" ? message.reverse() : message };
    },
    /** New settings apply to the lines that follow; the line limit applies at once. */
    update(next: ChatProps) {
      const turned = next.newest !== props.newest;
      props = next;
      style();
      // A new direction puts the lines on show in the new order at once.
      if (turned) {
        for (const live of lines.values()) {
          if (props.newest === "top") list.prepend(live.element);
          else list.append(live.element);
        }
      }
      trim();
    },
    unmount() {
      for (const id of [...lines.keys()]) remove(id);
    },
  };
}

export const chat: WidgetDefinition<ChatProps> = {
  type: "chat",
  props: parseChatProps,
  mount: mountChat,
};
