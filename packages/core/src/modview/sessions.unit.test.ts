import { randomBytes, randomUUID } from "node:crypto";
import {
  MODVIEW_CLOSE,
  modAppFrameSchema,
  liveKeys,
  newKeyPair,
  openFrame,
  sealFrame,
  type LiveKeys,
  type ModAction,
  type ModAppFrame,
  type ModChatLine,
  type ModEntry,
  type ModKeyPair,
  type ModTick,
  type ModView,
  type MvAppToRelay,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createSessions, PACE_MS, type Sessions } from "./sessions.js";
import type { ModActor, ModDesk } from "./types.js";

/**
 * The pages (sessions.ts) on their own: the link's checks at "join", frames opened one at a time with each
 * connection's live keys, and cut-offs. The relay and a real page are in link.int.test.ts; the desk here is a small
 * fake that does what the real one must: refuse what the actor's ticks don't allow.
 */

const CHANNEL = { userId: "1001", login: "comedymonkey", name: "ComedyMonkey" };
const entryOf = (userId: string, more: Partial<ModEntry> = {}): ModEntry => ({
  userId,
  login: `mod${userId}`,
  name: `Mod${userId}`,
  on: true,
  level: "helper",
  ticks: [],
  panicAllowed: false,
  lastUsedAt: null,
  takenAwayAt: null,
  notAModSince: null,
  ...more,
});
const nonce = (): string => randomBytes(32).toString("base64url");
const sessionId = (): string => randomBytes(16).toString("base64url").slice(0, 22);

async function harness() {
  const keys = await newKeyPair(true);
  const entries = new Map<string, ModEntry>();
  const sent: MvAppToRelay[] = [];
  const waiting: (() => void)[] = [];
  /** The next message to the relay: what is sealed is ready when the real encryption is, however long that takes. */
  const nextSent = (): Promise<void> => new Promise((resolve) => waiting.push(resolve));
  const acted: { actor: ModActor; action: ModAction }[] = [];
  const presence: boolean[] = [];
  let on = true;
  const off = new Set<ModTick>();
  /** The clock and the timers, moved by hand. */
  let now = 1_766_700_000_000;
  const timers = new Set<{ at: number; run: () => void }>();
  let looked = 0;
  const viewListeners = new Set<(changed: ReadonlySet<ModView>) => void>();
  const chatListeners = new Set<(lines: ModChatLine[]) => void>();
  const desk = {
    act(actor: ModActor, action: ModAction) {
      acted.push({ actor, action });
      return Promise.resolve(
        actor.ticks.has("wheels.change") || action.type !== "wheels.setOn"
          ? { ok: true as const, words: "Done." }
          : { ok: false as const, refusal: "not-allowed" as const, words: "No." },
      );
    },
    ask: () => Promise.resolve({ ok: false as const, refusal: "not-found" as const, words: "Nothing." }),
    view: () => (looked++, Promise.resolve(null)),
    subscribe(listener: (changed: ReadonlySet<ModView>) => void) {
      viewListeners.add(listener);
      return () => viewListeners.delete(listener);
    },
    subscribeChat(listener: (lines: ModChatLine[]) => void) {
      chatListeners.add(listener);
      return () => chatListeners.delete(listener);
    },
    notePresence: (_who: unknown, _device: unknown, came: boolean) => void presence.push(came),
  } as unknown as ModDesk;
  const sessions: Sessions = createSessions({
    desk,
    logger: silentLogger,
    now: () => now,
    schedule: (run, ms) => {
      const timer = { at: now + ms, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    channel: () => ({ who: CHANNEL, keys }),
    entry: (userId) => entries.get(userId),
    on: () => on,
    isOn: (tick) => !off.has(tick),
    live: () => null,
    send(message) {
      sent.push(message);
      for (const heard of waiting.splice(0)) heard();
      return true;
    },
    joined: () => undefined,
    changed: () => undefined,
  });

  /** A page that joined through the relay, with its own live keys, made from the nonce ShowSteward answered with. */
  async function page(userId: string) {
    const device: ModKeyPair = await newKeyPair(true);
    const n = nonce();
    const id = sessionId();
    const entry = entries.get(userId) ?? entryOf(userId);
    const join: Parameters<Sessions["join"]>[0] = {
      type: "join",
      session: id,
      mod: { userId, login: entry.login, name: entry.name },
      device: { publicKey: device.publicKey, kind: "phone" },
      nonce: n,
    };
    /** Joins (again): "ready" is taken out of what was sent, and its nonce makes the keys. */
    const start = async (): Promise<{ keys: LiveKeys; app: string }> => {
      await sessions.join(join);
      const at = sent.findIndex((m) => m.type === "ready" && m.session === id);
      const [ready] = at < 0 ? [] : sent.splice(at, 1);
      const app = ready?.type === "ready" ? ready.nonce : nonce();
      if (ready?.type === "ready") expect(ready.to).toBe(n);
      return { keys: (await liveKeys(device.privateKey, keys.publicKey, { page: n, app }, CHANNEL.login, userId, "mod")) as LiveKeys, app };
    };
    const first = await start();
    let mine = first.keys;
    return {
      id,
      keys: mine,
      /** The nonce ShowSteward answered the first join with. */
      app: first.app,
      /** The same "join" again, as a relay could play it. */
      async again() {
        const next = await start();
        mine = next.keys;
        return next;
      },
      async send(body: unknown): Promise<string> {
        const frame = await sealFrame(mine, body);
        await sessions.frame(id, frame);
        return frame;
      },
      /**
       * Frames to this page since the last time, opened in order. A page's frames go one at a time, so it asks something, and
       * whatever was on its way has arrived once the answer has (the answer is left out).
       */
      async received(): Promise<ModAppFrame[]> {
        const asked = randomUUID();
        const ours = (m: MvAppToRelay): m is Extract<MvAppToRelay, { type: "frame" }> => m.type === "frame" && m.session === id;
        await sessions.frame(id, await sealFrame(mine, { t: "ask", id: asked, ask: { type: "raids.candidates" } }));
        const out: ModAppFrame[] = [];
        for (;;) {
          const more = nextSent();
          const frames = sent.filter(ours);
          sent.splice(0, sent.length, ...sent.filter((m) => !ours(m)));
          for (const m of frames) out.push(modAppFrameSchema.parse(await openFrame(mine, m.frame)));
          const last = out.at(-1);
          if (last?.t === "done" && last.id === asked) return out.slice(0, -1);
          await more;
        }
      },
    };
  }
  return {
    sessions,
    entries,
    sent,
    acted,
    presence,
    page,
    setOn: (value: boolean) => void (on = value),
    chat: (lines: ModChatLine[]) => chatListeners.forEach((listener) => listener(lines)),
    viewsChanged: (views: ModView[]) => viewListeners.forEach((listener) => listener(new Set(views))),
    looked: () => looked,
    off,
    pass(ms: number) {
      now += ms;
      for (const timer of [...timers].filter((t) => t.at <= now)) {
        timers.delete(timer);
        timer.run();
      }
    },
  };
}
const chatLine = (n: number): ModChatLine => ({
  id: `line-${n}`,
  at: 1_766_700_000_000 + n,
  viewer: { login: "viewer", name: "Viewer" },
  colour: null,
  text: `line ${n}`,
  badges: [],
  regular: false,
  newHere: false,
  roles: [],
  deleted: false,
});

describe("the mod view's pages", () => {
  it("turns away a mod not chosen, taken away or no longer a mod, with the right close", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001", { on: false }));
    h.entries.set("2002", entryOf("2002", { takenAwayAt: 1 }));
    h.entries.set("2003", entryOf("2003", { notAModSince: 1 }));
    for (const userId of ["2001", "2002", "2003", "2004"]) await h.page(userId);
    expect(h.sent.map((m) => (m.type === "close" ? m.code : m.type))).toEqual([
      MODVIEW_CLOSE.notGiven,
      MODVIEW_CLOSE.takenAway,
      MODVIEW_CLOSE.notAMod,
      MODVIEW_CLOSE.notGiven,
    ]);
    expect(h.sessions.here()).toEqual([]);
    expect(h.presence).toEqual([]);
  });

  it("welcomes a chosen mod, and acts with ticks from the link's entry, not the page", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const page = await h.page("2001");
    const [welcome] = await page.received();
    expect(welcome).toMatchObject({ t: "welcome", me: { userId: "2001", level: "helper" }, channel: { login: CHANNEL.login, live: null } });
    expect(h.presence).toEqual([true]);

    const id = randomUUID();
    await page.send({ t: "act", id, action: { type: "wheels.setOn", wheelId: "w1", on: true } });
    expect(await page.received()).toEqual([{ t: "done", id, ok: false, refusal: "not-allowed", words: "No." }]);
    expect(h.acted[0]!.actor).toMatchObject({ level: "helper", session: page.id, device: "phone", held: null });
    expect(h.acted[0]!.actor.ticks.has("wheels.change")).toBe(false);

    // Made Trusted: told at once, and allowed from then on.
    h.entries.set("2001", entryOf("2001", { level: "trusted" }));
    h.sessions.recheck("2001");
    const [access] = await page.received();
    expect(access).toMatchObject({ t: "access", level: "trusted" });
    const again = randomUUID();
    await page.send({ t: "act", id: again, action: { type: "wheels.setOn", wheelId: "w1", on: true } });
    expect(await page.received()).toEqual([{ t: "done", id: again, ok: true, words: "Done." }]);
  });

  it("tells a page nothing of what is off in ShowSteward, refuses it, and gives it back at once when it is switched on", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001", { level: "trusted" }));
    h.off.add("wheels.change").add("live.mixer");
    const page = await h.page("2001");
    const [welcome] = (await page.received()) as { me: { level: string; ticks: ModTick[] } }[];
    expect(welcome!.me.level).toBe("trusted");
    expect(welcome!.me.ticks).toContain("live.music");
    expect(welcome!.me.ticks).not.toContain("live.mixer");
    const id = randomUUID();
    await page.send({ t: "act", id, action: { type: "wheels.setOn", wheelId: "w1", on: true } });
    expect(await page.received()).toEqual([{ t: "done", id, ok: false, refusal: "not-allowed", words: "No." }]);

    h.off.clear();
    h.sessions.recheck("2001");
    const [access] = (await page.received()) as { t: string; ticks: ModTick[] }[];
    expect(access!.t).toBe("access");
    expect(access!.ticks).toEqual(expect.arrayContaining(["live.mixer", "wheels.change"]));
    // Nothing changed for them since: nothing is sent.
    h.sessions.recheck("2001");
    expect(await page.received()).toEqual([]);
  });

  it("drops a replay, another connection's frame, a forgery and a frame it doesn't know", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002"));
    const owl = await h.page("2001");
    const jay = await h.page("2002");
    await owl.received();
    await jay.received();

    const frame = await owl.send({ t: "act", id: randomUUID(), action: { type: "did.warn", viewer: { login: "x" }, reason: "r" } });
    expect(h.acted).toHaveLength(1);
    await h.sessions.frame(owl.id, frame);
    expect(h.sessions.dropped()).toBe(1);
    await h.sessions.frame(jay.id, await sealFrame(owl.keys, { t: "watch", views: [] }));
    expect(h.sessions.dropped()).toBe(2);
    await h.sessions.frame(owl.id, "A".repeat(80));
    expect(h.sessions.dropped()).toBe(3);
    await owl.send({ t: "act", id: randomUUID(), action: { type: "obs.scene", scene: "x" } });
    expect(h.sessions.dropped()).toBe(4);
    await h.sessions.frame(sessionId(), frame);
    expect(h.sessions.dropped()).toBe(5);
    expect(h.acted).toHaveLength(1);
  });

  it("makes a nonce of its own at every join, so nothing recorded from a connection works in the next one", async () => {
    // Before: the relay gave both ends the nonce, so the same one again made the same keys, and a recorded act was done again.
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const page = await h.page("2001");
    await page.received();
    const recorded = await page.send({ t: "act", id: randomUUID(), action: { type: "did.warn", viewer: { login: "x" }, reason: "r" } });
    expect(h.acted).toHaveLength(1);
    // What was sent so far is opened with the keys of now.
    await page.received();

    const next = await page.again();
    expect(next.app).not.toBe(page.app);
    await h.sessions.frame(page.id, recorded);
    expect(h.sessions.dropped()).toBe(1);
    expect(h.acted).toHaveLength(1);
    // The page itself carries on with the new keys.
    expect((await page.received()).at(-1)).toMatchObject({ t: "welcome" });
    await page.send({ t: "act", id: randomUUID(), action: { type: "did.warn", viewer: { login: "x" }, reason: "r" } });
    expect(h.acted).toHaveLength(2);
  });

  it("sends a page new chat lines and changed views at most once a second each, and answers at once", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const page = await h.page("2001");
    await page.send({ t: "watch", views: ["chat"] });
    await page.received();
    const looked = h.looked();

    // Thirty lines and thirty changes in one second: the first of each at once, the rest together.
    for (let n = 0; n < 30; n++) {
      h.chat([chatLine(n)]);
      h.viewsChanged(["chat"]);
      await Promise.resolve();
      h.pass(30);
    }
    expect(await page.received()).toEqual([{ t: "chat", lines: [chatLine(0)] }]);
    expect(h.looked() - looked).toBe(1);
    // Something done is answered straight away all the same.
    const id = randomUUID();
    await page.send({ t: "act", id, action: { type: "did.warn", viewer: { login: "x" }, reason: "r" } });
    expect(await page.received()).toEqual([{ t: "done", id, ok: true, words: "Done." }]);
    h.pass(PACE_MS);
    expect(await page.received()).toEqual([{ t: "chat", lines: Array.from({ length: 29 }, (_, n) => chatLine(n + 1)) }]);
    expect(h.looked() - looked).toBe(2);
  });

  it("tells a page who is here when it opens and again each time that changes, at most once a second", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002"));
    const owl = await h.page("2001");
    const inWords = (frame: ModAppFrame | undefined): string[] =>
      frame?.t === "welcome" || frame?.t === "here" ? frame.here.map((m) => `${m.name}, ${m.level}${m.me ? ", me" : ""}`) : [];
    const first = await owl.received();
    expect(first.map((f) => f.t)).toEqual(["welcome"]);
    expect(inWords(first[0])).toEqual(["Mod2001, helper, me"]);

    // Another comes: the one who was here hears of it, and the new one has it all in the welcome.
    const jay = await h.page("2002");
    const came = await owl.received();
    expect(came.map((f) => f.t)).toEqual(["here"]);
    expect(inWords(came[0])).toEqual(["Mod2001, helper, me", "Mod2002, helper"]);
    const welcomed = await jay.received();
    expect(welcomed.map((f) => f.t)).toEqual(["welcome"]);
    expect(inWords(welcomed[0])).toEqual(["Mod2001, helper", "Mod2002, helper, me"]);

    // Two changes within the second go together: another level, then gone.
    h.entries.set("2002", entryOf("2002", { level: "trusted" }));
    h.sessions.recheck("2002");
    expect(await owl.received()).toEqual([]);
    h.pass(PACE_MS);
    expect(inWords((await owl.received())[0])).toEqual(["Mod2001, helper, me", "Mod2002, trusted"]);
    h.pass(PACE_MS);
    h.sessions.leave(jay.id);
    expect(inWords((await owl.received())[0])).toEqual(["Mod2001, helper, me"]);
    // Nothing changed: nothing is sent.
    h.pass(PACE_MS);
    h.sessions.recheck("2001");
    expect(await owl.received()).toEqual([]);
  });

  it("cuts a mod off at once: the relay is told to close each page, and later frames find no session", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    const page = await h.page("2001");
    await page.received();
    h.sessions.cutOff("2001", MODVIEW_CLOSE.takenAway);
    expect(h.sent).toEqual([{ type: "close", session: page.id, code: MODVIEW_CLOSE.takenAway }]);
    expect(h.presence).toEqual([true, false]);
    await page.send({ t: "act", id: randomUUID(), action: { type: "did.warn", viewer: { login: "x" }, reason: "r" } });
    expect(h.sessions.dropped()).toBe(1);
    expect(h.acted).toHaveLength(0);
  });

  it("closes a page whose mod was switched off since, at their next frame or at once on a recheck", async () => {
    const h = await harness();
    h.entries.set("2001", entryOf("2001"));
    h.entries.set("2002", entryOf("2002"));
    const owl = await h.page("2001");
    const jay = await h.page("2002");
    await owl.received();
    await jay.received();
    h.entries.set("2001", entryOf("2001", { on: false }));
    await owl.send({ t: "watch", views: ["home"] });
    expect(h.sent.filter((m) => m.type === "close")).toEqual([{ type: "close", session: owl.id, code: MODVIEW_CLOSE.notGiven }]);
    h.setOn(false);
    h.sessions.recheck("2002");
    expect(h.sent.filter((m) => m.type === "close").at(-1)).toEqual({ type: "close", session: jay.id, code: MODVIEW_CLOSE.notGiven });
    expect(h.sessions.here()).toEqual([]);
  });
});
