/**
 * Sounds (decision record 66): #name in chat with the real bus, an in-memory settings store and a stand-in alert
 * queue; the four name refusals; points taken and given back; a sound's reward; Catch up in one; and the one-time
 * move of commands that only played a sound.
 */
import { eventCatalogue, SOUNDS_FEED_EVENTS, SOUNDS_STARTING_SETTINGS, type ChatCommandMessage, type Sound, type SoundsPageList } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { createCommandWords } from "../commands/index.js";
import { createEventBus, type Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import type { PlayAnswer, PlayRequest } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { soundPlaysArea, soundsArea, soundsPageArea } from "./area.js";
import type { SoundsPageOutcome } from "./page-client.js";
import { createSounds, freeSoundName, soundNameFrom, soundNameInMessage, soundNamesInChat, type SoundsPagePort } from "./sounds.js";

const sound = (name: string, more: Partial<Sound> = {}): Sound => ({
  id: `id${name.replace(/-/g, "")}`.slice(0, 32).padEnd(6, "x"),
  name,
  on: true,
  asset: `${name}.ogg`,
  fileName: `${name}.ogg`,
  kind: "sound",
  fileMs: 2000,
  startMs: 0,
  endMs: 2000,
  volumePercent: 80,
  waitSeconds: 30,
  chat: true,
  price: { on: false, amount: 100, currency: "coins" },
  reward: { on: false, id: null, title: `#${name}`, cost: 500 },
  alert: { on: true, text: "{user} played {sound}" },
  origin: { kind: "own" },
  addedAt: 0,
  ...more,
});

async function setup(
  sounds: Sound[],
  options: {
    rules?: Rule[];
    commands?: ChatCommandMessage[];
    balance?: number;
    page?: SoundsPagePort;
    picture?: string | null;
    askPicture?: () => Promise<string | null>;
    live?: () => boolean | null;
    /** Chat can't be reached now. */
    chatAway?: () => boolean;
    layouts?: () => { id: string; name: string; widget: string | null; onAir: boolean }[];
  } = {},
) {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [soundsArea, soundPlaysArea, soundsPageArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  await settings.set(soundsArea, { settings: { ...SOUNDS_STARTING_SETTINGS, liveOnly: false }, sounds, moved: null, commandsMoved: false, sent: {} });
  if (options.page) await settings.set(soundsPageArea, { on: true });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  /** The alert queue: each request waits until the test gives it its turn or takes it out. */
  const asked: { play: PlayRequest; answer: (a: PlayAnswer) => void; released: (string | undefined)[] }[] = [];
  const published: { type: string; payload: unknown }[] = [];
  const notes: string[] = [];
  const replies: string[] = [];
  const given: number[] = [];
  /** Prices kept for a channel that isn't signed in now. */
  const kept: { amount: number; channel: string | null }[] = [];
  let bookOwner = "ch1";
  const resolved: string[] = [];
  let balance = options.balance ?? 1000;
  let commands = [...(options.commands ?? [])];
  const words = createCommandWords({ rules: () => options.rules ?? [] });
  const sounds_ = createSounds({
    settings,
    bus,
    requestPlay: (play) =>
      new Promise<PlayAnswer>((resolve) => {
        const entry = { play, answer: resolve, released: [] as (string | undefined)[] };
        asked.push(entry);
        play.signal?.addEventListener("abort", () => resolve({ ok: false, outcome: "dropped", reason: "taken out" }), { once: true });
      }),
    publish: (type, payload) => {
      published.push({ type, payload });
      return { ok: true, value: 1 };
    },
    cannotShow: () => null,
    notOnStream: () => null,
    layouts: () => options.layouts?.() ?? [],
    asset: (id) => Promise.resolve({ id, name: id, kind: "sound", durationMs: 2000, bytes: 1000, width: null, height: null } as never),
    points: {
      on: () => true,
      currency: () => ({ name: "Coins" }),
      take: (_who, _c, amount) => (balance >= amount ? { ok: true, left: (balance -= amount) } : { ok: false, balance }),
      bookOwner: () => bookOwner,
      refund: ({ amount, channel }) => {
        if (channel !== bookOwner) {
          kept.push({ amount, channel });
          return "later";
        }
        given.push(amount);
        balance += amount;
        return "now";
      },
      short: () => notes.push("short"),
    },
    live: options.live ?? (() => true),
    streamer: () => ({ login: "comedymonkey", displayName: "comedymonkey" }),
    reply: (text) => {
      if (options.chatAway?.()) return Promise.reject(new Error("Twitch could not be reached"));
      replies.push(text);
      return Promise.resolve();
    },
    note: (line) => notes.push(line.words.map((w) => (typeof w === "string" ? w : w[0])).join("")),
    rewards: {
      make: () => Promise.resolve("r1"),
      change: () => Promise.resolve(),
      remove: () => Promise.resolve(),
      resolve: (_r, id, status) => {
        resolved.push(`${id}:${status}`);
        return Promise.resolve();
      },
    },
    ...(options.page ? { page: options.page, streamerPicture: options.askPicture ?? (() => Promise.resolve(options.picture ?? null)) } : {}),
    pageOnline: () => options.page !== undefined,
    commands: {
      list: () => commands,
      remove: (id) => {
        commands = commands.filter((c) => c.id !== id);
        return Promise.resolve();
      },
    },
    words,
    sleep: (_ms, signal) => Promise.resolve(!signal.aborted),
    clock: time.clock,
    logger: silentLogger,
  });
  const stop = sounds_.start();
  let n = 0;
  const say = async (who: string, text: string) => {
    n += 1;
    const sent = bus.publish({
      type: "chat.message",
      source: "twitch",
      payload: { messageId: `m${n}`, user: { id: `id-${who}`, login: who, displayName: who, roles: [] }, text, fromShowSteward: false },
    });
    expect(sent.ok).toBe(true);
    await time.settle();
  };
  const turn = async (i: number) => {
    const entry = asked[i]!;
    const controller = new AbortController();
    entry.answer({
      ok: true,
      grant: {
        jobId: `j${i}`,
        lane: "alerts",
        short: false,
        duck: true,
        together: false,
        bundle: null,
        signal: controller.signal,
        release: (why) => entry.released.push(why),
      },
    });
    await time.settle();
  };
  return {
    sounds: sounds_,
    settings,
    bus,
    asked,
    published,
    notes,
    replies,
    given,
    kept,
    signIn: (id: string) => void (bookOwner = id),
    resolved,
    say,
    turn,
    time,
    stop,
    balance: () => balance,
    commands: () => commands,
  };
}

describe("names", () => {
  it("makes a name from a file's and keeps it free", () => {
    expect(soundNameFrom("Air Horn (2).wav")).toBe("air-horn-2");
    expect(soundNameFrom("!!!.mp3")).toBe("sound");
    expect(freeSoundName("airhorn", (n) => n === "airhorn" || n === "airhorn-2")).toBe("airhorn-3");
    expect(soundNameInMessage("#AirHorn again!!")).toBe("airhorn");
    expect(soundNameInMessage("#airhorn!")).toBe("airhorn");
    expect(soundNameInMessage("hey #airhorn")).toBeNull();
  });

  it("refuses a name four ways, as S-57 words them", async () => {
    const rules = [
      { id: "rule-hype", kind: "command", name: "!hype", enabled: true, triggers: [{ event: "chat.command", command: { name: "hype", aliases: [] } }] },
    ] as unknown as Rule[];
    const t = await setup([sound("airhorn")], { rules });
    expect(t.sounds.checkName({ name: "airhorn" }).problem).toBe("Another sound is called #airhorn. Choose another name, or open #airhorn.");
    expect(t.sounds.checkName({ name: "hype" })).toMatchObject({ command: "rule-hype", suggest: "hype-2" });
    expect(t.sounds.checkName({ name: "hype", command: "rule-hype" }).problem).toBeNull();
    expect(t.sounds.checkName({ name: "sounds" }).problem).toMatch(/^#sounds is ShowSteward's own/);
    expect(t.sounds.checkName({ name: "big wow!" }).problem).toBe('Only letters, numbers and dashes: "big wow!" has a space and a !. #big-wow would work.');
    t.stop();
  });
});

describe("the layouts' Sounds widgets", () => {
  it("says so when a layout gets one, and nothing when a layout changes in another way", async () => {
    let widget: string | null = null;
    const t = await setup([], { layouts: () => [{ id: "main", name: "Gameplay", widget, onAir: true }] });
    const said: (string | null)[] = [];
    t.sounds.subscribe((s) => said.push(s.layouts[0]!.widget));
    t.sounds.layoutsChanged();
    widget = "in the middle";
    t.sounds.layoutsChanged();
    t.sounds.layoutsChanged();
    expect(said).toEqual([null, "in the middle"]);
    t.stop();
  });
});

describe("#sounds in chat", () => {
  const port: SoundsPagePort = { send: () => Promise.resolve({ ok: true }), drop: () => Promise.resolve({ ok: true }) };
  const price = { on: true, amount: 50, currency: "coins" } as Sound["price"];

  it("answers with the page's link while the page is on, and with the sounds' names while it is off", async () => {
    const all = [sound("airhorn"), sound("bonk"), sound("dear", { price }), sound("quiet", { on: false }), sound("reward-only", { chat: false })];
    const t = await setup(all, { page: port });
    await t.say("alex", "#sounds");
    expect(t.replies).toEqual(["Sounds you can play: showsteward.com/sounds/comedymonkey"]);
    await t.settings.set(soundsPageArea, { on: false });
    // Not again within the wait.
    await t.say("alex", "#sounds");
    expect(t.replies).toHaveLength(1);
    await t.time.advance(30_000);
    await t.say("alex", "#sounds");
    expect(t.replies.slice(1)).toEqual(["Sounds you can play: #airhorn, #bonk"]);
    expect(t.notes).toEqual(["#sounds · alex: the link to your list was sent", "#sounds · alex: the names of your sounds were sent"]);
    t.stop();
  });

  it("says nothing with Sounds off, or no sound to name", async () => {
    const t = await setup([sound("dear", { price })]);
    await t.say("alex", "#sounds");
    await t.settings.set(soundsArea, { ...t.settings.get(soundsArea), sounds: [sound("airhorn")], settings: { ...SOUNDS_STARTING_SETTINGS, on: false } });
    await t.say("alex", "#sounds");
    expect(t.replies).toEqual([]);
    t.stop();
  });

  it("fits the names in one chat message, whatever the streamer's words, and says how many are left", async () => {
    const many = Array.from({ length: 100 }, (_, i) => sound(`sound-number-${i + 1}`));
    const t = await setup(many);
    await t.say("alex", "#sounds");
    expect(t.replies[0]!.length).toBeLessThanOrEqual(500);
    expect(t.replies[0]).toMatch(/^Sounds you can play: #sound-number-1, #sound-number-2, .* and \d+ more$/);
    const now = t.settings.get(soundsArea);
    await t.settings.set(soundsArea, { ...now, settings: { ...now.settings, answer: { text: "{user}: {link}. All {count}: {link}!", waitSeconds: 0 } } });
    await t.say("alex", "#sounds");
    expect(t.replies[1]!.length).toBeLessThanOrEqual(500);
    expect(t.replies[1]).toMatch(/^alex: #sound-number-1, .* more\. All 100: #sound-number-1, .* more!$/);
    expect(soundNamesInChat(["a", "b", "c"], 10)).toBe("#a, #b, #c");
    expect(soundNamesInChat(["aaaa", "bbbb", "cccc"], 16)).toBe("#aaaa and 2 more");
    expect(soundNamesInChat(["aaaa", "bbbb"], 3)).toBe("");
    t.stop();
  });

  it("an answer that couldn't be sent doesn't make the next to ask wait", async () => {
    let away = true;
    const t = await setup([sound("airhorn")], { chatAway: () => away });
    await t.say("alex", "#sounds");
    away = false;
    await t.say("sam", "#sounds");
    expect(t.replies).toEqual(["Sounds you can play: #airhorn"]);
    t.stop();
  });
});

describe("the list page (SP-01)", () => {
  const stand = () => {
    const lists: SoundsPageList[] = [];
    /** What the public page shows; null when it is down. */
    let shown: SoundsPageList | null = null;
    let drops = 0;
    const port: SoundsPagePort = {
      send: (list) => (lists.push(list), (shown = list), Promise.resolve({ ok: true })),
      drop: () => ((shown = null), drops++, Promise.resolve({ ok: true })),
    };
    return { port, lists, shown: () => shown, drops: () => drops };
  };

  it("sends the channel's picture from Twitch with the list", async () => {
    const page = stand();
    const picture = "https://static-cdn.jtvnw.net/jtv_user_pictures/a1b2c3-profile_image-300x300.png";
    const t = await setup([sound("airhorn")], { page: page.port, picture });
    await t.time.settle();
    expect(page.lists).toHaveLength(1);
    expect(page.lists[0]).toMatchObject({ channel: "comedymonkey", picture, sounds: [{ name: "airhorn" }] });
    t.stop();
  });

  it("sends no picture that isn't on Twitch's picture server: the page shows the first letter", async () => {
    for (const picture of [null, "https://evil.example/jtv_user_pictures/a.png", "http://static-cdn.jtvnw.net/jtv_user_pictures/a.png"]) {
      const page = stand();
      const t = await setup([sound("airhorn")], { page: page.port, picture });
      await t.time.settle();
      expect(page.lists[0]!.picture).toBeNull();
      t.stop();
    }
  });

  it("stays down when it is switched off while a list waits for the picture, and sends only the newest of two that wait", async () => {
    // Bug: the switch was read before the wait, so the public list came back after it was switched off.
    const page = stand();
    const waiting: ((picture: string | null) => void)[] = [];
    const t = await setup([sound("airhorn")], { page: page.port, askPicture: () => new Promise((resolve) => waiting.push(resolve)) });
    await t.time.settle();
    expect(waiting).toHaveLength(1);
    expect(await t.sounds.setPage(false)).toMatchObject({ ok: true, message: "Your list page is off." });
    waiting[0]!(null);
    await t.time.settle();
    expect([page.lists.length, page.shown()]).toEqual([0, null]);

    const first = t.sounds.setPage(true);
    await t.time.settle();
    const second = t.sounds.sendPage();
    await t.time.settle();
    waiting[2]!(null);
    await t.time.settle();
    waiting[1]!(null);
    expect((await Promise.all([first, second])).map((r) => r.ok)).toEqual([true, true]);
    expect(page.lists).toHaveLength(1);
    t.stop();
  });

  it("comes down when a restore switches it off and goes up when one switches it on, and the page's own switch asks once", async () => {
    // Bug: only the switch on the page was heard, so a restore that turned it off left the public page up.
    const page = stand();
    const t = await setup([sound("airhorn")], { page: page.port });
    await t.time.settle();
    expect(page.shown()).not.toBeNull();
    await t.settings.set(soundsPageArea, { on: false });
    await t.time.settle();
    expect([page.shown(), page.drops()]).toEqual([null, 1]);
    await t.settings.set(soundsPageArea, { on: true });
    await t.time.settle();
    expect([page.shown() === null, page.lists.length]).toEqual([false, 2]);
    await t.sounds.setPage(false);
    await t.sounds.setPage(true);
    await t.time.settle();
    expect([page.drops(), page.lists.length]).toEqual([2, 3]);
    t.stop();
  });

  it("sends the list once after a profile switch or a restore replaces the sounds, and once after an edit here", async () => {
    // Bug: only edits made here were sent, so the public page kept the sounds of the profile before.
    const page = stand();
    const t = await setup([sound("airhorn")], { page: page.port });
    await t.time.settle();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      await t.settings.set(soundsArea, { ...t.settings.get(soundsArea), sounds: [sound("bonk")] });
      await vi.advanceTimersByTimeAsync(5000);
      await t.time.settle();
      expect(page.lists.map((l) => l.sounds.map((s) => s.name))).toEqual([["airhorn"], ["bonk"]]);
      await t.sounds.setOn(sound("bonk").id, false);
      await vi.advanceTimersByTimeAsync(5000);
      await t.time.settle();
      expect(page.lists.map((l) => l.sounds.length)).toEqual([1, 1, 0]);
    } finally {
      vi.useRealTimers();
      t.stop();
    }
  });

  it("sends the newest list by itself after the relay says too many, and calls the page out of date only the third time in a row", async () => {
    const page = stand();
    const sent: number[] = [];
    let answer: SoundsPageOutcome = { ok: true };
    const port: SoundsPagePort = { ...page.port, send: (list) => (sent.push(list.sounds.length), Promise.resolve(answer)) };
    const t = await setup([sound("airhorn"), sound("bonk")], { page: port });
    await t.time.settle();
    expect(sent).toEqual([2]);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const pass = async (ms: number): Promise<void> => {
      await vi.advanceTimersByTimeAsync(ms);
      await t.time.settle();
    };
    try {
      // Held back in this copy, however often, is not a refusal.
      answer = { ok: false, reason: "busy", waiting: { ms: 12_000, asked: false } };
      for (let i = 0; i < 4; i++) expect(await t.sounds.sendPage()).toMatchObject({ ok: true });
      expect(t.sounds.state().page.problem).toBeNull();

      answer = { ok: false, reason: "busy", waiting: { ms: 60_000, asked: true } };
      expect(await t.sounds.sendPage()).toMatchObject({ ok: true, message: "Your list page changes within a few minutes." });
      await t.settings.set(soundsArea, { ...t.settings.get(soundsArea), sounds: [sound("bonk")] });
      sent.length = 0;
      // The edit goes two seconds later, in place of what waited. The page's client holds it back until the relay's minute is over.
      answer = { ok: false, reason: "busy", waiting: { ms: 58_000, asked: false } };
      await pass(2000);
      expect([sent, t.sounds.state().page.problem]).toEqual([[1], null]);
      answer = { ok: false, reason: "busy", waiting: { ms: 60_000, asked: true } };
      sent.length = 0;
      await pass(58_000);
      expect([sent, t.sounds.state().page.problem]).toEqual([[1], null]);
      await pass(59_000);
      expect(sent).toHaveLength(1);
      await pass(1000);
      expect([sent.length, t.sounds.state().page.problem]).toEqual([2, "busy"]);

      answer = { ok: true };
      await pass(60_000);
      expect([sent.length, t.sounds.state().page.problem]).toEqual([3, null]);
      await pass(10 * 60_000);
      expect(sent).toHaveLength(3);
    } finally {
      vi.useRealTimers();
      t.stop();
    }
  });
});

describe("playing from chat", () => {
  it("queues #name in the Alerts lane, plays it with its small alert and counts it", async () => {
    const t = await setup([sound("airhorn")]);
    await t.say("tin_can_tom", "#AIRHORN lol");
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]!.play).toMatchObject({ lane: "alerts", rule: { id: "sound-idairhorn", name: "#airhorn" }, label: "#airhorn · tin_can_tom" });
    expect(t.asked[0]!.play.paid).toBeUndefined();
    await t.turn(0);
    const play = t.published.find((p) => p.type === SOUNDS_FEED_EVENTS.play)!.payload as { alert: { text: string }; volume: number; durationMs: number };
    expect(play).toMatchObject({ alert: { text: "tin_can_tom played #airhorn" }, volume: 0.8, durationMs: 2000 });
    expect(t.asked[0]!.released).toEqual([undefined]);
    expect(t.notes).toContain("tin_can_tom played #airhorn");
    expect(t.sounds.state().sounds[0]).toMatchObject({ plays: 1, last: { by: "tin_can_tom" } });
    expect(t.sounds.marks().marks[0]).toMatchObject({ messageId: "m1", mark: "played" });
    t.stop();
  });

  it("turns away a sound waiting between plays and one over the queue limit, without a reply", async () => {
    const t = await setup([sound("airhorn"), sound("bonk", { waitSeconds: 0 })]);
    await t.say("a", "#airhorn");
    await t.say("b", "#airhorn");
    expect(t.sounds.marks().marks[0]).toMatchObject({ messageId: "m2", mark: "waiting", seconds: 30 });
    await t.say("c", "#bonk");
    await t.say("d", "#bonk");
    await t.say("e", "#bonk");
    expect(t.asked).toHaveLength(3);
    expect(t.sounds.marks().marks[0]).toMatchObject({ messageId: "m5", mark: "away", why: "queue full" });
    expect(t.notes).toEqual([]);
    t.stop();
  });

  it("gives a price back to the channel it was taken on when another has signed in since", async () => {
    // Bug: it went into whichever channel's balances were open when the sound was dropped.
    const t = await setup([sound("airhorn", { price: { on: true, amount: 100, currency: "coins" } })]);
    await t.say("a", "#airhorn");
    expect(t.balance()).toBe(900);
    t.signIn("ch2");
    t.sounds.dropHeld();
    await t.time.settle();
    expect([t.balance(), t.given, t.kept]).toEqual([900, [], [{ amount: 100, channel: "ch1" }]]);
    expect(t.notes).toContain("a gets 100 Coins back once the channel they paid on is signed in again: #airhorn didn't play");
    t.stop();
  });

  it("takes the price when it is queued, and gives it back when Catch up in one drops it", async () => {
    const t = await setup([sound("goat", { waitSeconds: 0, price: { on: true, amount: 100, currency: "coins" } })], { balance: 150 });
    await t.say("deedee", "#goat");
    expect(t.balance()).toBe(50);
    // D-54: the queue carries what was paid, so Take out can name it.
    expect(t.asked[0]!.play.paid).toBe("100 Coins");
    await t.say("deedee", "#goat");
    expect(t.notes).toContain("short");
    // "Catch up in one" drops it: the play leaves the queue, as one taken out does.
    t.sounds.dropHeld();
    await t.time.settle();
    expect(t.given).toEqual([100]);
    expect(t.balance()).toBe(150);
    expect(t.notes).toContain("1 held sound wasn't played");
    t.stop();
  });
});

describe("rewards", () => {
  it("plays instead of the reward alert, marks it done, and refunds while the sound is off", async () => {
    const t = await setup([
      sound("drumroll", { reward: { on: true, id: "r1", title: "Drumroll please", cost: 500 } }),
      sound("off", { on: false, reward: { on: true, id: "r2", title: "Off", cost: 5 } }),
    ]);
    const redeem = async (rewardId: string, redemptionId: string) => {
      const sent = t.bus.publish({
        type: "twitch.reward.redeemed",
        source: "twitch",
        payload: {
          user: { id: "9", login: "rookwood", displayName: "Rookwood", roles: [] },
          reward: { id: rewardId, title: "Drumroll please", cost: 500 },
          redemptionId,
          input: "",
        },
      });
      expect(sent.ok ? "" : sent.error).toBe("");
      await t.time.settle();
    };
    expect(t.sounds.playsInstead({ id: "e", type: "twitch.reward.redeemed", timestamp: 0, source: "twitch", payload: { reward: { id: "r1" } } })).toBe(
      "#drumroll",
    );
    expect(t.sounds.soundFor("r1")).toEqual({ id: "iddrumroll", name: "drumroll" });
    await redeem("r1", "x1");
    expect(t.asked[0]!.play.label).toBe("#drumroll · Rookwood, a reward");
    expect(t.asked[0]!.play.paid).toBe("500 points");
    await t.turn(0);
    expect(t.resolved).toEqual(["x1:fulfilled"]);
    expect(t.notes).toContain("Rookwood redeemed Drumroll please · 500 points: played #drumroll");
    await redeem("r2", "x2");
    expect(t.resolved).toEqual(["x1:fulfilled", "x2:canceled"]);
    t.stop();
  });
});

describe("commands that only played a sound", () => {
  it("become sounds once, with their wait and switch, and the commands are removed", async () => {
    const step = (asset: string) => [{ type: "action", action: "sound.play", params: { sound: { source: "file", asset }, volume: 1 } }];
    const command = (id: string, name: string, more: Partial<ChatCommandMessage> = {}): ChatCommandMessage =>
      ({
        id,
        name,
        aliases: [],
        reply: "",
        permission: "everyone",
        cooldownSeconds: 30,
        userCooldownSeconds: 0,
        enabled: true,
        steps: step(`${name}.ogg`),
        ...more,
      }) as ChatCommandMessage;
    const t = await setup([], {
      commands: [command("c1", "airhorn"), command("c2", "scream", { permission: "subscribers", enabled: false }), command("c3", "hello", { reply: "Hi!" })],
    });
    await t.sounds.moveCommands();
    const state = t.sounds.state();
    expect(state.sounds.map((s) => [s.sound.name, s.sound.on, s.sound.waitSeconds])).toEqual([
      ["airhorn", true, 30],
      ["scream", false, 30],
    ]);
    expect(state.moved?.moved).toEqual([
      { word: "airhorn", name: "airhorn", note: "Same wait, 30 s. Free.", warn: false },
      { word: "scream", name: "scream", note: "Was for Subs; sounds are for everyone. It was off, so it stays off.", warn: true },
    ]);
    expect(t.commands().map((c) => c.id)).toEqual(["c3"]);
    expect(t.notes).toEqual(["2 commands that only played a sound became sounds: !airhorn and !scream. The commands were removed."]);
    await t.sounds.moveCommands();
    expect(t.sounds.state().sounds).toHaveLength(2);
    t.stop();
  });
});
