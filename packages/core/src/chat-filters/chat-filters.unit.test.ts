/**
 * The chat filters end to end (S-34 to S-36, D-40; decision record 54) with a fake Twitch that keeps
 * AutoMod's level and the list of blocked words, real settings in memory, and fake time.
 */
import type { ChatCaught, ChatFiltersState, StreamEvent, TwitchFeature, ViewerRole } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createBlockedTerms } from "../blocked-terms/index.js";
import { TwitchApiError, type HelixRequest, type HelixResponse } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { STRONGEST_WORDS } from "../words/index.js";
import { chatFiltersArea, familyFriendlyArea } from "./area.js";
import { createChatFilters, MAX_WAITING, type CaughtLine, type FilteredMessage } from "./chat-filters.js";

const KINDS = ["aggression", "bullying", "disability", "misogyny", "race_ethnicity_or_religion", "sex_based_terms", "sexuality_sex_or_gender", "swearing"];
const ALL: TwitchFeature[] = ["moderation", "blocked-terms", "blocked-terms-manage", "automod-settings"];
const oops = (code: "missing-permission" | "twitch-unavailable" | "request-failed", over: { status?: number; feature?: TwitchFeature } = {}) =>
  new TwitchApiError(code, code, { slot: "broadcaster", ...over });

async function setup(options: { features?: TwitchFeature[]; connected?: boolean; automod?: number | number[]; terms?: string[] } = {}) {
  const time = createFakeTime();
  const fs = createMemoryFileSystem();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [chatFiltersArea, familyFriendlyArea], fs });
  await settings.open();
  let channel: string | null = options.connected === false ? null : "1001";
  const features = new Set(options.features ?? ALL);
  const twitch = {
    automod: options.automod ?? 1,
    terms: (options.terms ?? []).map((text, i) => ({
      id: `t${i}`,
      text,
      moderator_id: "1001",
      created_at: "2026-12-01T10:00:00Z",
      expires_at: null as string | null,
    })),
    deleted: [] as string[],
    /** Thrown by the next requests to a path, in order. */
    fail: new Map<string, (Error | undefined)[]>(),
    calls: [] as HelixRequest[],
  };
  let termId = 100;
  const answer = (req: HelixRequest): unknown => {
    const key = `${req.method ?? "GET"} ${req.path}`;
    twitch.calls.push(req);
    if (req.feature && !features.has(req.feature)) throw oops("missing-permission", { feature: req.feature });
    const problem = twitch.fail.get(key)?.shift();
    if (problem) throw problem;
    const q = req.query ?? {};
    switch (key) {
      case "GET moderation/automod/settings": {
        const levels = Array.isArray(twitch.automod) ? twitch.automod : KINDS.map(() => twitch.automod);
        return { data: [{ overall_level: Array.isArray(twitch.automod) ? null : twitch.automod, ...Object.fromEntries(KINDS.map((k, i) => [k, levels[i]])) }] };
      }
      case "PUT moderation/automod/settings": {
        const body = req.body as Record<string, number>;
        // Never both, and one left out becomes 0.
        if ("overall_level" in body) expect(Object.keys(body)).toEqual(["overall_level"]);
        twitch.automod = "overall_level" in body ? body.overall_level : KINDS.map((k) => body[k] ?? 0);
        return { data: [] };
      }
      case "GET moderation/blocked_terms":
        return { data: twitch.terms.map((t) => ({ ...t })) };
      case "POST moderation/blocked_terms": {
        const term = {
          id: `t${termId++}`,
          text: (req.body as { text: string }).text,
          moderator_id: "1001",
          created_at: "2026-12-20T10:00:00Z",
          expires_at: null,
        };
        twitch.terms.push(term);
        return { data: [term] };
      }
      case "DELETE moderation/blocked_terms":
        twitch.terms = twitch.terms.filter((t) => t.id !== q.id);
        return null;
      case "DELETE moderation/chat":
        twitch.deleted.push(String(q.message_id));
        return null;
      case "GET users":
        return { data: [{ display_name: "PixelWarden" }] };
      default:
        throw new Error(`no answer for ${key}`);
    }
  };
  const helix = {
    request: <T>(_slot: unknown, req: HelixRequest): Promise<HelixResponse<T>> => Promise.resolve().then(() => ({ status: 200, body: answer(req) as T })),
  };
  const blockedTerms = createBlockedTerms({
    helix,
    broadcasterId: () => channel,
    permitted: () => features.has("blocked-terms"),
    onChange: () => filters.blockedWordsChanged(),
    clock: time.clock,
    logger: silentLogger,
  });
  const panel: CaughtLine[] = [];
  const updates: ChatCaught[] = [];
  const allowed: [string, string][] = [];
  const held = new Set<string>();
  const forgot: number[] = [];
  const said: string[] = [];
  const noted: ChatCaught[] = [];
  const timeouts: unknown[] = [];
  let floods = 0;
  /** While set, Twitch has not answered a time-out yet. */
  let slow: Promise<void> | null = null;
  let moderation: { ok: true; done: string } | { ok: false; reason: string; feature: null } = { ok: true, done: "Done" };
  const filters = createChatFilters({
    settings,
    helix,
    blockedTerms,
    channelId: () => channel,
    hasFeature: (f) => features.has(f),
    usualSites: () => ["youtube.com", "twitch.tv/comedymonkey"],
    permitCommand: () => ({ on: true, clash: null }),
    panel: {
      add: (line) => void panel.push(line),
      update: (caught) => void updates.push(caught),
      allowed: (id, by) => void allowed.push([id, by]),
      forget: (before) => void forgot.push(before),
      allowedByHand: (id) => held.has(id),
    },
    moderate: async (params) => {
      timeouts.push(params);
      if (params.action === "timeout") await slow;
      return moderation;
    },
    say: (text) => {
      said.push(text);
      return Promise.resolve();
    },
    note: (caught) => void noted.push(caught),
    noteFlood: () => void floods++,
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
  });
  const states: ChatFiltersState[] = [];
  filters.subscribe((s) => void states.push(s));
  filters.start();
  await time.settle();
  let n = 0;
  return {
    time,
    settings,
    twitch,
    filters,
    panel,
    updates,
    allowed,
    held,
    said,
    noted,
    timeouts,
    states,
    features,
    forgot,
    floods: () => floods,
    /** Time-outs are not answered until the function it gives back is called. */
    slowTimeouts(): () => void {
      let done = (): void => undefined;
      slow = new Promise((resolve) => void (done = resolve));
      return () => {
        slow = null;
        done();
      };
    },
    /** Messages that arrive together: nothing is dealt with in between. */
    async burst(messages: readonly { text: string; name: string; id: string }[]): Promise<void> {
      for (const { text, name, id } of messages)
        filters.check(
          { messageId: id, text, user: { id: `u-${name}`, login: name, displayName: name, roles: [] } } as unknown as FilteredMessage,
          time.clock.now().getTime(),
        );
      await time.settle();
    },
    status: (id: string) => filters.state().family.parts.find((p) => p.id === id)!,
    signIn: (id: string | null) => {
      channel = id;
      filters.twitchChanged();
      return time.settle();
    },
    /** Twitch refuses from now on: a time-out, and undoing one. */
    refuseTimeouts: (reason = "Twitch does not allow alexplays to be timed out.") => void (moderation = { ok: false, reason, feature: null }),
    /** A viewer's message; true when it was caught. */
    async chat(text: string, who: { name?: string; roles?: ViewerRole[]; id?: string } = {}): Promise<boolean> {
      const name = who.name ?? "alexplays";
      const message = {
        messageId: who.id ?? `m${++n}`,
        text,
        user: { id: `u-${name}`, login: name.toLowerCase(), displayName: name, roles: who.roles ?? [] },
      } as unknown as FilteredMessage;
      const hit = filters.check(message, time.clock.now().getTime());
      await time.settle();
      return hit;
    },
  };
}
const last = <T>(list: readonly T[]): T => list.at(-1)!;

describe("a message", () => {
  it("is left alone with everything off, and deleted at once with the filter on", async () => {
    const h = await setup();
    expect(await h.chat("see imgur.com/a")).toBe(false);
    await h.filters.save({ links: { on: true } });
    expect(await h.chat("see imgur.com/a", { id: "x1" })).toBe(true);
    expect(h.twitch.deleted).toEqual(["x1"]);
    expect(h.panel[0]).toMatchObject({ text: "see imgur.com/a", caught: { messageId: "x1", filter: "links", site: "imgur.com", status: "deleting" } });
    expect(last(h.updates)).toMatchObject({ messageId: "x1", status: "deleted", timeoutSeconds: 0 });
    expect(h.said).toEqual(["@alexplays, links aren't allowed here. Ask a mod first."]);
    // Twitch sends one twice sometimes: it is neither counted nor deleted again.
    expect(await h.chat("see imgur.com/a", { id: "x1" })).toBe(true);
    expect([h.twitch.deleted.length, h.filters.state().caught.total]).toEqual([1, 1]);
  });

  it("1st time deleted, 2nd a minute's time-out, after that ten; each viewer by themselves, over all the filters, until the next stream", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, capitals: { on: true } });
    await h.chat("imgur.com/a");
    await h.chat("THIS IS VERY LOUD INDEED");
    await h.chat("imgur.com/b", { name: "mossy_owl" });
    await h.time.advance(61_000);
    await h.chat("imgur.com/c");
    await h.time.advance(601_000);
    await h.chat("imgur.com/d");
    expect(h.timeouts).toMatchObject([
      { action: "timeout", user: { id: "u-alexplays" }, seconds: 60 },
      { action: "timeout", user: { id: "u-alexplays" }, seconds: 600 },
      { action: "timeout", user: { id: "u-alexplays" }, seconds: 600 },
    ]);
    expect(h.noted.map((c) => c.timeoutSeconds)).toEqual([0, 60, 0, 600, 600]);
    h.filters.newStream();
    await h.chat("imgur.com/e");
    expect(h.timeouts).toHaveLength(3);
    expect(h.filters.state().caught).toMatchObject({ total: 1 });
    expect(h.filters.state().caught.newest).toHaveLength(1);
  });

  it("leaves alone the streamer, mods, its own messages and what a person let through AutoMod; VIPs and subscribers when asked", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    expect(await h.chat("imgur.com/a", { roles: ["broadcaster"] })).toBe(false);
    expect(await h.chat("imgur.com/a", { roles: ["moderator"] })).toBe(false);
    expect(await h.chat("imgur.com/a", { roles: ["vip"], name: "vee" })).toBe(true);
    h.held.add("held-1");
    expect(await h.chat("imgur.com/a", { id: "held-1" })).toBe(false);
    await h.filters.save({ leaveAlone: { vips: true } });
    expect(await h.chat("imgur.com/a", { roles: ["vip"], name: "vee" })).toBe(false);
    expect(await h.chat("imgur.com/a", { roles: ["subscriber"], name: "sue" })).toBe(true);
  });

  it("says why at most every 30 seconds, every time or never, and never repeats a name that is a swear word", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    await h.chat("imgur.com/a", { name: "a1" });
    await h.chat("imgur.com/a", { name: "a2" });
    expect(h.said).toHaveLength(1);
    await h.time.advance(30_000);
    await h.chat("imgur.com/a", { name: "a3" });
    expect(h.said).toHaveLength(2);
    await h.filters.save({ sayWhy: "always" });
    await h.chat("imgur.com/a", { name: "a4" });
    await h.chat("imgur.com/a", { name: "Arsehole_Al" });
    expect(h.said).toHaveLength(3);
    await h.filters.save({ sayWhy: "never" });
    await h.chat("imgur.com/a", { name: "a5" });
    expect(h.said).toHaveLength(3);
  });
});

describe("many at once", () => {
  const from = (name: string, count: number, prefix = name) =>
    Array.from({ length: count }, (_, i) => ({ text: `imgur.com/${i}`, name, id: `${prefix}-${i}` }));

  it("thirty from one viewer are one deletion and one time-out, the longest they earned", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [0, 60, 600] });
    await h.burst(from("spammer", 30));
    expect(h.twitch.deleted.length).toBeGreaterThan(0);
    expect(h.twitch.deleted.length).toBeLessThanOrEqual(2);
    expect(h.timeouts.length).toBeLessThanOrEqual(2);
    expect(last(h.timeouts)).toMatchObject({ action: "timeout", seconds: 600 });
    const { total, newest } = h.filters.state().caught;
    expect(total).toBe(30);
    expect(newest.length).toBeGreaterThan(0);
    expect(newest.every((c) => c.status === "deleted")).toBe(true);
  });

  it("a shorter time-out never comes after a longer one", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [600, 60, 60] });
    const answered = h.slowTimeouts();
    await h.burst(from("alex", 1));
    await h.burst(from("alex", 2, "more"));
    answered();
    await h.time.settle();
    expect(h.timeouts).toMatchObject([{ seconds: 600 }]);
  });

  it("a mod's longer time-out is not cut short", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 60, 60] });
    h.filters.heard({
      id: "e",
      type: "twitch.ban",
      source: "twitch",
      timestamp: 0,
      payload: { user: { id: "u-alex" }, reason: "rude", permanent: false, durationSeconds: 3600 },
    });
    await h.burst(from("alex", 1));
    expect(h.timeouts).toEqual([]);
  });

  it("'Undo time-out' holds for what they wrote before it was pressed, also while the time-out is on its way", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 600, 600] });
    const answered = h.slowTimeouts();
    await h.burst(from("alex", 3));
    const undone = h.filters.answer({ messageId: "alex-0", answer: "undo-timeout" });
    await h.time.settle();
    answered();
    expect(await undone).toEqual({ ok: true, done: "alex can chat again" });
    await h.time.settle();
    expect(h.timeouts.map((t) => (t as { action: string }).action)).toEqual(["timeout", "untimeout"]);
  });

  it("more than can be deleted one by one are left, which is said once, and one at a time again afterwards", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    const all = Array.from({ length: MAX_WAITING + 100 }, (_, i) => ({ text: "imgur.com/a", name: `bot${i}`, id: `b${i}` }));
    await h.burst(all);
    const { newest } = h.filters.state().caught;
    expect(newest[0]).toMatchObject({ status: "failed", flood: true, feature: null });
    expect(h.twitch.deleted.length).toBeGreaterThanOrEqual(MAX_WAITING);
    expect(h.twitch.deleted.length).toBeLessThan(all.length);
    expect(h.floods()).toBe(1);
    expect(h.noted.some((c) => c.flood)).toBe(false);
    await h.chat("imgur.com/a", { id: "later" });
    expect(last(h.twitch.deleted)).toBe("later");
    // The chat panel's "Try again" deletes one that was left.
    expect(await h.filters.answer({ messageId: newest[0]!.messageId, answer: "delete-again" })).toMatchObject({ ok: true });
    await h.burst(all.map((m) => ({ ...m, id: `again-${m.id}` })));
    expect(h.floods()).toBe(1);
  });

  it("another channel signed in: what waited is dropped, and its viewers and list are forgotten", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 60, 60] });
    const answered = h.slowTimeouts();
    await h.burst(Array.from({ length: 10 }, (_, i) => ({ text: "imgur.com/a", name: `v${i}`, id: `v${i}` })));
    expect(h.twitch.deleted).toHaveLength(4);
    await h.signIn("2002");
    answered();
    await h.time.settle();
    expect(h.twitch.deleted).toHaveLength(4);
    expect(h.timeouts).toHaveLength(4);
    expect(h.noted).toEqual([]);
    expect(h.filters.state().caught).toEqual({ total: 0, newest: [] });
    expect(h.filters.said("v0")).toBeNull();
    expect(last(h.forgot)).toBe(Infinity);
  });
});

describe("links let through", () => {
  it("!permit lets one link through, for a minute, whoever it is typed for", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, capitals: { on: true } });
    h.filters.permit("@AlexPlays", "PixelWarden");
    expect(await h.chat("hello first")).toBe(false);
    expect(await h.chat("imgur.com/a", { id: "ok" })).toBe(false);
    expect(h.allowed).toEqual([["ok", "PixelWarden"]]);
    expect(await h.chat("imgur.com/b")).toBe(true);
    h.filters.permit("alexplays", "PixelWarden");
    await h.time.advance(60_000);
    expect(await h.chat("imgur.com/c")).toBe(true);
    // The other filters still look.
    h.filters.permit("alexplays", "PixelWarden");
    expect(await h.chat("LOOK AT THIS RIGHT NOW imgur.com/d")).toBe(true);
    expect(h.filters.state().caught.newest[0]).toMatchObject({ filter: "capitals" });
  });

  it("a permit for a minute lets any number of links through, then runs out, and leaves a permit for one link unused", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true, permitSeconds: 300 }, capitals: { on: true } });
    h.filters.permit("alexplays", "PixelWarden", "minute");
    // A !permit meanwhile neither shortens it nor is used up by it.
    h.filters.permit("alexplays", "Rookwood");
    for (const id of ["a", "b", "c"]) expect(await h.chat(`imgur.com/${id}`, { id })).toBe(false);
    expect(h.allowed).toEqual([
      ["a", "PixelWarden"],
      ["b", "PixelWarden"],
      ["c", "PixelWarden"],
    ]);
    expect(await h.chat("LOOK AT THIS RIGHT NOW imgur.com/d")).toBe(true);
    await h.time.advance(60_000);
    expect(await h.chat("imgur.com/e", { id: "e" })).toBe(false);
    expect(h.allowed.at(-1)).toEqual(["e", "Rookwood"]);
    expect(await h.chat("imgur.com/f")).toBe(true);
  });

  it("a new stream ends a permit for a minute", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    h.filters.permit("alexplays", "PixelWarden", "minute");
    h.filters.newStream();
    expect(await h.chat("imgur.com/a")).toBe(true);
  });

  it("'Let them post it' does the same and takes the count back; 'Always allow' adds the site to the list shown", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    await h.chat("imgur.com/a", { id: "x1" });
    expect(await h.filters.answer({ messageId: "x1", answer: "let-through" })).toEqual({ ok: true, done: "alexplays can post one link in the next minute" });
    expect(await h.chat("imgur.com/a", { id: "x2" })).toBe(false);
    expect(h.allowed).toEqual([["x2", "you"]]);
    await h.chat("imgur.com/a", { id: "x3" });
    expect(h.timeouts).toHaveLength(0);
    expect(await h.filters.answer({ messageId: "x3", answer: "allow-site" })).toMatchObject({ ok: true });
    expect(h.filters.state().settings.links.sites).toEqual(["youtube.com", "twitch.tv/comedymonkey", "imgur.com"]);
    expect(await h.chat("imgur.com/a")).toBe(false);
    expect(await h.filters.answer({ messageId: "gone", answer: "let-through" })).toMatchObject({ ok: false });
  });

  it("refuses something that is not a site, and keeps the rest as it was", async () => {
    const h = await setup();
    await expect(h.filters.save({ links: { on: true, sites: ["imgur.com", "nope"] } })).rejects.toThrow('"nope" is not a site');
    expect(h.filters.state().settings.links).toMatchObject({ on: false, sites: ["youtube.com", "twitch.tv/comedymonkey"] });
    await h.filters.save({ links: { sites: ["https://www.imgur.com/", "IMGUR.com"] } });
    expect(h.filters.state().settings.links.sites).toEqual(["imgur.com"]);
  });
});

describe("when Twitch does not do it", () => {
  it("tries again when Twitch does not answer, then says so, and 'Try again' works", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    h.twitch.fail.set("DELETE moderation/chat", [oops("twitch-unavailable"), oops("twitch-unavailable"), oops("twitch-unavailable")]);
    await h.chat("imgur.com/a", { id: "x1" });
    await h.time.advance(10_000);
    expect(last(h.updates)).toMatchObject({ status: "failed", reason: "Twitch didn't answer.", feature: null });
    expect(last(h.noted)).toMatchObject({ status: "failed" });
    expect(h.said).toEqual([]);
    expect(await h.filters.answer({ messageId: "x1", answer: "delete-again" })).toEqual({ ok: true, done: "Message deleted" });
    expect(h.filters.state().caught.newest[0]).toMatchObject({ status: "deleted", reason: null });
  });

  it("one that is gone already counts as deleted", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    h.twitch.fail.set("DELETE moderation/chat", [oops("request-failed", { status: 404 })]);
    await h.chat("imgur.com/a");
    expect(last(h.updates)).toMatchObject({ status: "deleted" });
  });

  it("without the permission the state says so once, and Activity is not filled", async () => {
    const h = await setup({ features: [] });
    await h.filters.save({ links: { on: true } });
    await h.chat("imgur.com/a");
    expect(h.filters.state().needs).toBe("moderation");
    expect(last(h.updates)).toMatchObject({ status: "failed", feature: "moderation" });
    expect(h.noted).toEqual([]);
  });

  it("a time-out that was refused is not claimed; undoing one that ended is done", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 60, 60] });
    h.refuseTimeouts();
    await h.chat("imgur.com/a");
    expect(last(h.noted)).toMatchObject({ status: "deleted", timeoutSeconds: 0 });

    const other = await setup();
    await other.filters.save({ links: { on: true }, steps: [60, 60, 60] });
    await other.chat("imgur.com/a", { id: "x1" });
    const undo = () => other.filters.answer({ messageId: "x1", answer: "undo-timeout" });
    const line = () => other.filters.state().caught.newest[0];
    // Any other refusal is passed on, and the time-out stands.
    other.refuseTimeouts("Someone else is changing alexplays's ban at this moment. Try again.");
    expect(await undo()).toEqual({ ok: false, reason: "Someone else is changing alexplays's ban at this moment. Try again.", feature: null });
    expect(line()).toMatchObject({ timeoutSeconds: 60, timeoutUndone: false });
    // It had run out, or a mod ended it.
    other.refuseTimeouts("alexplays is not timed out.");
    expect(await undo()).toEqual({ ok: true, done: "alexplays can chat again" });
    expect(line()).toMatchObject({ timeoutSeconds: 60, timeoutUndone: true });
  });
});

describe("what Activity shows of a caught message (D-40)", () => {
  const event = (type: string, payload: unknown) => ({ id: "e", type, source: "twitch", timestamp: 0, payload }) as StreamEvent;
  const ban = (reason: string, permanent = false) =>
    event("twitch.ban", { user: { id: "u-alexplays" }, moderator: null, reason, permanent, durationSeconds: 60 });

  it("keeps what it said for 'Show it', a day at most", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    await h.chat("see imgur.com/a", { id: "x1" });
    expect(h.filters.said("x1")).toBe("see imgur.com/a");
    expect(h.filters.said("other")).toBeNull();
    await h.time.advance(25 * 60 * 60_000);
    expect(h.filters.said("x1")).toBeNull();
  });

  it("knows Twitch's word of its own deletions and time-outs from a mod's", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 60, 60] });
    expect(h.filters.heard(ban("Chat filter: a link"))).toBe(false);
    await h.time.advance(60_000);
    await h.chat("imgur.com/a", { id: "x1" });
    expect(h.filters.heard(event("chat.message.deleted", { messageId: "x1", user: { id: "u-alexplays" } }))).toBe(true);
    expect(h.filters.heard(event("chat.message.deleted", { messageId: "other", user: { id: "u-alexplays" } }))).toBe(false);
    expect(h.filters.heard(ban("Chat filter: a link"))).toBe(true);
    expect(h.filters.heard(event("chat.user.cleared", { user: { id: "u-alexplays" } }))).toBe(true);
    expect(h.filters.heard(event("chat.user.cleared", { user: { id: "u-someone" } }))).toBe(false);
    // A mod's own, straight after.
    expect(h.filters.heard(ban("being rude"))).toBe(false);
    expect(h.filters.heard(ban("Chat filter: a link", true))).toBe(false);
    await h.time.advance(60_000);
    expect(h.filters.heard(ban("Chat filter: a link"))).toBe(false);
  });

  it("puts a failed one right when 'Try again' works, or when somebody deletes it by hand", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    const refuse = () =>
      h.twitch.fail.set(
        "DELETE moderation/chat",
        Array.from({ length: 3 }, () => oops("twitch-unavailable")),
      );
    refuse();
    await h.chat("imgur.com/a", { id: "x1" });
    await h.time.advance(10_000);
    await h.filters.answer({ messageId: "x1", answer: "delete-again" });
    expect(h.noted.map((c) => [c.messageId, c.status])).toEqual([
      ["x1", "failed"],
      ["x1", "deleted"],
    ]);
    refuse();
    await h.chat("imgur.com/a", { id: "x2" });
    await h.time.advance(10_000);
    expect(h.filters.heard(event("chat.message.deleted", { messageId: "x2", user: { id: "u-alexplays" } }))).toBe(true);
    expect(last(h.updates)).toMatchObject({ messageId: "x2", status: "deleted", reason: null });
    expect(last(h.noted)).toMatchObject({ messageId: "x2", status: "deleted" });
  });

  it("undoing a time-out ends it on that viewer's earlier lines too, and on nobody else's", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, steps: [60, 600, 600] });
    await h.chat("imgur.com/a", { id: "x1" });
    await h.chat("imgur.com/b", { id: "x2" });
    await h.chat("imgur.com/c", { id: "y1", name: "mossy_owl" });
    await h.filters.answer({ messageId: "x2", answer: "undo-timeout" });
    expect(h.filters.state().caught.newest.map((c) => [c.messageId, c.timeoutUndone])).toEqual([
      ["y1", false],
      ["x2", true],
      ["x1", true],
    ]);
  });
});

describe("family friendly (S-34)", () => {
  it("turns everything on, and off again puts each back as it was", async () => {
    const h = await setup({ automod: 1, terms: ["spoiler", STRONGEST_WORDS[0]!] });
    await h.filters.save({ links: { on: true }, swearing: { level: "strong" } });
    await h.filters.setFamily({ on: true, level: "everything" });
    await h.time.settle();
    const on = h.filters.state();
    expect([on.settings.swearing.on, on.settings.links.on, on.settings.capitals.on, on.settings.emotes.on, on.settings.cover]).toEqual([
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(on.settings.swearing.level).toBe("everything");
    expect(on.family.parts.map((p) => p.status)).toEqual(["done", "done", "done", "done"]);
    expect(h.twitch.automod).toBe(3);
    expect(on.automod).toMatchObject({ level: 3, before: 1 });
    expect(h.twitch.terms).toHaveLength(STRONGEST_WORDS.length + 1);
    expect(on.blockedWords).toMatchObject({ own: 2, family: STRONGEST_WORDS.length - 1 });

    await h.filters.setFamily({ on: false });
    await h.time.settle();
    const off = h.filters.state();
    expect([off.settings.swearing.on, off.settings.links.on, off.settings.capitals.on, off.settings.cover, off.settings.swearing.level]).toEqual([
      false,
      true,
      false,
      false,
      "strong",
    ]);
    expect(off.family).toMatchObject({ on: false });
    expect(off.family.parts.map((p) => p.status)).toEqual(["off", "off", "off", "off"]);
    expect(h.twitch.automod).toBe(1);
    // Only the words it added itself are taken off: the one there before stays.
    expect(h.twitch.terms.map((t) => t.text).sort()).toEqual([STRONGEST_WORDS[0]!, "spoiler"].sort());
  });

  it("leaves filters that came back from a backup as they are", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: false }, capitals: { on: false } });
    const [backup] = await h.settings.backupNow();
    await h.filters.save({ links: { on: true }, capitals: { on: true } });
    await h.filters.setFamily({ on: true });
    await h.settings.restoreBackups([backup!]);
    await h.time.settle();
    await h.filters.setFamily({ on: false });
    expect(h.filters.state().settings).toMatchObject({ links: { on: false }, capitals: { on: false } });
  });

  it("leaves what was changed since as it is", async () => {
    const h = await setup({ automod: 0 });
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    await h.filters.save({ capitals: { on: false } });
    expect(h.status("filters").status).toBe("changed");
    await h.filters.save({ capitals: { on: true } });
    await h.filters.setAutomod(4);
    expect(h.status("automod").status).toBe("done");
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.filters.state().settings.capitals.on).toBe(true);
    expect(h.filters.state().settings.emotes.on).toBe(false);
    expect(h.twitch.automod).toBe(4);
  });

  it("says when AutoMod was made less strict or a word was taken off since, and puts each back on when asked", async () => {
    const h = await setup({ automod: 1 });
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    await h.filters.setAutomod(2);
    await h.filters.removeBlockedWord(h.twitch.terms[0]!.id);
    expect([h.status("automod").status, h.status("blocked-words").status]).toEqual(["changed", "changed"]);
    // The streamer's own change is never undone by itself: not when Twitch connects again.
    await h.signIn(null);
    await h.signIn("1001");
    expect(h.twitch.automod).toBe(2);
    expect(h.twitch.terms).toHaveLength(STRONGEST_WORDS.length - 1);
    h.twitch.fail.set("PUT moderation/automod/settings", [oops("twitch-unavailable")]);
    await h.filters.retryFamily("automod");
    await h.filters.retryFamily("blocked-words");
    await h.time.settle();
    expect([h.status("automod").status, h.status("blocked-words").status]).toEqual(["failed", "done"]);
    await h.filters.retryFamily("automod");
    await h.time.settle();
    expect(h.twitch.automod).toBe(3);
    expect(h.status("automod").status).toBe("done");
    expect(h.twitch.terms).toHaveLength(STRONGEST_WORDS.length);
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect([h.twitch.automod, h.twitch.terms]).toEqual([1, []]);
  });

  it("a filter put back on from the card is the switch's again, so switching that off takes it off; one changed by hand stays", async () => {
    const h = await setup();
    await h.filters.setFamily({ on: true });
    await h.filters.save({ emotes: { on: false }, cover: false });
    expect([h.status("filters").status, h.status("cover").status]).toEqual(["changed", "changed"]);
    await h.filters.retryFamily("filters");
    await h.filters.retryFamily("cover");
    expect([h.status("filters").status, h.status("cover").status]).toEqual(["done", "done"]);
    await h.filters.save({ links: { on: false } });
    await h.filters.save({ links: { on: true } });
    await h.filters.setFamily({ on: false });
    expect(h.filters.state().settings).toMatchObject({ emotes: { on: false }, cover: false, capitals: { on: false }, links: { on: true } });
  });

  it("asks Twitch for AutoMod's level again when a page is opened, but not every time", async () => {
    const h = await setup({ automod: 1 });
    const asked = () => h.twitch.calls.filter((c) => c.path === "moderation/automod/settings").length;
    const before = asked();
    // Changed on Twitch's own page.
    h.twitch.automod = 4;
    h.filters.opened();
    await h.time.settle();
    expect(asked()).toBe(before);
    await h.time.advance(31_000);
    h.filters.opened();
    h.filters.opened();
    await h.time.settle();
    expect(asked()).toBe(before + 1);
    expect(h.filters.state().automod.level).toBe(4);
  });

  it("never makes AutoMod less strict: level 4 stays, and a mix has each kind raised to 3", async () => {
    const strict = await setup({ automod: 4 });
    await strict.filters.setFamily({ on: true });
    await strict.time.settle();
    expect(strict.twitch.automod).toBe(4);
    expect(strict.filters.state().automod).toMatchObject({ level: 4, before: null });
    const mix = await setup({ automod: [0, 1, 2, 3, 4, 0, 0, 4] });
    await mix.filters.setFamily({ on: true });
    await mix.time.settle();
    expect(mix.twitch.automod).toEqual([3, 3, 3, 3, 4, 3, 3, 4]);
    expect(mix.filters.state().automod).toMatchObject({ level: "mix", before: "mix" });
    await mix.filters.setFamily({ on: false });
    await mix.time.settle();
    expect(mix.twitch.automod).toEqual([0, 1, 2, 3, 4, 0, 0, 4]);
  });

  it("says what Twitch has not allowed, and does it as soon as it has", async () => {
    const h = await setup({ features: ["moderation", "blocked-terms"], automod: 2 });
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    expect(h.status("automod")).toMatchObject({ status: "failed", feature: "automod-settings" });
    expect(h.status("blocked-words")).toMatchObject({ status: "failed", feature: "blocked-terms-manage" });
    expect(h.status("cover").status).toBe("done");
    h.features.add("automod-settings");
    h.features.add("blocked-terms-manage");
    h.filters.twitchChanged();
    await h.time.settle();
    expect(h.status("automod").status).toBe("done");
    expect(h.status("blocked-words").status).toBe("done");
    expect(h.twitch.automod).toBe(3);
  });

  it("carries on after stopping half way, and puts back only what it did", async () => {
    const h = await setup({ automod: 2, terms: ["spoiler"] });
    h.twitch.fail.set("POST moderation/blocked_terms", [undefined, undefined, oops("twitch-unavailable")]);
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    expect(h.status("blocked-words")).toMatchObject({ status: "failed", reason: "Twitch didn't answer. Try again." });
    expect(h.twitch.terms).toHaveLength(3);
    await h.filters.retryFamily("blocked-words");
    await h.time.settle();
    expect(h.status("blocked-words").status).toBe("done");
    expect(h.twitch.terms).toHaveLength(STRONGEST_WORDS.length + 1);
    h.twitch.fail.set("DELETE moderation/blocked_terms", [oops("twitch-unavailable")]);
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.filters.state().family).toMatchObject({ on: false });
    expect(h.status("blocked-words").status).toBe("failed");
    await h.filters.retryFamily("blocked-words");
    await h.time.settle();
    expect(h.twitch.terms.map((t) => t.text)).toEqual(["spoiler"]);
    expect(h.status("blocked-words").status).toBe("off");
  });

  it("what Twitch failed is done by itself a little later, switching on and off, and a refusal is not tried again", async () => {
    const h = await setup({ automod: 1 });
    const busy = (count: number) => Array.from({ length: count }, () => oops("twitch-unavailable"));
    h.twitch.fail.set("PUT moderation/automod/settings", busy(2));
    h.twitch.fail.set("POST moderation/blocked_terms", busy(1));
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    expect([h.status("automod").status, h.status("blocked-words").status]).toEqual(["failed", "failed"]);
    await h.time.advance(30_000);
    expect([h.status("automod").status, h.status("blocked-words").status]).toEqual(["failed", "done"]);
    await h.time.advance(60_000);
    expect([h.status("automod").status, h.twitch.automod]).toEqual(["done", 3]);
    h.twitch.fail.set("DELETE moderation/blocked_terms", busy(1));
    h.twitch.fail.set("PUT moderation/automod/settings", [oops("request-failed", { status: 400 })]);
    await h.filters.setFamily({ on: false });
    await h.time.advance(60 * 60_000);
    expect(h.twitch.terms).toEqual([]);
    expect([h.status("automod").status, h.twitch.automod]).toEqual(["failed", 3]);
  });

  it("a word it added that the streamer took off and put back is theirs: it stays when family friendly goes off", async () => {
    const h = await setup();
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    const { id, text } = h.twitch.terms[0]!;
    await h.filters.removeBlockedWord(id);
    await h.filters.addBlockedWord(text);
    const words = (await h.filters.listBlockedWords()).words!;
    expect(words.find((w) => w.text === text)?.from).toBe("you");
    expect(words.filter((w) => w.from === "family")).toHaveLength(STRONGEST_WORDS.length - 1);
    expect(h.status("blocked-words").status).toBe("done");
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.twitch.terms.map((t) => t.text)).toEqual([text]);
  });

  it("what was kept before Twitch's ids were still loads, and those words come off", async () => {
    const h = await setup({ terms: ["spoiler", STRONGEST_WORDS[0]!] });
    const old = { on: true, before: {}, twitch: { "1001": { automod: null, words: { added: [STRONGEST_WORDS[0]!], done: true } } } };
    await h.settings.set(familyFriendlyArea, familyFriendlyArea.parse(old));
    await h.filters.listBlockedWords();
    expect(h.filters.state().blockedWords).toMatchObject({ own: 1, family: 1 });
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.twitch.terms.map((t) => t.text)).toEqual(["spoiler"]);
  });

  it("works without Twitch for what is on stream, and does Twitch's part once connected, for that channel", async () => {
    const h = await setup({ connected: false, automod: 0 });
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    expect(h.filters.cover.on()).toBe(true);
    expect(h.status("automod").reason).toContain("Twitch is not connected");
    expect(h.twitch.calls).toEqual([]);
    await h.signIn("1001");
    expect(h.twitch.automod).toBe(3);
    expect(h.status("blocked-words").status).toBe("done");
  });

  it("pressing it on and off quickly ends as it was left", async () => {
    const h = await setup({ automod: 1 });
    void h.filters.setFamily({ on: true });
    void h.filters.setFamily({ on: false });
    void h.filters.setFamily({ on: true });
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.twitch.automod).toBe(1);
    expect(h.twitch.terms).toEqual([]);
    expect(h.filters.state().settings.cover).toBe(false);
  });
});

describe("blocked words (S-36)", () => {
  it("lists them with who added them, adds and takes off, and refuses what Twitch would", async () => {
    const h = await setup({ terms: ["spoiler"] });
    h.twitch.terms.push({ id: "t8", text: "mod word", moderator_id: "77", created_at: "2026-12-10T10:00:00Z", expires_at: null });
    h.twitch.terms.push({ id: "t9", text: "for now", moderator_id: "77", created_at: "2026-12-11T10:00:00Z", expires_at: "2099-01-01T00:00:00Z" });
    const list = await h.filters.listBlockedWords();
    expect(list.words?.map((w) => [w.text, w.from, w.by])).toEqual([
      ["for now", "automod", null],
      ["mod word", "mod", "PixelWarden"],
      ["spoiler", "you", null],
    ]);
    expect(await h.filters.addBlockedWord("  the   ending* ")).toMatchObject({ ok: true });
    expect(last(h.twitch.terms).text).toBe("the ending*");
    expect(await h.filters.addBlockedWord("SPOILER")).toEqual({ ok: false, reason: "That is on the list already.", feature: null });
    expect(await h.filters.addBlockedWord("a*")).toMatchObject({ ok: false });
    expect(await h.filters.addBlockedWord("sp*iler")).toMatchObject({ ok: false });
    expect(await h.filters.removeBlockedWord("t0")).toMatchObject({ ok: true });
    expect(h.twitch.terms.some((t) => t.text === "spoiler")).toBe(false);
  });

  it("says what is missing when it may not read or change them", async () => {
    const none = await setup({ features: [] });
    expect(await none.filters.listBlockedWords()).toMatchObject({ words: null, feature: "blocked-terms", changeNeeds: "blocked-terms-manage" });
    const read = await setup({ features: ["blocked-terms"] });
    expect(await read.filters.listBlockedWords()).toMatchObject({ words: [], changeNeeds: "blocked-terms-manage" });
    expect(await read.filters.addBlockedWord("spoiler")).toMatchObject({ ok: false, feature: "blocked-terms-manage" });
  });
});

describe("on stream (O-23), and trying a message", () => {
  it("covers words, and names with one, only while it is on; the channel's blocked words too", async () => {
    const h = await setup({ terms: ["spoiler*"] });
    await h.filters.listBlockedWords();
    expect(h.filters.cover.text("bastard spoilers")).toBe("bastard spoilers");
    expect(h.filters.cover.words()).toBeNull();
    await h.filters.save({ cover: true });
    expect(h.filters.cover.text("you bastard, spoilers here")).toBe("you ****, **** here");
    expect(h.filters.cover.name("Arsehole_Al")).toBe("A viewer");
    expect(h.filters.cover.name("tin_can_tom")).toBe("tin_can_tom");
    await h.filters.save({ swearing: { never: ["bastard"] } });
    expect(h.filters.cover.text("you bastard")).toBe("you bastard");
  });

  it("covers what ShowSteward says in chat by itself, and leaves the links in it working", async () => {
    const h = await setup();
    const said = "Bastard good stream. Clips: https://example.com/bastard-best, www.example.net/bastard and bastard.gg/x you bastard";
    expect(h.filters.cover.reply(said)).toBe(said);
    await h.filters.save({ cover: true });
    expect(h.filters.cover.reply(said)).toBe("**** good stream. Clips: https://example.com/bastard-best, www.example.net/bastard and bastard.gg/x you ****");
    expect(h.filters.cover.reply("!commands list")).toBe("!commands list");
  });

  it("says when something else is covered from now on, and not for a change that leaves it as it was", async () => {
    const h = await setup();
    await h.filters.listBlockedWords();
    let told = 0;
    const stop = h.filters.cover.subscribe(() => void told++);
    await h.filters.save({ swearing: { on: true } });
    await h.filters.addBlockedWord("spoiler");
    expect(told).toBe(0); // it is off: nothing is covered either way
    await h.filters.save({ cover: true });
    await h.filters.save({ links: { on: true } });
    expect(told).toBe(1);
    await h.filters.save({ swearing: { level: "strong" } });
    await h.filters.addBlockedWord("ending");
    expect(told).toBe(3);
    expect(h.filters.cover.parts(["the en", "ding"])).toEqual(["the ****", ""]);
    stop();
    await h.filters.save({ cover: false });
    expect(told).toBe(3);
  });

  it("says which filter would catch a message, also one that is off, and counts and sends nothing", async () => {
    const h = await setup();
    await h.filters.save({ capitals: { on: true } });
    expect(h.filters.tryMessage("see imgur.com/a")).toEqual({ filter: "links", because: "imgur.com/a", off: true });
    expect(h.filters.tryMessage("SEE THIS NOW EVERYBODY imgur.com/a")).toEqual({ filter: "capitals", because: null, off: false });
    expect(h.filters.tryMessage("SEE THIS NOW EVERYBODY imgur.com/a", "links")).toMatchObject({ filter: "links" });
    expect(h.filters.tryMessage("hello")).toEqual({ filter: null, because: null, off: false });
    expect([h.panel.length, h.twitch.deleted.length, h.said.length]).toEqual([0, 0, 0]);
  });

  it("tells windows of a flood in a few messages, not one for each", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    await h.time.advance(1_000);
    const before = h.states.length;
    for (let i = 0; i < 40; i++) await h.chat("imgur.com/a", { name: `v${i}` });
    await h.time.advance(1_000);
    expect(h.states.length - before).toBeLessThanOrEqual(2);
    expect(last(h.states).caught.total).toBe(40);
  });
});
