/**
 * The mod view's desk (decision record 64) over the whole Core, with the fake Twitch: what is refused outside the mod's ticks (lesson 42: a mod
 * trying to widen their own rights), the streamer's own parts left alone, and what a mod may see. The rest is in tests/features/modview.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MOD_TICKS, MOD_VIEWS, appContract, deckButtonFor, type AppContract, type ModAction, type ModTick, type ModWho } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeTime, createFakeTwitch } from "../twitch-fake/index.js";
import { createCore } from "../app/index.js";
import { type ModDeskRunning } from "./desk.js";
import type { ModActor } from "./types.js";

const PIXEL: ModWho = { userId: "201", login: "pixelwarden", name: "PixelWarden" };
const MOSSY = { id: "42", login: "mossy_owl", name: "mossy_owl" };

const actor = (ticks: readonly ModTick[], more: Partial<ModActor> = {}): ModActor => ({
  who: PIXEL,
  level: "custom",
  ticks: new Set(ticks),
  panicAllowed: false,
  device: "phone",
  session: "session-1",
  held: null,
  ...more,
});

/** The whole Core goes by this, and the stand-ins too. Each test has a Core of its own. */
let time: PretendTime;
let desk: ModDeskRunning;
let client: IpcClient<AppContract>;
let close: () => Promise<void>;
let say: (id: string, login: string, text: string, badges?: string[]) => void;
beforeEach(async () => {
  time = pretendTime();
  const dir = await mkdtemp(join(tmpdir(), "showsteward-mod-desk-"));
  const twitch = createFakeTwitch(systemClock);
  const events = createFakeEventSub(twitch, { ...createFakeTime(), clock: systemClock, schedule: systemSchedule });
  let made: ModDeskRunning | null = null;
  const core = createCore({
    dataRoot: dir,
    app: { version: "1.5.0-test" },
    secrets: createMemorySecretStore(),
    twitchClientId: twitch.clientId,
    http: twitch,
    connectWebSocket: events.connect,
    overlayPort: 0,
    modDeskForTests: (d) => void (made = d),
  });
  expect(await time.during(core.start())).toBe("started");
  desk = time.driven<ModDeskRunning>(made!);
  client = time.driven(createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient }));
  const { userCode } = await client.request("twitch.signIn", { slot: "broadcaster", features: ["chat-read", "chat-send", "moderation"] });
  twitch.approve(userCode, { id: "1001", login: "comedymonkey", displayName: "ComedyMonkey" });
  await time.sees(async () => expect((await client.request("regulars.get", {})).channel).toBe(true));
  await time.sees(() => expect(events.subscriptions().map((s) => s.type)).toEqual(expect.arrayContaining(["channel.chat.message", "stream.online"])));
  let n = 0;
  say = (id, login, text, badges = []) =>
    events.notify("channel.chat.message", {
      broadcaster_user_id: "1001",
      broadcaster_user_login: "comedymonkey",
      broadcaster_user_name: "ComedyMonkey",
      chatter_user_id: id,
      chatter_user_login: login,
      chatter_user_name: login,
      message_id: `m${++n}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      color: "#33AA55",
      badges: badges.map((set_id) => ({ set_id, id: "1", info: "" })),
      message_type: "text",
      cheer: null,
      reply: null,
      channel_points_custom_reward_id: null,
    });
  close = async () => {
    time.restore();
    client.close();
    await core.stop();
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
});
afterEach(() => close());

describe("the mod view's desk", () => {
  it("refuses what the mod hasn't been given, however it is sent (lesson 42)", async () => {
    const spinner = actor(["wheels.spin"]);
    const save: ModAction = {
      type: "wheels.save",
      wheel: {
        name: "Mine",
        on: true,
        choices: [
          { text: "a", share: 1 },
          { text: "b", share: 1 },
        ],
      },
      base: null,
    };
    expect(await desk.act(spinner, save)).toEqual({ ok: false, refusal: "not-allowed", words: 'The streamer hasn\'t given you "Make and change wheels".' });
    // A wheel with the streamer's own parts in it (its command) is not what a mod may send.
    const widened = { ...save, wheel: { ...save.wheel, command: { on: true, word: "spin", who: "everyone", waitSeconds: 0 } } };
    expect(await desk.act(actor(["wheels.change"]), widened)).toMatchObject({ ok: false, refusal: "invalid" });
    expect(await desk.act(actor(["wheels.change"]), { type: "made.up" } as unknown as ModAction)).toMatchObject({ ok: false, refusal: "invalid" });
    // Custom without "Let them" has no panic button, even with the tick; held changes are only what can be prepared.
    expect(await desk.act(actor(["live.panic"]), { type: "panic.press" })).toMatchObject({ ok: false, refusal: "not-allowed" });
    expect(await desk.act(actor(["quotes.add"], { held: { heldAt: 1, copyAt: 1 } }), { type: "quotes.add", text: "Hi", who: "x", game: "" })).toMatchObject({
      ok: false,
      refusal: "not-allowed",
    });
    expect(await desk.ask(actor(["quotes.add"]), { type: "viewers.find", find: "", show: "all" })).toMatchObject({ ok: false, refusal: "not-allowed" });
    expect(await desk.view(actor(["quotes.add"]), "wheels")).toBeNull();
    expect(await desk.view(actor([]), "home")).toMatchObject({ view: "home" });
    expect(desk.copyParts(spinner).wheels).toBeNull();
  });

  it("saves the games over the streamer's own parts", async () => {
    const gamer = actor(["games.change"]);
    const view = await desk.view(gamer, "games");
    if (view?.view !== "games") throw new Error("no games view");
    const games = { ...view.games, heist: { ...view.games.heist, chances: { ...view.games.heist.chances, small: 3 } } };
    expect(await desk.act(gamer, { type: "games.save", games, base: view.version })).toEqual({ ok: true, words: "Games saved." });
    const after = (await client.request("games.get", {})).settings;
    expect(after.heist.chances.small).toBe(3);
    expect(after.heist.set).toBe("bank");
  });

  it("refuses a deck button that asks first until the mod has said yes (SEC-03)", async () => {
    const deck = await client.request("deck.get", {});
    const page = deck.phone.pages[0]!;
    const button = { ...deckButtonFor("alerts.pause"), forMods: true, askFirst: true };
    await client.request("deck.set", {
      form: "phone",
      layout: { ...deck.phone, pages: [{ ...page, kind: "buttons", buttons: [button, ...page.buttons.slice(1)] }, ...deck.phone.pages.slice(1)] },
    });
    const presser = actor(["live.deck", "live.alerts"]);
    const asks = await desk.view(presser, "deck");
    if (asks?.view !== "deck") throw new Error("no deck view");
    expect(asks.buttons).toMatchObject([{ askFirst: true }]);
    const { key, label } = asks.buttons[0]!;
    expect(await desk.act(presser, { type: "deck.press", key })).toEqual({
      ok: false,
      refusal: "not-now",
      words: `"${label}" asks before it runs. Press it again.`,
    });
    expect(await desk.act(presser, { type: "deck.press", key, confirmed: true })).toMatchObject({ ok: true });
  });

  it("sends chat with ShowSteward's extras, every view in its shape to a mod with every tick, and none to a mod without", async () => {
    await client.request("regulars.setNote", { who: MOSSY, note: "Streamer's own note." });
    const lines: string[] = [];
    const stop = desk.subscribeChat((sent) => lines.push(...sent.map((l) => l.text)));
    say("42", "mossy_owl", "hello from the moat", ["vip"]);
    await time.sees(() => expect(lines).toContain("hello from the moat"));
    stop();
    expect(desk.chat().find((l) => l.text === "hello from the moat")).toMatchObject({
      viewer: { id: "42", login: "mossy_owl", name: "mossy_owl" },
      colour: "#33AA55",
      badges: ["vip"],
      deleted: false,
    });
    const everything = actor(MOD_TICKS, { level: "trusted" });
    for (const view of MOD_VIEWS) expect(await desk.view(everything, view), view).toMatchObject({ view });
    const chat = await desk.view(everything, "chat");
    expect(chat?.view === "chat" && chat.lines.some((l) => l.text === "hello from the moat")).toBe(true);
    for (const view of MOD_VIEWS.filter((v) => v !== "home")) expect(await desk.view(actor([]), view), view).toBeNull();
    // A card never has the streamer's notes; a record never has what they said in chat.
    const card = await desk.ask(everything, { type: "chat.card", viewer: { id: "42", login: "mossy_owl" } });
    expect(card).toMatchObject({ ok: true, answer: { viewer: { id: "42" } } });
    expect(JSON.stringify(card)).not.toContain("Streamer's own note");
    // What somebody has in points needs "Look viewers up" (decision 108).
    expect(card).toMatchObject({ answer: { points: expect.any(Number) as number } });
    expect(await desk.ask(actor(["chat.watch"]), { type: "chat.card", viewer: { id: "42", login: "mossy_owl" } })).toMatchObject({ answer: { points: null } });
    const record = await desk.ask(everything, { type: "viewers.record", viewer: { id: "42", login: "mossy_owl" } });
    expect(record.ok).toBe(true);
    expect(JSON.stringify(record)).not.toContain("hello from the moat");
  });
});
