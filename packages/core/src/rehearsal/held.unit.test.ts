import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createChat } from "../chat/index.js";
import { createEventBus, type ActionDefinition } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createRehearsalListing } from "./listed.js";
import { createRehearsal } from "./rehearsal.js";
import { rehearsalHold, REHEARSAL_REFUSAL } from "./twitch-writes.js";

const streamer: FakeUser = { id: "1001", login: "bonesy", displayName: "Bonesy" };

async function setup() {
  const h = await createTwitchHarness();
  await h.signIn(streamer);
  const rehearsal = createRehearsal();
  const listed: string[] = [];
  rehearsal.onNotSent((what) => void listed.push(what));
  const helix = createHelixClient({
    tokens: h.auth,
    http: h.twitch,
    clock: h.time.clock,
    logger: silentLogger,
    schedule: h.time.schedule,
    holdWrite: rehearsalHold(rehearsal),
  });
  const bus = createEventBus({ clock: h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const heard: { type: string; rehearsal: boolean }[] = [];
  bus.subscribe((event, meta) => void heard.push({ type: event.type, rehearsal: meta.rehearsal === true }));
  const chat = createChat({ auth: h.auth, helix, bus, clock: h.time.clock, schedule: h.time.schedule, logger: silentLogger, rehearsal });
  chat.start();
  return { ...h, rehearsal, listed, helix, bus, heard, chat };
}

describe("while rehearsing, nothing goes to Twitch", () => {
  it("holds every change at the Helix client and lists it, while reads still go", async () => {
    const t = await setup();
    t.rehearsal.set(true);
    const calls = t.twitch.calls.length;
    await expect(t.helix.request("broadcaster", { path: "chat/shoutouts", method: "POST", query: { from_broadcaster_id: "1" } })).rejects.toMatchObject({
      name: "TwitchApiError",
      message: REHEARSAL_REFUSAL,
    });
    await expect(t.helix.request("broadcaster", { path: "channels", method: "PATCH", body: { title: "x" } })).rejects.toMatchObject({
      message: REHEARSAL_REFUSAL,
    });
    expect(t.twitch.calls.length).toBe(calls);
    expect(t.listed).toEqual(["a shoutout on Twitch", "a change to your title or category on Twitch"]);
    // Reads go, and so do EventSub's subscriptions (how ShowSteward hears the stream went live).
    expect(rehearsalHold(t.rehearsal)("GET", "users")).toBeNull();
    expect(rehearsalHold(t.rehearsal)("POST", "eventsub/subscriptions")).toBeNull();
    t.rehearsal.set(false);
    expect(rehearsalHold(t.rehearsal)("POST", "chat/shoutouts")).toBeNull();
  });

  it("shows chat messages as not sent, and what the streamer types comes back as pretend chat", async () => {
    const t = await setup();
    t.rehearsal.set(true);
    expect(await t.chat.send({ text: "hi all", kind: "typed" })).toMatchObject({ ok: true });
    expect(await t.chat.send({ text: "Thanks for the follow!", kind: "automatic" })).toMatchObject({ ok: true });
    await t.time.settle();
    expect(t.twitch.calls.some((c) => JSON.stringify(c).includes("chat/messages"))).toBe(false);
    const entries = t.chat.log.state().entries;
    expect(entries.map((e) => [e.text, e.rehearsal, e.typedInApp, e.fromShowSteward, e.status])).toEqual([
      ["hi all", true, true, true, "delivered"],
      ["Thanks for the follow!", true, false, true, "delivered"],
    ]);
    expect(t.heard).toEqual([{ type: "chat.message", rehearsal: true }]);
    expect(t.listed).toEqual(['a chat message: "hi all"', 'a chat message: "Thanks for the follow!"']);
  });

  it("keeps a pretend run's chat message pretend after the rehearsal ends (REH4-1)", async () => {
    const t = await setup();
    expect(t.rehearsal.active()).toBe(false);
    expect(await t.chat.send({ text: "Thanks madeup_max!", kind: "automatic", rehearsal: true })).toMatchObject({ ok: true });
    await t.time.settle();
    expect(t.twitch.calls.some((c) => JSON.stringify(c).includes("chat/messages"))).toBe(false);
    expect(t.chat.log.state().entries.map((e) => [e.text, e.rehearsal])).toEqual([["Thanks madeup_max!", true]]);
  });

  it("lists actions that only reach Twitch or Discord, with their words, and lets the rest run", () => {
    const rehearsal = createRehearsal();
    const listed: string[] = [];
    rehearsal.onNotSent((what) => void listed.push(what));
    rehearsal.set(true);
    const list = createRehearsalListing(rehearsal);
    const action = (name: string, label: string) => ({ name, label }) as ActionDefinition;
    const render = (s: string): string => s.replace("{user}", "madeup_max");
    expect(list(action("twitch.set-title", "Change the stream title"), { title: "Hi {user}" }, render)).toBe("Rehearsal: listed, not sent.");
    expect(list(action("discord.post", "Post in Discord"), {}, render)).toBe("Rehearsal: listed, not sent.");
    expect(list(action("obs.switch-scene", "Switch scene"), { scene: "Live" }, render)).toBeNull();
    expect(listed).toEqual(['change the stream title: "Hi madeup_max"', "post in Discord"]);
  });
});
