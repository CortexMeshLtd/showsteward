// The mod view's giveaways (decision 68, MV-19), a mod's channels in pages and a device's short id (stage 9A): every new
// schema parses once (lesson 234), and the page's own copy of
// the giveaways' limits stays the same as the contract's.
import { describe, expect, it } from "vitest";
import { MIXER_LIMITS, mixerChannelIdSchema } from "./mixer.js";
import { GIVEAWAY_LIMITS, GIVEAWAY_LINES, giveawayAnywhereWordSchema, giveawayIdSchema, giveawayRunIdSchema, giveawayWordSchema } from "./giveaways.js";
import {
  MOD_ACTION_TICK,
  MOD_ASK_ANSWER,
  MOD_ASK_TICK,
  MOD_GIVEAWAY_LIMITS,
  MOD_GIVEAWAY_LINES,
  MOD_TICK_INFO,
  MOD_VIEW_TICKS,
  MODVIEW_LIMITS,
  deviceCheckOf,
  isHeldType,
  modActionSchema,
  modAskSchema,
  modChannelsPath,
  modCopySchema,
  modGiveawaySchema,
  modUnmuteAskSchema,
  modViewDataSchema,
  modViewDeviceSchema,
  modViewUnmuteParamsSchema,
  mvChannelsSchema,
  mvSessionSchema,
  readAllModChannels,
  ticksOfLevel,
  type ModGiveaway,
  type MvChannels,
} from "./modview.js";

const RUN = "gr-abc123";
const giveaway: ModGiveaway = {
  name: "Elden Ring key",
  prize: "Elden Ring key (Steam)",
  how: "I'll whisper you the key.",
  enter: {
    command: { on: true, word: "join" },
    reward: { on: true, title: "Enter the giveaway", cost: 100 },
    anywhere: { on: false, word: "giveaway" },
  },
  who: { who: "followers", followDays: 7, mods: false, vips: false, accountDays: null, watchMinutes: null, leaveOutPastWinners: true },
  timer: { closeMinutes: 5, remindMinutes: null },
  winners: { count: 1, mode: "oneByOne", inChat: true, claimSeconds: 60 },
  lineSet: "friendly",
  lines: {
    opening: "Giveaway: {prize}!",
    reminder: "",
    closed: "Closed.",
    winner: "{winner} wins!",
    accepted: "Well done {winner}.",
    cancelled: "Cancelled.",
    youreIn: "@{user} you're in!",
    notThisTime: "@{user} not this time.",
  },
};

describe("the mod view's giveaways in the protocol", () => {
  it("keeps the page's limits and lines the same as the giveaways contract", () => {
    for (const [key, value] of Object.entries(MOD_GIVEAWAY_LIMITS)) expect(GIVEAWAY_LIMITS[key as keyof typeof GIVEAWAY_LIMITS], key).toEqual(value);
    expect([...MOD_GIVEAWAY_LINES]).toEqual([...GIVEAWAY_LINES]);
    const shape = modGiveawaySchema.shape;
    for (const word of ["join", "enter_2", "JOIN", "two words", "", "x".repeat(51)])
      expect(shape.enter.shape.command.shape.word.safeParse(word).success, word).toBe(giveawayWordSchema.safeParse(word).success);
    for (const word of ["giveaway", "Glück", "two words", "x".repeat(31)])
      expect(shape.enter.shape.anywhere.shape.word.safeParse(word).success, word).toBe(giveawayAnywhereWordSchema.safeParse(word).success);
    for (const id of ["gv-abc123", "gv-ab", "gr-abc123"]) expect(shape.id.safeParse(id).success, id).toBe(giveawayIdSchema.safeParse(id).success);
    expect(giveawayRunIdSchema.safeParse(RUN).success).toBe(true);
  });

  it("gives Helpers the look and Trusted mods all three ticks, with an area of their own", () => {
    expect(ticksOfLevel("helper")).toContain("giveaways.see");
    expect(ticksOfLevel("helper")).not.toContain("giveaways.run");
    expect(ticksOfLevel("trusted")).toEqual(expect.arrayContaining(["giveaways.see", "giveaways.run", "giveaways.change"]));
    expect(MOD_TICK_INFO["giveaways.run"].area).toBe("giveaways");
    expect(MOD_VIEW_TICKS.giveaways).toEqual(["giveaways.see", "giveaways.run", "giveaways.change"]);
    expect(MOD_ASK_TICK["giveaways.find"]).toBe("giveaways.see");
  });

  it("parses each giveaway action, with its tick; only a saved giveaway can be prepared while ShowSteward is closed", () => {
    const actions = [
      { type: "giveaways.run", giveawayId: "gv-abc123" },
      { type: "giveaways.close", run: RUN },
      { type: "giveaways.reopen", run: RUN },
      { type: "giveaways.draw", run: RUN },
      { type: "giveaways.accept", run: RUN, place: null },
      { type: "giveaways.redraw", run: RUN, place: 2 },
      { type: "giveaways.cancel", run: RUN },
      { type: "giveaways.remind", run: RUN },
      { type: "giveaways.addTime", run: RUN },
      { type: "giveaways.pick", prize: "" },
      { type: "giveaways.raffle" },
      { type: "giveaways.save", giveaway, base: null },
    ] as const;
    for (const action of actions) {
      const parsed = modActionSchema.safeParse(action);
      expect(parsed.success, action.type).toBe(true);
      expect(MOD_ACTION_TICK[action.type]).toBe(action.type === "giveaways.save" ? "giveaways.change" : "giveaways.run");
      expect(isHeldType(action.type), action.type).toBe(action.type === "giveaways.save");
    }
    expect(modActionSchema.safeParse({ type: "giveaways.close", run: "not-a-run" }).success).toBe(false);
    expect(modActionSchema.safeParse({ type: "giveaways.save", giveaway: { ...giveaway, lines: { opening: "Hi" } }, base: null }).success).toBe(true);
    expect(modActionSchema.safeParse({ type: "giveaways.save", giveaway: { ...giveaway, lines: { opening: "x".repeat(401) } }, base: null }).success).toBe(
      false,
    );
    expect(modActionSchema.safeParse({ type: "giveaways.save", giveaway: { ...giveaway, price: null }, base: null }).success).toBe(false);
  });

  it("parses the question, its answer, the view, Home's chip and the copy", () => {
    expect(modAskSchema.safeParse({ type: "giveaways.find", find: "peat" }).success).toBe(true);
    const person = { id: "1234", login: "peat_and_moss", name: "Peat_and_Moss" };
    expect(MOD_ASK_ANSWER["giveaways.find"].safeParse({ entrants: [{ user: person, via: "!join", at: 1, refused: null }] }).success).toBe(true);
    const view = {
      view: "giveaways",
      now: {
        run: RUN,
        giveawayId: "gv-abc123",
        name: "Elden Ring key",
        prize: "Elden Ring key (Steam)",
        phase: "winner",
        kind: "entries",
        openedAt: 1,
        endsAt: null,
        ways: '!join, or the reward "Enter the giveaway"',
        whoWords: "Followers of 7 days or more",
        price: null,
        count: 214,
        lastMinute: 12,
        recent: [{ user: person, via: "!join", at: 2, refused: "follows 2 days" }],
        winnersWanted: 1,
        mode: "oneByOne",
        claimSeconds: 60,
        winners: [
          {
            place: 1,
            user: person,
            state: "answered",
            drawnAt: 3,
            inDraw: 209,
            claimUntil: 63_003,
            answeredAt: 4,
            facts: "in chat · follows 9 months",
            chatSince: [{ at: 4, text: "omg" }],
          },
        ],
        drawingUntil: null,
        by: "PixelWarden (mod view)",
        drawnBy: "you",
        pretend: false,
        cancelled: false,
        cancelWords: 'Nobody wins. The line "Cancelled" is said in chat.',
      },
      saved: [
        {
          id: "gv-abc123",
          name: "Elden Ring key",
          prize: "Elden Ring key (Steam)",
          line: "!join · free · 1 winner",
          version: 7,
          edit: { ...giveaway, id: "gv-abc123" },
        },
      ],
      raffle: { on: true, pot: 5000, seconds: 30, currency: "Coins", running: null, why: null },
      live: true,
    };
    expect(modViewDataSchema.safeParse(view).success).toBe(true);
    expect(modViewDataSchema.safeParse({ view: "home", waiting: [], summary: [], today: [], giveaway: "open" }).success).toBe(true);
    const copy = { at: 1, level: "trusted", ticks: ["giveaways.change"], wheels: null, games: null, rewards: null, points: null, outcomes: [] };
    expect(modCopySchema.safeParse(copy).success).toBe(true);
    expect(modCopySchema.safeParse({ ...copy, giveaways: [{ ...giveaway, id: "gv-abc123", version: 3 }] }).success).toBe(true);
  });
});

describe("a mod's channels in pages (the Cloudflare free plan's 50 calls a request)", () => {
  const channel = (n: number, live = false) => ({
    userId: String(1000 + n),
    login: `channel_${String(n).padStart(3, "0")}`,
    name: `Channel ${n}`,
    level: "helper" as const,
    live,
    appOn: false,
    held: 0,
  });
  const all = Array.from({ length: MODVIEW_LIMITS.channelsPerMod }, (_, i) => channel(i, i === 77));
  /** The relay's pages: by login after `after`, channelsPage at a time. */
  const pageOf = (after: string | null): MvChannels => {
    const rest = all.filter((c) => after === null || c.login > after);
    const page = rest.slice(0, MODVIEW_LIMITS.channelsPage);
    return { channels: page, next: rest.length > page.length ? page.at(-1)!.login : null };
  };

  it("reads every page once, live first, and none when a page can't be read", async () => {
    expect(MODVIEW_LIMITS.channelsPage).toBeLessThanOrEqual(45);
    const asked: (string | null)[] = [];
    const read = await readAllModChannels((after) => (asked.push(after), Promise.resolve(pageOf(after))));
    expect(asked).toEqual([null, "channel_039", "channel_079"]);
    expect(read).toHaveLength(MODVIEW_LIMITS.channelsPerMod);
    expect(read![0]!.login).toBe("channel_077");
    expect(await readAllModChannels((after) => Promise.resolve(after === null ? pageOf(null) : null))).toBeNull();
    // A sign-in's first page, and a relay that keeps saying "more": it stops.
    const first = pageOf(null);
    expect(await readAllModChannels((after) => Promise.resolve(pageOf(after)), first)).toHaveLength(MODVIEW_LIMITS.channelsPerMod);
    let pages = 0;
    expect(await readAllModChannels(() => (pages++, Promise.resolve({ channels: [], next: "channel_000" })))).toEqual([]);
    expect(pages).toBeLessThanOrEqual(Math.ceil(MODVIEW_LIMITS.channelsPerMod / MODVIEW_LIMITS.channelsPage) + 1);
    expect(modChannelsPath("channel_039")).toBe("/v1/mods/channels?after=channel_039");
    expect(mvChannelsSchema.safeParse({ channels: [], next: "Not a login" }).success).toBe(false);
    expect(
      mvSessionSchema.safeParse({
        session: `1.${"A".repeat(43)}`,
        user: { userId: "1", login: "owl", name: "Owl" },
        expiresAt: 1,
        channels: [],
        channelsNext: "owl",
      }).success,
    ).toBe(true);
  });
});

describe("a device's short id, to compare by eye (15-mod-view-security.md)", () => {
  it("is twelve of Crockford's letters in threes of four, from the start of the id", () => {
    expect(deviceCheckOf("A".repeat(22))).toBe("0000-0000-0000");
    expect(deviceCheckOf("_".repeat(22))).toBe("ZZZZ-ZZZZ-ZZZZ");
    const check = deviceCheckOf("Kq3-x_9ZpQ7rT2vB1nM0aY");
    expect(check).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
    // Only the first ten letters count; another start is another id.
    expect(deviceCheckOf("Kq3-x_9ZpQ" + "A".repeat(12))).toBe(check);
    expect(deviceCheckOf("Lq3-x_9ZpQ7rT2vB1nM0aY")).not.toBe(check);
    expect(modViewDeviceSchema.safeParse({ userId: "1001", check, kind: "phone", lastSeenAt: 1 }).success).toBe(true);
    expect(modViewDeviceSchema.safeParse({ userId: "1001", check: "k7qm-2xra-9f3t", kind: "phone", lastSeenAt: 1 }).success).toBe(false);
  });
});

describe("the mixer for mods (decision 88, MV-20)", () => {
  it("is Trusted's, and names sounds as the mixer does", () => {
    expect(MODVIEW_LIMITS.mixerSounds).toBe(MIXER_LIMITS.channels);
    expect([ticksOfLevel("helper").includes("live.mixer"), ticksOfLevel("trusted").includes("live.mixer")]).toEqual([false, true]);
    for (const soundId of ["mic", "device-1a2b3c4d", "", "Mic", "x".repeat(41)])
      expect(modActionSchema.safeParse({ type: "mixer.mute", soundId, muted: true }).success, soundId).toBe(mixerChannelIdSchema.safeParse(soundId).success);
    const ask = {
      id: "6f1e0d5a-3c7b-4f2e-9a1d-2b8c4e5f6a7b",
      by: { userId: "201", login: "pixelwarden", name: "PixelWarden" },
      sound: { id: "mic", name: "Microphone", mic: true },
      at: 1,
    };
    expect(modUnmuteAskSchema.parse(ask)).toEqual(ask);
    expect(modViewUnmuteParamsSchema.safeParse({ askId: ask.id, answer: "yes" }).success).toBe(false);
  });
});
