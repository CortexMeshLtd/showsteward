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
    /** Why nobody hears a sound now. */
    unheard?: () => string | null;
    /** Twitch won't take an answer about a redemption now. */
    twitchAway?: () => boolean;
    /** Twitch won't delete a reward now. */
    keepsRewards?: () => boolean;
    /** The rewards the streamer has given a rule of their own. */
    used?: () => string[];
    /** No overlay page is open now: what is sent waits for one, on the pretend clock. */
    noPage?: () => boolean;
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
  await settings.set(soundsArea, { settings: { ...SOUNDS_STARTING_SETTINGS, liveOnly: false }, sounds, moved: null, commandsMoved: false, sent: {}, left: {} });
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
  /** What Twitch was asked about redemptions and rewards, in order. */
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
      if (options.noPage?.()) return { ok: true, value: 0 };
      published.push({ type, payload });
      return { ok: true, value: 1 };
    },
    cannotShow: () => options.unheard?.() ?? null,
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
      used: (id) => options.used?.().includes(id) ?? false,
      remove: (id) => {
        if (options.keepsRewards?.()) return Promise.reject(new Error("Twitch could not be reached"));
        resolved.push(`${id} deleted`);
        return Promise.resolve();
      },
      resolve: (_r, id, status) => {
        if (options.twitchAway?.()) return Promise.reject(new Error("Twitch could not be reached"));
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
    sleep: (ms, signal) =>
      options.noPage
        ? new Promise((resolve) => {
            const cancel = time.schedule(() => resolve(true), ms);
            signal.addEventListener("abort", () => (cancel(), resolve(false)), { once: true });
          })
        : Promise.resolve(!signal.aborted),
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
    // As the queue does it: a play that is called off loses its turn.
    entry.play.signal?.addEventListener("abort", () => controller.abort(), { once: true });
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
});

describe("how often a sound was played", () => {
  it("counts a sound as it plays, and never one that was taken out, dropped or not shown", async () => {
    let unheard: string | null = null;
    const alert = { on: true, text: "{user}: {sound} number {count}" };
    const t = await setup([sound("airhorn", { waitSeconds: 0, alert }), sound("bonk", { waitSeconds: 0 })], { unheard: () => unheard });
    const played = () => Object.fromEntries(t.sounds.state().sounds.map((s) => [s.sound.name, [s.plays, s.last?.by ?? null]]));
    await t.say("ann", "#airhorn");
    await t.say("ben", "#bonk");
    // Waiting isn't played.
    expect(played()).toEqual({ airhorn: [0, null], bonk: [0, null] });
    // Ben's is dropped by Catch up in one, with Ann's: neither was heard.
    t.sounds.dropHeld();
    await t.time.settle();
    // And this one's turn comes with the overlay hidden.
    await t.say("ben", "#bonk");
    unheard = "The overlay is hidden";
    await t.turn(2);
    expect(t.sounds.marks().marks[0]).toMatchObject({ mark: "away", why: "not on stream" });
    expect(played()).toEqual({ airhorn: [0, null], bonk: [0, null] });

    unheard = null;
    await t.say("cat", "#airhorn");
    await t.say("dee", "#airhorn");
    await t.turn(3);
    expect(played()).toEqual({ airhorn: [1, "cat"], bonk: [0, null] });
    await t.turn(4);
    expect(played()).toEqual({ airhorn: [2, "dee"], bonk: [0, null] });
    // The small alert counts the play it stands beside.
    const texts = t.published.filter((p) => p.type === SOUNDS_FEED_EVENTS.play).map((p) => (p.payload as { alert: { text: string } }).alert.text);
    expect(texts).toEqual(["cat: #airhorn number 1", "dee: #airhorn number 2"]);
    // A test and a replay show the number there is.
    await t.sounds.test("idairhorn");
    expect((t.published.at(-1)!.payload as { alert: { text: string } }).alert.text).toBe("You: #airhorn number 2");
    expect(played()).toEqual({ airhorn: [2, "dee"], bonk: [0, null] });
    t.stop();
  });
});

describe("rewards", () => {
  const drumroll = () => sound("drumroll", { reward: { on: true, id: "r1", title: "Drumroll please", cost: 500 } });
  const redeemOn = (t: Awaited<ReturnType<typeof setup>>) => async (redemptionId: string) => {
    t.bus.publish({
      type: "twitch.reward.redeemed",
      source: "twitch",
      payload: {
        user: { id: "9", login: "rookwood", displayName: "Rookwood", roles: [] },
        reward: { id: "r1", title: "Drumroll please", cost: 500 },
        redemptionId,
        input: "",
      },
    });
    await t.time.settle();
  };

  it("gives waiting redemptions back before the reward is deleted with its sound, or by itself", async () => {
    // Bug: Twitch marks what waits as done when a reward is deleted, so the refund that came after it failed (decision 66).
    const t = await setup([drumroll()]);
    const redeem = redeemOn(t);
    await redeem("x1");
    await redeem("x2");
    await t.settings.set(soundsArea, {
      ...t.settings.get(soundsArea),
      sounds: [{ ...drumroll(), reward: { ...drumroll().reward, on: false } }],
    });
    expect(await t.sounds.sendReward("iddrumroll")).toMatchObject({ ok: true, message: "The reward was deleted from Twitch." });
    expect(t.resolved).toEqual(["x1:canceled", "x2:canceled", "r1 deleted"]);
    expect(t.sounds.state().sounds[0]!.sound.reward.id).toBeNull();
    t.stop();

    const second = await setup([drumroll(), sound("bonk")]);
    const again = redeemOn(second);
    await second.say("ann", "#bonk");
    await again("x3");
    const deleting = second.sounds.remove("iddrumroll");
    // Redeemed while it is being deleted: given back too, never left waiting on a reward that goes.
    await again("x4");
    expect(await deleting).toMatchObject({ ok: true, message: "#drumroll deleted." });
    expect(second.resolved.slice(0, 2).sort()).toEqual(["x3:canceled", "x4:canceled"]);
    expect(second.resolved.slice(2)).toEqual(["r1 deleted"]);
    // Only this sound's.
    expect(second.asked[0]!.released).toEqual([]);
    second.stop();
  });

  it("gives back what is redeemed while the reward is being deleted by itself, before it goes", async () => {
    const t = await setup([drumroll()]);
    const redeem = redeemOn(t);
    await redeem("x1");
    await t.settings.set(soundsArea, { ...t.settings.get(soundsArea), sounds: [{ ...drumroll(), reward: { ...drumroll().reward, on: false } }] });
    const deleting = t.sounds.sendReward("iddrumroll");
    await redeem("x2");
    expect(await deleting).toMatchObject({ ok: true });
    expect(t.resolved.slice(0, 2).sort()).toEqual(["x1:canceled", "x2:canceled"]);
    expect(t.resolved.slice(2)).toEqual(["r1 deleted"]);
    expect(t.asked).toHaveLength(1);
    t.stop();
  });

  it("gives back one that has its turn but waits for an overlay page, before the reward goes", async () => {
    const t = await setup([drumroll()], { noPage: () => true });
    await redeemOn(t)("x1");
    await t.turn(0);
    await t.time.advance(1000);
    const deleting = t.sounds.remove("iddrumroll");
    await t.time.settle();
    expect(await deleting).toMatchObject({ ok: true, message: "#drumroll deleted." });
    expect(t.resolved).toEqual(["x1:canceled", "r1 deleted"]);
    t.stop();
  });

  it("gives the points back for a reward that is still on Twitch after its sound was deleted, until I use it for something else", async () => {
    let used: string[] = [];
    const t = await setup([drumroll()], { keepsRewards: () => true, used: () => used });
    const redeem = redeemOn(t);
    expect(await t.sounds.remove("iddrumroll")).toMatchObject({
      message: "#drumroll deleted. Its reward couldn't be deleted from Twitch: delete it in Channel rewards.",
    });
    await redeem("x1");
    expect(t.resolved).toEqual(["x1:canceled"]);
    expect(t.notes).toEqual(["Rookwood redeemed Drumroll please: #drumroll was deleted, so the points went back. Delete the reward in Channel rewards"]);
    const event = { id: "e", type: "twitch.reward.redeemed", timestamp: 0, source: "twitch", payload: { reward: { id: "r1" } } };
    expect(t.sounds.playsInstead(event)).toBe("#drumroll");
    used = ["r1"];
    await redeem("x2");
    expect(t.resolved).toEqual(["x1:canceled"]);
    expect(t.sounds.playsInstead(event)).toBeNull();
    t.stop();
  });

  it("leaves the reward on Twitch when the points of one that waits couldn't be given back, and says so", async () => {
    let away = false;
    const t = await setup([drumroll()], { twitchAway: () => away });
    await redeemOn(t)("x1");
    away = true;
    expect(await t.sounds.remove("iddrumroll")).toMatchObject({
      ok: true,
      message:
        "#drumroll deleted. Its reward is still on Twitch, as the points for a redemption that was waiting couldn't be given back: refund it on the dashboard, then delete the reward in Channel rewards.",
    });
    expect(t.resolved).toEqual([]);
    expect(t.sounds.state().sounds).toEqual([]);
    t.stop();
  });
});
