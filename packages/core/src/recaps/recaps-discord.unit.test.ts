/**
 * Recaps joined to the real Discord module against the fake Discord, as app/core.ts joins them (S-45, S-47): a recap
 * is posted once, whether by hand or by itself, the page knows when it is on its way and when it arrived, and a recap
 * of a stream that ended long ago (ShowSteward was closed) isn't posted by itself.
 */
import { describe, expect, it } from "vitest";
import { createFakeDiscord } from "../discord/testing.js";
import { MIN, setupRecaps, viewer } from "./recaps.harness.js";

const recapPosts = (fake: ReturnType<typeof createFakeDiscord>) => fake.posts().filter((p) => p.body.content?.startsWith("Thanks for watching"));

async function ended(recapSwitch = true) {
  const fake = createFakeDiscord();
  const t = await setupRecaps({ discord: { fake, recapSwitch } });
  t.goLive();
  await t.time.advance(30 * MIN);
  t.send("twitch.raid", { user: viewer("16", "Kettle_Kat"), viewers: 42 });
  t.obsStopped();
  t.end();
  await t.time.settle();
  return { t, fake, id: t.recaps.state().recaps[0]!.id };
}

describe("a recap's post to Discord", () => {
  it("pressed by hand with the recap's switch on: posted once, the recap says when, and pressing again asks first", async () => {
    const { t, fake, id } = await ended();
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: true, state: { sending: [id] } });
    // On its way: a second press doesn't put it on the list twice.
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: false, reason: "It is on its way to Discord already." });
    await t.time.advance(MIN);
    expect(recapPosts(fake)).toHaveLength(1);
    expect(t.recaps.state().sending).toEqual([]);
    const postedAt = t.recaps.read(id)!.postedAt;
    expect(postedAt).toEqual(expect.any(Number));
    // The 10 minutes pass: the switch doesn't post it again.
    await t.time.advance(15 * MIN);
    expect(recapPosts(fake)).toHaveLength(1);
    expect(t.finished).toEqual([]);
    // Pressed again: refused unless the streamer said yes to posting it a second time.
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: false, reason: "It was posted to Discord already." });
    expect(await t.recaps.postToDiscord(id, { again: true })).toMatchObject({ ok: true });
    await t.time.advance(MIN);
    expect(recapPosts(fake)).toHaveLength(2);
  });

  it("posted by itself 10 minutes after the end is noted on the recap, so Post to Discord asks before posting it again", async () => {
    const { t, fake, id } = await ended();
    await t.time.advance(11 * MIN);
    expect(recapPosts(fake)).toHaveLength(1);
    expect(t.recaps.read(id)!.postedAt).toEqual(expect.any(Number));
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: false, reason: "It was posted to Discord already." });
    expect(recapPosts(fake)).toHaveLength(1);
  });

  it("with Discord down, pressing it is on its way and not posted; given up, it can be pressed again", async () => {
    const { t, fake, id } = await ended(false);
    fake.down = true;
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: true, state: { sending: [id] } });
    await t.time.advance(5 * MIN);
    expect(t.recaps.read(id)!.postedAt).toBeNull();
    expect(t.recaps.state().sending).toEqual([id]);
    await t.time.advance(10 * MIN);
    expect(t.notes).toEqual([expect.stringContaining("wasn't posted")]);
    expect(t.recaps.state().sending).toEqual([]);
    expect(t.recaps.read(id)!.postedAt).toBeNull();
    fake.down = false;
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: true });
    await t.time.advance(MIN);
    expect(recapPosts(fake)).toHaveLength(1);
    expect(t.recaps.read(id)!.postedAt).toEqual(expect.any(Number));
  });

  it("sent with SUPPRESS_EMBEDS, and a donor's name that is an address is no link", async () => {
    const fake = createFakeDiscord();
    const t = await setupRecaps({ discord: { fake, recapSwitch: true } });
    t.goLive();
    t.send("donation.received", { provider: "kofi", donorName: "https://free-nitro.example/claim", amount: { value: 3, currency: "GBP" }, message: "" });
    await t.time.advance(30 * MIN);
    t.end();
    await t.time.advance(11 * MIN);
    const [post] = recapPosts(fake);
    expect(post!.body.flags).toBe(4);
    expect(post!.body.content).not.toMatch(/https?:\/\//);
    expect(post!.body.content).not.toMatch(/free-nitro\.example/);
    // It reads the same.
    expect(post!.body.content!.replaceAll("\u200b", "")).toContain("Thank you to https://free-nitro.example/claim!");
  });

  it("ShowSteward closed soon after the end and opened a day later: not posted, and Activity says so; opened within the hour, posted", async () => {
    const late = await ended();
    await late.t.time.advance(2 * MIN);
    await late.t.close();
    await late.t.time.advance(22 * 60 * MIN);
    late.t.open();
    await late.t.time.advance(MIN);
    expect(recapPosts(late.fake)).toEqual([]);
    expect(late.t.finished).toEqual([]);
    expect(late.t.notes).toEqual([
      expect.stringMatching(/^The recap of \w+ \d+ \w+ wasn't posted to Discord because ShowSteward was closed\. Post it from Recaps\.$/),
    ]);
    // Not told again at the next start.
    await late.t.close();
    late.t.open();
    await late.t.time.advance(MIN);
    expect(late.t.notes).toHaveLength(1);

    const soon = await ended();
    await soon.t.time.advance(2 * MIN);
    await soon.t.close();
    await soon.t.time.advance(30 * MIN);
    soon.t.open();
    await soon.t.time.advance(MIN);
    expect(recapPosts(soon.fake)).toHaveLength(1);
    expect(soon.t.notes).toEqual([]);
  });
});
