/**
 * Decision record 38's Twitch stream tools, with a fake Helix, the real bus and in-memory settings:
 * stream info (D-23) and its plain refusals, clips and markers, the four rule actions, the built-in
 * !title, !game, !clip and !marker, Twitch's creator goals in a goal bar, and what a title or
 * category change starts.
 */
import { eventCatalogue, drawnProps, type PlayerState, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus, eventVariables, oneTriggerMatches, parseRule, type ActionContext, type DeliveryMeta } from "../engine/index.js";
import { type HelixRequest } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createChannelMemory } from "../twitch-events/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { clipByOf, streamInfoActionDefinitions } from "./actions.js";
import { CHAT_COMMAND_REFUSAL } from "../chat/index.js";
import type { ForChat } from "../schedule/index.js";
import { ANSWER_WAIT_MS, builtinCommandsArea, createBuiltinCommands } from "./builtin-commands.js";
import { createTwitchGoals, withTwitchGoals } from "./goals.js";
import { createStreamInfo } from "./stream-info.js";

type Route = (req: HelixRequest) => unknown;

function setup(options: { live?: boolean; routes?: Record<string, Route>; permitted?: boolean } = {}) {
  const time = createFakeTime();
  const calls: HelixRequest[] = [];
  let live = options.live ?? true;
  const channel = {
    title: "Cosy builds",
    game_id: "509658",
    game_name: "Just Chatting",
    broadcaster_language: "en",
    tags: ["Cozy"],
    content_classification_labels: ["ProfanityVulgarity", "MatureGame"],
    is_branded_content: false,
  };
  const routes: Record<string, Route> = {
    "GET channels": () => ({ data: [channel] }),
    "PATCH channels": (req) => {
      const body = req.body as Record<string, unknown>;
      if (typeof body.title === "string") channel.title = body.title;
      if (typeof body.game_id === "string") {
        channel.game_id = body.game_id;
        channel.game_name = body.game_id === "27471" ? "Minecraft" : "Just Chatting";
      }
      return null;
    },
    "GET search/categories": (req) => ({
      data: [
        { id: "27471", name: "Minecraft" },
        { id: "509658", name: "Just Chatting" },
      ].filter((c) => c.name.toLowerCase().startsWith(String(req.query?.query).slice(0, 3).toLowerCase())),
    }),
    "POST clips": () => ({ data: [{ id: "CosyCreeperFalls", edit_url: "https://clips.twitch.tv/CosyCreeperFalls/edit" }] }),
    "GET clips": () =>
      calls.filter((c) => c.path === "clips" && (c.method ?? "GET") === "GET").length >= 2 ? { data: [{ id: "CosyCreeperFalls" }] } : { data: [] },
    "POST streams/markers": () => ({ data: [{ position_seconds: 11527 }] }),
    ...options.routes,
  };
  const helix = {
    request: <T>(_slot: string, req: HelixRequest) => {
      calls.push(req);
      const route = routes[`${req.method ?? "GET"} ${req.path}`];
      if (!route) return Promise.reject(new Error(`no route ${req.path}`));
      try {
        return Promise.resolve({ status: 200, body: route(req) as T });
      } catch (err) {
        return Promise.reject(err as Error);
      }
    },
  };
  const memory = createChannelMemory();
  const signedIn = { id: "1001" };
  const info = createStreamInfo({
    helix,
    broadcasterId: () => signedIn.id,
    hasFeature: () => options.permitted ?? true,
    live: () => live,
    memory,
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
  });
  return { time, calls, info, memory, channel, signedIn, setLive: (on: boolean) => void (live = on) };
}

describe("stream info (D-23) and Twitch's answers", () => {
  it("reads what Twitch has, sends only what changed, and says plainly why Twitch refused", async () => {
    const { info, calls, memory } = setup();
    expect(await info.get()).toMatchObject({
      title: "Cosy builds",
      category: { id: "509658", name: "Just Chatting" },
      tags: ["Cozy"],
      labels: { ProfanityVulgarity: true, Gambling: false },
      matureGame: true,
      brandedContent: false,
      canSave: true,
    });
    expect(memory.current()).toEqual({ title: "Cosy builds", category: { id: "509658", name: "Just Chatting" } });

    await info.save({ title: "  Nether   tonight ", tags: ["Cozy", "Mod ded!", "Cozy"], labels: { Gambling: true }, brandedContent: true });
    expect(calls.find((c) => c.method === "PATCH")).toMatchObject({
      feature: "stream-info",
      body: {
        title: "Nether tonight",
        tags: ["Cozy", "Modded"],
        content_classification_labels: [{ id: "Gambling", is_enabled: true }],
        is_branded_content: true,
      },
    });
    await expect(info.save({ labels: { MatureGame: true } })).rejects.toThrow("Mature-rated game cannot be ticked");
    await expect(info.save({ title: "x".repeat(141) })).rejects.toThrow("longer than Twitch allows (140 characters)");
  });

  it("gives up on a clip Twitch never finishes, after a minute", async () => {
    const slow = setup({ routes: { "GET clips": () => ({ data: [] }) } });
    const never = slow.info.createClip("streamer");
    const outcome = expect(never).rejects.toThrow("did not finish the clip within a minute");
    await slow.time.advance(61_000);
    await outcome;
  });

  it("changes title and category in one go, and the title alone when Twitch doesn't know the category", async () => {
    const { info, calls, channel } = setup();
    expect(await info.setTitleAndCategory(" Nether  tonight", "minecraft")).toEqual({
      title: "Nether tonight",
      category: { id: "27471", name: "Minecraft" },
      exact: true,
    });
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ title: "Nether tonight", game_id: "27471" }]);
    await expect(info.setTitleAndCategory("Later", "zzzxq")).rejects.toThrow('The title changed, but not the category. Twitch has no category like "zzzxq"');
    expect(channel).toMatchObject({ title: "Later", game_name: "Minecraft" });
  });
});

async function builtins(
  options: {
    live?: boolean;
    rules?: unknown[];
    schedule?: () => ForChat;
    ownRoles?: Parameters<typeof createBuiltinCommands>[0]["ownRoles"];
  } = {},
) {
  const s = setup({ live: options.live ?? true });
  const settings = createSettings({ root: "/s", clock: s.time.clock, logger: silentLogger, areas: [builtinCommandsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const bus = createEventBus({ clock: s.time.clock, logger: silentLogger, catalogue: eventCatalogue });
  let rules = (options.rules ?? []).map((r) => parseRule(r));
  const replies: string[] = [];
  const pretended: boolean[] = [];
  const service = createBuiltinCommands({
    settings,
    rules: {
      list: () => rules,
      setEnabled: (id: string, enabled: boolean) => {
        rules = rules.map((r) => (r.id === id ? { ...r, enabled } : r));
        return Promise.resolve(rules.find((r) => r.id === id)!);
      },
      update: () => Promise.reject(new Error("not used")),
      subscribe: () => () => undefined,
    },
    words: {
      taken: (words) => (words.includes("deaths") ? { word: "deaths", owner: { kind: "counter", id: "c1", name: "Deaths" } } : null),
    },
    info: s.info,
    bus,
    reply: (text, _replyTo, pretend) => {
      replies.push(text);
      pretended.push(pretend);
      return Promise.resolve();
    },
    ...(options.schedule && { schedule: options.schedule }),
    ...(options.ownRoles && { ownRoles: options.ownRoles }),
    liveSince: () => (options.live === false ? null : s.time.clock.now().getTime() - 3_600_000),
    clock: s.time.clock,
    logger: silentLogger,
  });
  service.start();
  let n = 0;
  const type = async (who: string, roles: string[], command: string, argsText = "", meta: Partial<DeliveryMeta> = {}) => {
    n++;
    bus.publish(
      {
        type: "chat.command",
        source: "twitch",
        payload: {
          messageId: `m${n}`,
          user: { id: `id-${who}`, login: who, displayName: who, roles },
          command,
          args: argsText.split(" ").filter(Boolean),
          argsText,
        },
      },
      meta,
    );
    await s.time.settle();
  };
  return { ...s, service, replies, pretended, type, settings };
}

describe("the built-in !title, !game, !clip, !marker and !song (S-12, S-29)", () => {
  it("answers a rehearsal's pretend viewer as pretend, and a real one meanwhile as real (D-47)", async () => {
    const { type, replies, pretended, time } = await builtins();
    await type("notreal_nia", [], "title", "", { rehearsal: true });
    await time.advance(ANSWER_WAIT_MS);
    await type("mossy_owl", [], "title");
    expect(replies).toHaveLength(2);
    expect(pretended).toEqual([true, false]);
  });

  it("follows its settings when they come back from a backup, and says so (FIXC3-1)", async () => {
    const { type, replies, service, settings } = await builtins();
    await service.save({ id: "title", enabled: false });
    const [off] = await settings.backupNow();
    await service.save({ id: "title", enabled: true });
    let told = 0;
    service.subscribe(() => told++);
    await settings.restoreBackups([off!]);
    expect(told).toBe(1);
    expect(service.list().commands.find((c) => c.id === "title")).toMatchObject({ enabled: false });
    await type("mossy_owl", [], "title");
    expect(replies).toEqual([]);
  });

  it("says who asked for each clip: a viewer's !clip is chat's, the streamer's own !clip and presses are theirs, a rule's is the rule's (DISC4-2)", async () => {
    const live = await builtins();
    const told: string[] = [];
    live.info.onClip((clip) => told.push(`${clip.by} ${clip.url}`));
    await live.type("alexplays", ["subscriber"], "clip");
    await live.time.advance(10_000);
    await live.time.advance(5 * 60_000);
    await live.type("comedymonkey", ["broadcaster"], "clip");
    await live.time.advance(10_000);
    expect(told).toEqual(["chat https://clips.twitch.tv/CosyCreeperFalls", "streamer https://clips.twitch.tv/CosyCreeperFalls"]);

    // The rule action "Make a clip": who started the run decides.
    const event = (type: string, payload: Record<string, unknown>) =>
      ({ event: { id: "e", type, timestamp: 0, source: "manual", payload } }) as unknown as Pick<ActionContext, "event">;
    const person = (roles: string[]) => ({ user: { id: "9", login: "sam", displayName: "Sam", roles } });
    expect(clipByOf(event("manual.fired", { ruleId: "r", from: "dashboard" }))).toBe("streamer");
    expect(clipByOf(event("manual.fired", { ruleId: "r", from: "hotkey" }))).toBe("streamer");
    expect(clipByOf(event("manual.fired", { ruleId: "r", from: "deck" }))).toBe("streamer");
    expect(clipByOf(event("manual.fired", { ruleId: "r", from: "rule" }))).toBe("rule");
    expect(clipByOf(event("manual.fired", { ruleId: "r", from: "assistant" }))).toBe("rule");
    expect(clipByOf(event("chat.command", { ...person(["broadcaster"]), command: "clipit" }))).toBe("streamer");
    expect(clipByOf(event("chat.command", { ...person(["moderator", "subscriber"]), command: "clipit" }))).toBe("chat");
    expect(clipByOf(event("chat.message", { ...person([]), text: "clip that" }))).toBe("chat");
    expect(clipByOf(event("twitch.cheer", { ...person([]), bits: 1000 }))).toBe("rule");
    expect(clipByOf(event("timer.fired", {}))).toBe("rule");

    // And the action passes it on: a deck's press is the streamer's.
    const { info, time } = setup();
    const byAction: string[] = [];
    info.onClip((clip) => byAction.push(clip.by));
    const ran = streamInfoActionDefinitions(info).clip.run({}, {
      test: false,
      ...event("manual.fired", { ruleId: "remote-twitch.clip", from: "deck" }),
      rule: { id: "remote-twitch.clip", name: "A deck button" },
      note: () => undefined,
      setVariable: () => undefined,
    } as unknown as ActionContext);
    await time.advance(10_000);
    await ran;
    expect(byAction).toEqual(["streamer"]);
  });

  it("answers !schedule only with what it has", async () => {
    let next: ForChat = {
      kind: "stream",
      when: "Wednesday 6 January at 19:00 UK time",
      title: "Building the nether hub",
      game: "Minecraft",
      holidayUntil: null,
    };
    const { type, replies, time } = await builtins({ live: false, schedule: () => next });
    const ask = async (): Promise<string | undefined> => {
      await type("bee", [], "schedule");
      await time.advance(10_000);
      return replies.at(-1);
    };
    next = { ...next, game: "" };
    expect(await ask()).toBe("Next stream: Wednesday 6 January at 19:00 UK time. Building the nether hub.");
    next = { kind: "none", holidayUntil: "2027-01-05" };
    expect(await ask()).toBe("On holiday until Tuesday 5 January.");
  });

  it("can't be saved with another's name, for the streamer alone, or with a reply that is a chat command", async () => {
    const { service } = await builtins();
    await expect(service.save({ id: "game", aliases: ["!settitle"] })).rejects.toThrow("!settitle is already the built-in !title.");
    await expect(service.save({ id: "clip", who: "broadcaster" })).rejects.toThrow("Choose who can use it");
    await expect(service.save({ id: "title", reply: "/ban {user}" })).rejects.toThrow(CHAT_COMMAND_REFUSAL);
    await expect(service.save({ id: "clip", aliases: ["!deaths"] })).rejects.toThrow('!deaths is already used by the counter "Deaths".');
  });
});

describe("Twitch's creator goals in a goal bar (O-15, S-O16)", () => {
  it("follows the newest goal, hides the bar with none running or keeps the last one, and reads Helix's follower as follow", async () => {
    const time = createFakeTime();
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
    const helix = {
      request: <T>() =>
        Promise.resolve({
          status: 200,
          body: {
            data: [
              { id: "g1", type: "follower", description: "Road to 500 followers", current_amount: 412, target_amount: 500, created_at: "2026-12-02T10:00:00Z" },
            ],
          } as T,
        }),
    };
    const goals = createTwitchGoals({ helix, broadcasterId: () => "1001", permitted: () => true, bus, clock: time.clock, logger: silentLogger });
    goals.start();
    await goals.refresh();
    expect(goals.state()).toMatchObject({ permitted: true, known: true, goals: [{ id: "g1", type: "follow", current: 412 }] });

    const bar = (props: Record<string, unknown>): PlayerState => ({
      layout: {
        canvas: { width: 1920, height: 1080 },
        widgets: [
          {
            id: "goal",
            type: "goal",
            x: 0,
            y: 0,
            width: 600,
            height: 120,
            layer: 1,
            visible: true,
            props: { label: "Nether fund", target: 100, follows: "twitch", ...props },
          },
        ],
      },
    });
    const props = (state: PlayerState) => drawnProps(state.layout.widgets[0]!);
    expect(props(withTwitchGoals(bar({}), goals))).toMatchObject({ label: "Road to 500 followers", current: 412, target: 500, unit: "", hidden: false });
    expect(props(withTwitchGoals(bar({ nameFrom: "own" }), goals))).toMatchObject({ label: "Nether fund" });

    const goal = { goalId: "g2", goalType: "new_subscription_count", description: "New workshop", current: 38, target: 50 };
    bus.publish({ type: "twitch.goal.begin", source: "twitch", payload: goal });
    expect(props(withTwitchGoals(bar({}), goals))).toMatchObject({ label: "New workshop" });
    expect(props(withTwitchGoals(bar({ pick: "new_subscription" }), goals))).toMatchObject({ label: "New workshop", unit: "subs" });
    bus.publish({ type: "twitch.goal.end", source: "twitch", payload: { ...goal, current: 50, achieved: true } });
    expect(props(withTwitchGoals(bar({}), goals))).toMatchObject({ label: "Road to 500 followers" });
    expect(props(withTwitchGoals(bar({ pick: "new_subscription" }), goals))).toMatchObject({ hidden: true });
    expect(props(withTwitchGoals(bar({ pick: "new_subscription", whenNone: "keep" }), goals))).toMatchObject({ current: 50, reachedLabel: "Goal reached" });
  });

  it("counts a goal missing from Twitch's list after a reconnect as ended, and shows nothing of the channel signed in before", async () => {
    const time = createFakeTime();
    const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
    let running = [{ id: "g1", type: "follower", description: "Road to 500", current_amount: 412, target_amount: 500, created_at: "2026-12-02T10:00:00Z" }];
    let channel = "1001";
    const helix = { request: <T>() => Promise.resolve({ status: 200, body: { data: running } as T }) };
    const goals = createTwitchGoals({ helix, broadcasterId: () => channel, permitted: () => true, bus, clock: time.clock, logger: silentLogger });
    goals.start();
    await goals.refresh();
    expect(goals.pick("newest", false)).toMatchObject({ id: "g1" });

    running = []; // reached while the connection was away: no end event comes
    await goals.refresh();
    expect(goals.pick("newest", false)).toBeNull();
    expect(goals.pick("newest", true)).toMatchObject({ id: "g1" });

    bus.publish({ type: "twitch.goal.begin", source: "twitch", payload: { goalId: "g2", goalType: "follower", description: "", current: 1, target: 9 } });
    channel = "2002";
    expect(goals.state()).toMatchObject({ known: false, goals: [] });
    expect(goals.pick("newest", true)).toBeNull();
  });
});

describe("what a title or category change, a goal and a sub upgrade start (S-17)", () => {
  const announce = (title: string, id: string, name: string) => ({
    title,
    category: { id, name },
    oldTitle: null,
    oldCategory: null,
    titleChanged: true,
    categoryChanged: true,
  });

  it("a change saved in ShowSteward, or read by !title first, still counts as a change when Twitch announces it", async () => {
    const { info, memory, channel } = setup();
    await info.refresh();
    await info.save({ title: "Nether tonight" });
    expect(await info.title()).toBe("Nether tonight");
    expect(memory.step(announce("Nether tonight", "509658", "Just Chatting"), 1_000)).toMatchObject({
      oldTitle: "Cosy builds",
      titleChanged: true,
      categoryChanged: false,
    });

    channel.title = "Changed on Twitch"; // and the Stream info screen reads it before the event comes
    await info.get();
    expect(memory.step(announce("Changed on Twitch", "509658", "Just Chatting"), 2_000)).toMatchObject({ oldTitle: "Nether tonight" });
  });

  it("compares nothing with the channel signed in before", async () => {
    const { info, memory, channel, signedIn } = setup();
    await info.refresh();
    signedIn.id = "2002";
    channel.title = "Another channel";
    expect(await info.title()).toBe("Another channel");
    expect(memory.step(announce("Another channel", "509658", "Just Chatting"), 1_000)).toBeNull();
  });

  const event = (type: string, payload: Record<string, unknown>): StreamEvent => ({ id: "e", type, source: "twitch", timestamp: 0, payload });

  it("a category change starts no rule that waits for a title, nor the rule that made it", () => {
    const changed = {
      title: "Cosy builds",
      category: { id: "27471", name: "Minecraft" },
      titleChanged: false,
      categoryChanged: true,
      changedByRule: "rule-sign",
    };
    const starts = (rule: string, watch?: "title" | "category") =>
      oneTriggerMatches({ event: "twitch.channel.updated", ...(watch ? { watch } : {}) }, rule, event("twitch.channel.updated", changed));
    expect([starts("other", "category"), starts("other", "title"), starts("rule-sign")]).toEqual([true, false, false]);
  });

  it("matches the goal and upgrade chosen, and says them in words", () => {
    const goal = event("twitch.goal.progress", { goalId: "g", goalType: "subscription_count", description: "", current: 1200, target: 2000 });
    expect(oneTriggerMatches({ event: "twitch.goal.progress", goal: "subscription" }, "r", goal)).toBe(true);
    expect(oneTriggerMatches({ event: "twitch.goal.progress", goal: "follow" }, "r", goal)).toBe(false);
    expect(eventVariables(goal)).toMatchObject({ goal: "Subs", current: "1,200", target: "2,000" });

    const upgrade = event("twitch.sub.upgraded", { user: { id: "1", login: "kat", displayName: "Kettle_Kat" }, kind: "prime", tier: 1, gifter: null });
    expect(oneTriggerMatches({ event: "twitch.sub.upgraded", upgrade: "gift" }, "r", upgrade)).toBe(false);
    expect(eventVariables(upgrade)).toMatchObject({ user: "Kettle_Kat", kind: "Prime sub", tier: "Tier 1" });
    expect(eventVariables(event("twitch.bits_badge", { user: { id: "1", login: "a", displayName: "a" }, badge: 10000, message: "" }))).toMatchObject({
      badge: "10,000",
    });
  });
});

describe("!watchtime, !firstseen and !messages (decision record 63, S-29)", () => {
  it("!firstseen's first starting reply, kept in a file since, becomes the new one; one the streamer wrote stays", async () => {
    const first = "{user}, you were first here on {firstseen}. That's {streams} streams so far.";
    const opened = async (reply: string) => {
      const fs = createMemoryFileSystem({
        "/s/builtin-commands.json": JSON.stringify({ schemaVersion: 1, data: { commands: { firstseen: { enabled: true, waitSeconds: 60, reply } } } }),
      });
      const settings = createSettings({ root: "/s", clock: createFakeTime().clock, logger: silentLogger, areas: [builtinCommandsArea], fs });
      await settings.open();
      return settings.get(builtinCommandsArea).commands.firstseen;
    };
    expect(await opened(first)).toMatchObject({
      enabled: true,
      waitSeconds: 60,
      reply: "{user}, you've been here since {firstseen}. That's {streams} streams so far.",
    });
    const own = first.replace("so far", "with us");
    expect((await opened(own)).reply).toBe(own);
  });
});

describe("Or anyone with on the built-ins (decision record 63, S-29)", () => {
  it("lets in anyone with a picked role beside the level, never narrows it, keeps only roles that exist here, and takes a deleted role out", async () => {
    const people: Record<string, string[]> = { "id-mossy_owl": ["r-friend"] };
    const named: Record<string, string> = { "r-friend": "Friend", "r-artist": "Artist" };
    const { type, replies, service, time, channel, settings } = await builtins({
      ownRoles: { of: (id) => people[id] ?? [], name: (id) => named[id] ?? null },
    });
    // One from another computer (or deleted meanwhile) is left out, and the answer says what was kept.
    expect((await service.save({ id: "title", roles: ["r-friend", "r-gone", "r-friend"] })).roles).toEqual(["r-friend"]);
    await expect(service.save({ id: "title", roles: ["Friend"] })).rejects.toThrow("isn't one of yours");
    expect(service.usesRole("r-friend")).toEqual(["!title"]);

    await type("tin_can_tom", [], "title", "lol"); // no role and not a mod: nothing
    await type("mossy_owl", [], "title", "Nether tonight!"); // not a mod, but a Friend
    await time.advance(11_000);
    await type("PixelWarden", ["moderator"], "title", "Portal room"); // a mod without the role still may
    expect(replies).toEqual(["Title changed to: Nether tonight!", "Title changed to: Portal room"]);
    expect(channel.title).toBe("Portal room");

    // A role that has gone lets nobody in, even before it is taken out; taking it out keeps the level.
    delete named["r-friend"];
    await time.advance(11_000);
    await type("mossy_owl", [], "title", "Mine now");
    expect(replies).toHaveLength(2);
    await service.dropRole("r-friend");
    expect(service.list().commands.find((c) => c.id === "title")).toMatchObject({ who: "moderators", roles: [] });
    expect(settings.get(builtinCommandsArea).commands.title.roles).toEqual([]);
    // Only role ids are read from a file, each once.
    expect(builtinCommandsArea.parse({ commands: { clip: { roles: ["r-a", "Not one", 3, "r-a"] } } }).commands.clip.roles).toEqual(["r-a"]);
  });
});
