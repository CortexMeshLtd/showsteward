/** The mod view's desk when another Twitch channel signs in: a change and its Undo reach only the channel they were for. */
import { describe, expect, it } from "vitest";
import { type ModAction, type ModTick } from "@showsteward/protocol";
import { silentLogger } from "../ports/index.js";
import { rewardVersion } from "./desk-parts.js";
import { createModDesk, type ModDeskDeps } from "./desk.js";
import { versionOf } from "./desk-words.js";
import type { ModActor } from "./types.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 26, 19)) };

const actor = (tick: ModTick): ModActor => ({
  who: { userId: "201", login: "pixelwarden", name: "PixelWarden" },
  level: "custom",
  ticks: new Set([tick]),
  panicAllowed: false,
  device: "phone",
  session: "session-1",
  held: null,
});
const VIEWER = { id: "42", login: "mossy_owl" };

/** A desk whose viewers are always asked of Twitch; `asked` runs while Twitch is answering. */
function start(asked: (signIn: (channel: string) => void) => void = () => undefined) {
  let channel = "1001";
  const signIn = (next: string): void => void (channel = next);
  const balances: Record<string, number> = { "1001": 0, "3003": 0 };
  const reached: string[] = [];
  const undoIds: string[] = [];
  const role = { id: "helper", name: "Helper" };
  const roles: Record<string, string[]> = { "1001": ["helper"], "3003": [] };
  const deps = {
    call: async () => {
      await Promise.resolve();
      asked(signIn);
      return { ok: true, user: { id: "42", login: "mossy_owl", displayName: "Mossy_Owl" } };
    },
    activity: {
      noteMod: (l: { undoId?: string }) => void (l.undoId && undoIds.push(l.undoId)),
      noteModByYou: () => undefined,
      settleModUndo: () => undefined,
    },
    points: {
      state: () => ({ currencies: [{ id: "coins", name: "Coins" }] }),
      bookOwner: () => channel,
      change: ({ how, amount }: { how: string; amount: number }) => {
        balances[channel]! += how === "add" ? amount : -amount;
        return Promise.resolve({ ok: true });
      },
    },
    regulars: {
      list: () => ({ people: [], found: 0 }),
      state: () => ({ roles: [role] }),
      person: () => ({ person: { roles: roles[channel] } }),
      giveRole: (_who: unknown, id: string, has: boolean) => {
        roles[channel] = has ? [id] : [];
        return Promise.resolve({ ok: true });
      },
      setModNote: () => {
        reached.push(channel);
        return Promise.resolve({ ok: true });
      },
    },
    clock,
    logger: silentLogger,
    setTimer: () => () => undefined,
  } as unknown as ModDeskDeps;
  return { desk: createModDesk(deps), signIn, balances, roles, reached, undoIds };
}

/** Two channels with the same quotes, blocked words, rewards and title, so only the channel tells one's from the other's.
 * The other channel signs in as the call named `during` is answered. */
function twoChannels(during?: string) {
  let channel = "1001";
  const reward = {
    id: "r1",
    title: "Hydrate",
    cost: 100,
    prompt: "",
    colour: "#9147FF",
    userInput: false,
    paused: false,
    enabled: true,
    cooldownSeconds: null,
    maxPerStream: null,
    maxPerUserPerStream: null,
    skipQueue: false,
    madeHere: true,
  };
  const fresh = () => ({
    quotes: [{ id: 1, text: "Mind the owl.", by: "Sam", game: "", at: 1 }],
    words: [{ id: "w1", text: "spoiler" }],
    rewards: [{ ...reward }],
    stream: { title: "Owls", category: { id: "1", name: "Chat" } },
  });
  const channels: Record<string, ReturnType<typeof fresh>> = { "1001": fresh(), "3003": fresh() };
  const mine = () => channels[channel]!;
  /** What changed something, as "<channel> <what>". */
  const changes: string[] = [];
  const undoIds: string[] = [];
  const note = (what: string): void => void changes.push(`${channel} ${what}`);
  const answers: Record<string, (params: Record<string, unknown>) => unknown> = {
    "chat.moderate": (p) => (note(String(p.action)), { ok: true }),
    "blockedWords.list": () => ({ words: [...mine().words] }),
    "blockedWords.add": (p) => (
      note("word added"),
      mine().words.push({ id: p.text === "spoiler" ? "w1" : "w2", text: String(p.text) }),
      { ok: true, done: "Added." }
    ),
    "blockedWords.remove": (p) => (note("word removed"), (mine().words = mine().words.filter((w) => w.id !== p.id)), { ok: true, done: "Removed." }),
    "rewards.list": () => ({ status: "ready", rewards: mine().rewards.map((r) => ({ ...r })) }),
    "rewards.save": (p) => {
      note("reward saved");
      const saved = { ...reward, ...(p.reward as object), id: typeof p.id === "string" ? p.id : "r2" };
      mine().rewards = [...mine().rewards.filter((r) => r.id !== saved.id), saved];
      return { ...saved };
    },
    "rewards.remove": (p) => (note("reward removed"), (mine().rewards = mine().rewards.filter((r) => r.id !== p.id)), {}),
    "streamInfo.get": () => ({ ...mine().stream }),
    "streamInfo.save": (p) => (note("title saved"), (mine().stream = { ...mine().stream, title: String(p.title) }), {}),
  };
  const wheel = { id: "wheel", name: "Punishments", on: true };
  const deps = {
    call: (name: string, params: Record<string, unknown>) => {
      const answer = answers[name]!(params);
      if (name === during) channel = "3003";
      return Promise.resolve(answer);
    },
    activity: { noteMod: (l: { undoId?: string }) => void (l.undoId && undoIds.push(l.undoId)), noteModByYou: () => undefined, settleModUndo: () => undefined },
    points: { bookOwner: () => channel },
    quotes: {
      state: () => ({ version: 1 }),
      list: () => ({ quotes: [...mine().quotes] }),
      add: (q: { text: string }) => {
        note("quote added");
        const id = Math.max(0, ...mine().quotes.map((x) => x.id)) + 1;
        mine().quotes.push({ id, text: q.text, by: "", game: "", at: 1 });
        return Promise.resolve({ ok: true, id });
      },
      edit: (q: { id: number; text: string; by: string; game: string }) => {
        note("quote edited");
        mine().quotes = mine().quotes.map((x) => (x.id === q.id ? { ...x, ...q } : x));
        return Promise.resolve({ ok: true });
      },
      remove: (id: number) => (note("quote removed"), (mine().quotes = mine().quotes.filter((x) => x.id !== id)), Promise.resolve({ ok: true })),
      restore: (q: (typeof channels)[string]["quotes"][number]) => (note("quote restored"), mine().quotes.push(q), Promise.resolve({ ok: true })),
    },
    wheels: { state: () => ({ wheels: [{ wheel, rev: 1 }] }), setOn: (_id: string, on: boolean) => ((wheel.on = on), { ok: true }) },
    clock,
    logger: silentLogger,
    setTimer: () => () => undefined,
  } as unknown as ModDeskDeps;
  return { desk: createModDesk(deps), signIn: (next: string): void => void (channel = next), channels, fresh, changes, undoIds, wheel };
}

const REFUSED = { ok: false, message: "That was changed on another channel. Sign in to that channel on Twitch to undo it." };

describe("a mod's change when another channel signs in", () => {
  it("H5: Undo of points, and of a role, is refused on another channel and works again on its own", async () => {
    const h = start();
    expect(await h.desk.act(actor("points.change"), { type: "points.change", viewer: VIEWER, amount: 500, reason: "" })).toMatchObject({ ok: true });
    expect(await h.desk.act(actor("viewers.roles"), { type: "viewers.giveRole", viewer: VIEWER, roleId: "helper", give: false })).toMatchObject({
      ok: true,
    });
    expect(h.undoIds).toHaveLength(2);
    h.signIn("3003");
    for (const id of h.undoIds) expect(await h.desk.undo(id)).toEqual(REFUSED);
    expect(h.balances).toEqual({ "1001": 500, "3003": 0 });
    expect(h.roles).toEqual({ "1001": [], "3003": [] });
    h.signIn("1001");
    for (const id of h.undoIds) expect(await h.desk.undo(id)).toEqual({ ok: true, message: null });
    expect(h.balances).toEqual({ "1001": 0, "3003": 0 });
    expect(h.roles).toEqual({ "1001": ["helper"], "3003": [] });
  });

  it("H6: points, a role and a note change nothing when it signs in while Twitch is asked who the viewer is", async () => {
    const h = start((signIn) => signIn("3003"));
    const refused = { ok: false, refusal: "not-now", words: "Another Twitch channel signed in just then, so nothing was changed." };
    expect(await h.desk.act(actor("points.change"), { type: "points.change", viewer: VIEWER, amount: 500, reason: "" })).toEqual(refused);
    h.signIn("1001");
    expect(await h.desk.act(actor("viewers.roles"), { type: "viewers.giveRole", viewer: VIEWER, roleId: "helper", give: true })).toEqual(refused);
    h.signIn("1001");
    expect(await h.desk.act(actor("viewers.ownNotes"), { type: "viewers.note", viewer: VIEWER, note: "Helps new viewers." })).toEqual(refused);
    expect(h.balances).toEqual({ "1001": 0, "3003": 0 });
    expect(h.roles).toEqual({ "1001": ["helper"], "3003": [] });
    expect(h.reached).toEqual([]);
  });

  const given = { title: "Hydrate", cost: 250, prompt: "", userInput: false, paused: false, enabled: true, cooldownSeconds: null };
  const reward = { ...twoChannels().fresh().rewards[0]! } as unknown as Parameters<typeof rewardVersion>[0];
  it.each<[ModTick, ModAction]>([
    ["chat.moderate", { type: "did.timeout", viewer: VIEWER, seconds: 60, reason: "" }],
    ["chat.moderate", { type: "did.ban", viewer: VIEWER, reason: "" }],
    ["chat.blockedWords", { type: "blockedWords.add", word: "leak" }],
    ["chat.blockedWords", { type: "blockedWords.remove", id: "w1" }],
    ["quotes.add", { type: "quotes.add", text: "Owls again.", who: "", game: "" }],
    ["quotes.change", { type: "quotes.edit", number: 1, text: "Mind the gap.", who: "Sam", game: "", base: 1 }],
    ["quotes.change", { type: "quotes.remove", number: 1 }],
    ["rewards.change", { type: "rewards.save", reward: { ...given, title: "Stretch" }, base: null }],
    ["rewards.change", { type: "rewards.save", reward: { id: "r1", ...given }, base: rewardVersion(reward) }],
    ["rewards.change", { type: "rewards.setPaused", rewardId: "r1", paused: true }],
    ["stream.info", { type: "stream.info", title: "More owls", categoryId: null, base: versionOf({ title: "Owls", category: "1" }) }],
  ])("H7: Undo of %s's %o reaches only the channel it was done on", async (tick, action) => {
    const h = twoChannels();
    expect(await h.desk.act(actor(tick), action)).toMatchObject({ ok: true });
    expect(h.undoIds).toHaveLength(1);
    // The other channel is left the same way, so nothing but the channel says it isn't this change.
    h.channels["3003"] = structuredClone(h.channels["1001"]!);
    h.changes.length = 0;
    h.signIn("3003");
    expect(await h.desk.undo(h.undoIds[0]!)).toEqual(REFUSED);
    expect(h.changes).toEqual([]);
    h.signIn("1001");
    expect(await h.desk.undo(h.undoIds[0]!)).toEqual({ ok: true, message: null });
    expect(h.changes).toEqual([expect.stringMatching(/^1001 /)]);
    expect(h.channels["1001"]).toEqual(h.fresh());
  });

  it.each<[string, ModTick, ModAction]>([
    ["rewards.list", "rewards.change", { type: "rewards.save", reward: { ...given, title: "Stretch" }, base: null }],
    ["rewards.list", "rewards.change", { type: "rewards.save", reward: { id: "r1", ...given }, base: rewardVersion(reward) }],
    ["rewards.list", "rewards.change", { type: "rewards.setPaused", rewardId: "r1", paused: true }],
    ["streamInfo.get", "stream.info", { type: "stream.info", title: "More owls", categoryId: null, base: versionOf({ title: "Owls", category: "1" }) }],
  ])("H12: nothing changes when it signs in during %s for %s's %o", async (during, tick, action) => {
    const h = twoChannels(during);
    expect(await h.desk.act(actor(tick), action)).toMatchObject({ ok: false, refusal: "not-now" });
    expect(h.changes).toEqual([]);
  });

  it("H7: what every channel shares, a wheel say, can be undone whichever is signed in", async () => {
    const h = twoChannels();
    expect(await h.desk.act(actor("wheels.change"), { type: "wheels.setOn", wheelId: "wheel", on: false })).toMatchObject({ ok: true });
    h.signIn("3003");
    expect(await h.desk.undo(h.undoIds[0]!)).toEqual({ ok: true, message: null });
    expect(h.wheel.on).toBe(true);
  });
});
