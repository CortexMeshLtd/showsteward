/**
 * Raiding out (D-11 to D-13) with the real Helix client, sign-in and Start and Cancel a raid (../twitch-manage)
 * against the fake Twitch, which works the 90-second countdown out by itself. Three groups: the order of the
 * lists, what the drawer reads (suggestions, search, favourites), and the raid in progress with the raids sent.
 */
import { RAID_LIMITS, type RaidChannel, type TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeRaids, createTwitchHarness, type FakeRaidChannel, type FakeUser } from "../twitch-fake/index.js";
import { createTwitchManageHandlers } from "../twitch-manage/index.js";
import {
  createRaids,
  FAVOURITES_FULL,
  PREVIEW_KEPT_MS,
  previewOf,
  RAID_GRACE_MS,
  raidsArea,
  rankFollowing,
  rankSearch,
  rankSimilar,
  REHEARSAL_REFUSAL,
} from "./index.js";

const ME: FakeUser = { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" };
const OTHER: FakeUser = { id: "1002", login: "secondchannel", displayName: "SecondChannel" };
const STARTED = "2026-12-17T10:00:00Z";

const live = (id: string, login: string, viewers: number, change: Partial<FakeRaidChannel> = {}): FakeRaidChannel => ({
  id,
  login,
  name: login.replace(/^./, (c) => c.toUpperCase()),
  gameId: "27471",
  game: "Minecraft",
  language: "en",
  tags: ["Cozy"],
  labels: [],
  stream: { viewers, title: `${login} live`, startedAt: STARTED },
  ...change,
});

const card = (login: string, viewers: number, change: Partial<RaidChannel> = {}): RaidChannel => ({
  id: String(viewers),
  login,
  name: login,
  title: "",
  game: "Minecraft",
  language: "en",
  viewers,
  startedAt: null,
  tags: [],
  sameGame: false,
  sharedTags: [],
  labels: [],
  exact: false,
  ...change,
});

async function setup(options: { features?: TwitchFeature[]; scopes?: string[]; fetchPicture?: (url: string) => Promise<string | null> } = {}) {
  const h = await createTwitchHarness();
  await h.signIn(ME, options.features ?? ["raids"], options.scopes);
  const fake = createFakeRaids(h.twitch, h.time.clock, {
    channels: [
      live(ME.id, ME.login, 128, { name: ME.displayName, tags: ["Cozy", "Building"] }),
      live("2001", "blockbybea", 84, { tags: ["cozy", "Building"] }),
      live("2002", "fernandflint", 211, { gameId: "21", game: "Stardew Valley" }),
      live("3001", "tinkertilly", 112, { tags: ["Building", "Modded"] }),
      live("3002", "oreornothing", 96, { tags: null, labels: ["ProfanityVulgarity", "MatureGame"] }),
      live("3003", "bigminer", 9000),
      live("3004", "tinyminer", 2),
      live("3005", "frenchminer", 120, { language: "fr" }),
      live("4001", "lighthouselars", 1204, { gameId: "33", game: "Celeste", tags: null }),
      live("4002", "lighthouse", 30, { gameId: "33", game: "Celeste" }),
      { ...live("5001", "sleepyowl", 0), stream: null },
    ],
    follows: ["2001", "2002", "5001"],
  });
  const helix = createHelixClient({ tokens: h.auth, http: h.twitch, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const settings = createSettings({ root: "/data/settings", clock: h.time.clock, logger: silentLogger, areas: [raidsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const bus = createEventBus({ clock: h.time.clock, logger: silentLogger });
  let who: FakeUser | null = ME;
  let rehearsing = false;
  const manage = createTwitchManageHandlers({ helix, broadcasterId: () => who?.id ?? null, logger: silentLogger });
  const make = () =>
    createRaids({
      settings,
      helix,
      channel: () => (who ? { id: who.id, login: who.login, name: who.displayName } : null),
      manage: { start: (p) => manage["raids.start"](p), cancel: () => manage["raids.cancel"]() },
      bus,
      rehearsal: { active: () => rehearsing },
      clock: h.time.clock,
      schedule: h.time.schedule,
      logger: silentLogger,
      ...(options.fetchPicture ? { fetchPicture: options.fetchPicture } : {}),
    });
  const raids = make();
  raids.start();
  const now = (): number => h.time.clock.now().getTime();
  /** Twitch's channel.raid for this channel, as the engine hears it. */
  const went = (to: { id: string; login: string; name: string }, viewers: number, rehearsal = false) =>
    bus.publish(
      { type: "twitch.raid.outgoing", source: "twitch", payload: { user: { id: to.id, login: to.login, displayName: to.name }, viewers } },
      rehearsal ? { rehearsal: true } : {},
    );
  return {
    ...h,
    fake,
    raids,
    make,
    settings,
    now,
    went,
    switchTo: (user: FakeUser | null) => void (who = user),
    rehearse: (on: boolean) => void (rehearsing = on),
  };
}

describe("the order of the lists (kept from V1)", () => {
  it("similar streams go closest to your size first, two shared tags outweighing a little size; followed ones by game, tags, then size", () => {
    const pool = [card("huge", 9000), card("near", 110), card("small", 60), card("tiny", 1), card("tagged", 300, { sharedTags: ["Cozy", "Building"] })];
    expect(rankSimilar(pool, 128).map((c) => c.login)).toEqual(["tagged", "near", "small", "tiny", "huge"]);
    // Not live: you count as 5, so the smallest don't all win and the biggest come last.
    expect(rankSimilar(pool, null).map((c) => c.login)).toEqual(["tiny", "tagged", "small", "near", "huge"]);
    expect(rankSimilar(pool, 128, 2)).toHaveLength(2);

    const followed = [
      card("big", 500),
      card("same", 50, { sameGame: true }),
      card("sameTagged", 40, { sameGame: true, sharedTags: ["Cozy"] }),
      card("bigger", 900),
    ];
    expect(rankFollowing(followed).map((c) => c.login)).toEqual(["sameTagged", "same", "bigger", "big"]);
  });

  it("search puts the exact name first, with or without @, then the bigger channels", () => {
    const found = rankSearch([card("lighthouselars", 1204), card("lighthouse", 30)], " @Lighthouse ");
    expect(found.map((c) => [c.login, c.exact])).toEqual([
      ["lighthouse", true],
      ["lighthouselars", false],
    ]);
  });
});

describe("what the drawer reads from Twitch", () => {
  it("D-11: you, followed channels live now, similar streams in your category and language, and the Mature chip", async () => {
    const { raids } = await setup();
    const got = await raids.suggestions();
    if (!got.ok) throw new Error(got.reason);
    expect(got.me).toEqual({ live: true, viewers: 128, game: "Minecraft", language: "en" });
    // Followed and live: Bea plays your game and shares two tags (whatever their case); Fern doesn't. Sleepy is offline.
    expect(got.following.ok && got.following.channels.map((c) => [c.login, c.sameGame, c.sharedTags])).toEqual([
      ["blockbybea", true, ["cozy", "Building"]],
      ["fernandflint", false, ["Cozy"]],
    ]);
    // Similar: Minecraft in English, not you, not followed; French and Celeste left out; closest to 128 first.
    expect(got.similar.ok && got.similar.channels.map((c) => c.login)).toEqual(["tinkertilly", "oreornothing", "tinyminer", "bigminer"]);
    const ore = got.similar.ok ? got.similar.channels.find((c) => c.login === "oreornothing") : undefined;
    expect(ore?.labels).toEqual(["Significant profanity or vulgarity", "Mature-rated game"]);
    expect(ore?.tags).toEqual([]);
    expect(got.favourites).toEqual({ ok: true, channels: [] });
  });

  it("without Twitch's raids permission, followed channels say so with the permission to ask for, and the rest still shows", async () => {
    const { raids } = await setup({ features: [] });
    const got = await raids.suggestions();
    if (!got.ok) throw new Error(got.reason);
    expect(got.following).toEqual({
      ok: false,
      reason: "ShowSteward does not have Twitch's permission to list the channels you follow yet. Choose Allow on Twitch.",
      feature: "raids",
    });
    // Not knowing who you follow, Bea is among the similar streams.
    expect(got.similar.ok && got.similar.channels.map((c) => c.login)).toEqual(["blockbybea", "tinkertilly", "oreornothing", "tinyminer", "bigminer"]);
    await expect(raids.startRaid({ channel: "blockbybea" })).rejects.toThrow("ShowSteward does not have Twitch's permission to start raids yet.");
  });

  it("signed out, every read says so, and nothing is asked of Twitch", async () => {
    const { raids, switchTo, twitch } = await setup();
    switchTo(null);
    const before = twitch.calls.length;
    expect(await raids.suggestions()).toEqual({ ok: false, reason: "Connect Twitch first: there is no channel signed in.", feature: null });
    expect(await raids.search("lighthouse")).toMatchObject({ ok: false, reason: "Connect Twitch first: there is no channel signed in." });
    expect(twitch.calls.length).toBe(before);
    expect(raids.state()).toEqual({ raid: null, favourites: [], history: [] });
  });

  it("D-12: live channels only, with Get Streams' viewer counts, the exact match first", async () => {
    const { raids, fake } = await setup();
    fake.state.channels.push({ ...live("4003", "lighthouseoffline", 0), stream: null });
    const found = await raids.search("lighthouse");
    expect(found.ok && found.channels.map((c) => [c.login, c.viewers, c.exact])).toEqual([
      ["lighthouse", 30, true],
      ["lighthouselars", 1204, false],
    ]);
    // A word of the category matches too, as Twitch's live_only search does.
    const celeste = await raids.search("celeste");
    expect(celeste.ok && celeste.channels.map((c) => c.login)).toEqual(["lighthouselars", "lighthouse"]);
    expect(await raids.search("nobody")).toEqual({ ok: true, query: "nobody", channels: [] });
  });

  it("favourites: starred per channel, kept on disk, listed while live, and at most 50", async () => {
    const { raids, make, switchTo } = await setup();
    const bea = { id: "2001", login: "blockbybea", name: "Blockbybea" };
    const sleepy = { id: "5001", login: "sleepyowl", name: "Sleepyowl" };
    await raids.favourite(bea, true);
    expect((await raids.favourite(sleepy, true)).favourites.map((f) => f.login)).toEqual(["sleepyowl", "blockbybea"]);
    const got = await raids.suggestions();
    // Sleepy is offline, so only Bea shows on the Favourites tab.
    expect(got.ok && got.favourites.ok && got.favourites.channels.map((c) => c.login)).toEqual(["blockbybea"]);
    // A second module on the same settings (a restart) has them.
    expect(
      make()
        .state()
        .favourites.map((f) => f.login),
    ).toEqual(["sleepyowl", "blockbybea"]);
    // Another channel signed in has its own.
    switchTo(OTHER);
    expect(raids.state().favourites).toEqual([]);
    switchTo(ME);
    expect((await raids.favourite(sleepy, false)).favourites.map((f) => f.login)).toEqual(["blockbybea"]);
    for (let i = 0; i < RAID_LIMITS.favouritesMax - 1; i++) await raids.favourite({ id: String(9000 + i), login: `fav${i}`, name: `Fav${i}` }, true);
    await expect(raids.favourite(sleepy, true)).rejects.toThrow(FAVOURITES_FULL);
  });
});

describe("the raid in progress and the raids sent", () => {
  it("D-13 counts 90 seconds from Twitch's yes, and ends when Twitch says the raid went: sent, with its viewers and category", async () => {
    const { raids, fake, now, went, time } = await setup();
    const at = now();
    expect(await raids.startRaid({ channel: "blockbybea" })).toMatchObject({ to: { id: "2001", login: "blockbybea" } });
    expect(raids.state().raid).toEqual({ to: { id: "2001", login: "blockbybea", name: "Blockbybea" }, startedAt: at, endsAt: at + 90_000 });
    await time.advance(20_000);
    const event = fake.go()!;
    went({ id: String(event.to_broadcaster_user_id), login: "blockbybea", name: "Blockbybea" }, 128);
    await time.settle();
    expect(raids.state()).toMatchObject({
      raid: null,
      history: [{ to: { login: "blockbybea" }, at, game: "Minecraft", viewers: 128, outcome: "sent" }],
    });
  });

  it("Cancel raid ends it as cancelled; Twitch's 404 afterwards ends a stale one; a pretend raid changes nothing", async () => {
    const { raids, went, time, fake } = await setup();
    await raids.startRaid({ channel: "tinkertilly" });
    went({ id: "3001", login: "tinkertilly", name: "Tinkertilly" }, 50, true);
    await time.settle();
    expect(raids.state().raid?.to.login).toBe("tinkertilly");
    expect(await raids.cancel()).toBeNull();
    expect(raids.state()).toMatchObject({ raid: null, history: [{ to: { login: "tinkertilly" }, viewers: null, outcome: "cancelled" }] });
    await expect(raids.cancel()).rejects.toThrow("There is no raid waiting to be cancelled.");
    // One that has gone on Twitch without ShowSteward hearing.
    await raids.startRaid({ channel: "blockbybea" });
    fake.go();
    expect(raids.state().raid?.to.login).toBe("blockbybea");
    await expect(raids.cancel()).rejects.toThrow("There is no raid waiting to be cancelled.");
    expect(raids.state().raid).toBeNull();
    expect(raids.state().history.map((h) => [h.to.login, h.outcome])).toEqual([
      ["blockbybea", "unknown"],
      ["tinkertilly", "cancelled"],
    ]);
    await expect(raids.startRaid({ channel: "comedymonkey" })).rejects.toThrow("You cannot raid your own channel.");
  });

  it("with no word from Twitch the countdown ends after 90 seconds and a little, as unknown; a late word still fills it in", async () => {
    const { raids, time, went } = await setup();
    await raids.startRaid({ channel: "fernandflint" });
    await time.advance(90_000 + RAID_GRACE_MS - 1);
    expect(raids.state().raid).not.toBeNull();
    await time.advance(1);
    expect(raids.state()).toMatchObject({ raid: null, history: [{ to: { login: "fernandflint" }, outcome: "unknown", viewers: null }] });
    await time.advance(60_000);
    went({ id: "2002", login: "fernandflint", name: "Fernandflint" }, 140);
    await time.settle();
    expect(raids.state().history).toMatchObject([{ to: { login: "fernandflint" }, outcome: "sent", viewers: 140, game: "Stardew Valley" }]);
  });

  it("a raid started on Twitch's own page is noted when it goes; a restart after the countdown notes the one waiting as unknown", async () => {
    const { raids, went, time, make, settings, now } = await setup();
    went({ id: "3005", login: "frenchminer", name: "Frenchminer" }, 77);
    await time.settle();
    expect(raids.state().history).toMatchObject([{ to: { login: "frenchminer" }, viewers: 77, outcome: "sent", game: "Minecraft" }]);

    await raids.startRaid({ channel: "bigminer" });
    raids.stop();
    await time.advance(5 * 60_000);
    expect(settings.get(raidsArea).pending?.to.login).toBe("bigminer");
    const again = make();
    again.start();
    await time.advance(0);
    expect(again.state().raid).toBeNull();
    expect(again.state().history.map((h) => [h.to.login, h.outcome])).toEqual([
      ["bigminer", "unknown"],
      ["frenchminer", "sent"],
    ]);
    // A restart within the countdown carries on with it.
    await time.advance(10 * 60_000);
    await again.startRaid({ channel: "tinyminer" });
    again.stop();
    const third = make();
    third.start();
    expect(third.state().raid?.endsAt).toBe(now() + 90_000);
  });

  it("a rehearsal sends nothing to Twitch; Twitch's limit of 10 raid requests in 10 minutes is said in plain words", async () => {
    const { raids, rehearse, twitch, fake } = await setup();
    rehearse(true);
    const before = twitch.count("/helix/raids");
    await expect(raids.startRaid({ channel: "blockbybea" })).rejects.toThrow(REHEARSAL_REFUSAL);
    expect(twitch.count("/helix/raids")).toBe(before);
    rehearse(false);
    fake.state.requests = Array.from({ length: 10 }, () => Date.UTC(2026, 11, 17, 12));
    await expect(raids.startRaid({ channel: "blockbybea" })).rejects.toThrow("Twitch allows 10 raid requests every 10 minutes.");
    fake.state.refusing.push("2001");
    fake.state.requests = [];
    await expect(raids.startRaid({ channel: "blockbybea" })).rejects.toThrow("Blockbybea does not accept raids from your channel.");
    expect(raids.state().raid).toBeNull();
  });

  it("raids sent belong to the channel that sent them, newest first, 50 at most", async () => {
    const { raids, went, time, switchTo } = await setup();
    for (let i = 0; i < RAID_LIMITS.historyMax + 3; i++) {
      went({ id: String(7000 + i), login: `chan${i}`, name: `Chan${i}` }, i);
      await time.advance(1_000);
    }
    const history = raids.state().history;
    expect(history).toHaveLength(RAID_LIMITS.historyMax);
    expect(history[0]!.to.login).toBe(`chan${RAID_LIMITS.historyMax + 2}`);
    switchTo(OTHER);
    expect(raids.state().history).toEqual([]);
  });
});

describe("a card's stream preview", () => {
  it("is fetched by the Core from the address Twitch gave, at the card's size, kept a while, and tried again after a failure", async () => {
    const asked: string[] = [];
    let fail = false;
    const { raids, time } = await setup({
      fetchPicture: (url) => {
        asked.push(url);
        return Promise.resolve(fail ? null : "data:image/jpeg;base64,AAAA");
      },
    });
    expect(await raids.preview("2001")).toBeNull();
    expect(asked).toEqual([]);
    await raids.suggestions();
    expect(await raids.preview("2001")).toBe("data:image/jpeg;base64,AAAA");
    expect(asked).toEqual(["https://static-cdn.jtvnw.net/previews-ttv/live_user_blockbybea-320x180.jpg"]);
    expect(await raids.preview("2001")).toBe("data:image/jpeg;base64,AAAA");
    expect(asked).toHaveLength(1);
    await time.advance(PREVIEW_KEPT_MS);
    fail = true;
    expect(await raids.preview("2001")).toBeNull();
    fail = false;
    expect(await raids.preview("2001")).toBe("data:image/jpeg;base64,AAAA");
    expect(asked).toHaveLength(3);
  });

  it("is never fetched from anywhere but Twitch's picture server", () => {
    expect(previewOf({ thumbnail_url: "https://static-cdn.jtvnw.net/previews-ttv/live_user_a-{width}x{height}.jpg" })).toBe(
      "https://static-cdn.jtvnw.net/previews-ttv/live_user_a-320x180.jpg",
    );
    expect(previewOf({ thumbnail_url: "https://example.com/a-{width}x{height}.jpg" })).toBeNull();
    expect(previewOf({ thumbnail_url: "https://static-cdn.jtvnw.net.example.com/a.jpg" })).toBeNull();
    expect(previewOf({})).toBeNull();
  });
});
