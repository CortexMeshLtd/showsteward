/**
 * What in the overlay's state a viewer wrote, for each kind of widget (O-23), and covering it. It is always in
 * the widget's live values: where widgets sit, their settings and the streamer's own words are never touched.
 */
import { isWidgetType, ownProps, type PlayerState, type PlayerStateWidget, type WidgetType } from "@showsteward/protocol";
import type { StreamCover } from "../chat-filters/index.js";

/** Covering as it is asked for here. */
export type Cover = Pick<StreamCover, "on" | "text" | "parts" | "name">;

/** Another channel (shared chat, a shared Hype Train) with a swear word in its name: it is not a viewer. */
export const ANOTHER_CHANNEL = "Another channel";

type Props = Readonly<Record<string, unknown>>;
type Change = (props: Props, cover: Cover) => Props;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const name = (v: unknown, cover: Cover): unknown => (typeof v === "string" ? cover.name(v) : v);
const text = (v: unknown, cover: Cover): unknown => (typeof v === "string" ? cover.text(v) : v);
const channel = (v: unknown, cover: Cover): unknown => (typeof v === "string" && cover.name(v) !== v ? ANOTHER_CHANNEL : v);
const each = (v: unknown, change: (item: Record<string, unknown>) => Record<string, unknown>): unknown =>
  Array.isArray(v) ? v.map((item: unknown) => (isObj(item) ? change(item) : item)) : v;
/** The live values with one of them changed, when it is there. */
const within = (props: Props, key: string, change: (value: Record<string, unknown>) => Record<string, unknown>): Props => {
  const value = props[key];
  return isObj(value) ? { ...props, [key]: change(value) } : props;
};

/** A chat line (the chat box's, or the chat highlight's message) with its name and words covered. */
export function coverLine<T extends object>(line: T, cover: Cover): T {
  const { name: who, fragments, source } = line as { name?: unknown; fragments?: unknown; source?: unknown };
  const parts: unknown[] = Array.isArray(fragments) ? fragments : [];
  const texts = parts.map((f) => (isObj(f) && typeof f.text === "string" ? f.text : ""));
  const covered = cover.parts(texts);
  // A command stays one for "hide commands", whatever its "!" was taken for.
  const first = texts.findIndex((t) => t.trim() !== "");
  const was = texts[first]?.trimStart() ?? "";
  const keepsMark = was.startsWith("!") && !(covered[first] ?? "").trimStart().startsWith("!");
  return {
    ...line,
    ...(who !== undefined ? { name: name(who, cover) } : {}),
    ...(isObj(source) ? { source: { ...source, name: channel(source.name, cover) } } : {}),
    ...(Array.isArray(fragments)
      ? { fragments: parts.map((f, i) => (isObj(f) ? { ...f, text: `${keepsMark && i === first ? "!" : ""}${covered[i] ?? ""}`.slice(0, 500) } : f)) }
      : {}),
  };
}

/**
 * Every kind of widget there is. Null: nothing in it is a viewer's. A kind added to the overlay does
 * not build until it is answered here.
 */
const VIEWER_WORDS: Readonly<Record<WidgetType, Change | null>> = {
  "animation-stage": null, // Plays come as events, with their words covered (run-words.ts).
  "text-label": null, // The streamer's. {top_cheerer} and the like are covered as they are filled in.
  image: null,
  countdown: null,
  counter: null,
  goal: null,
  "latest-follower": (props, cover) => ({ ...props, ...("name" in props ? { name: name(props.name, cover) } : {}) }),
  "latest-donation": (props, cover) => ({ ...props, ...("name" in props ? { name: name(props.name, cover) } : {}) }),
  "event-list": (props, cover) => ("events" in props ? { ...props, events: each(props.events, (e) => ({ ...e, name: name(e.name, cover) })) } : props),
  "stream-tops": (props, cover) =>
    within(props, "leaders", (leaders) =>
      Object.fromEntries(Object.entries(leaders).map(([top, who]) => [top, isObj(who) ? { ...who, name: name(who.name, cover) } : who])),
    ),
  "emote-wall": null, // Emotes only, from the chat lines.
  chat: null, // Its lines come as events.
  "chat-highlight": (props, cover) => within(props, "message", (message) => coverLine(message, cover)),
  poll: (props, cover) =>
    within(props, "poll", (poll) => ({
      ...poll,
      question: text(poll.question, cover),
      choices: each(poll.choices, (c) => ({ ...c, title: text(c.title, cover) })),
    })),
  prediction: (props, cover) =>
    within(props, "prediction", (p) => ({
      ...p,
      question: text(p.question, cover),
      outcomes: each(p.outcomes, (o) => ({ ...o, title: text(o.title, cover) })),
    })),
  "hype-train": (props, cover) =>
    within(props, "train", (train) => ({
      ...train,
      topBits: name(train.topBits, cover),
      topSubs: name(train.topSubs, cover),
      sharedWith: Array.isArray(train.sharedWith) ? train.sharedWith.map((c: unknown) => channel(c, cover)) : train.sharedWith,
    })),
  // O-31: its videos come as events, with who played them covered as the words are made (Sounds).
  sounds: null,
  // O-32 (decision 68): the names coming in, the names shuffled and the winner. The prize and the ways in are the
  // streamer's own; "who can enter" names only their roles.
  "giveaway-card": (props, cover) =>
    within(props, "giveaway", (g) => ({
      ...g,
      ...("last" in g ? { last: each(g.last, (e) => ({ ...e, name: name(e.name, cover) })) } : {}),
      ...(Array.isArray(g.shuffle) ? { shuffle: g.shuffle.map((n: unknown) => name(n, cover)) } : {}),
      ...("winner" in g ? { winner: name(g.winner, cover) } : {}),
    })),
  // Who asked for it is covered as the words are made (now-playing.ts).
  "now-playing": (props, cover) => within(props, "playing", (track) => ({ ...track, title: text(track.title, cover), artist: text(track.artist, cover) })),
  "next-stream": null, // The streamer's own schedule.
  // O-26: names, and the music's titles and artists. The streamer's own words (the first line, the last card) are left.
  "end-credits": (props, cover) =>
    within(props, "credits", (credits) =>
      Object.fromEntries(
        Object.entries(credits).map(([group, entries]) => [
          group,
          each(entries, (e) => (group === "music" ? { ...e, name: text(e.name, cover), detail: text(e.detail, cover) } : { ...e, name: name(e.name, cover) })),
        ]),
      ),
    ),
  // O-25: the choices are the streamer's own (S-44); who spun it is a viewer's name. A giveaway's names on the
  // wheel (O-33, marked `names`) are viewers' names, each covered.
  wheel: (props, cover) =>
    within(props, "spin", (spin) => ({
      ...spin,
      by: name(spin.by, cover),
      ...(spin.names === true ? { choices: each(spin.choices, (c) => ({ ...c, label: name(c.label, cover) })) } : {}),
    })),
  // O-28: everyone in the crew, who got away and who was caught. The join line and title are the streamer's.
  "heist-card": (props, cover) =>
    within(props, "heist", (heist) => {
      const person = (e: Record<string, unknown>) => (isObj(e.user) ? { ...e, user: { ...e.user, displayName: name(e.user.displayName, cover) } } : e);
      const lists = ["crew", "gotAway", "caught"].filter((key) => key in heist);
      return { ...heist, ...Object.fromEntries(lists.map((key) => [key, each(heist[key], person)])) };
    }),
  // O-29: the names on the board.
  leaderboard: (props, cover) =>
    within(props, "board", (board) => ({
      ...board,
      rows: each(board.rows, (r) => (isObj(r.user) ? { ...r, user: { ...r.user, displayName: name(r.user.displayName, cover) } } : r)),
    })),
};

/**
 * The state with what viewers wrote covered. The same one while nothing is. Nobody can say what a viewer wrote in a
 * kind that isn't known here (one saved by a newer ShowSteward), so nothing it holds is sent (lesson 31).
 */
export function coverState(state: PlayerState, cover: Cover): PlayerState {
  if (!cover.on()) return state;
  const widgets = (list: readonly PlayerStateWidget[]): PlayerStateWidget[] =>
    list.map(({ live, ...widget }) => {
      if (!isWidgetType(widget.type)) return { ...widget, props: {} };
      const change = VIEWER_WORDS[widget.type];
      return { ...widget, props: ownProps(widget.type, widget.props), ...(live ? { live: { ...(change ? change(live, cover) : live) } } : {}) };
    });
  return {
    ...state,
    layout: { ...state.layout, widgets: widgets(state.layout.widgets) },
    ...(state.oldViews
      ? { oldViews: Object.fromEntries(Object.entries(state.oldViews).map(([id, view]) => [id, { ...view, widgets: widgets(view.widgets) }])) }
      : {}),
  };
}
