/**
 * Activity's Mod tab for the mod view (decision record 64, D-49 to D-52): a mod's line with their name and how, Twitch's
 * own word of the same thing never making a second line whichever comes first (lesson 85), lines from a slider merged,
 * Undo settled, the streamer's own line, and no Undo left after a restart (the records are in memory only).
 */
import { WHEEL_LANDED_SAMPLE, type ActivityEntry, type StreamEvent } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createActivity, MOD_ECHO_MS } from "./index.js";

const start = Date.UTC(2026, 11, 22, 20, 0);
const user = (login: string, id = `9${login.length}`) => ({ id, login, displayName: login });
const text = (e: ActivityEntry): string => e.words.map((w) => (w.bold ? `*${w.text}*` : w.text)).join("");
const PIXEL = { login: "pixelwarden", name: "PixelWarden" };

function setup() {
  const fs = createMemoryFileSystem();
  let now = start;
  let n = 0;
  const make = () =>
    createActivity({
      dataRoot: "/data",
      fs,
      clock: { now: () => new Date(now) },
      logger: silentLogger,
      newId: () => `n${++n}`,
      setTimer: () => () => undefined,
    });
  const ev = (type: string, payload: unknown, id: string): StreamEvent => ({ id, type, timestamp: now, source: "twitch", payload });
  return { make, ev, tick: (ms: number) => (now += ms) };
}

it("a mod's ban is one line with their name, whether Twitch's word comes after it or before it", () => {
  const { make, ev, tick } = setup();
  const activity = make();
  const ban = (id: string, by = "pixelwarden") =>
    ev("twitch.ban", { user: user("buy_f0llowers", "555"), moderator: user(by), reason: "Selling viewers", permanent: true, durationSeconds: null }, id);

  // The mod view's report first, then EventSub's.
  const id = activity.noteMod({
    by: PIXEL,
    how: "mod view, on Twitch as PixelWarden",
    words: [["PixelWarden"], " banned ", ["buy_f0llowers"], ': "Selling viewers"'],
    icon: "ban",
    undoId: "u1",
    echo: { kind: "ban", userId: "555", login: "buy_f0llowers" },
  });
  activity.noteEvent(ban("e1"));
  expect(activity.list().map((e) => [e.id, e.group, text(e)])).toEqual([[id, "mod", '*PixelWarden* banned *buy_f0llowers*: "Selling viewers"']]);
  expect(activity.list()[0]!.mod).toEqual({
    by: PIXEL,
    how: "mod view, on Twitch as PixelWarden",
    undoId: "u1",
    undone: false,
    open: null,
    target: null,
  });

  // EventSub first: its line goes when the report comes, so there is still one.
  tick(MOD_ECHO_MS + 1);
  activity.noteEvent(ev("chat.message.deleted", { messageId: "m9", user: user("spam_bot", "777"), moderator: user("pixelwarden") }, "e2"));
  expect(activity.list()).toHaveLength(2);
  activity.noteMod({
    by: PIXEL,
    how: "mod view",
    words: [["PixelWarden"], " deleted a message from ", ["spam_bot"]],
    icon: "ban",
    echo: { kind: "delete", messageId: "m9" },
  });
  expect(activity.list().map(text)).toEqual(["*PixelWarden* deleted a message from *spam_bot*", '*PixelWarden* banned *buy_f0llowers*: "Selling viewers"']);

  // Long after, Twitch's word of another ban of the same viewer is a line of its own.
  tick(MOD_ECHO_MS + 1);
  activity.noteEvent(ban("e3", "rookwood"));
  expect(activity.list()).toHaveLength(3);
});

it("a slider's lines merge, Undo settles, the streamer's line is theirs, and a wheel spun by a mod is in the Mod tab", () => {
  const { make, ev, tick } = setup();
  const activity = make();
  const counter = (value: number) =>
    activity.noteMod({ by: PIXEL, how: "mod view", words: [["PixelWarden"], " changed ", ["Deaths"], ` to ${value}`], icon: "list", merge: "counter-c1" });
  const first = counter(4);
  tick(5_000);
  const second = counter(5);
  expect(second).toBe(first);
  expect(activity.list().map(text)).toEqual(["*PixelWarden* changed *Deaths* to 5"]);

  activity.noteMod({ by: PIXEL, how: "mod view", words: [["PixelWarden"], " changed the wheel ", ["Punishments"]], icon: "repeat", undoId: "u2" });
  activity.settleModUndo("u2", true);
  expect(activity.list()[0]!.mod).toMatchObject({ undoId: null, undone: true });
  activity.noteModByYou({ words: ["You put ", ["Punishments"], " back as it was before PixelWarden's change"], icon: "history" });
  expect(activity.list()[0]).toMatchObject({ group: "mod" });
  expect(activity.list()[0]!.mod).toBeUndefined();

  activity.noteEvent(ev("wheel.landed", { ...WHEEL_LANDED_SAMPLE, user: null, via: "you", mod: { login: "rookwood", name: "Rookwood" } }, "w1"));
  const spun = activity.list()[0]!;
  expect([spun.group, text(spun)]).toEqual(["mod", "*Rookwood* spun Forfeits: *No armour*"]);
  expect(spun.mod).toMatchObject({ by: { login: "rookwood", name: "Rookwood" }, how: "mod view", undoId: null });
});

it("held changes are one line with an Undo each, and no Undo is left after a restart", async () => {
  const { make } = setup();
  const activity = make();
  activity.noteMod({
    by: PIXEL,
    how: "mod view",
    words: ["3 changes ", ["PixelWarden"], " prepared while ShowSteward was closed were made"],
    icon: "history",
    items: [
      { words: [["PixelWarden"], " changed the wheel ", ["Punishments"]], heldAt: start - 1000, undoId: "h1" },
      { words: [["PixelWarden"], " gave ", ["mossy_owl"], " 500 Coins"], heldAt: start - 500, undoId: "h2" },
    ],
  });
  activity.settleModUndo("h2", true);
  expect(activity.list()[0]!.mod!.items!.map((i) => [i.undoId, i.undone])).toEqual([
    ["h1", false],
    [null, true],
  ]);
  await activity.flush();
  const again = make();
  await again.load();
  const kept = again.list()[0]!;
  expect(kept.mod!.items!.map((i) => [i.undoId, i.undone])).toEqual([
    [null, false],
    [null, true],
  ]);
  expect(kept.mod!.undoId).toBeNull();
});
