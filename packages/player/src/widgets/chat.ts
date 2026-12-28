/**
 * The chat widget (roadmap 4.3): recent chat lines, newest at the bottom, as V1's chat overlay. How they are
 * drawn is the theme's HTML (../themes/classic/chat.ts).
 *
 * - Lines come from "overlay.chat.message"; "overlay.chat.delete" (one message),
 *   "overlay.chat.clear_user" (a viewer's messages) and "overlay.chat.clear" (everything) take
 *   them off again, so a message a moderator removes disappears from the stream too.
 *   "overlay.chat.change" says a line on show anew where it stands ("Cover swear words", O-23).
 * - Names are in the theme's name colour, or (nameColours "viewer") in the viewer's own Twitch colour,
 *   adjusted for contrast on what the theme draws them on (chat-colour.ts).
 * - Badges for broadcaster, moderator, VIP and subscriber, emotes and cheers are Twitch's own pictures, from the
 *   Core's own server, with their words until one is in or when there is none (chat-items.ts). Badges for no role
 *   (bits, sub gifter) are left out.
 * - Each line is made once and keeps its number, so a busy chat draws the line that came and no other.
 * - A chat box that arrives with a change of layout starts with the lines still on show (chat-history.ts).
 *
 * Props (all optional):
 *   maxLines           1 to 50, default 16 (V1)
 *   fadeAfterSeconds   0 (never) or 3 to 3600, default 30 (the approved design)
 *   fontSize           pixels on the canvas, 12 to 96, default 32
 *   align              "left", "center" or "right", default "left"
 *   surface            "dark" or "light": what the lines are drawn on, for name contrast; default as the theme has it
 *   hideCommands       leave out messages that start with "!", default true
 *   hiddenNames        names to leave out (bots), case ignored, up to 50, default none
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
import type { LookNow } from "../looks/look-now.js";
import type { ChatSurface } from "./chat-colour.js";
import { chatItem, wordsOf } from "./chat-items.js";
import { parseChatClearUser, parseChatDelete, parseChatLine, WIDGET_EVENTS, type ChatLine } from "./feed-events.js";
import { surfaceOf } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface ChatProps {
  readonly maxLines: number;
  readonly fadeAfterSeconds: number;
  readonly fontSize: number;
  readonly align: "left" | "center" | "right";
  /** Null: as the theme has it. */
  readonly surface: ChatSurface | null;
  readonly hideCommands: boolean;
  readonly hiddenNames: readonly string[];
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
  surface: null,
  hideCommands: true,
  hiddenNames: [],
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

/** How long a fading line takes to go. */
export const CHAT_FADE_OUT_MS = LOOK_LEAVING_MS;

/** Twitch's emote image, dark theme, 2x (as V1): for the emote wall (emote-wall.ts). */
export function emoteUrl(id: string): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${encodeURIComponent(id)}/default/dark/2.0`;
}

const ALIGNS = ["left", "center", "right"] as const;
const SURFACES = ["dark", "light"] as const;
const NEWEST = ["bottom", "top"] as const;
const NAME_COLOURS = ["theme", "viewer"] as const;

const wholeIn = (v: unknown, min: number, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

export function parseChatProps(raw: RawProps): Result<ChatProps> {
  const p = { ...CHAT_DEFAULTS, ...raw } as Record<keyof ChatProps, unknown>;
  if (!wholeIn(p.maxLines, 1, 50)) return fail("maxLines must be a whole number from 1 to 50");
  if (!(p.fadeAfterSeconds === 0 || wholeIn(p.fadeAfterSeconds, 3, 3600))) return fail("fadeAfterSeconds must be 0 (never) or from 3 to 3600");
  if (!wholeIn(p.fontSize, 12, 96)) return fail("fontSize must be a whole number from 12 to 96");
  if (!ALIGNS.includes(p.align as ChatProps["align"])) return fail('align must be "left", "center" or "right"');
  if (p.surface !== null && !SURFACES.includes(p.surface as ChatSurface)) return fail('surface must be "dark" or "light"');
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
    surface: p.surface as ChatSurface | null,
    hideCommands: p.hideCommands,
    hiddenNames: (names as string[]).map((n) => n.trim().toLowerCase()).filter((n) => n !== ""),
    showBadges: p.showBadges,
    showEmotes: p.showEmotes,
    newest: p.newest as ChatProps["newest"],
    nameColours: p.nameColours as ChatProps["nameColours"],
  });
}

/** What it says is in its list, which the chat box itself keeps (`lists`). */
export const chatNow = ({ fontSize, align, newest }: ChatProps): LookNow => ({
  texts: {},
  vars: {},
  classes: [],
  newness: null,
  size: chatSizeIsOwn(fontSize) ? fontSize / CHAT_DEFAULTS.fontSize : null,
  align,
  part: "chat",
  newest,
});

interface Live {
  readonly line: ChatLine;
  /** The settings it came with: new ones are for the lines that follow. */
  readonly options: ChatProps;
  readonly cancels: (() => void)[];
  /** A number of its own, not Twitch's id. */
  readonly key: string;
  readonly leaving: boolean;
  /** What it says, made when it is first asked for, and what it was made for. */
  item: { readonly surface: ChatSurface; readonly leaving: boolean; readonly said: LookItem } | null;
}

function mountChat(ctx: WidgetContext, initial: ChatProps) {
  let props = initial;
  let now = chatNow(props);
  /** In arrival order (a Map keeps insertion order), oldest first. */
  const lines = new Map<string, Live>();
  let made = 0;

  const itemOf = (live: Live, theme: ChatSurface): LookItem => {
    const surface = live.options.surface ?? theme;
    if (live.item?.surface === surface && live.item.leaving === live.leaving) return live.item.said;
    const item = chatItem(live.line, { ...live.options, surface });
    const said = { ...item, key: live.key, turn: ++made, ...(live.leaving ? { leaving: true as const, classes: [...item.classes, "leaving"] } : {}) };
    live.item = { surface, leaving: live.leaving, said };
    return said;
  };

  const remove = (id: string) => {
    const live = lines.get(id);
    if (!live) return;
    lines.delete(id);
    for (const cancel of live.cancels.splice(0)) cancel();
  };

  const trim = () => {
    while (lines.size > props.maxLines) {
      const oldest = lines.keys().next();
      if (oldest.done) return;
      remove(oldest.value);
    }
  };

  const hidden = (line: ChatLine) =>
    (props.hideCommands && wordsOf(line).trimStart().startsWith("!")) || props.hiddenNames.includes(line.name.trim().toLowerCase());

  /** `age`: how long ago it came, for one that was on show before this box was. */
  const add = (line: ChatLine, age = 0) => {
    const { id } = line;
    const left = props.fadeAfterSeconds * 1000 - age;
    if (lines.has(id) || hidden(line) || (props.fadeAfterSeconds > 0 && left <= 0)) return;
    const live: Live = { line, options: props, cancels: [], key: String(++made), leaving: false, item: null };
    lines.set(id, live);
    if (props.fadeAfterSeconds > 0) {
      const gone = (): void => {
        remove(id);
        ctx.listsChanged();
      };
      live.cancels.push(
        ctx.later(() => {
          // A changed line is another object with the same timers, in the same place.
          lines.set(id, { ...lines.get(id)!, leaving: true });
          live.cancels.push(ctx.later(gone, CHAT_FADE_OUT_MS));
          ctx.listsChanged();
        }, left),
      );
    }
    trim();
  };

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
    // It has been here a while: it keeps its number, so it does not come in again, and goes on leaving if it was.
    lines.set(line.value.id, { ...live, line: line.value, options: props, item: null });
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
    for (const [id, live] of [...lines]) if (live.line.userId === userId.value) remove(id);
    ctx.listsChanged();
  });
  ctx.on(WIDGET_EVENTS.chatClear, () => {
    for (const id of [...lines.keys()]) remove(id);
    ctx.listsChanged();
  });

  return {
    shows: () => now,
    lists() {
      const theme = surfaceOf(ctx.theme(), "chat");
      const message = [...lines.values()].map((live) => itemOf(live, theme));
      return { message: props.newest === "top" ? message.reverse() : message };
    },
    /** New settings apply to the lines that follow; the line limit, the size and the direction apply at once. */
    update(next: ChatProps) {
      props = next;
      now = chatNow(props);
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
