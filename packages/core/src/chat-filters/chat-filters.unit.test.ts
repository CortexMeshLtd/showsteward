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
import { createChatFilters, type FilteredMessage } from "./chat-filters.js";

const KINDS = ["aggression", "bullying", "disability", "misogyny", "race_ethnicity_or_religion", "sex_based_terms", "sexuality_sex_or_gender", "swearing"];
const ALL: TwitchFeature[] = ["moderation", "blocked-terms", "blocked-terms-manage", "automod-settings"];
const oops = (code: "missing-permission" | "twitch-unavailable" | "request-failed", over: { status?: number; feature?: TwitchFeature } = {}) =>
  new TwitchApiError(code, code, { slot: "broadcaster", ...over });

async function setup(options: { features?: TwitchFeature[]; automod?: number; terms?: string[] } = {}) {
  const time = createFakeTime();
  const fs = createMemoryFileSystem();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [chatFiltersArea, familyFriendlyArea], fs });
  await settings.open();
  let channel: string | null = "1001";
  const features = new Set(options.features ?? ALL);
  const twitch = {
    automod: (options.automod ?? 1) as number | number[],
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
  const updates: ChatCaught[] = [];
  const allowed: [string, string][] = [];
  const forgot: number[] = [];
  const noted: ChatCaught[] = [];
  const timeouts: unknown[] = [];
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
      add: () => undefined,
      update: (caught) => void updates.push(caught),
      allowed: (id, by) => void allowed.push([id, by]),
      forget: (before) => void forgot.push(before),
      allowedByHand: () => false,
    },
    moderate: async (params) => {
      timeouts.push(params);
      if (params.action === "timeout") await slow;
      return moderation;
    },
    say: () => Promise.resolve(),
    note: (caught) => void noted.push(caught),
    noteFlood: () => undefined,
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
    updates,
    allowed,
    noted,
    timeouts,
    states,
    forgot,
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
    async chat(text: string, who: { name?: string; id?: string; roles?: ViewerRole[] } = {}): Promise<boolean> {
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
  it("counts and deletes a message once when Twitch sends it twice", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    expect(await h.chat("see imgur.com/a", { id: "x1" })).toBe(true);
    expect(await h.chat("see imgur.com/a", { id: "x1" })).toBe(true);
    expect([h.twitch.deleted, h.filters.state().caught.total]).toEqual([["x1"], 1]);
  });

  it("leaves VIPs alone when asked to, and not subscribers with them", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true }, leaveAlone: { vips: true } });
    expect(await h.chat("imgur.com/a", { roles: ["vip"] })).toBe(false);
    expect(await h.chat("imgur.com/a", { roles: ["subscriber"] })).toBe(true);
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
  it("a permit for a minute runs out, and neither shortens nor uses up a permit for one link", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true, permitSeconds: 300 } });
    h.filters.permit("alexplays", "PixelWarden", "minute");
    h.filters.permit("alexplays", "Rookwood");
    expect(await h.chat("imgur.com/a", { id: "a" })).toBe(false);
    await h.time.advance(60_000);
    expect(await h.chat("imgur.com/e", { id: "e" })).toBe(false);
    expect(h.allowed).toEqual([
      ["a", "PixelWarden"],
      ["e", "Rookwood"],
    ]);
    expect(await h.chat("imgur.com/f")).toBe(true);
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
    expect(await h.filters.answer({ messageId: "x1", answer: "delete-again" })).toEqual({ ok: true, done: "Message deleted" });
    expect(h.filters.state().caught.newest[0]).toMatchObject({ status: "deleted", reason: null });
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

  it("puts a failed one right when somebody deletes it by hand", async () => {
    const h = await setup();
    await h.filters.save({ links: { on: true } });
    h.twitch.fail.set(
      "DELETE moderation/chat",
      Array.from({ length: 3 }, () => oops("twitch-unavailable")),
    );
    await h.chat("imgur.com/a", { id: "x2" });
    await h.time.advance(10_000);
    expect(last(h.noted)).toMatchObject({ messageId: "x2", status: "failed" });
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
  it("off again puts the level of swearing back, and leaves a word that was blocked before it", async () => {
    const h = await setup({ terms: ["spoiler", STRONGEST_WORDS[0]!] });
    await h.filters.save({ swearing: { level: "strong" } });
    await h.filters.setFamily({ on: true, level: "everything" });
    await h.time.settle();
    expect(h.filters.state().settings.swearing.level).toBe("everything");
    expect(h.twitch.terms).toHaveLength(STRONGEST_WORDS.length + 1);
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect(h.filters.state().settings.swearing.level).toBe("strong");
    expect(h.twitch.terms.map((t) => t.text).sort()).toEqual([STRONGEST_WORDS[0]!, "spoiler"].sort());
  });

  it("names the permission each part is waiting for, so that the page can ask for it", async () => {
    const h = await setup({ features: ["moderation", "blocked-terms"], automod: 2 });
    await h.filters.setFamily({ on: true });
    await h.time.settle();
    expect(h.status("automod").feature).toBe("automod-settings");
    expect(h.status("blocked-words").feature).toBe("blocked-terms-manage");
  });

  it("pressing it on and off quickly ends as it was left", async () => {
    const h = await setup();
    for (const on of [true, false, true]) void h.filters.setFamily({ on });
    await h.filters.setFamily({ on: false });
    await h.time.settle();
    expect([h.twitch.automod, h.twitch.terms, h.filters.state().settings.cover]).toEqual([1, [], false]);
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

  it("a filter switched off and on again by hand since is the streamer's: it stays", async () => {
    const h = await setup();
    await h.filters.setFamily({ on: true });
    await h.filters.save({ links: { on: false } });
    await h.filters.save({ links: { on: true } });
    await h.filters.setFamily({ on: false });
    expect(h.filters.state().settings).toMatchObject({ capitals: { on: false }, links: { on: true } });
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
});

describe("on stream (O-23), and trying a message", () => {
  it("covers what ShowSteward says in chat by itself, and leaves the links in it working", async () => {
    const h = await setup();
    const said = "Bastard good stream. Clips: https://example.com/bastard-best, www.example.net/bastard and bastard.gg/x you bastard";
    expect(h.filters.cover.reply(said)).toBe(said);
    await h.filters.save({ cover: true });
    expect(h.filters.cover.reply(said)).toBe("**** good stream. Clips: https://example.com/bastard-best, www.example.net/bastard and bastard.gg/x you ****");
    expect(h.filters.cover.reply("!commands list")).toBe("!commands list");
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
