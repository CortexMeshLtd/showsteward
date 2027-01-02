import { describe, expect, it, vi } from "vitest";
import { recapNowArea, recapsArea } from "./area.js";
import { MIN, setupRecaps as setup, viewer, type RecapsHarness } from "./recaps.harness.js";
import { CREDITS_MS } from "./recaps.js";
import { quotesOf } from "./wild.js";

describe("recaps (S-45)", () => {
  it("someone banned leaves the end credits and the people to thank, and doesn't come back", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "troll") });
    t.send("twitch.cheer", { user: viewer("11", "troll"), bits: 100, message: "" });
    t.chat("11", "hello");
    t.send("twitch.ban", { user: viewer("11", "troll"), moderator: null, reason: "", permanent: false, durationSeconds: 600 });
    expect(t.recaps.credits().followers).toHaveLength(1);
    t.send("twitch.ban", { user: viewer("11", "troll"), moderator: null, reason: "", permanent: true, durationSeconds: null });
    t.send("twitch.follow", { user: viewer("11", "troll") });
    const credits = t.recaps.credits();
    expect([...credits.followers, ...credits.supporters, ...credits.chatters]).toEqual([]);
    t.end();
    await t.time.settle();
    expect(t.recaps.read(t.recaps.state().recaps[0]!.id)!.thank).toEqual([]);
  });
});

/** Six regulars, one line each a minute: a steady, ordinary chat. */
async function steadyMinutes(t: RecapsHarness, minutes: number): Promise<void> {
  for (let m = 0; m < minutes; m++) {
    for (let p = 0; p < 6; p++) t.chat(String(p), `line ${m}`);
    await t.time.advance(MIN);
  }
}

describe("recaps: alerts played and commands used (S-01's last stream line)", () => {
  it("counts them only while live and not rehearsing, and carries them into the list's entry", async () => {
    const t = await setup();
    // Before the stream: nothing is counted.
    t.alertPlayed();
    t.commandUsed();
    t.goLive();
    await t.time.advance(MIN);
    for (let i = 0; i < 3; i++) t.alertPlayed();
    t.commandUsed();
    t.commandUsed();
    t.rehearse(true);
    t.alertPlayed();
    t.commandUsed();
    t.rehearse(false);
    await t.time.advance(10 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    // After it ended: not counted in it.
    t.alertPlayed();
    const entry = t.recaps.state().recaps[0]!;
    expect(entry).toMatchObject({ alerts: 3, commands: 2 });
    expect(t.recaps.read(entry.id)).toMatchObject({ alerts: 3, commands: 2 });
  });

  it("a record kept before they were counted says not known, never 0", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(MIN);
    // As a record written by an older ShowSteward reads: no counts in it.
    const now = t.settings.get(recapNowArea).now!;
    await t.settings.set(recapNowArea, { now: { ...now, alerts: null, commands: null } });
    t.alertPlayed();
    t.commandUsed();
    t.obsStopped();
    t.end();
    await t.time.settle();
    expect(t.recaps.state().recaps[0]).toMatchObject({ alerts: null, commands: null });
  });
});

describe("recaps, after the fourth review", () => {
  it("the recap is ready at once, and said once, also when OBS stops after Twitch's end", async () => {
    const t = await setup();
    t.goLive();
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    expect(t.recaps.state().ready).toBeNull();
    t.obsStopped();
    await t.time.settle();
    expect(t.recaps.state().ready).not.toBeNull();
    expect(t.recaps.read(t.recaps.state().recaps[0]!.id)!.title).toBe("Building the nether hub");
    expect(t.notices).toHaveLength(1);
    // Ten minutes on, it isn't said again.
    await t.time.advance(11 * MIN);
    expect(t.notices).toHaveLength(1);
  });

  it("a marker Twitch refuses doesn't hide the past stream: with Get Videos listing it, every moment can be watched", async () => {
    const t = await setup({ videos: [{ id: "2077", created_at: new Date(Date.UTC(2026, 11, 17, 12, 0, 20)).toISOString() }] });
    t.failMarkers(new Error("Twitch could not add a marker: the stream is not live, or past broadcasts are switched off."));
    t.goLive();
    await steadyMinutes(t, 20);
    t.pressMarker("the boss fight");
    for (let p = 10; p < 40; p++) t.chat(String(p), "bye!");
    await t.time.settle();
    t.end();
    await t.time.settle();
    const recap = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    expect(recap.noPastStreams).toBe(false);
    expect(recap.segments[0]!.video).toBe("2077");
    const marker = recap.moments.find((m) => m.kind === "marker")!;
    expect(await t.recaps.watch(recap.id, marker.at)).toMatchObject({ ok: true });
  });

  it("with 2,000 recaps kept for ever, the newest stream's recap is kept and the oldest goes", async () => {
    const t = await setup();
    await t.recaps.saveSettings({ keep: "forever" });
    t.goLive();
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    const one = t.recaps.read(t.recaps.state().recaps[0]!.id)!;
    const day = 86_400_000;
    const many = Array.from({ length: 2000 }, (_, i) => ({
      ...one,
      id: `rc-old${String(i).padStart(6, "0")}`,
      startedAt: one.startedAt - (i + 1) * day,
      endedAt: one.endedAt - (i + 1) * day,
    }));
    await t.settings.set(recapsArea, { recaps: many, ready: null });
    await t.time.advance(day);
    t.goLive();
    await t.time.advance(60 * MIN);
    t.obsStopped();
    t.end();
    await t.time.settle();
    const list = t.recaps.state().recaps;
    expect(list).toHaveLength(2000);
    expect(list[0]!.startedAt).toBeGreaterThan(one.startedAt);
    expect(list.at(-1)!.id).toBe("rc-old001998");
    expect(t.recaps.state().ready?.id).toBe(list[0]!.id);
  });

  it("deleting the last stream's recap deletes the names its record kept for the end credits", async () => {
    const t = await setup();
    t.goLive();
    t.send("twitch.follow", { user: viewer("11", "mossy_owl") });
    t.send("donation.received", { provider: "kofi", donorName: "DeeDeeBricks", amount: { value: 20, currency: "GBP" }, message: "" });
    t.chat("12", "hello");
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.settle();
    const id = t.recaps.state().recaps[0]!.id;
    expect(await t.recaps.remove(id)).toMatchObject({ ok: true, state: { recaps: [] } });
    await t.settings.flush();
    const files = [...t.fs.files.entries()].filter(([p]) => p.includes("recap"));
    expect(files.length).toBeGreaterThan(0);
    for (const [, text] of files) for (const name of ["mossy_owl", "DeeDeeBricks", "p12"]) expect(text).not.toContain(name);
    expect(t.recaps.credits().followers).toEqual([]);
  });
});

describe("what chat said (S-45)", () => {
  it("quotes what two or more people said, most first, never commands", () => {
    const line = (who: string, text: string, at = 0) => ({ who, text, at });
    expect(
      quotesOf([
        line("a", "noooo"),
        line("b", "THE CHICKEN"),
        line("c", "the chicken!"),
        line("g", "The Chicken"),
        line("d", "!so x"),
        line("e", "!so x"),
        line("f", "noooo"),
      ]),
    ).toEqual(["THE CHICKEN", "noooo"]);
    expect(quotesOf([line("a", "hi"), line("a", "hi")])).toEqual([]);
  });
});

describe("recaps: what waits to be saved, and what doesn't (PERF-03)", () => {
  /** How often the record was saved, and what a crash now would leave: the settings, without what is held. */
  const watchSaves = (t: Awaited<ReturnType<typeof setup>>) => {
    const spy = vi.spyOn(t.settings, "set");
    return { count: () => spy.mock.calls.filter(([area]) => area === recapNowArea).length, kept: () => t.settings.get(recapNowArea).now! };
  };

  it("1,500 people new in chat are a handful of saves and one telling of the credits a second", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const saves = watchSaves(t);
    const told: { at: number; chatters: number }[] = [];
    t.recaps.onCredits(() => told.push({ at: t.time.clock.now().getTime(), chatters: t.recaps.credits().chatters.length }));
    for (let second = 0; second < 30; second++) {
      for (let i = 0; i < 50; i++) t.chat(`${second * 50 + i + 100}`, "hello");
      await t.time.advance(1_000);
    }
    expect(t.recaps.credits().chatters).toHaveLength(1_500);
    expect(told.length).toBeGreaterThanOrEqual(29);
    for (const [i, one] of told.slice(1).entries()) expect(one.at - told[i]!.at).toBeGreaterThanOrEqual(CREDITS_MS);
    expect(told.at(-1)?.chatters).toBe(1_500);
    await t.time.advance(MIN);
    expect(saves.count()).toBeLessThanOrEqual(5);
    expect(saves.kept().credits.chatters).toHaveLength(1_500);
  });

  it("a follow, a sub, bits, a raid, money and a ban are saved at once, with whoever chatted before them", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const { kept } = watchSaves(t);
    t.chat("900", "hello");
    t.alertPlayed();
    expect(kept().credits.chatters).toEqual([]);
    t.send("twitch.follow", { user: viewer("1") });
    expect(kept()).toMatchObject({ followers: 1, alerts: 1 });
    expect(kept().credits.chatters).toHaveLength(1);
    t.send("twitch.sub", { user: viewer("2"), tier: 1, isGift: false });
    expect(kept().subs).toBe(1);
    t.send("twitch.cheer", { user: viewer("3"), bits: 500, message: "" });
    expect(kept().bits).toBe(500);
    t.send("twitch.raid", { user: viewer("4", "Kettle_Kat"), viewers: 42 });
    expect(kept().moments).toHaveLength(1);
    t.send("donation.received", { provider: "kofi", donorName: "tin_can_tom", amount: { value: 5, currency: "GBP" }, message: "" });
    expect(kept().money).toEqual([{ currency: "GBP", value: 5 }]);
    t.send("twitch.ban", { user: viewer("900"), moderator: null, reason: "", permanent: true, durationSeconds: null });
    expect(kept().credits.chatters).toEqual([]);
  });

  it("someone with no name isn't in the credits, and doesn't stop the rest from being saved", async () => {
    const t = await setup();
    t.goLive();
    await t.time.settle();
    const { kept } = watchSaves(t);
    t.chat("5", "hello", undefined, "");
    t.chat("6", "hello");
    await t.time.advance(MIN);
    expect(kept().credits.chatters.map((c) => c.name)).toEqual(["p6"]);
  });
});
