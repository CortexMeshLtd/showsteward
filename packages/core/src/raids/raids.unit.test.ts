/**
 * Raiding out (D-11 to D-13) with the real Helix client and sign-in against the fake Twitch: signed out, a raid that ends
 * by itself or on Twitch's own page, the raids sent, and where a preview may be fetched from. The rest is in tests/features/show.
 */
import { RAID_LIMITS, type TwitchFeature } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeRaids, createTwitchHarness, type FakeRaidChannel, type FakeUser } from "../twitch-fake/index.js";
import { createTwitchManageHandlers } from "../twitch-manage/index.js";
import { createRaids, PREVIEW_KEPT_MS, previewOf, raidsArea } from "./index.js";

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

describe("what the drawer reads from Twitch", () => {
  it("offers similar streams in your category and language only, and each channel its own favourites", async () => {
    const { raids, switchTo } = await setup();
    await raids.favourite({ id: "2001", login: "blockbybea", name: "Blockbybea" }, true);
    const got = await raids.suggestions();
    expect(got.ok && got.similar.ok && got.similar.channels.map((c) => c.login).sort()).toEqual(["bigminer", "oreornothing", "tinkertilly", "tinyminer"]);
    switchTo(OTHER);
    expect(raids.state().favourites).toEqual([]);
  });

  it("without Twitch's permission to list who you follow, says which permission to ask for", async () => {
    const { raids } = await setup({ features: [] });
    expect(await raids.suggestions()).toMatchObject({ following: { ok: false, feature: "raids" } });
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
});

describe("the raid in progress and the raids sent", () => {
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
