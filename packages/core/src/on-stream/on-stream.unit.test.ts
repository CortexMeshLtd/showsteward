/**
 * O-23: what viewers wrote as it leaves for the stream, with the word lists as they are, and a run's
 * words through the actions that show them. Off, everything must come back as the very thing given.
 */
import {
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  CATCH_UP_EVENT,
  OVERLAY_WIDGET_EVENTS,
  parseAnimationDocument,
  POINTS_EVENTS,
  drawnProps,
  ownProps,
  type ChatLinePayload,
  type PlayerState,
  type StreamEvent,
  type PlayerStateWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { StreamCover } from "../chat-filters/index.js";
import { createActionRegistry, eventVariables, parseActionNode, renderTemplate, startRun } from "../engine/index.js";
import { createAnimationAction, createHeldPlays, parseStreamTops, withStreamTops } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { coverParts, findWords, namesList, swearWords } from "../words/index.js";
import { createOnStream, createRunWords } from "./index.js";

const text = swearWords("everything");
const names = namesList("everything");

/** The real covering with a switch. */
function fakeCover(on = true): StreamCover & { set(on: boolean): void } {
  let is = on;
  const listeners = new Set<() => void>();
  return {
    on: () => is,
    text: (t) => (is ? (coverParts([t], text, names)[0] ?? t) : t),
    parts: (p) => (is ? coverParts(p, text, names) : p),
    name: (n) => (is && findWords(n, names).length > 0 ? "A viewer" : n),
    reply: (t) => t,
    words: () => (is ? text : null),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(next) {
      is = next;
      for (const listener of [...listeners]) listener();
    },
  };
}

const line = (id: string, over: Partial<ChatLinePayload> = {}): ChatLinePayload => ({
  id,
  userId: `u-${id}`,
  name: "tin_can_tom",
  badges: [],
  action: false,
  fragments: [{ text: "hello" }],
  ...over,
});
const event = (type: string, payload: unknown): StreamEvent => ({ id: "e", type, timestamp: 1000, source: "overlay", payload });
const said = (payload: unknown): string => (payload as ChatLinePayload).fragments.map((f) => f.text).join("|");

describe("chat lines on their way to the overlay", () => {
  const send = (l: ChatLinePayload, hiddenNames: string[] = []) =>
    createOnStream({ cover: fakeCover(), hiddenNames: () => hiddenNames }).event(event(OVERLAY_WIDGET_EVENTS.chatMessage, l))?.payload as
      ChatLinePayload | undefined;

  it("covers a word with four stars, across emotes too, and a name with one is A viewer", () => {
    expect(said(send(line("1", { fragments: [{ text: "what the damn was that" }] })))).toBe("what the **** was that");
    const split = send(line("2", { fragments: [{ text: "oh da" }, { emote: "25", text: "mn" }, { text: " that hurt" }] }));
    expect(split?.fragments).toEqual([{ text: "oh ****" }, { emote: "25", text: "" }, { text: " that hurt" }]);
    expect(send(line("3", { name: "Damn_Dave", action: true }))).toMatchObject({ name: "A viewer", action: true, fragments: [{ text: "hello" }] });
    expect(said(send(line("4", { fragments: [{ text: "@Damn_Dave no way" }] })))).toBe("@**** no way");
    expect(send(line("5", { source: { name: "DamnGoodGames", picture: "https://static-cdn.jtvnw.net/a.png" } }))?.source).toEqual({
      name: "Another channel",
      picture: "https://static-cdn.jtvnw.net/a.png",
    });
  });

  it("keeps a command a command, and does not send a line whose hidden name it would cover", () => {
    expect(said(send(line("1", { fragments: [{ text: "!damn" }] })))).toBe("!****");
    expect(send(line("2", { name: "DamnBot" }), ["damnbot"])).toBeUndefined();
    expect(send(line("3", { name: "StreamBot" }), ["streambot"])).toMatchObject({ name: "StreamBot" });
  });

  it("gives back the very same event while it is off, and what changed when it is switched", () => {
    const cover = fakeCover(false);
    const onStream = createOnStream({ cover, hiddenNames: () => ["damnbot"] });
    const bad = event(OVERLAY_WIDGET_EVENTS.chatMessage, line("1", { fragments: [{ text: "damn" }] }));
    expect(onStream.event(bad)).toBe(bad);
    for (const l of [line("2"), line("3", { name: "Damn_Dave" }), line("4", { name: "DamnBot" }), line("5", { name: "Damn_Dave", userId: "gone" })])
      onStream.event(event(OVERLAY_WIDGET_EVENTS.chatMessage, l));
    onStream.event(event(OVERLAY_WIDGET_EVENTS.chatClearUser, { userId: "gone" }));
    cover.set(true);
    expect(onStream.changedLines()).toEqual([line("1", { fragments: [{ text: "****" }] }), line("3", { name: "A viewer" })]);
    expect(onStream.changedLines()).toEqual([]);
    onStream.event(event(OVERLAY_WIDGET_EVENTS.chatDelete, { id: "3" }));
    cover.set(false);
    expect(onStream.changedLines()).toEqual([bad.payload]);
    onStream.event(event(OVERLAY_WIDGET_EVENTS.chatClear, {}));
    cover.set(true);
    expect(onStream.changedLines()).toEqual([]);
  });
});

describe("the overlay's state", () => {
  /** As it is published: the streamer's settings apart from what the Core filled in. */
  const widget = (type: string, all: Record<string, unknown>): PlayerStateWidget => ({
    id: `damn-${type}`,
    type,
    x: 1,
    y: 2,
    width: 3,
    height: 4,
    layer: 1,
    visible: true,
    props: ownProps(type, all),
    live: Object.fromEntries(Object.entries(all).filter(([key]) => !(key in ownProps(type, all)))),
  });
  const state = (...widgets: PlayerStateWidget[]): PlayerState => ({ layout: { canvas: { width: 1920, height: 1080 }, widgets } });
  const covered = (w: PlayerStateWidget): Record<string, unknown> =>
    drawnProps(createOnStream({ cover: fakeCover(), hiddenNames: () => [] }).state(state(w)).layout.widgets[0]!);

  it("has an answer for every kind of widget, covers viewers' words in each and leaves the streamer's alone", () => {
    expect(covered(widget("latest-follower", { label: "Damn good", name: "Damn_Dave" }))).toEqual({ label: "Damn good", name: "A viewer" });
    expect(covered(widget("latest-donation", { name: "Damn_Dave", amount: "£5.00" }))).toEqual({ name: "A viewer", amount: "£5.00" });
    expect(covered(widget("event-list", { events: [{ id: "1", kind: "follow", name: "Damn_Dave", amount: "" }] }))).toMatchObject({
      events: [{ name: "A viewer" }],
    });
    expect(covered(widget("stream-tops", { leaders: { "top-cheerer": { name: "Damn_Dave", amount: "5 bits" }, "top-gifter": null } }))).toEqual({
      leaders: { "top-cheerer": { name: "A viewer", amount: "5 bits" }, "top-gifter": null },
    });
    expect(covered(widget("chat-highlight", { message: line("1", { name: "Damn_Dave", fragments: [{ text: "damn" }] }) }))).toMatchObject({
      message: { name: "A viewer", fragments: [{ text: "****" }] },
    });
    expect(covered(widget("poll", { label: "Damn", poll: { question: "Damn or not?", choices: [{ title: "damn", votes: 2 }] } }))).toEqual({
      label: "Damn",
      poll: { question: "**** or not?", choices: [{ title: "****", votes: 2 }] },
    });
    expect(covered(widget("prediction", { prediction: { question: "q", outcomes: [{ title: "damn", points: 1 }] } }))).toMatchObject({
      prediction: { outcomes: [{ title: "****", points: 1 }] },
    });
    expect(covered(widget("hype-train", { train: { topBits: "Damn_Dave", topSubs: null, sharedWith: ["DamnGoodGames", "Wren"] } }))).toEqual({
      train: { topBits: "A viewer", topSubs: null, sharedWith: ["Another channel", "Wren"] },
    });
    expect(covered(widget("now-playing", { playing: { title: "Damn", artist: "The Damn Four" } }))).toEqual({
      playing: { title: "****", artist: "The **** Four" },
    });
    for (const type of ["text-label", "counter", "goal", "countdown"])
      expect(covered(widget(type, { label: "Damn", text: "damn" }))).toEqual({ label: "Damn", text: "damn" });
    // O-28, O-29: the crew and the board are viewers' names; the title and the join line are the streamer's.
    const dave = { id: "1", login: "damn_dave", displayName: "Damn_Dave" };
    const wren = { id: "2", login: "wren", displayName: "Wren" };
    const gathering = { phase: "gathering", id: "h", currency: "Coins", startedAt: 1, endsAt: 2, crew: [{ user: dave, bet: 5 }], joinLine: "!heist 5" };
    expect(covered(widget("heist-card", { title: "Damn heist", joinText: "!heist damn", heist: gathering }))).toEqual({
      title: "Damn heist",
      joinText: "!heist damn",
      heist: { ...gathering, crew: [{ user: { ...dave, displayName: "A viewer" }, bet: 5 }] },
    });
    const result = { phase: "result", id: "h", currency: "Coins", gotAway: [{ user: wren, bet: 5, won: 10 }], caught: [{ user: dave, bet: 5 }], showUntil: 3 };
    expect(covered(widget("heist-card", { heist: result }))).toEqual({
      heist: { ...result, caught: [{ user: { ...dave, displayName: "A viewer" }, bet: 5 }] },
    });
    // O-33: a giveaway's names on the wheel are viewers'; a wheel of the streamer's own choices is left as it is.
    const ownSpin = { id: "s", by: null, choices: [{ label: "Damn_Dave", shares: 1 }] };
    expect(covered(widget("wheel", { spin: ownSpin }))).toEqual({ spin: ownSpin });
    const namesSpin = {
      ...ownSpin,
      names: true,
      choices: [
        { label: "Damn_Dave", shares: 1 },
        { label: "Wren", shares: 1 },
      ],
    };
    expect(covered(widget("wheel", { spin: namesSpin }))).toEqual({
      spin: {
        ...namesSpin,
        choices: [
          { label: "A viewer", shares: 1 },
          { label: "Wren", shares: 1 },
        ],
      },
    });
    // O-32 (decision 68): the names coming in, shuffled and drawn are viewers'; the prize, the ways in and the title are the streamer's.
    const entering = {
      phase: "open",
      id: "g",
      prize: "Damn fine prize",
      last: [
        { name: "Damn_Dave", at: 1 },
        { name: "Wren", at: 1 },
      ],
      enter: { command: "!damn" },
    };
    expect(covered(widget("giveaway-card", { title: "Damn giveaway", giveaway: entering }))).toEqual({
      title: "Damn giveaway",
      giveaway: {
        ...entering,
        last: [
          { name: "A viewer", at: 1 },
          { name: "Wren", at: 1 },
        ],
      },
    });
    const draw = { phase: "drawing", id: "g", prize: "p", shuffle: ["Wren", "Damn_Dave"], winner: "Damn_Dave" };
    expect(covered(widget("giveaway-card", { giveaway: draw }))).toEqual({ giveaway: { ...draw, shuffle: ["Wren", "A viewer"], winner: "A viewer" } });
    const won = { phase: "winner", id: "g", prize: "p", winner: "Damn_Dave" };
    expect(covered(widget("giveaway-card", { giveaway: won }))).toEqual({ giveaway: { ...won, winner: "A viewer" } });
    expect(covered(widget("giveaway-card", { giveaway: null }))).toEqual({ giveaway: null });
    const board = { currency: "Coins", rows: [{ place: 1, user: dave, balance: 50 }], movedUp: null };
    expect(covered(widget("leaderboard", { title: "Damn rich", board }))).toEqual({
      title: "Damn rich",
      board: { ...board, rows: [{ place: 1, user: { ...dave, displayName: "A viewer" }, balance: 50 }] },
    });
  });

  it("covers the old view sources too, never ids or places, and is the very same state while it is off", () => {
    const old = widget("latest-follower", { name: "Damn_Dave" });
    const whole: PlayerState = { ...state(old), oldViews: { damn: { name: "Damn view", widgets: [old] } } as never };
    const onStream = createOnStream({ cover: fakeCover(), hiddenNames: () => [] });
    expect(onStream.state(whole)).toEqual({
      ...state({ ...old, live: { name: "A viewer" } }),
      oldViews: { damn: { name: "Damn view", widgets: [{ ...old, live: { name: "A viewer" } }] } },
    });
    expect(createOnStream({ cover: fakeCover(false), hiddenNames: () => [] }).state(whole)).toBe(whole);
  });

  it("sends nothing a widget of a kind it doesn't know holds, while covering is on (lesson 31)", () => {
    const newer: PlayerStateWidget = { ...widget("newer-kind", { said: "Damn_Dave" }), live: { who: "Damn_Dave" } };
    const onStream = createOnStream({ cover: fakeCover(), hiddenNames: () => [] });
    const sent = onStream.state({ ...state(newer), oldViews: { chat: { widgets: [newer] } } });
    expect(sent.layout.widgets[0]).toMatchObject({ id: "damn-newer-kind", type: "newer-kind", props: {} });
    expect(JSON.stringify(sent)).not.toContain("Damn_Dave");
  });

  it("covers the names that go into the streamer's own text", () => {
    const tops = parseStreamTops({ cheerers: { "1": { name: "Damn_Dave", total: 500, reachedAt: 1 } } });
    const shown = withStreamTops(state(widget("text-label", { text: "Damn right: {top_cheerer}" })), tops, fakeCover().name);
    expect(shown.layout.widgets[0]?.live?.text).toBe("Damn right: A viewer (500 bits)");
  });
});

/** A lower third that stays until it is hidden. */
const third = (() => {
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-third",
    name: "My third",
    stage: { width: 1920, height: 1080 },
    durationMs: 5000,
    untilHidden: true,
    markers: [{ name: "exit", t: 4000 }],
    layers: [{ type: "text", id: "who", name: "Who", text: "{user}", x: 0, y: 0, width: 400, height: 80 }],
  });
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.value;
})();

describe("a run's words", () => {
  const viewer = { id: "1", login: "damn_dave", displayName: "Damn_Dave" };
  const run = (type: string, payload: unknown, more: Record<string, string> = {}) => {
    const e = event(type, payload);
    const variables = { ...more, ...eventVariables(e) };
    return { event: e, variables, render: (t: string) => renderTemplate(t, variables) };
  };

  it("covers names and what was typed, and leaves the streamer's titles, commands and counters", () => {
    const words = createRunWords(fakeCover());
    const reward = words.of(
      run(
        "twitch.reward.redeemed",
        { user: viewer, reward: { id: "r", title: "Damn it, hydrate", cost: 5 }, input: "damn fine idea" },
        { game: "Damnation", counter_deaths: "4", top_cheerer: "Damn_Dave (500 bits)", said: "damn", song: "Damn" },
      ),
    );
    expect(reward.variables).toMatchObject({
      user: "A viewer",
      login: "A viewer",
      reward: "Damn it, hydrate",
      input: "**** fine idea",
      game: "Damnation",
      counter_deaths: "4",
      top_cheerer: "A viewer (500 bits)",
      said: "****",
      song: "****",
    });
    expect(reward.render("{user} got {reward}: {input}, damn!")).toBe("A viewer got Damn it, hydrate: **** fine idea, damn!");
    const catchUp = words.of(run(CATCH_UP_EVENT, { kinds: [{ kind: "followers", count: 4 }], names: ["Wren", "Damn_Dave"], more: 2, events: 4 }));
    expect(catchUp.variables.names).toBe("Wren, A viewer and 2 more");
    const train = words.of(run("twitch.hype_train.end", { level: 4, topBits: "Damn_Dave", topSubs: "Wren" }));
    expect(train.variables.train_note).toBe("thank you A viewer, Wren and everyone");
  });

  it("covers each big heist winner before the names are joined (PTS5-3: a covered name showed in full)", () => {
    const heist = createRunWords(fakeCover()).of(
      run(POINTS_EVENTS.bigHeist, { user: viewer, won: 6000, currency: "Coins", crew: 2, winners: "Wren and Damn_Dave", winnerNames: ["Wren", "Damn_Dave"] }),
    );
    expect(heist.render("{crew} got away: {winners}")).toBe("2 got away: Wren and A viewer");
  });

  it("covers only names for Read aloud, and nothing at all while it is off", () => {
    const message = run("chat.message", { messageId: "m", user: viewer, text: "damn" });
    const spoken = createRunWords(fakeCover()).of(message, "names");
    expect(spoken.render("{user} says {message}")).toBe("A viewer says damn");
    expect(createRunWords(fakeCover(false)).of(message).variables).toBe(message.variables);
  });

  const played = (params: Record<string, unknown>, payload: unknown, type = "twitch.cheer") => {
    const time = createFakeTime();
    const cover = fakeCover(false);
    const sent: StreamEvent[] = [];
    let ids = 0;
    const held = createHeldPlays();
    const deps = {
      publish: (e: StreamEvent) => void sent.push(e),
      newId: () => `id-${++ids}`,
      now: () => time.clock.now().getTime(),
      words: createRunWords(cover),
      held,
      userAnimations: (id: string) => (id === third.id ? third : undefined),
    };
    const registry = createActionRegistry();
    registry.register(createAnimationAction(deps));
    const e = event(type, payload);
    startRun(
      { registry, clock: time.clock, schedule: time.schedule, logger: silentLogger, random: () => 0 },
      {
        runId: "run",
        tree: parseActionNode({ type: "action", action: "overlay.animation", params }),
        event: e,
        rule: { id: "r", name: "Rule", kind: "alert" },
        test: false,
        variables: eventVariables(e),
      },
    );
    const of = (t: string) => sent.filter((s) => s.type === t).map((s) => s.payload as Record<string, unknown>);
    return { time, cover, held, of };
  };

  it("changes an alert on screen where it stands when it is switched, and no more once it has gone", async () => {
    const h = played({ animation: "marquee-cheer" }, { user: viewer, bits: 250, message: "damn" });
    await h.time.advance(0);
    expect(h.of(ANIMATION_FEED_EVENTS.play)[0]).toMatchObject({ id: "id-1", variables: { user: "Damn_Dave", message: "damn" }, tag: null });
    h.cover.set(true);
    h.cover.set(true);
    expect(h.of(ANIMATION_FEED_EVENTS.words)).toEqual([{ id: "id-1", variables: { user: "A viewer", bits: "250", message: "****" }, tag: null }]);
    await h.time.advance(60_000);
    h.cover.set(false);
    expect(h.of(ANIMATION_FEED_EVENTS.words)).toHaveLength(1);

    const effect = played(
      { animation: "marquee-cheer", lane: "effects" },
      { messageId: "m", user: viewer, command: "hype", args: [], argsText: "" },
      "chat.command",
    );
    effect.cover.set(true);
    await effect.time.advance(0);
    expect(effect.of(ANIMATION_FEED_EVENTS.play)[0]).toMatchObject({ tag: { kind: "command", name: "A viewer", what: "!hype" } });
  });

  it("keeps the words of a play that stays on screen, for a page that connects later", async () => {
    const h = played({ animation: "my-third" }, { user: viewer, bits: 250, message: "" });
    await h.time.advance(5000);
    h.cover.set(true);
    expect(h.held.onScreen()).toMatchObject([{ id: "id-1", variables: { user: "A viewer" } }]);
    h.held.hide("my-third");
    await h.time.advance(10_000);
    h.cover.set(false);
    expect(h.of(ANIMATION_FEED_EVENTS.words)).toHaveLength(1);
  });
});
