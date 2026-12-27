/**
 * The overlay settings screens' words and sums (S-O01 themes, S-O03 widget settings). Pure, so it is
 * tested alone.
 */
import {
  OVERLAY_THEME_FONT_LABELS,
  OVERLAY_THEMES,
  overlayThemeTweak,
  isWidgetType,
  resolveOverlayTheme,
  WIDGET_TYPES,
  widgetTypeOf,
  type ChatPanelEntry,
  type OverlayThemeFont,
  type OverlayThemeId,
  type OverlayThemeSettings,
  type OwnTheme,
  type PlayerOwnLook,
  type PlayerWidget,
  type WidgetType,
} from "@showsteward/protocol";
import { spell, type IconName } from "@showsteward/ui";

// ---------------------------------------------------------------- S-O01 themes

/** A built-in theme's card; an id that is not a built-in (a later own theme) shows as Marquee, as it draws. */
export const themeInfo = (id: string) => OVERLAY_THEMES.find((t) => t.id === id) ?? OVERLAY_THEMES[0]!;

/** The accent a theme draws in now: the streamer's own, or the theme's first swatch. */
export function themeAccent(settings: OverlayThemeSettings, id: string): string {
  return overlayThemeTweak(settings, id).accent ?? themeInfo(id).accents[0]!.colour;
}

/** The look the previews draw in, from the same resolver the overlay uses; a theme of their own draws each part its own way. */
export function previewLook(
  settings: OverlayThemeSettings,
  own: readonly OwnTheme[],
): { theme: OverlayThemeId; accent: string; font: OverlayThemeFont; own: PlayerOwnLook | null } {
  const resolved = resolveOverlayTheme(settings, own);
  const ownLook = resolved.own ?? null;
  return {
    theme: resolved.look,
    accent: ownLook ? ownLook.parts.widgets.accent : (resolved.accent ?? themeInfo(resolved.look).accents[0]!.colour),
    font: resolved.font,
    own: ownLook,
  };
}

/** Whether `colour` is one of the theme's four swatches (else "Custom…" holds it). */
export const isThemeSwatch = (id: OverlayThemeId, colour: string): boolean => themeInfo(id).accents.some((a) => a.colour === colour.toLowerCase());

/** The font list, in S-O01's order. */
export const FONT_CHOICES: readonly { value: OverlayThemeFont; label: string }[] = (Object.keys(OVERLAY_THEME_FONT_LABELS) as OverlayThemeFont[]).map(
  (value) => ({
    value,
    label: OVERLAY_THEME_FONT_LABELS[value],
  }),
);

/** S-O01's toast after "Use this theme", and the line about the alerts when there is one. */
export function themeUsedToast(id: OverlayThemeId, alertsNote: string | null): { title: string; text: string } {
  return { title: `${themeInfo(id).name} is now your theme. It is live in OBS.`, text: alertsNote ?? "Your layout and settings stay as they are." };
}

// ---------------------------------------------------------------- widgets

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

const WIDGET_ICONS: Readonly<Record<WidgetType, IconName>> = {
  chat: "chat",
  "animation-stage": "bell",
  countdown: "clock",
  goal: "flag",
  image: "image",
  "text-label": "type",
  counter: "list",
  "latest-follower": "heart",
  "latest-donation": "dollar",
  "chat-highlight": "pin",
  "event-list": "list",
  "emote-wall": "smile",
  "stream-tops": "award",
  poll: "sort",
  prediction: "award",
  "hype-train": "sparkle",
  sounds: "volume",
  "giveaway-card": "gift",
  "now-playing": "music",
  "next-stream": "calendar",
  "end-credits": "film",
  wheel: "repeat",
  "heist-card": "dice",
  leaderboard: "coin",
};

export function widgetIcon(widget: Pick<PlayerWidget, "type" | "props">): IconName {
  if (widget.type === "animation-stage" && widget.props.lane === "effects") return "sparkle";
  return isWidgetType(widget.type) ? WIDGET_ICONS[widget.type] : "layers";
}

/** "Chat", "Goal: Nether fund", "Command and reward effects": a widget as the streamer knows it. */
export function widgetName(widget: Pick<PlayerWidget, "type" | "props">): string {
  const p = widget.props;
  switch (widget.type) {
    case "animation-stage":
      return p.lane === "effects" ? "Command and reward effects" : "Alerts";
    case "goal": {
      // A new goal bar is called "Goal" until it is named, as Add widget calls it "Goal bar".
      const name = str(p.label).trim();
      return name && name !== "Goal" ? `Goal: ${clip(name, 40)}` : "Goal bar";
    }
    case "countdown":
    case "image":
      return str(p.label).trim() ? `${WIDGET_TYPES[widget.type].name}: ${clip(str(p.label).trim(), 40)}` : WIDGET_TYPES[widget.type].name;
    case "text-label":
      return str(p.text).trim() ? `Text: ${clip(str(p.text).trim().replace(/\s+/g, " "), 40)}` : "Text";
    case "counter":
      // Its name is the counter's: `nameCounters` (layout-format.ts) fills it in.
      return str(p.label).trim() ? `Counter: ${clip(str(p.label).trim(), 40)}` : "Counter";
    default:
      return widgetTypeOf(widget.type)?.name ?? widget.type;
  }
}

/**
 * Each widget's name, numbered where two would read the same ("Image (2)"), in the layout's own order.
 * The widget picker (S-O03) and the layout editor's list and canvas (S-O02) both use it, so an element
 * has one name in both places (UX-072).
 */
export function widgetNames(widgets: readonly Pick<PlayerWidget, "id" | "type" | "props">[]): Map<string, string> {
  const seen = new Map<string, number>();
  return new Map(
    widgets.map((w) => {
      const name = widgetName(w);
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      return [w.id, n > 1 ? `${name} (${n})` : name];
    }),
  );
}

/** A change to one widget's settings on its way to the Core; undefined takes a setting off. */
export interface SentPatch {
  readonly n: number;
  readonly id: string;
  readonly patch: Readonly<Record<string, unknown>>;
}

/** The widgets as they will be once every change on its way is saved. One that is refused just leaves the list. */
export function withPatches(widgets: readonly PlayerWidget[], sending: readonly SentPatch[]): PlayerWidget[] {
  return widgets.map((w) => {
    const mine = sending.filter((s) => s.id === w.id);
    if (mine.length === 0) return w;
    const props = new Map<string, unknown>(Object.entries(w.props));
    for (const { patch } of mine) for (const [key, value] of Object.entries(patch)) props.set(key, value);
    return { ...w, props: Object.fromEntries([...props].filter(([, value]) => value !== undefined)) };
  });
}

/** What a number box can take: "Type a whole number from 3 to 3,600." */
export const numberRange = (min: number, max: number, whole: boolean): string =>
  `Type a ${whole ? "whole " : ""}number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}.`;

/** S-O03's heading and line under it for a kind of widget. */
export function widgetHeading(widget: Pick<PlayerWidget, "type" | "props">): { title: string; text: string } {
  switch (widget.type) {
    case "chat":
      return { title: "Chat on stream", text: spell("How your chat looks and behaves on the overlay. Its colours and shapes come from your theme.") };
    case "animation-stage":
      return widget.props.lane === "effects"
        ? { title: "Command and reward effects", text: "Where full-screen effects from commands and rewards play. The effects keep their own look." }
        : {
            title: "Alerts on stream",
            text: "Where your alerts play, how long they show and where they enter from. The name tag under an alert comes from your theme.",
          };
    case "countdown":
      return { title: "Countdown", text: "Time left to a moment, on a card in your theme. It can start a rule when it reaches zero." };
    case "goal":
      return { title: "Goal bar", text: spell("A goal's name, how far it has got, and a bar that fills. Its colours come from your theme.") };
    case "image":
      return { title: "Image", text: "A picture from your media library, on a card in your theme or on its own." };
    case "text-label":
      return { title: "Text", text: "Words of your own on stream: plain, or on a card in your theme." };
    case "counter":
      return { title: "Counter", text: spell("A number you count on stream. Its colours come from your theme.") };
    case "latest-follower":
      return { title: "Latest follower", text: "The last viewer to follow, on a card in your theme." };
    case "latest-donation":
      return { title: "Latest donation", text: "The last donation and who sent it, on a card in your theme." };
    case "chat-highlight":
      return { title: "Chat highlight", text: "Shows one chat message on stream when you press “Show on stream” on it in the dashboard chat." };
    case "event-list":
      return { title: "Event list", text: "Your latest events on stream, in your theme's style." };
    case "emote-wall":
      return {
        title: "Emote wall",
        text: "Emotes from chat float up over your stream, and burst in the middle when lots of people send the same one.",
      };
    case "stream-tops":
      return { title: "Top of the stream", text: "Who has given the most this stream. It starts again each time you go live." };
    case "poll":
      return { title: "Poll", text: "Shows a Twitch poll while it runs, then the winner." };
    case "prediction":
      return { title: "Prediction", text: "Shows a Twitch prediction while it runs, then the winning outcome." };
    case "hype-train":
      return { title: "Hype train bar", text: "Shows while a Twitch hype train runs: its level, how far to the next level, and the time left." };
    case "sounds":
      // S-O29: the page adds which layout and where ("In Gameplay, bottom right.").
      return { title: "Sounds", text: "Where a sound's video shows while it plays." };
    case "giveaway-card":
      return { title: "Giveaway card", text: "The prize, how to enter, the count and the time, then the winner. Only on stream while a giveaway runs." };
    case "now-playing":
      return { title: "Now playing", text: spell("The small card that shows the track playing on your stream. Its colours come from your theme.") };
    case "next-stream":
      return { title: "Next stream", text: "The day and time of your next stream, from your Twitch schedule." };
    case "end-credits":
      return { title: "End credits", text: "Thanks everybody from this stream by name." };
    case "wheel":
      return { title: "Wheel", text: spell("Shows a wheel while it spins, then what it landed on. Its colours come from your theme.") };
    case "heist-card":
      return { title: "Heist card", text: "The crew, the countdown, then who got away. Only on stream while a heist runs." };
    case "leaderboard":
      return { title: "Leaderboard", text: "The viewers with the most points." };
    default:
      return { title: widgetName(widget), text: "This widget has no settings of its own." };
  }
}

/**
 * S-O13 "Its spot": "Bottom left, above Chat · 640 × 240 px". Where on the canvas (by thirds), and
 * the chat box it sits above when there is one.
 */
export function spotWords(
  spot: Pick<PlayerWidget, "x" | "y" | "width" | "height">,
  widgets: readonly PlayerWidget[],
  canvas: { width: number; height: number },
): string {
  const cx = spot.x + spot.width / 2;
  const cy = spot.y + spot.height / 2;
  const across = cx < canvas.width / 3 ? "left" : cx > (canvas.width * 2) / 3 ? "right" : "centre";
  const down = cy < canvas.height / 3 ? "Top" : cy > (canvas.height * 2) / 3 ? "Bottom" : "Middle";
  const where = down === "Middle" && across === "centre" ? "In the middle" : `${down} ${across}`;
  const chat = widgets.find((w) => w.type === "chat" && w.visible && spot.y + spot.height <= w.y + 1 && spot.x < w.x + w.width && w.x < spot.x + spot.width);
  return `${where}${chat ? ", above Chat" : ""} · ${Math.round(spot.width)} × ${Math.round(spot.height)} px. Move it changes it`;
}

/** S-O13's banner: "shown 1 minute ago". */
export function shownAgo(shownAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - shownAt) / 60_000);
  if (minutes < 1) return "shown just now";
  return `shown ${minutes} minute${minutes === 1 ? "" : "s"} ago`;
}

/**
 * S-O03's route: #widgets, #widgets/<widget id> in whichever layout has it, or
 * #widgets/<layout>/<widget id> ("-" for a layout with none to show).
 */
export const widgetRoute = (id: string | null, layout?: string): string =>
  `#widgets${layout ? `/${layout}` : ""}${id ? `/${encodeURIComponent(id)}` : layout ? "/-" : ""}`;

export function widgetRouteOf(hash: string): { layout: string | null; id: string | null } {
  const [page, ...rest] = hash.split("/");
  const part = rest.length > 1 ? rest[1] : rest[0];
  if (page !== "#widgets" || !part) return { layout: null, id: null };
  const layout = rest.length > 1 && rest[0] ? rest[0] : null;
  if (part === "-") return { layout, id: null };
  try {
    return { layout, id: decodeURIComponent(part) };
  } catch {
    return { layout, id: part };
  }
}

/** The widget S-O03 opens on: the one the route names, else chat, else the first. */
export function chosenWidget<W extends Pick<PlayerWidget, "id" | "type">>(widgets: readonly W[], wanted: string | null): W | null {
  return widgets.find((w) => w.id === wanted) ?? widgets.find((w) => w.type === "chat") ?? widgets[0] ?? null;
}

// ---------------------------------------------------------------- chat

/** Names typed into "Hide these bots": lower case, no @, at most 64 characters. */
export function botName(typed: string): string | null {
  const name = typed.trim().replace(/^@/, "").toLowerCase();
  return /^[a-z0-9_]{1,64}$/.test(name) ? name : null;
}

export interface ChatPreview {
  /** The lines the overlay would show, oldest first. */
  shown: ChatPanelEntry[];
  /** How many were left out, and why. */
  commands: string[];
  bots: string[];
}

/** What the chat widget would show from the dashboard's chat lines, and what it would leave out. */
export function chatPreview(
  entries: readonly ChatPanelEntry[],
  options: { hideCommands: boolean; hiddenNames: readonly string[]; maxLines: number },
): ChatPreview {
  const hidden = new Set(options.hiddenNames.map((n) => n.toLowerCase()));
  const shown: ChatPanelEntry[] = [];
  const commands: string[] = [];
  const bots: string[] = [];
  for (const entry of entries) {
    // What a chat filter caught (D-40) never reaches the overlay, nor a follow or sub line (gap fixes 2026-12-22).
    if (!entry.user || entry.event || entry.deleted || entry.test || entry.caught) continue;
    if (hidden.has(entry.user.login.toLowerCase())) {
      bots.push(entry.user.login.toLowerCase());
      continue;
    }
    if (options.hideCommands && entry.text.trimStart().startsWith("!")) {
      commands.push(entry.text.trimStart().split(/\s/)[0]!);
      continue;
    }
    shown.push(entry);
  }
  return { shown: shown.slice(-options.maxLines), commands, bots };
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** "In the last few minutes 3 messages were left out: 2 commands (!hype, !lurk) and 1 from streamelements." */
export function leftOutWords(preview: Pick<ChatPreview, "commands" | "bots">): string | null {
  const total = preview.commands.length + preview.bots.length;
  if (total === 0) return null;
  const parts: string[] = [];
  if (preview.commands.length) parts.push(`${plural(preview.commands.length, "command")} (${[...new Set(preview.commands)].slice(0, 3).join(", ")})`);
  if (preview.bots.length) parts.push(`${preview.bots.length} from ${[...new Set(preview.bots)].slice(0, 3).join(", ")}`);
  return `${total === 1 ? "1 message was" : `${total} messages were`} left out: ${parts.join(" and ")}.`;
}

// ---------------------------------------------------------------- countdown

/** "4 minutes 30 seconds", "1 hour 5 minutes", for a countdown's time left; null once it is over. */
export function timeLeftWords(endsAt: number | null, now: number): string | null {
  if (endsAt === null || endsAt <= now) return null;
  const total = Math.ceil((endsAt - now) / 1000);
  const d = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const parts = [d && plural(d, "day"), h && plural(h, "hour"), m && plural(m, "minute"), !d && !h && s && plural(s, "second")].filter(Boolean);
  return parts.slice(0, 2).join(" ");
}

/** Minutes typed into "Start" as seconds, or null when it is not a time a countdown can run for. */
export function minutesToSeconds(typed: string, maxSeconds: number): number | null {
  const n = Number(typed.trim());
  if (!Number.isFinite(n) || n <= 0) return null;
  const seconds = Math.round(n * 60);
  return seconds >= 1 && seconds <= maxSeconds ? seconds : null;
}
