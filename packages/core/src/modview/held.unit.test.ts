import { randomUUID } from "node:crypto";
import {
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
import type { ModActor, ModDesk } from "./types.js";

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
  const now = Date.UTC(2026, 11, 22, 18);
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
  const notes: { held: { made: number; dropped: string[] }[] } = { held: [] };
  const desk = {
    act(actor: ModActor, action: ModAction) {
      acted.push({ actor, action });
      return Promise.resolve({ ok: true as const, words: "Made." });
    },
    checkHeld: () => Promise.resolve({ kind: "apply" as const }),
    noteHeld: (_mod: unknown, made: unknown[], dropped: { words: string }[]) =>
      void notes.held.push({ made: made.length, dropped: dropped.map((d) => d.words) }),
    noteClash: () => undefined,
    noteClashLater: () => undefined,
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
    item,
    handled,
    now: () => now,
    setUp: (value: boolean) => void (up = value),
  };
}

const setOn = (wheelId: string): ModAction => ({ type: "wheels.setOn", wheelId, on: true });

describe("held changes at the start (D-51, MV-09)", () => {
  it("drops what is not of a held type, and makes nothing twice", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const made = await h.item("2001", setOn("w1"));
    const notHeld = await h.item("2001", { type: "did.ban", viewer: { login: "x" }, reason: "r" });
    await h.held.handle([made, notHeld]);

    expect(h.acted).toHaveLength(1);
    expect(h.acted[0]!.actor).toMatchObject({ who: { userId: "2001" }, session: null, held: { heldAt: h.now() - 60_000, copyAt: h.now() - 120_000 } });
    expect(h.handled()).toEqual([
      { id: made.id, made: true },
      { id: notHeld.id, made: false },
    ]);
    expect(h.notes.held).toEqual([{ made: 1, dropped: ["Not made: that isn't something that can be prepared."] }]);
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
