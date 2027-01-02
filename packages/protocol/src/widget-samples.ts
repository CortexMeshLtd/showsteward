/**
 * What each type of widget shows when there is nothing real to show: one set of samples for Overlay layouts (S-O02), the demo
 * in OBS (decision 90) and the pictures of themes, so the same made-up names and numbers are everywhere (decision 93).
 *
 * A row for each type, so a new type doesn't build until it has its sample (lesson 274). What viewers did, are called or gave
 * is made up; the streamer's own words, times and pictures stay as they are where there are any.
 */
import { LOOK_CHAT_LINES, type LookChatLineId } from "./look-chat-lines.js";
import { LOOK_MADE_UP } from "./look-made-up/index.js";
import type { MadeUpAt } from "./look-steps.js";
import { drawnProps, type PlayerState, type PlayerStateWidget } from "./overlay-player.js";
import { PRETEND_TWITCH_BADGES, type ChatLinePayload } from "./overlay-widgets.js";
import type { LookType } from "./widget-look-rules.js";
import { WHEEL_SHOWN_MS, WHEEL_TIMES, type WheelOnStream } from "./wheels.js";
import { isWidgetType, type WidgetType } from "./widget-types.js";

/** When it is, and what has been going on in what is made up. `still`: for a picture, so nothing is on its way in or out. */
export type SampleAt = Omit<MadeUpAt, "props"> & { readonly began: number; readonly still: boolean };

interface WidgetSample {
  /** What is filled in over the widget's own values. Null: it has all it needs. */
  live(props: MadeUpAt["props"], at: SampleAt): Record<string, unknown> | null;
  /** It shows something real already, for where that is wanted (the demo in OBS). Left out: never asked, `live` sees to it. */
  has?(props: MadeUpAt["props"]): boolean;
}

/** The same as the Studio's preview of its HTML shows. What is the streamer's own in it doesn't change turn by turn. */
const asPreviewed = (type: LookType): WidgetSample => {
  const made = LOOK_MADE_UP[type]!;
  return { live: (props, at) => made.live(made.viewers ? { ...at, props } : { ...at, props, steps: [], pressed: [], since: at.began }) };
};
const filled = (value: unknown): boolean => value !== undefined && value !== null && value !== "";
const nameIsThere = ({ name }: MadeUpAt["props"]): boolean => filled(name);

const WHEEL_EVERY_MS = WHEEL_SHOWN_MS + 4_000;
const WHEEL_CHOICES = ["Build a boat", "Go fishing", "Explore the nether", "Decorate the base", "Viewer's choice", "Start a farm"];
/** Each time it lands on the next choice. */
const spun = (turn: number, startedAt: number): WheelOnStream => ({
  id: `sample-wheel-${turn}`,
  wheel: "What next?",
  choices: WHEEL_CHOICES.map((label) => ({ label, shares: 1 })),
  landed: (turn * 2 + 1) % WHEEL_CHOICES.length,
  spot: 0.5,
  turns: 5,
  by: "tin_can_tom",
  startedAt,
  test: false,
});

const isAmount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export const WIDGET_SAMPLES: Readonly<Record<WidgetType, WidgetSample>> = {
  // An alert is one of the streamer's own, with its own animation: the Core's (layout-demo/sample-alerts.ts).
  "animation-stage": { live: () => null },
  "text-label": asPreviewed("text-label"),
  // Its picture is the streamer's own; with none picked the page says so.
  image: { live: () => null },
  countdown: {
    // One that is over shows nothing, so there would be no telling where it is.
    live: (props, at) => {
      const over = typeof props.endsAt === "number" && props.endsAt <= at.now;
      return asPreviewed("countdown").live(over ? { ...props, endsAt: null } : props, at);
    },
  },
  counter: { live: ({ label }) => ({ label: filled(label) ? label : "Deaths", value: 12 }), has: ({ value }) => filled(value) },
  goal: {
    // A good way there, whatever the streamer's own target is.
    live: ({ target, currency }) => {
      const to = isAmount(target) ? target : 50;
      const part = to * 0.64;
      return { target: to, current: to < 10 || (to < 100 && filled(currency)) ? Math.round(part * 100) / 100 : Math.round(part), hidden: false };
    },
    has: ({ target, hidden }) => isAmount(target) && hidden !== true,
  },
  "latest-follower": { live: () => ({ name: "mossy_owl" }), has: nameIsThere },
  "latest-donation": { live: () => ({ name: "DeeDeeBricks", amount: "£5.00" }), has: nameIsThere },
  "event-list": asPreviewed("event-list"),
  "stream-tops": asPreviewed("stream-tops"),
  // These two are given chat to show (sampleChatLine): their lines and emotes come as events, as on stream.
  "emote-wall": { live: () => null },
  chat: { live: () => null },
  "chat-highlight": asPreviewed("chat-highlight"),
  poll: asPreviewed("poll"),
  prediction: asPreviewed("prediction"),
  "hype-train": asPreviewed("hype-train"),
  sounds: { live: () => ({ sample: { name: "#bonk", by: "mossy_owl" } }) },
  "giveaway-card": asPreviewed("giveaway-card"),
  "now-playing": asPreviewed("now-playing"),
  "next-stream": asPreviewed("next-stream"),
  "end-credits": asPreviewed("end-credits"),
  wheel: {
    live: (_props, { now, began, still }) => {
      // Landed, a second ago.
      if (still) return { spin: spun(0, now - WHEEL_TIMES.inMs - WHEEL_TIMES.spinMs - 1_000) };
      const turn = Math.floor((now - began) / WHEEL_EVERY_MS);
      return { spin: spun(turn, began + turn * WHEEL_EVERY_MS) };
    },
  },
  "heist-card": asPreviewed("heist-card"),
  leaderboard: asPreviewed("leaderboard"),
};

/** The state with every widget's sample over it. `keep`: a real name or number a widget has stays. */
export function withWidgetSamples(state: PlayerState, at: SampleAt, { keep }: { readonly keep: boolean }): PlayerState {
  const widgets = state.layout.widgets.map((widget): PlayerStateWidget => {
    if (!isWidgetType(widget.type)) return widget;
    const sample = WIDGET_SAMPLES[widget.type];
    const props = drawnProps(widget);
    const live = keep && sample.has?.(props) ? null : sample.live(props, at);
    return live ? { ...widget, live: { ...widget.live, ...live } } : widget;
  });
  return { ...state, layout: { ...state.layout, widgets } };
}

type SampleChatLine = Pick<ChatLinePayload, "name" | "badges" | "fragments"> & { readonly color: string };
const BADGES: Readonly<Partial<Record<string, ChatLinePayload["badges"]>>> = {
  PixelWarden: ["moderator"],
  alexplays: ["subscriber"],
  DeeDeeBricks: ["subscriber"],
  Rookwood: ["vip"],
};
const says = (id: LookChatLineId): SampleChatLine => {
  const { name, text, colour } = LOOK_CHAT_LINES[id];
  return { name, color: colour, badges: BADGES[name] ?? [], fragments: [{ text }] };
};
/** Twitch's own emotes, which every channel has: the emote wall takes them from chat. No two people send the same, which would be a combo. */
const EMOTES: Readonly<Record<string, string>> = {
  ...{ HeyGuys: "30259", VoHiYo: "81274", LUL: "425618", SeemsGood: "64138", CoolCat: "58127", Kappa: "25", BibleThump: "86", Kreygasm: "41" },
};
/** A made-up line as Twitch would send it: each of those emotes by itself, and the words between them. */
export function sampleFragments(text: string): ChatLinePayload["fragments"] {
  const out: ChatLinePayload["fragments"] = [];
  for (const word of text.split(/(\s+)/).filter(Boolean)) {
    const last = out.at(-1);
    const emote = Object.hasOwn(EMOTES, word) ? EMOTES[word] : undefined;
    if (emote !== undefined) out.push({ emote, text: word });
    else if (last && !("emote" in last)) last.text += word;
    else out.push({ text: word });
  }
  return out;
}
const sends = (name: string, color: string, emotes: string): SampleChatLine => ({
  ...{ name, color, badges: BADGES[name] ?? [] },
  fragments: sampleFragments(emotes),
});

/** The made-up chat, oldest first. */
export const SAMPLE_CHAT: readonly SampleChatLine[] = [
  says("welcome"),
  says("creeper"),
  sends("new_neighbour", "#c9a0ff", "HeyGuys VoHiYo"),
  says("found"),
  says("seed"),
  sends("tin_can_tom", "#e8a0a0", "LUL SeemsGood CoolCat"),
  says("cosiest"),
  says("nether"),
  says("long"),
  sends("mossy_owl", "#8fd16f", "Kappa BibleThump"),
  says("pinned"),
];

/** One of those lines as the overlay is told of it. */
export function sampleChatLine(n: number, id: string): ChatLinePayload {
  const line = SAMPLE_CHAT[n % SAMPLE_CHAT.length]!;
  const pictures = line.badges.map((badge) => ({ badge, ...PRETEND_TWITCH_BADGES[badge] }));
  return { ...line, id, userId: `sample-${line.name}`, action: false, ...(pictures.length > 0 ? { badgePictures: pictures } : {}) };
}
