/**
 * The mod view's desk (decision record 64) over the whole Core, with the fake Twitch: each action done through the
 * streamer's own modules, refused outside the mod's ticks (lesson 42: a mod trying to widen their own rights), never for
 * mods at each press, "someone else changed it first" (MV-10), Activity's lines (D-50) with Undo that refuses when the
 * thing changed again (lesson 98), mods' notes on viewers (MV-11, D-09-mods), and held changes meeting the streamer's
 * own (D-51).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  MOD_TICKS,
  MOD_VIEWS,
  appContract,
  deckButtonFor,
  type ActivityEntry,
  type AppContract,
  type ModAction,
  type ModTick,
  type ModWho,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIpcClient, type IpcClient } from "../ipc/index.js";
import { systemClock, systemSchedule } from "../ports/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { createFakeEventSub, createFakeRaids, createFakeTime, createFakeTwitch, type FakeRaidChannel } from "../twitch-fake/index.js";
import { createCore } from "../app/index.js";
import { deckKey, type ModDeskRunning } from "./desk.js";
import type { ModActor } from "./types.js";

const PIXEL: ModWho = { userId: "201", login: "pixelwarden", name: "PixelWarden" };
const ROOK: ModWho = { userId: "202", login: "rookwood", name: "Rookwood" };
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
const text = (e: ActivityEntry): string => e.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("");

/** The whole Core goes by this, and the stand-ins too. Each test has a Core of its own. */
let time: PretendTime;
let desk: ModDeskRunning;
let client: IpcClient<AppContract>;
let close: () => Promise<void>;
let say: (id: string, login: string, text: string, badges?: string[]) => void;
/** The stream starts, with BlockByBockBea live too. */
let goLive: () => void;
const mods = async (): Promise<ActivityEntry[]> => (await client.request("activity.get", {})).entries.filter((e) => e.group === "mod");
const newest = async (): Promise<ActivityEntry> => (await mods())[0]!;

beforeEach(async () => {
  time = pretendTime();
  const dir = await mkdtemp(join(tmpdir(), "showsteward-mod-desk-"));
  const twitch = createFakeTwitch(systemClock);
  twitch.route("DELETE /helix/moderation/bans", () => ({ status: 204, headers: {}, body: "" }));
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
  goLive = () => {
    const startedAt = new Date(Date.now() - 60_000).toISOString();
    const channel = (id: string, login: string, name: string, viewers: number): FakeRaidChannel => ({
      id,
      login,
      name,
      gameId: "27471",
      game: "Minecraft",
      language: "en",
      tags: null,
      labels: [],
      stream: { viewers, title: `${name} live`, startedAt },
    });
    createFakeRaids(twitch, systemClock, {
      channels: [channel("1001", "comedymonkey", "ComedyMonkey", 12), channel("2001", "blockbybockbea", "BlockByBockBea", 84)],
    });
    events.notify("stream.online", {
      broadcaster_user_id: "1001",
      broadcaster_user_login: "comedymonkey",
      broadcaster_user_name: "ComedyMonkey",
      type: "live",
      started_at: startedAt,
    });
  };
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
  });

  it("changes a wheel, refuses a change from an older copy, and Undo puts back only what is as the mod left it", async () => {
    const changer = actor(["wheels.change", "wheels.spin"]);
    const made = await client.request("wheels.create", { name: "Punishments" });
    if (!made.ok) throw new Error(made.reason);
    const seen = async () => {
      const view = await desk.view(changer, "wheels");
      if (view?.view !== "wheels") throw new Error("no wheels view");
      return view.wheels.find((w) => w.id === made.id)!;
    };
    const first = await seen();
    const withRhymes: ModAction = {
      type: "wheels.save",
      wheel: { id: first.id, name: first.name, on: first.on, choices: [...first.choices, { text: "Speak only in rhymes", share: 1 }] },
      base: first.version,
    };
    expect(await desk.act(changer, withRhymes)).toEqual({ ok: true, words: "Punishments saved." });
    const line = await newest();
    expect(text(line)).toBe('*PixelWarden* changed the wheel *Punishments*: added "Speak only in rhymes"');
    expect(line.mod).toMatchObject({ by: { login: "pixelwarden", name: "PixelWarden" }, how: "mod view", open: "wheel", target: first.id });
    const pixelUndo = line.mod!.undoId!;
    // The same change again, from the copy that has gone: someone else changed it first.
    expect(await desk.act(changer, withRhymes)).toMatchObject({ ok: false, refusal: "changed-first" });

    // Rookwood changes it a minute after: PixelWarden's Undo would lose that, so it is refused with who and when.
    const second = await seen();
    expect(second.choices.map((c) => c.text)).toEqual(["Yes", "No", "Speak only in rhymes"]);
    const rook = { ...changer, who: ROOK };
    await time.advance(60_000);
    expect(
      await desk.act(rook, {
        type: "wheels.save",
        wheel: { id: second.id, name: second.name, on: second.on, choices: second.choices.slice(1) },
        base: second.version,
      }),
    ).toMatchObject({ ok: true });
    const rookUndo = (await newest()).mod!.undoId!;
    const refused = await desk.undo(pixelUndo);
    expect(refused.ok).toBe(false);
    expect(refused.message).toMatch(
      /^Punishments has changed again since\. Rookwood changed it at \d\d:\d\d\. Undo would lose that too, so open the wheel to change it by hand\.$/,
    );

    // Rookwood's own Undo puts back exactly what was there, as the streamer's change with its own line.
    expect(await desk.undo(rookUndo)).toEqual({ ok: true, message: null });
    expect((await seen()).choices.map((c) => c.text)).toEqual(["Yes", "No", "Speak only in rhymes"]);
    const lines = await mods();
    expect(text(lines[0]!)).toBe("You put *Punishments* back as it was before Rookwood's change");
    expect(lines[0]!.mod).toBeUndefined();
    expect(lines.find((e) => e.mod?.by.login === "rookwood")!.mod).toMatchObject({ undoId: null, undone: true });
    expect(await desk.undo(rookUndo)).toEqual({ ok: false, message: "That can't be undone any more." });

    // Held changes (D-51): an older copy meets the streamer's change; a deleted wheel is dropped; points never clash.
    const inside = (action: ModAction) => ({
      id: "6f1e0d5a-3c7b-4f2e-9a1d-2b8c4e5f6a7b",
      userId: PIXEL.userId,
      at: Date.now() - 60_000,
      action,
      copyAt: Date.now() - 120_000,
    });
    const heldActor = actor(["wheels.change", "points.change", "quotes.add"], { held: { heldAt: 1, copyAt: 1 } });
    expect(await desk.checkHeld(heldActor, inside(withRhymes))).toMatchObject({ kind: "clash", what: "the wheel Punishments" });
    expect(await desk.checkHeld(heldActor, inside({ ...withRhymes, wheel: { ...withRhymes.wheel, id: "wh-0123456789ab" } }))).toEqual({
      kind: "drop",
      words: "it was for a wheel since deleted",
    });
    expect(await desk.checkHeld(heldActor, inside({ type: "points.change", viewer: { login: "mossy_owl" }, amount: 5, reason: "" }))).toEqual({
      kind: "apply",
    });
    expect(await desk.checkHeld(heldActor, inside({ type: "quotes.add", text: "Hi", who: "x", game: "" }))).toMatchObject({ kind: "drop" });
    // The streamer chose PixelWarden's over theirs: made as it was prepared, with the mod's line and its Undo.
    const clash = await desk.checkHeld(heldActor, inside(withRhymes));
    expect(clash.kind).toBe("clash");
    expect(await desk.act(heldActor, withRhymes)).toMatchObject({ ok: true });
    desk.noteClash(PIXEL, "the wheel Punishments", "theirs");
    const [mine, yours] = await mods();
    expect(text(mine!)).toBe("*PixelWarden* changed the wheel *Punishments*: changed nothing");
    expect(mine!.mod?.undoId).toEqual(expect.any(String));
    expect(text(yours!)).toBe("You used *PixelWarden*'s change to *the wheel Punishments*");
    expect(desk.copyParts(heldActor).wheels?.map((w) => w.name)).toContain("Punishments");
    expect(desk.copyParts(actor(["wheels.spin"])).wheels).toBeNull();
  });

  it("adds, changes and deletes quotes with Undo, gives points back on Undo, and keeps mods' notes apart from the streamer's", async () => {
    const quoter = actor(["quotes.add", "quotes.change"]);
    expect(await desk.act(quoter, { type: "quotes.add", text: "I meant to do that", who: "ComedyMonkey", game: "Minecraft" })).toMatchObject({ ok: true });
    const found = await desk.ask(quoter, { type: "quotes.find", find: "" });
    if (!found.ok) throw new Error(found.words);
    const { quotes, version } = found.answer as { quotes: { number: number; addedBy: string | null }[]; version: number };
    expect(quotes[0]).toMatchObject({ number: 1, addedBy: "PixelWarden" });
    expect(
      await desk.act(quoter, { type: "quotes.edit", number: 1, text: "I totally meant to do that", who: "ComedyMonkey", game: "Minecraft", base: version }),
    ).toMatchObject({
      ok: true,
    });
    const edit = (await newest()).mod!.undoId!;
    expect(await desk.undo(edit)).toEqual({ ok: true, message: null });
    expect((await client.request("quotes.list", { find: "", order: "number", limit: 5 })).quotes[0]!.text).toBe("I meant to do that");
    expect(await desk.act(quoter, { type: "quotes.remove", number: 1 })).toMatchObject({ ok: true });
    expect(await desk.undo((await newest()).mod!.undoId!)).toEqual({ ok: true, message: null });
    expect((await client.request("quotes.list", { find: "", order: "number", limit: 5 })).quotes.map((q) => q.id)).toEqual([1]);

    // The streamer's note on mossy_owl, and PixelWarden's own.
    await client.request("regulars.setNote", { who: MOSSY, note: "Streamer's own note." });
    const noter = actor(["viewers.look", "viewers.ownNotes"]);
    expect(await desk.act(noter, { type: "viewers.note", viewer: { id: "42", login: "mossy_owl" }, note: "Helps new viewers." })).toMatchObject({ ok: true });
    expect(text(await newest())).toBe("*PixelWarden* added a note on *mossy_owl*");
    const record = async (who: ModActor) => {
      const answer = await desk.ask(who, { type: "viewers.record", viewer: { id: "42", login: "mossy_owl" } });
      if (!answer.ok) throw new Error(answer.words);
      return answer.answer as { notes: { by: string; byStreamer: boolean; mine: boolean; text: string }[] };
    };
    expect((await record(noter)).notes).toEqual([expect.objectContaining({ by: "PixelWarden", byStreamer: false, mine: true, text: "Helps new viewers." })]);
    expect((await record({ ...noter, who: ROOK, ticks: new Set<ModTick>(["viewers.look", "viewers.yourNotes"]) })).notes.map((n) => [n.by, n.mine])).toEqual([
      ["ComedyMonkey", false],
      ["PixelWarden", false],
    ]);
    expect((await client.request("regulars.list", { find: "", show: "mods", order: "last" })).people.map((p) => p.login)).toEqual(["mossy_owl"]);
    expect((await client.request("regulars.get", {})).fromMods).toBe(1);
    expect(await desk.removeNote("42", PIXEL.userId)).toEqual({ ok: true, message: null });
    expect(text(await newest())).toBe("You deleted *PixelWarden*'s note on *mossy_owl*");
    expect((await client.request("regulars.person", { id: "42" })).person?.modNotes ?? []).toEqual([]);
    // Its Undo puts it back as it was, once.
    expect(await desk.restoreNote("42", PIXEL.userId)).toEqual({ ok: true, message: null });
    expect(text(await newest())).toBe("You put back *PixelWarden*'s note on *mossy_owl*");
    expect((await client.request("regulars.person", { id: "42" })).person?.modNotes?.map((n) => [n.byName, n.text])).toEqual([
      ["PixelWarden", "Helps new viewers."],
    ]);
    expect(await desk.restoreNote("42", PIXEL.userId)).toMatchObject({ ok: false });

    // Points: given with the mod's name and reason, and Undo takes them back.
    const giver = actor(["points.change"]);
    expect(await desk.act(giver, { type: "points.change", viewer: { id: "42", login: "mossy_owl" }, amount: 500, reason: "Won the build-off" })).toMatchObject({
      ok: true,
    });
    const given = await newest();
    expect(text(given)).toBe('*PixelWarden* gave *mossy_owl* 500 Coins: "Won the build-off"');
    const balance = async () => (await client.request("points.viewer", { userId: "42" })).balances[0]!.balance;
    expect(await balance()).toBe(500);
    expect(await desk.undo(given.mod!.undoId!)).toEqual({ ok: true, message: null });
    expect(await balance()).toBe(0);
  });

  it("saves the games over the streamer's own parts, and refuses an older copy", async () => {
    const gamer = actor(["games.change"]);
    const view = await desk.view(gamer, "games");
    if (view?.view !== "games") throw new Error("no games view");
    const games = { ...view.games, heist: { ...view.games.heist, chances: { ...view.games.heist.chances, small: 3 } } };
    expect(await desk.act(gamer, { type: "games.save", games, base: view.version })).toEqual({ ok: true, words: "Games saved." });
    expect(text(await newest())).toBe("*PixelWarden* changed Heist: crews of 1 to 4 get away 3 in 10, was 4 in 10");
    const after = (await client.request("games.get", {})).settings;
    expect(after.heist.chances.small).toBe(3);
    expect(after.heist.set).toBe("bank");
    expect(await desk.act(gamer, { type: "games.save", games, base: view.version })).toMatchObject({ ok: false, refusal: "changed-first" });
  });

  it("presses only deck buttons ticked for mods, as they are now (lesson 32), and the panic button with its Undo", async () => {
    const deck = await client.request("deck.get", {});
    const page = deck.phone.pages[0]!;
    const buttons = [{ ...deckButtonFor("alerts.pause"), forMods: true }, deckButtonFor("alerts.skip"), ...page.buttons.slice(2)];
    await client.request("deck.set", {
      form: "phone",
      layout: { ...deck.phone, pages: [{ ...page, kind: "buttons", buttons }, ...deck.phone.pages.slice(1)] },
    });
    const presser = actor(["live.deck", "live.alerts"]);
    const view = await desk.view(presser, "deck");
    if (view?.view !== "deck") throw new Error("no deck view");
    expect(view.buttons.map((b) => b.label)).toEqual([buttons[0]!.label]);
    expect(await desk.act(presser, { type: "deck.press", key: view.buttons[0]!.key })).toMatchObject({ ok: true });
    expect(text(await newest())).toBe(`*PixelWarden* pressed the deck button *${buttons[0]!.label}*`);
    // The button not ticked for mods, by a key made the same way; and a key from before the button changed.
    const untickedKey = deckKey("phone", page.id, 1, (await client.request("deck.get", {})).phone.pages[0]!.buttons[1]!);
    expect(await desk.act(presser, { type: "deck.press", key: untickedKey })).toEqual({
      ok: false,
      refusal: "not-allowed",
      words: "The streamer hasn't let mods press that button.",
    });
    await client.request("deck.set", {
      form: "phone",
      layout: { ...deck.phone, pages: [{ ...page, kind: "buttons", buttons: [{ ...buttons[0]!, label: "Hold it" }] }, ...deck.phone.pages.slice(1)] },
    });
    expect(await desk.act(presser, { type: "deck.press", key: view.buttons[0]!.key })).toMatchObject({ ok: false, refusal: "changed-first" });
    // One that asks first is refused until the mod has said yes (SEC-03).
    await client.request("deck.set", {
      form: "phone",
      layout: { ...deck.phone, pages: [{ ...page, kind: "buttons", buttons: [{ ...buttons[0]!, askFirst: true }] }, ...deck.phone.pages.slice(1)] },
    });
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
    await client.request("queues.resume", { lane: "alerts" });

    // Trusted has the panic button with the tick; its Undo is the streamer's.
    const trusted = actor(["live.panic"], { level: "trusted" });
    expect(await desk.act(trusted, { type: "panic.press" })).toEqual({ ok: true, words: "Panic is on." });
    const pressed = await newest();
    expect(text(pressed)).toBe("*PixelWarden* pressed the panic button");
    await time.sees(async () => expect((await client.request("panic.get", {})).phase).toBe("on"));
    expect(await desk.undo(pressed.mod!.undoId!)).toEqual({ ok: true, message: null });
    expect(text(await newest())).toBe("You undid the panic button PixelWarden pressed");
  });

  it("moves the running order on to a part that changes scenes, and not to one that runs a program (decision 71)", async () => {
    const mover = actor(["live.runningOrder"]);
    const made = await client.request("shows.create", { template: "empty" });
    if (!made.ok) throw new Error(made.reason);
    const { rev, show: mine } = (await client.request("shows.get", {})).shows.find((s) => s.show.id === made.id)!;
    const part = (n: number, name: string, action: string | null, params: Record<string, unknown> = {}) => ({
      id: `pt-00000${n}`,
      name,
      things: action === null ? [] : [{ id: `th-00000${n}`, action: { type: "action" as const, action, params } }],
      minutes: null,
      movesOn: false,
    });
    const parts = [part(1, "Hello", null), part(2, "Building", "obs.switch-scene", { scene: "Game" }), part(3, "Goodbye", "program.run")];
    expect(await client.request("shows.save", { rev, show: { ...mine, goLive: false, endStream: false, parts } })).toMatchObject({ ok: true });
    await client.request("shows.pick", { id: mine.id });
    // Once the panic button's Undo, from the line before, is done.
    await time.sees(async () => expect((await client.request("panic.get", {})).phase).not.toMatch(/^(running|on|undoing)$/));
    await time.sees(async () => expect(await client.request("shows.start", { from: "dashboard" })).toMatchObject({ ok: true }));
    const partNow = async () => (await client.request("shows.get", {})).running?.part;
    // Its check finds OBS closed, and asks.
    await time.sees(async () => {
      const { asking } = await client.request("shows.get", {});
      if (asking) await client.request("shows.answer", { id: asking.id, answer: "yes" });
      expect(await partNow()).toBe("pt-000001");
    });
    // A press within a moment of the last move does nothing.
    const movesOn = { ok: true, words: "Now: Building." };
    await time.sees(async () => expect(await desk.act(mover, { type: "shows.move", to: "next", from: "pt-000001" })).toEqual(movesOn));
    expect(await desk.act(mover, { type: "shows.move", to: "next", from: "pt-000002" })).toEqual({
      ok: false,
      refusal: "not-allowed",
      words: 'The part "Goodbye" can only be started by the streamer: it runs a program on the streamer\'s computer, which is never for mods.',
    });
    expect(await partNow()).toBe("pt-000002");
    // The streamer can still start it.
    await time.sees(async () => expect(await client.request("shows.next", { from: "dashboard", in: "pt-000002" })).toMatchObject({ ok: true }));
    await time.sees(async () => expect(await partNow()).toBe("pt-000003"));
    await client.request("shows.end", { from: "dashboard" });
  });

  it("writes Twitch's word of a mod's ban as their line, with Undo by the streamer's sign-in, and none for a deleted message", async () => {
    const moderator = actor(["chat.moderate"]);
    expect(await desk.act(moderator, { type: "did.ban", viewer: { id: "666", login: "buy_f0llowers" }, reason: "Selling viewers" })).toMatchObject({
      ok: true,
    });
    const ban = await newest();
    expect([text(ban), ban.mod?.how]).toEqual(['*PixelWarden* banned *buy_f0llowers*: "Selling viewers"', "mod view, on Twitch as PixelWarden"]);
    expect(
      await desk.act(moderator, { type: "did.delete", viewer: { id: "666", login: "buy_f0llowers" }, messageId: "m-1", text: "cheap viewers" }),
    ).toMatchObject({ ok: true });
    const deleted = await newest();
    expect(text(deleted)).toBe("*PixelWarden* deleted a message from *buy_f0llowers*");
    expect(deleted.mod?.undoId).toBeNull();
    expect(JSON.stringify(deleted)).not.toContain("cheap viewers");
    expect(await desk.undo(ban.mod!.undoId!)).toEqual({ ok: true, message: null });
    expect(text(await newest())).toBe("You unbanned *buy_f0llowers*, banned by PixelWarden");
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
    const record = await desk.ask(everything, { type: "viewers.record", viewer: { id: "42", login: "mossy_owl" } });
    expect(record.ok).toBe(true);
    expect(JSON.stringify(record)).not.toContain("hello from the moat");
  });

  it("permits one link, or any for a minute, and says which was allowed (MV-13)", async () => {
    const filterer = actor(["chat.filters"]);
    const viewer = { login: "new_neighbour" };
    expect(await desk.act(filterer, { type: "filters.permit", viewer, for: "minute" })).toEqual({
      ok: false,
      refusal: "failed",
      words: "The Links filter is off, so ShowSteward isn't stopping anybody's links.",
    });
    await client.request("chatFilters.save", { links: { on: true } });
    const caught = async (): Promise<number> => (await client.request("chatFilters.get", {})).caught.total;
    const before = await caught();
    expect(await desk.act(filterer, { type: "filters.permit", viewer, for: "minute" })).toEqual({
      ok: true,
      words: "new_neighbour can post links for 1 minute.",
    });
    expect(text(await newest())).toBe("*PixelWarden* let *new_neighbour* post links for 1 minute");
    // Their three links stay; somebody else's after them is caught, so theirs had been looked at.
    for (const page of ["a", "b", "c"]) say("77", "new_neighbour", `imgur.com/${page}`);
    say("78", "passer_by", "imgur.com/d");
    await time.sees(async () => expect(await caught()).toBe(before + 1));
    expect((await client.request("chatFilters.get", {})).caught.newest[0]).toMatchObject({ name: "passer_by" });

    // The default is their next link only.
    const one = { login: "one_link" };
    expect(await desk.act(filterer, { type: "filters.permit", viewer: one })).toEqual({ ok: true, words: "one_link can post one link in the next minute." });
    expect(text(await newest())).toBe("*PixelWarden* let *one_link* post one link");
    say("79", "one_link", "imgur.com/e");
    say("79", "one_link", "imgur.com/f");
    await time.sees(async () => expect(await caught()).toBe(before + 2));
    expect((await client.request("chatFilters.get", {})).caught.newest[0]).toMatchObject({ name: "one_link" });
    await client.request("chatFilters.save", { links: { on: false } });
  });

  it("pauses and resumes Read aloud for a mod with Read aloud, the same area as Skip (MV-08)", async () => {
    const reader = actor(["live.readAloud"]);
    expect(await desk.act(reader, { type: "readAloud.pause", paused: true })).toEqual({ ok: true, words: "Read aloud paused." });
    expect(text(await newest())).toBe("*PixelWarden* paused Read aloud");
    expect((await client.request("readAloud.get", {})).paused).toBe(true);
    const view = await desk.view(reader, "live");
    expect(view?.view === "live" && view.readAloud.paused).toBe(true);
    expect(await desk.act(actor(["live.alerts"]), { type: "readAloud.pause", paused: false })).toMatchObject({ ok: false, refusal: "not-allowed" });
    expect(await desk.act(reader, { type: "readAloud.pause", paused: false })).toEqual({ ok: true, words: "Read aloud reading again." });
    expect((await client.request("readAloud.get", {})).paused).toBe(false);
  });

  it("takes a raid suggestion only while live (D-52)", async () => {
    const raider = actor(["stream.raids"]);
    const suggest: ModAction = { type: "raids.suggest", channel: { login: "blockbybockbea" } };
    expect(await desk.act(raider, suggest)).toEqual({
      ok: false,
      refusal: "not-now",
      words: "You can suggest a raid while the stream is live.",
    });
    expect(desk.raidSuggestions()).toEqual([]);
    expect(desk.answerRaid("6f1e0d5a-3c7b-4f2e-9a1d-2b8c4e5f6a7b", "not-now")).toEqual({ ok: false, message: "That suggestion has gone." });

    goLive();
    await time.sees(async () => expect(await desk.act(raider, suggest)).toEqual({ ok: true, words: "Suggested BlockByBockBea." }));
    const [suggestion] = desk.raidSuggestions();
    expect(suggestion).toMatchObject({ by: PIXEL, channel: { userId: "2001", login: "blockbybockbea", name: "BlockByBockBea", viewers: 84 } });
    expect(text(await newest())).toBe("*PixelWarden* suggests raiding *BlockByBockBea*");
    expect(desk.answerRaid(suggestion!.id, "not-now")).toEqual({ ok: true, message: null });
    expect(desk.raidSuggestions()).toEqual([]);
  });
});
