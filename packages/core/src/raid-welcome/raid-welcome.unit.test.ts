/**
 * Raid welcome with Twitch, chat, OBS and time made of plain values: the raider's clip, which is built and not switched on
 * yet, chat modes when Twitch refuses, doesn't answer or can't be written down, and a raider who is banned. The welcome
 * itself is in tests/features/show.
 */
import { type ChatModes, type RaidTicks } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { UNSURE_MESSAGE } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import type { AreaRef, Settings } from "../settings/index.js";
import type { Schedule } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { raidWelcomeNowArea } from "./area.js";
import type { ClipSource } from "./clip-source.js";
import { createRaidWelcome, PANIC_REFUSAL, STEP_ANSWER_MS, type RaidWelcomeDeps } from "./raid-welcome.js";
import { raiderClip } from "./twitch.js";

const ALL: RaidTicks = { shoutout: true, hello: true, clip: true, chatOpen: true };
const MODES: ChatModes = { emotesOnly: false, followersMinutes: 10, slowSeconds: null, subscribersOnly: true, uniqueChat: false };
const RAIDER = { id: "555", login: "kettle_kat", displayName: "Kettle_Kat" };

/** Settings in memory. With `diskFull.on`, a write of a chat record is kept in memory and its save fails, as the real store does. */
function memorySettings(): RaidWelcomeDeps["settings"] & { values: Map<string, unknown>; diskFull: { on: boolean } } {
  const values = new Map<string, unknown>();
  const diskFull = { on: false };
  const listeners = new Map<string, Set<(v: unknown) => void>>();
  const name = (area: AreaRef<unknown>): string => (typeof area === "string" ? area : area.name);
  const get = ((area: AreaRef<unknown>) => structuredClone(values.get(name(area)) ?? (area as { defaults: unknown }).defaults)) as Settings["get"];
  const set = (area: AreaRef<unknown>, value: unknown): Promise<void> => {
    values.set(name(area), (area as { parse(v: unknown): unknown }).parse(JSON.parse(JSON.stringify(value))));
    for (const listener of listeners.get(name(area)) ?? []) listener(value);
    if (diskFull.on && (value as { chat?: unknown }).chat) return Promise.reject(new Error("ENOSPC: no space left on device"));
    return Promise.resolve();
  };
  return {
    values,
    diskFull,
    get,
    set,
    update: ((area: AreaRef<unknown>, change: (v: unknown) => unknown) => set(area, change(get(area as never)))) as Settings["update"],
    subscribe: ((area: AreaRef<unknown>, listener: (v: unknown) => void) => {
      const s = listeners.get(name(area)) ?? new Set();
      listeners.set(name(area), s.add(listener));
      return () => void s.delete(listener);
    }) as Settings["subscribe"],
  };
}

type Request = { method?: string; path: string; query?: Record<string, unknown> };

function setup(
  start: { settings?: ReturnType<typeof memorySettings>; clips?: boolean; rehearsal?: boolean; channel?: string; timers?: (real: Schedule) => Schedule } = {},
) {
  const time = createFakeTime();
  const settings = start.settings ?? memorySettings();
  const world = {
    live: true,
    panic: false,
    rehearsal: start.rehearsal ?? false,
    modes: { ...MODES } as ChatModes | null,
    alertPlaying: false,
    /** The streamer's own pause of the alerts lane. */
    alertsPaused: false,
    /** The clip's own hold on it. */
    clipHold: false,
    channel: { id: start.channel ?? "1001", login: "bonesy", name: "Bonesy" } as { id: string; login: string; name: string } | null,
    cover: (words: string): string => words,
    welcomed: [] as { name: string; at: number }[],
    moderate: (): { ok: true; done: string } | { ok: false; reason: string; feature: null } => ({ ok: true, done: "Changed" }),
    ducked: [] as string[],
    restored: [] as string[],
    notes: [] as { text: string; ok: boolean }[],
    sent: [] as string[],
    moderated: [] as Partial<ChatModes>[],
    helix: [] as Request[],
    /** Answers a Helix request; throws to refuse. */
    answer: (req: Request): unknown => {
      if (req.path === "channels") return { data: [{ game_name: "Stardew Valley" }] };
      if (req.path === "clips")
        return req.query?.started_at
          ? { data: [] }
          : {
              data: [
                { id: "LongOne", title: "Too long", duration: 58, view_count: 9000, created_at: "2026-12-09T20:00:00Z" },
                { id: "ChickenHeist", title: "The chicken heist", duration: 24, view_count: 1204, created_at: "2026-12-09T20:00:00Z" },
              ],
            };
      return { data: [] };
    },
    say: (): Awaited<ReturnType<RaidWelcomeDeps["chat"]["send"]>> => ({ ok: true, from: "broadcaster", messageIds: ["m1"], fellBack: false }),
    /** "ShowSteward Clip" in OBS: its sound comes `soundAfterMs` after it is shown, or never. */
    source: { shown: [] as string[], hidden: 0, sound: true, soundAfterMs: 500, hideOk: true, visible: false, sweeps: 0, url: "" },
  };
  const bus: { listener: Parameters<RaidWelcomeDeps["bus"]["subscribe"]>[0] | null } = { listener: null };
  const shoutouts: { listener: ((n: never) => void) | null } = { listener: null };
  const panicListeners = new Set<() => void>();
  const rehearsalListener: { listener: ((active: boolean) => void) | null } = { listener: null };
  const obsListeners = new Set<() => void>();
  const hearing = new Set<() => void>();
  const clipSource: ClipSource = {
    check: () => Promise.resolve({ status: "in-obs", problem: null }),
    add: () => Promise.resolve(null),
    show: (address) => {
      world.source.shown.push(address);
      world.source.visible = true;
      world.source.url = address;
      if (world.source.sound) time.schedule(() => [...hearing].forEach((heard) => heard()), world.source.soundAfterMs);
      return Promise.resolve();
    },
    hide: () => {
      world.source.hidden++;
      if (!world.source.hideOk) return Promise.resolve(false);
      world.source.visible = false;
      world.source.url = "";
      return Promise.resolve(true);
    },
    sweep: () => {
      world.source.sweeps++;
      if (!world.source.visible && !world.source.url) return Promise.resolve(true);
      if (!world.source.hideOk) return Promise.resolve(false);
      world.source.hidden++;
      world.source.visible = false;
      world.source.url = "";
      return Promise.resolve(true);
    },
    listen: (heard) => (hearing.add(heard), () => void hearing.delete(heard)),
  };
  const deps: RaidWelcomeDeps = {
    settings,
    bus: { subscribe: (listener) => ((bus.listener = listener), () => void (bus.listener = null)) },
    helix: {
      request: ((_slot: string, req: Request) => {
        world.helix.push(req);
        try {
          return Promise.resolve({ status: 200, body: world.answer(req) });
        } catch (err) {
          return Promise.reject(err as Error);
        }
      }) as never,
    },
    eventSub: {
      declare: () => () => undefined,
      onNotification: (listener) => ((shoutouts.listener = listener as never), () => undefined),
    },
    channel: () => world.channel,
    live: () => world.live,
    chat: {
      send: (request) => {
        world.sent.push(request.text);
        return Promise.resolve(world.say());
      },
    },
    chatModes: {
      settings: () => ({ modes: world.modes, reason: null }),
      moderate: (params) => {
        const modes = (params as { modes: Partial<ChatModes> }).modes;
        world.moderated.push(modes);
        const answer = world.moderate();
        if (answer.ok && world.modes) world.modes = { ...world.modes, ...modes };
        return Promise.resolve(answer);
      },
    },
    alerts: {
      hold: () => void (world.clipHold = true),
      letGo: () => void (world.clipHold = false),
      playing: () => world.alertPlaying,
    },
    cover: { text: (words) => world.cover(words), name: (name) => world.cover(name) },
    music: { duck: (reason) => void world.ducked.push(reason), restore: (reason) => void world.restored.push(reason) },
    panic: {
      on: () => world.panic,
      subscribe: (listener) => (panicListeners.add(listener), () => void panicListeners.delete(listener)),
    },
    rehearsal: {
      active: () => world.rehearsal,
      subscribe: (listener) => ((rehearsalListener.listener = listener), () => undefined),
    },
    clipSource: start.clips ? clipSource : null,
    onObs: (listener) => (obsListeners.add(listener), () => void obsListeners.delete(listener)),
    onWelcomed: (raid) => void world.welcomed.push(raid),
    accent: () => "#ff4f9a",
    time: (at) => new Date(at).toISOString().slice(11, 16),
    note: (text, ok) => void world.notes.push({ text, ok }),
    clips: start.clips ?? false,
    clock: time.clock,
    schedule: start.timers?.(time.schedule) ?? time.schedule,
    logger: silentLogger,
  };
  const welcome = createRaidWelcome(deps);
  welcome.start();
  let n = 0;
  const raid = async (
    viewers = 42,
    meta: { test?: boolean; rehearsal?: boolean } = {},
    who: { id: string; login: string; displayName: string } = RAIDER,
  ): Promise<string> => {
    const id = `raid-${++n}`;
    await bus.listener?.({ id, type: "twitch.raid", payload: { user: who, viewers }, timestamp: time.clock.now().getTime() } as never, {
      test: meta.test ?? false,
      rehearsal: meta.rehearsal ?? false,
    });
    await time.settle();
    return id;
  };
  const ban = async (permanent = true, who: { id: string } = RAIDER): Promise<void> => {
    await bus.listener?.({ id: `ban-${who.id}`, type: "twitch.ban", payload: { user: who, permanent }, timestamp: 0 } as never, { test: false });
    await time.settle();
  };
  const press = async (eventId: string, ticks: RaidTicks = ALL) => {
    const asked = await welcome.prepare(eventId);
    if (!asked.ok) throw new Error(asked.reason);
    const done = await welcome.welcome(eventId, { ...ticks, clip: ticks.clip && asked.question.ticks.clip });
    await time.settle();
    return { asked: asked.question, done };
  };
  const step = (kind: string) => welcome.state().run?.steps.find((s) => s.kind === kind);
  const setPanic = (on: boolean): void => {
    world.panic = on;
    for (const listener of panicListeners) listener();
  };
  const shoutoutSent = (): number => world.helix.filter((r) => r.path === "chat/shoutouts").length;
  const endRehearsal = (): void => {
    world.rehearsal = false;
    rehearsalListener.listener?.(false);
  };
  /** The alerts lane is paused, by anyone. */
  const alertsHeld = (): boolean => world.alertsPaused || world.clipHold;
  /** Somebody shouted out another channel a moment ago: Twitch's 2 minutes start. */
  const cooldown = (ms: number): void =>
    shoutouts.listener?.({
      type: "channel.shoutout.create",
      event: {
        broadcaster_user_id: world.channel?.id ?? "1001",
        to_broadcaster_user_id: "999",
        cooldown_ends_at: new Date(time.clock.now().getTime() + ms).toISOString(),
      },
    } as never);
  const shoutoutsTo = (id: string): number => world.helix.filter((r) => r.path === "chat/shoutouts" && r.query?.to_broadcaster_id === id).length;
  /** OBS connects again. */
  const obsAgain = (): void => obsListeners.forEach((listener) => listener());
  return {
    welcome,
    world,
    time,
    settings,
    raid,
    ban,
    press,
    step,
    setPanic,
    shoutoutSent,
    shoutouts,
    endRehearsal,
    alertsHeld,
    cooldown,
    shoutoutsTo,
    obsAgain,
    deps,
  };
}

describe("what is offered", () => {
  it("still takes the button away when the PC's clock was put back a little while it waited (POLL-EARLY-TIMER)", async () => {
    // By the clock, each timer ends 50 ms before its time.
    const t = setup({ timers: (real) => (run, ms) => real(run, ms > 50 ? ms - 50 : ms) });
    let shown = -1;
    t.welcome.subscribe((state) => (shown = state.offers.length));
    await t.raid(42);
    expect(shown).toBe(1);
    await t.time.advance(20 * 60_000);
    expect(shown).toBe(0);
  });
});

describe("pressing Welcome", () => {
  it("welcomes once when it is pressed twice at the same moment, or again after it is closed", async () => {
    const t = setup();
    const id = await t.raid();
    await t.welcome.prepare(id);
    const [a, b] = await Promise.all([t.welcome.welcome(id, ALL), t.welcome.welcome(id, ALL)]);
    await t.time.settle();
    expect(a.ok && b.ok).toBe(true);
    expect(t.shoutoutSent()).toBe(1);
    expect(t.world.sent).toHaveLength(1);
    expect(t.world.moderated).toHaveLength(1);
    t.welcome.dismiss();
    expect(await t.welcome.welcome(id, ALL)).toMatchObject({ ok: false });
  });

  it("is refused after the panic button, in the question and in the press itself, and offers no clip while clips aren't online", async () => {
    const t = setup();
    const id = await t.raid();
    expect(await t.welcome.prepare(id)).toMatchObject({ question: { clipsOffered: false } });
    t.setPanic(true);
    expect([await t.welcome.prepare(id), await t.welcome.welcome(id, ALL)]).toEqual([
      { ok: false, reason: PANIC_REFUSAL },
      { ok: false, reason: PANIC_REFUSAL },
    ]);
  });

  it("a fault in one step ends it as failed, and the next raid can be welcomed", async () => {
    const t = setup();
    t.world.say = () => {
      throw new Error("a fault in the chat module");
    };
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: true, clip: false, chatOpen: false });
    expect(t.step("hello")).toMatchObject({ status: "failed", retry: true });
    expect(t.welcome.state().run?.finished).toBe(true);
  });

  it("a shoutout waiting its turn can be cancelled after the next welcome, and never goes from another channel", async () => {
    const t = setup();
    t.cooldown(90_000);
    const first = await t.raid();
    await t.press(first, SHOUTOUT_ONLY);
    await t.press(await t.raid(42, {}, OWL), SHOUTOUT_ONLY);
    expect(t.welcome.cancelShoutout(first)).toMatchObject({ ok: true });
    t.world.channel = { id: "2002", login: "second", name: "Second" };
    await t.time.advance(5 * 60_000);
    expect(t.shoutoutSent()).toBe(0);
  });
});

describe("letting everyone chat", () => {
  it("says so in Activity when the modes can't be put back", async () => {
    const t = setup();
    await t.press(await t.raid(), { shoutout: false, hello: false, clip: false, chatOpen: true });
    t.world.modes = null;
    await t.time.advance(20 * 60_000);
    expect(t.world.notes.at(-1)).toMatchObject({ ok: false, text: expect.stringContaining("couldn't be put back on") as string });
  });

  it("waits while a rehearsal runs, without using up its tries, and puts them back when it ends (REH4-11)", async () => {
    const t = setup();
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: false, chatOpen: true });
    t.world.rehearsal = true;
    await t.time.advance(10 * 60_000 + 30 * 60_000);
    expect(t.world.moderated).toHaveLength(1);
    expect(t.world.notes.filter((n) => !n.ok)).toEqual([]);
    expect(t.settings.get(raidWelcomeNowArea).chat).not.toBeNull();
    t.endRehearsal();
    await t.time.advance(60_000);
    expect(t.world.moderated.at(-1)).toEqual({ followersMinutes: 10, subscribersOnly: true });
    expect(t.settings.get(raidWelcomeNowArea).chat).toBeNull();
  });
});

describe("the raider's clip", () => {
  it("chooses the most watched short enough, from all time when the last 30 days have none", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    const { asked } = await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: false });
    expect(asked.clip).toMatchObject({ id: "ChickenHeist", seconds: 24, views: 1204 });
    const clipAsks = t.world.helix.filter((r) => r.path === "clips");
    // The last 30 days, then all time; then, just before it is shown, whether Twitch still has it.
    expect(clipAsks.map((r) => r.query?.id ?? typeof r.query?.started_at)).toEqual(["string", "undefined", "ChickenHeist"]);
  });

  it("dips the music, makes alerts wait, plays for its length once it has started, then gives everything back", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: false });
    expect(t.alertsHeld()).toBe(true);
    expect(t.world.ducked).toEqual(["raid-clip"]);
    expect(t.world.source.shown[0]).toMatch(
      /^https:\/\/showsteward\.com\/clip\/#c=ChickenHeist&n=Kettle_Kat&l=kettle_kat&t=The\+chicken\+heist&s=24&a=ff4f9a$/,
    );
    await t.time.advance(1_000);
    expect(t.step("clip")).toMatchObject({ status: "working", title: "Playing The chicken heist" });
    expect(t.step("clip")?.playing?.seconds).toBe(24);
    await t.time.advance(25_000);
    expect(t.step("clip")).toMatchObject({ status: "done", title: "Played The chicken heist" });
    expect(t.alertsHeld()).toBe(false);
    expect(t.world.restored).toEqual(["raid-clip"]);
    expect(t.world.source.hidden).toBe(1);
  });

  it("waits for an alert that is playing, and leaves alerts held by somebody else held", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.alertPlaying = true;
    t.world.alertsPaused = true;
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: false });
    expect(t.step("clip")).toMatchObject({ status: "waiting", title: "Playing The chicken heist after the alert" });
    expect(t.world.source.shown).toHaveLength(0);
    t.world.alertPlaying = false;
    await t.time.advance(26_500);
    expect(t.world.source.shown).toHaveLength(1);
    await t.time.advance(30_000);
    expect(t.step("clip")?.status).toBe("done");
    expect(t.world.alertsPaused).toBe(true);
  });

  it("takes a clip that hasn't started off after 8 seconds and says so", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.source.sound = false;
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: false });
    await t.time.advance(8_000);
    expect(t.step("clip")).toMatchObject({ status: "failed", title: "The clip didn't start", retry: true });
    expect(t.world.notes).toEqual([{ text: "Kettle_Kat's clip didn't start within 8 seconds, so it was taken off.", ok: false }]);
    expect(t.world.source.hidden).toBe(1);
    expect(t.alertsHeld()).toBe(false);
  });

  it("stops at once for panic, and for Stop it", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: false });
    await t.time.advance(2_000);
    t.setPanic(true);
    await t.time.settle();
    expect(t.step("clip")).toMatchObject({ status: "stopped", detail: "The panic button was pressed." });
    expect(t.world.source.hidden).toBe(1);
    expect(t.welcome.stopClip()).toEqual({ ok: false, reason: "No clip is playing." });
    t.setPanic(false);
    await t.welcome.retry("clip");
    await t.time.advance(2_000);
    expect(t.welcome.stopClip()).toEqual({ ok: true, done: "Clip stopped" });
    await t.time.settle();
    expect(t.world.source.hidden).toBe(2);
  });
});

describe("rehearsal", () => {
  it("practising on a real raid sends nothing to Twitch, and it can be welcomed for real afterwards", async () => {
    const t = setup({ rehearsal: true });
    const id = await t.raid(42);
    await t.press(id);
    expect([t.shoutoutSent(), t.world.sent, t.world.moderated]).toEqual([0, [], []]);
    t.endRehearsal();
    expect(t.welcome.state()).toMatchObject({ offers: [{ eventId: id, welcomed: false }], run: null });
    await t.press(id);
    expect(t.shoutoutSent()).toBe(1);
  });

  it("takes a real raid's button away when its raider is banned during one", async () => {
    const t = setup();
    await t.raid();
    t.world.rehearsal = true;
    await t.ban();
    expect(t.welcome.state().offers).toEqual([]);
  });
});

// ---------------------------------------------------------------- the fourth review's faults (RAID4, REH4-5)

const OWL = { id: "777", login: "mossy_owl", displayName: "mossy_owl" };
const SHOUTOUT_ONLY: RaidTicks = { shoutout: true, hello: false, clip: false, chatOpen: false };
const CHAT_ONLY: RaidTicks = { shoutout: false, hello: false, clip: false, chatOpen: true };
const CLIP_ONLY: RaidTicks = { shoutout: false, hello: false, clip: true, chatOpen: false };

describe("the raider is banned after the press (RAID4-2)", () => {
  it("their clip goes at once, alerts and music come back, and chat modes go back now", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.modes = { ...MODES, subscribersOnly: false };
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: false, clip: true, chatOpen: true });
    await t.time.advance(2_000);
    expect(t.step("clip")?.title).toBe("Playing The chicken heist");
    await t.ban();
    expect(t.world.source.visible).toBe(false);
    expect(t.alertsHeld()).toBe(false);
    expect(t.world.restored).toEqual(["raid-clip"]);
    expect(t.step("clip")).toMatchObject({ status: "stopped", detail: "They were banned.", retry: false });
    expect(t.world.moderated).toEqual([{ followersMinutes: null }, { followersMinutes: 10 }]);
    expect(t.step("chatOpen")?.detail).toBe("Followers-only is back on");
  });

  it("Try again for them is refused", async () => {
    const t = setup();
    t.world.live = false;
    const id = await t.raid();
    await t.press(id, SHOUTOUT_ONLY);
    t.world.live = true;
    await t.ban();
    expect(t.step("shoutout")).toMatchObject({ status: "stopped", detail: "They were banned.", retry: false });
    expect(await t.welcome.retry("shoutout")).toEqual({ ok: false, reason: "There is nothing to try again." });
    expect(t.shoutoutSent()).toBe(0);
  });
});

describe("Let everyone chat after a refusal (RAID4-3)", () => {
  it("a refusal writes nothing down, and Try again tries again", async () => {
    const t = setup();
    t.world.modes = { ...MODES, subscribersOnly: false };
    t.world.moderate = () => ({ ok: false, reason: "Twitch said no.", feature: null });
    const id = await t.raid();
    await t.press(id, CHAT_ONLY);
    expect(t.step("chatOpen")).toMatchObject({ status: "failed", title: "Chat modes weren't changed", detail: "Twitch said no.", retry: true });
    expect(t.settings.get(raidWelcomeNowArea).chat).toBeNull();
    t.world.moderate = () => ({ ok: true, done: "Changed" });
    await t.welcome.retry("chatOpen");
    await t.time.settle();
    expect(t.world.moderated).toEqual([{ followersMinutes: null }, { followersMinutes: null }]);
    expect(t.world.modes.followersMinutes).toBeNull();
    expect(t.step("chatOpen")?.detail).toMatch(/^Followers-only comes back at /);
  });

  it("an answer that may or may not have changed them keeps what to put back", async () => {
    const t = setup();
    t.world.moderate = () => ({ ok: false, reason: UNSURE_MESSAGE, feature: null });
    const id = await t.raid();
    await t.press(id, CHAT_ONLY);
    expect(t.settings.get(raidWelcomeNowArea).chat).toMatchObject({ followersMinutes: 10, subscribersOnly: true });
  });

  it("a mode turned on again during the open time is switched off by the next welcome, and the first one's still comes back", async () => {
    const t = setup();
    t.world.modes = { ...MODES, subscribersOnly: false };
    const first = await t.raid();
    await t.press(first, CHAT_ONLY);
    t.welcome.dismiss();
    // A mod turns subs-only on; the next raid is welcomed.
    t.world.modes = { ...t.world.modes, subscribersOnly: true };
    const second = await t.raid(42, {}, OWL);
    await t.press(second, CHAT_ONLY);
    expect(t.world.moderated.at(-1)).toEqual({ subscribersOnly: false });
    await t.time.advance(10 * 60_000);
    expect(t.world.modes).toMatchObject({ followersMinutes: 10, subscribersOnly: true });
  });
});

describe("a save that fails (RAID4-4)", () => {
  it("ends Let everyone chat as failed with Try again, changes nothing, and the next raid can be welcomed", async () => {
    const t = setup();
    const id = await t.raid();
    t.settings.diskFull.on = true;
    await t.press(id, { shoutout: false, hello: true, clip: false, chatOpen: true });
    expect(t.step("chatOpen")).toMatchObject({
      status: "failed",
      title: "Chat modes weren't changed",
      detail: "ShowSteward couldn't save what to put back, so it left chat as it was.",
      retry: true,
    });
    expect(t.world.moderated).toEqual([]);
    expect(t.settings.get(raidWelcomeNowArea).chat).toBeNull();
    expect(t.welcome.state().run?.finished).toBe(true);
    t.settings.diskFull.on = false;
    const next = await t.raid(42, {}, OWL);
    expect((await t.press(next, { shoutout: false, hello: true, clip: false, chatOpen: false })).done).toEqual({ ok: true, done: "Welcoming mossy_owl" });
  });

  it("a step that is never answered ends as failed, and the next raid can be welcomed", async () => {
    const t = setup();
    const answers = t.world.say;
    let late: (() => void) | null = null;
    t.world.say = (() => new Promise((resolve) => (late = () => resolve(answers())))) as never;
    const id = await t.raid();
    await t.press(id, { shoutout: false, hello: true, clip: false, chatOpen: false });
    await t.time.advance(STEP_ANSWER_MS - 1);
    expect(t.step("hello")).toMatchObject({ status: "working" });
    expect(t.welcome.state().run?.finished).toBe(false);
    await t.time.advance(1);
    expect(t.step("hello")).toMatchObject({
      status: "failed",
      title: "The message may not be in chat",
      detail: "Twitch didn't answer. Check chat before trying again.",
      retry: true,
    });
    expect(t.welcome.state().run?.finished).toBe(true);
    t.world.say = answers;
    const next = await t.raid(42, {}, OWL);
    expect((await t.press(next, { shoutout: false, hello: true, clip: false, chatOpen: false })).done).toEqual({ ok: true, done: "Welcoming mossy_owl" });
    // The first one's answer, much too late, says nothing about this raid.
    late!();
    await t.time.settle();
    expect(t.step("hello")).toMatchObject({ status: "done" });
    await t.time.advance(STEP_ANSWER_MS * 2);
    expect(t.step("hello")).not.toMatchObject({ status: "failed" });
  });
});

describe("the clip starts when its sound does (RAID4-8)", () => {
  it("counts its time from the first sound, so a slow player isn't cut short", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.source.soundAfterMs = 3_000;
    const id = await t.raid();
    await t.press(id, CLIP_ONLY);
    await t.time.advance(2_000);
    expect(t.step("clip")).toMatchObject({ status: "working", title: "Starting The chicken heist", stoppable: true });
    await t.time.advance(1_000);
    expect(t.step("clip")?.playing).toEqual({ startedAt: t.time.clock.now().getTime(), seconds: 24 });
    await t.time.advance(24_500);
    expect(t.step("clip")?.status).toBe("working");
    await t.time.advance(600);
    expect(t.step("clip")).toMatchObject({ status: "done", title: "Played The chicken heist" });
  });

  it("a page with no sound in 8 seconds (deleted, refused, held behind a warning) is taken off", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.source.sound = false;
    const id = await t.raid();
    await t.press(id, CLIP_ONLY);
    await t.time.advance(7_900);
    expect(t.world.source.visible).toBe(true);
    await t.time.advance(200);
    expect(t.world.source.visible).toBe(false);
    expect(t.step("clip")).toMatchObject({ status: "failed", title: "The clip didn't start" });
  });

  it("a clip Twitch no longer has is not shown", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    const asked = await t.welcome.prepare(id);
    const answer = t.world.answer;
    t.world.answer = (req) => (req.path === "clips" && req.query?.id ? { data: [] } : answer(req));
    await t.welcome.welcome(id, { ...CLIP_ONLY, clip: asked.ok && asked.question.ticks.clip });
    await t.time.settle();
    expect(t.world.source.shown).toEqual([]);
    expect(t.alertsHeld()).toBe(false);
    expect(t.step("clip")).toMatchObject({ status: "failed", detail: "Twitch no longer has it.", retry: false });
  });
});

describe("a clip left on stream (RAID4-9)", () => {
  it("a hide OBS didn't take is tried again until it is, and the line says so meanwhile", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    await t.press(id, CLIP_ONLY);
    t.world.source.hideOk = false;
    await t.time.advance(26_000);
    expect(t.world.source.visible).toBe(true);
    expect(t.step("clip")).toMatchObject({ status: "failed", title: "The chicken heist is still on stream" });
    await t.time.advance(10_000);
    t.world.source.hideOk = true;
    await t.time.advance(5_000);
    expect(t.world.source.visible).toBe(false);
    expect(t.step("clip")).toMatchObject({ status: "done", title: "Played The chicken heist" });
  });

  it("is taken off when ShowSteward starts again, and when OBS connects again", async () => {
    const t = setup({ clips: true });
    await t.welcome.stop();
    t.world.source.visible = true;
    t.world.source.url = "https://showsteward.com/clip/#c=ChickenHeist";
    const again = createRaidWelcome(t.deps);
    again.start();
    await t.time.settle();
    expect(t.world.source.visible).toBe(false);
    t.world.source.visible = true;
    t.obsAgain();
    await t.time.settle();
    expect(t.world.source.visible).toBe(false);
    await again.stop();
  });
});

describe("what goes on stream with the clip is covered (RAID4-10)", () => {
  it("covers the title, and a name that needs it, with its channel left off", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.cover = (words) => words.replace(/shitshow|arse/gi, "****");
    const answer = t.world.answer;
    t.world.answer = (req) =>
      req.path === "clips" && !req.query?.started_at
        ? { data: [{ id: "Rude", title: "absolute shitshow lmao", duration: 20, view_count: 9, created_at: "2026-12-09T20:00:00Z" }] }
        : answer(req);
    const id = await t.raid(42, {}, { id: "999", login: "arse_kat", displayName: "Arse_Kat" });
    await t.press(id, CLIP_ONLY);
    const told = new URLSearchParams(t.world.source.shown[0]!.split("#")[1]);
    expect(told.get("t")).toBe("absolute **** lmao");
    expect(told.get("n")).toBe("****_Kat");
    expect(told.get("l")).toBe("");
  });
});

describe("a 30-second clip that Twitch lists at 30.1 (RAID4-13)", () => {
  it("is chosen at the starting 30 seconds; one clearly longer is not", async () => {
    const ask = (duration: number) =>
      raiderClip(
        {
          request: (() =>
            Promise.resolve({
              status: 200,
              body: { data: [{ id: "Thirty", title: "", duration, view_count: 5, created_at: "2026-12-09T20:00:00Z" }] },
            })) as never,
        },
        "555",
        30,
        Date.UTC(2026, 11, 20),
      );
    expect((await ask(30.1))?.id).toBe("Thirty");
    expect(await ask(31)).toBeNull();
  });
});

describe("switching Twitch account (RAID4-14)", () => {
  it("the old channel's raids aren't offered, and its shoutout waits don't count", async () => {
    const t = setup();
    t.cooldown(90_000);
    const id = await t.raid();
    t.world.channel = { id: "2002", login: "second", name: "Second" };
    expect(t.welcome.state().offers).toEqual([]);
    expect(await t.welcome.prepare(id)).toMatchObject({ ok: false });
    const theirs = await t.raid(42, {}, OWL);
    await t.press(theirs, SHOUTOUT_ONLY);
    expect(t.step("shoutout")?.status).toBe("done");
    // Back to the first: its raid is offered again.
    t.world.channel = { id: "1001", login: "bonesy", name: "Bonesy" };
    expect(t.welcome.state().offers.map((o) => o.eventId)).toEqual([id]);
  });
});

describe("the clip's own hold on alerts (RAID4-16)", () => {
  it("is let go at its end without letting go of a pause the streamer made meanwhile", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    const id = await t.raid();
    await t.press(id, CLIP_ONLY);
    await t.time.advance(2_000);
    t.world.alertsPaused = true; // the streamer presses Pause while the clip plays
    await t.time.advance(30_000);
    expect(t.step("clip")?.status).toBe("done");
    expect(t.world.clipHold).toBe(false);
    expect(t.world.alertsPaused).toBe(true);
  });
});

describe("Stop it while the clip starts (RAID4-17)", () => {
  it("is offered while the clip waits for an alert and while it starts, and takes it off", async () => {
    const t = setup({ clips: true });
    await t.welcome.checkSource();
    t.world.alertPlaying = true;
    t.world.source.soundAfterMs = 5_000;
    const id = await t.raid();
    await t.press(id, CLIP_ONLY);
    expect(t.step("clip")).toMatchObject({ status: "waiting", stoppable: true });
    t.world.alertPlaying = false;
    await t.time.advance(1_000);
    expect(t.step("clip")).toMatchObject({ status: "working", title: "Starting The chicken heist", stoppable: true });
    expect(t.welcome.stopClip()).toEqual({ ok: true, done: "Clip stopped" });
    await t.time.settle();
    expect(t.world.source.visible).toBe(false);
    expect(t.step("clip")).toMatchObject({ status: "stopped", stoppable: false });
  });
});
