import { randomUUID } from "node:crypto";
import {
  MODVIEW_LIMITS,
  MODVIEW_SEAL,
  modCopySchema,
  newKeyPair,
  openSealed,
  sealFor,
  sealFrom,
  type ModAction,
  type ModDevice,
  type ModEntry,
  type ModHeldInside,
  type ModKeyPair,
  type MvAppToRelay,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { modViewHeldArea } from "./area.js";
import { createHeld } from "./held.js";
import type { HeldCheck, ModActor, ModDesk } from "./types.js";

/**
 * Held changes and copies (held.ts) on their own, with a small fake desk. The relay end is in link.int.test.ts.
 */

const CHANNEL = { userId: "1001", login: "comedymonkey", name: "ComedyMonkey" };
const entryOf = (userId: string, more: Partial<ModEntry> = {}): ModEntry => ({
  userId,
  login: `mod${userId}`,
  name: `Mod${userId}`,
  on: true,
  level: "trusted",
  ticks: [],
  panicAllowed: false,
  lastUsedAt: null,
  takenAwayAt: null,
  notAModSince: null,
  ...more,
});

async function harness() {
  let now = Date.UTC(2026, 11, 22, 18);
  const clock = { now: () => new Date(now) };
  const keys: ModKeyPair = await newKeyPair(true);
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [modViewHeldArea], fs: createMemoryFileSystem() });
  await settings.open();
  const entries = new Map<string, ModEntry>();
  const devices = new Map<string, ModDevice[]>();
  /** The device each mod prepares changes on, known to ShowSteward before the line opened. */
  const phones = new Map<string, ModKeyPair>();
  const sent: MvAppToRelay[] = [];
  let up = true;
  const acted: { actor: ModActor; action: ModAction }[] = [];
  const notes: { held: { made: number; dropped: string[] }[]; clashes: string[]; lines: (string | undefined)[]; later: string[] } = {
    held: [],
    clashes: [],
    lines: [],
    later: [],
  };
  const checks = new Map<string, HeldCheck>();
  const desk = {
    act(actor: ModActor, action: ModAction) {
      acted.push({ actor, action });
      return Promise.resolve({ ok: true as const, words: "Made." });
    },
    checkHeld: (_actor: ModActor, inside: ModHeldInside) =>
      Promise.resolve(inside.action.type === "wheels.setOn" ? (checks.get(inside.action.wheelId) ?? { kind: "apply" as const }) : { kind: "apply" as const }),
    noteHeld: (_mod: unknown, made: unknown[], dropped: { words: string }[]) =>
      void notes.held.push({ made: made.length, dropped: dropped.map((d) => d.words) }),
    noteClash: (_mod: unknown, _what: string, answer: string, lineId?: string) => {
      notes.clashes.push(answer);
      notes.lines.push(lineId);
    },
    noteClashLater: (_mod: unknown, _what: string, clashId: string) => (notes.later.push(clashId), `line-${clashId}`),
    copyParts: () => ({ wheels: [], games: null, rewards: null, points: { currency: "Bananas" } }),
    copyVersion: () => 1,
  } as unknown as ModDesk;
  const held = createHeld({
    desk,
    settings,
    logger: silentLogger,
    now: () => now,
    channel: () => ({ who: CHANNEL, keys }),
    entry: (userId) => entries.get(userId),
    mods: () => [...entries.values()],
    devices: (userId) => devices.get(userId) ?? [],
    knownBefore: (userId) => [phones.get(userId)].flatMap((pair) => (pair ? [pair.publicKey] : [])),
    on: () => true,
    isOn: () => true,
    send: (message) => (up ? (sent.push(message), true) : false),
    changed: () => undefined,
  });
  /** One held change as the relay hands it over, sealed for the channel by the mod's phone, or by `by`. */
  async function item(userId: string, action: ModAction, inner: Partial<ModHeldInside> = {}, by?: "nobody" | ModKeyPair) {
    const id = randomUUID();
    const inside: ModHeldInside = { id, userId, at: now - 60_000, action, copyAt: now - 120_000, ...inner };
    const pair = await newKeyPair(true);
    // Read after the wait: items made at the same time share the one phone.
    const phone = phones.get(userId) ?? pair;
    phones.set(userId, phone);
    const info = MODVIEW_SEAL.held + CHANNEL.login;
    const sealed = by === "nobody" ? await sealFor(keys.publicKey, info, inside) : await sealFrom(by ?? phone, keys.publicKey, info, inside);
    return { id, mod: { userId, login: `mod${userId}`, name: `Mod${userId}` }, storedAt: now, sealed };
  }
  const handled = () => sent.flatMap((m) => (m.type === "handled" ? m.items : []));
  return {
    held,
    settings,
    entries,
    devices,
    sent,
    acted,
    notes,
    checks,
    item,
    handled,
    pass: (ms: number) => void (now += ms),
    now: () => now,
    setUp: (value: boolean) => void (up = value),
  };
}

const setOn = (wheelId: string): ModAction => ({ type: "wheels.setOn", wheelId, on: true });

describe("held changes at the start (D-51, MV-09)", () => {
  it("makes a chosen mod's change, and drops one from a mod no longer chosen, not ticked, or not of a held type", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002", { on: false }));
    h.entries.set("2003", entryOf("2003", { level: "helper" }));
    const made = await h.item("2001", setOn("w1"));
    const notChosen = await h.item("2002", setOn("w2"));
    const notTicked = await h.item("2003", setOn("w3"));
    const notHeld = await h.item("2001", { type: "did.ban", viewer: { login: "x" }, reason: "r" });
    await h.held.handle([made, notChosen, notTicked, notHeld]);

    expect(h.acted).toHaveLength(1);
    expect(h.acted[0]!.actor).toMatchObject({ who: { userId: "2001" }, session: null, held: { heldAt: h.now() - 60_000, copyAt: h.now() - 120_000 } });
    expect(h.handled()).toEqual([
      { id: made.id, made: true },
      { id: notHeld.id, made: false },
      { id: notChosen.id, made: false },
      { id: notTicked.id, made: false },
    ]);
    expect(h.notes.held).toEqual([
      { made: 1, dropped: ["Not made: that isn't something that can be prepared."] },
      { made: 0, dropped: ["Not made: their mod view had ended."] },
      { made: 0, dropped: ["Not made: they may no longer change that."] },
    ]);
    // Reported, so nothing waits in settings.
    expect(h.settings.get(modViewHeldArea).handled).toEqual([]);
    // Handed over again (a second connection): not made twice.
    await h.held.handle([made]);
    expect(h.acted).toHaveLength(1);
  });

  it("doesn't make a change whose sealed user isn't the one the relay says, or that doesn't open", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002"));
    const forged = await h.item("2001", setOn("w1"), { userId: "2002" });
    const broken = { ...(await h.item("2001", setOn("w1"))), sealed: "A".repeat(200) };
    await h.held.handle([forged, broken]);
    expect(h.acted).toHaveLength(0);
    expect(h.handled()).toEqual([
      { id: forged.id, made: false },
      { id: broken.id, made: false },
    ]);
  });

  it("doesn't make a change the relay made up for a chosen mod, from the public keys it knows or on a device of its own", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const real = await h.item("2001", setOn("w1"));
    // Sealed for the channel's public key alone: all the relay needed before.
    const madeUp = await h.item("2001", setOn("w2"), {}, "nobody");
    // Or by a device ShowSteward hadn't seen that mod use before the line opened.
    const strange = await h.item("2001", setOn("w3"), {}, await newKeyPair(true));
    await h.held.handle([madeUp, strange, real]);
    expect(h.acted.map((a) => a.action)).toEqual([setOn("w1")]);
    expect(h.handled()).toEqual([
      { id: madeUp.id, made: false },
      { id: strange.id, made: false },
      { id: real.id, made: true },
    ]);
  });

  it("keeps what was handled until the line is up", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.setUp(false);
    const one = await h.item("2001", setOn("w1"));
    await h.held.handle([one]);
    expect(h.settings.get(modViewHeldArea).handled).toEqual([{ id: one.id, made: true }]);
    h.setUp(true);
    await h.held.flushHandled();
    expect(h.handled()).toEqual([{ id: one.id, made: true }]);
    expect(h.settings.get(modViewHeldArea).handled).toEqual([]);
  });

  it("keeps a clash until answered: Use theirs makes it from the copy of now, Keep yours doesn't, Not now waits, then it goes", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const clash = { kind: "clash" as const, what: "Wheel: Punishments", yours: { at: 1, words: "Yours" }, theirs: { at: 2, words: "Theirs" } };
    for (const id of ["a", "b", "c"]) h.checks.set(id, clash);
    const [a, b, c] = await Promise.all(["a", "b", "c"].map((id) => h.item("2001", setOn(id))));
    await h.held.handle([a!, b!, c!]);
    expect(h.held.clashes().map((x) => x.id)).toEqual([a!.id, b!.id, c!.id]);
    expect(h.handled()).toEqual([]);
    expect(h.acted).toHaveLength(0);
    // The relay hands them over again at the next connection: not asked twice.
    await h.held.handle([a!]);
    expect(h.held.clashes()).toHaveLength(3);

    h.pass(5000);
    expect(await h.held.answerClash({ clashId: a!.id, answer: "theirs" })).toEqual({ ok: true, message: null });
    expect(h.acted[0]!.actor.held).toEqual({ heldAt: h.now() - 65_000, copyAt: h.now() });
    expect(await h.held.answerClash({ clashId: b!.id, answer: "keep" })).toEqual({ ok: true, message: null });
    expect(h.acted).toHaveLength(1);
    expect(await h.held.answerClash({ clashId: c!.id, answer: "later" })).toEqual({ ok: true, message: null });
    expect(h.held.clashes()).toEqual([expect.objectContaining({ id: c!.id, asked: true })]);
    expect(h.handled()).toEqual([
      { id: a!.id, made: true },
      { id: b!.id, made: false },
    ]);
    expect(await h.held.answerClash({ clashId: a!.id, answer: "keep" })).toMatchObject({ ok: false });

    await h.held.expire();
    expect(h.held.clashes()).toHaveLength(1);
    h.pass(MODVIEW_LIMITS.clashMs);
    await h.held.expire();
    expect(h.held.clashes()).toEqual([]);
    expect(h.notes.clashes).toEqual(["theirs", "keep", "dropped"]);
    // Not now wrote one line with Choose, and the answer that came later took it away.
    expect(h.notes.later).toEqual([c!.id]);
    expect(h.notes.lines).toEqual([undefined, undefined, `line-${c!.id}`]);
    expect(h.handled().at(-1)).toEqual({ id: c!.id, made: false });
    expect(h.settings.get(modViewHeldArea).outcomes["2001"]?.map((o) => o.made)).toEqual([true, false, false]);
  });

  it("won't make theirs once the mod's mod view has ended", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.checks.set("a", { kind: "clash", what: "Wheel", yours: { at: 1, words: "Yours" }, theirs: { at: 2, words: "Theirs" } });
    const a = await h.item("2001", setOn("a"));
    await h.held.handle([a]);
    h.entries.set("2001", entryOf("2001", { takenAwayAt: 1, on: false }));
    expect(await h.held.answerClash({ clashId: a.id, answer: "theirs" })).toEqual({
      ok: false,
      message: "Mod2001's mod view has ended, so their change can't be made.",
    });
    expect(h.acted).toHaveLength(0);
  });
});

describe("copies (MV-09)", () => {
  it("seals one for each device of each chosen mod, and sends it again only when something in it changed", async () => {
    const h = await harness();
    const phone = await newKeyPair(true);
    const laptop = await newKeyPair(true);
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002", { on: false }));
    h.devices.set("2001", [
      { id: "a", publicKey: phone.publicKey, kind: "phone", lastSeenAt: 1 },
      { id: "b", publicKey: laptop.publicKey, kind: "computer", lastSeenAt: 2 },
    ]);
    h.devices.set("2002", [{ id: "c", publicKey: phone.publicKey, kind: "phone", lastSeenAt: 1 }]);
    expect(await h.held.sendCopies("timer")).toBe(2);
    const copies = h.sent.filter((m): m is Extract<MvAppToRelay, { type: "copy" }> => m.type === "copy");
    expect(copies.map((c) => [c.userId, c.publicKey])).toEqual([
      ["2001", phone.publicKey],
      ["2001", laptop.publicKey],
    ]);
    const opened = modCopySchema.parse(await openSealed(phone, `${MODVIEW_SEAL.copy}${CHANNEL.login} 2001`, copies[0]!.sealed));
    expect(opened).toMatchObject({ level: "trusted", points: { currency: "Bananas" }, outcomes: [] });
    expect(opened.ticks).toContain("wheels.change");
    // Nothing changed: nothing sent. Closing: every one again.
    expect(await h.held.sendCopies("timer")).toBe(0);
    expect(await h.held.sendCopies("close")).toBe(2);
    // Their level changed: sent again.
    h.entries.set("2001", entryOf("2001", { level: "helper" }));
    expect(await h.held.sendCopies("timer")).toBe(2);
  });
});
