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
  it("pressed twice while it is on its way is posted once", async () => {
    const { t, fake, id } = await ended();
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: true, state: { sending: [id] } });
    // On its way: a second press doesn't put it on the list twice.
    expect(await t.recaps.postToDiscord(id)).toMatchObject({ ok: false, reason: "It is on its way to Discord already." });
    await t.time.advance(MIN);
    expect(recapPosts(fake)).toHaveLength(1);
    expect(t.recaps.state().sending).toEqual([]);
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
});
