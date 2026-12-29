/**
 * The pages open now (decision record 64): each mod's page that joined through the relay, with the live keys made for
 * its connection, what it watches, and what goes back to it. Who a mod is comes from the relay (which checked it with
 * Twitch); what they may do comes from the link's own list at the moment of acting (`actorFor`), never from the page.
 *
 * - A frame that doesn't open with the session's keys (a replay, another connection's, a forgery) or doesn't pass
 *   modPageFrameSchema is dropped. Frames are opened one at a time, in the order the relay gave them (the link's inbox),
 *   so a frame's count is checked against the one before it.
 * - Each time a page joins, both ends make a new nonce for the keys (modview.ts, "Live frames"): this one is made here,
 *   so frames played back to ShowSteward open with no keys it will ever make again.
 * - Frames to a page are sealed and sent one at a time per session, so their counts arrive in order. New chat lines go
 *   together, and views that changed, each at most once every PACE_MS: every message through the relay costs a little
 *   of what everybody shares (the relay's budgets, apps/relay/src/budget.ts). The first after a quiet moment goes at once.
 * - Who is here goes with a page's welcome, and again ("here") to each page it has changed for: a mod came, went or got
 *   another level. At most once every PACE_MS too, so a page that keeps coming and going costs the others little.
 * - Everything sent passes modAppFrameSchema first, and an answer its question's schema (MOD_ASK_ANSWER): a fault in
 *   what the desk made goes to the log, not to a mod.
 * - A mod taken away, switched off or no longer a mod is cut off at once: their sessions are forgotten here, so any
 *   later frame finds no session, and the relay is told to close them.
 */
import {
  MOD_ASK_ANSWER,
  MOD_VIEW_TICKS,
  MODVIEW_CLOSE,
  MODVIEW_LIMITS,
  modAppFrameSchema,
  modPageFrameSchema,
  liveKeys,
  newNonce,
  openFrame,
  sealFrame,
  ticksOf,
  type LiveKeys,
  type ModAppFrame,
  type ModChatLine,
  type ModEntry,
  type ModHere,
  type ModKeyPair,
  type ModPageFrame,
  type ModTick,
  type ModView,
  type ModWho,
  type MvAppToRelay,
  type MvRelayToApp,
} from "@showsteward/protocol";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import type { ModActor, ModDesk } from "./types.js";

export type DeviceKind = "phone" | "computer" | "showsteward";

/** A mod may use the mod view now: switched on, not taken away, still a mod on Twitch. */
export const isChosen = (entry: ModEntry | undefined): entry is ModEntry =>
  entry !== undefined && entry.on && entry.takenAwayAt === null && entry.notAModSince === null;

/** Why a page is turned away (MODVIEW_CLOSE). */
export const closeCodeFor = (entry: ModEntry | undefined): number =>
  entry?.notAModSince != null ? MODVIEW_CLOSE.notAMod : entry?.takenAwayAt != null ? MODVIEW_CLOSE.takenAway : MODVIEW_CLOSE.notGiven;

export const whoOfEntry = (entry: ModEntry): ModWho => ({ userId: entry.userId, login: entry.login, name: entry.name });

/** The actor for one mod, from their entry now. */
export function actorOf(entry: ModEntry, device: DeviceKind, session: string | null, held: ModActor["held"], ticks = ticksOf(entry)): ModActor {
  return { who: whoOfEntry(entry), level: entry.level, ticks, panicAllowed: entry.panicAllowed, device, session, held };
}

/** What a mod's page is told it has: their ticks, without what is off in ShowSteward (switched-on.ts). */
export const ticksShown = (entry: ModEntry, isOn: (tick: ModTick) => boolean): ReadonlySet<ModTick> => new Set([...ticksOf(entry)].filter(isOn));

/** Whether a mod with these ticks may see a view (MOD_VIEW_TICKS; Home always). */
export const mayView = (ticks: ReadonlySet<ModTick>, view: ModView): boolean => {
  const needs = MOD_VIEW_TICKS[view];
  return needs.length === 0 || needs.some((tick) => ticks.has(tick));
};

const accessKey = (entry: ModEntry, ticks: ReadonlySet<ModTick>): string => `${entry.level}|${[...ticks].sort().join(",")}|${entry.panicAllowed}`;

/** New chat lines, changed views and who is here each go to a page at most this often. */
export const PACE_MS = 1000;

export interface SessionsContext {
  desk: ModDesk;
  logger: Logger;
  now(): number;
  schedule?: Schedule;
  /** The channel and its key pair; null while either isn't known (a page then can't join). */
  channel(): { who: ModWho; keys: ModKeyPair } | null;
  /** The mod's entry now. */
  entry(userId: string): ModEntry | undefined;
  /** The whole mod view is on. */
  on(): boolean;
  /** What a tick is about is on in ShowSteward: a page is shown nothing of the rest. */
  isOn: (tick: ModTick) => boolean;
  live(): { since: number; category: string; viewers: number } | null;
  /** To the relay; false when the line isn't up. */
  send(message: MvAppToRelay): boolean;
  /** A mod's page joined: pin its device, note the mod used it (settings). */
  joined(entry: ModEntry, device: { publicKey: string; kind: DeviceKind }): void;
  changed(): void;
}

interface Session {
  id: string;
  who: ModWho;
  device: DeviceKind;
  since: number;
  keys: LiveKeys;
  watching: Set<ModView>;
  /** Views waiting to be sent again, and chat lines not sent yet. */
  pending: Set<ModView>;
  lines: ModChatLine[];
  viewsPace: Pace;
  chatPace: Pace;
  herePace: Pace;
  access: string;
  /** Who is here, as this page was told last. */
  here: string;
  /** Frames to this page, one at a time. */
  out: Promise<void>;
}

/** When something last went, and what calls off the next, if one is waiting. */
interface Pace {
  at: number | null;
  cancel: (() => void) | null;
}

export interface Sessions {
  join(message: Extract<MvRelayToApp, { type: "join" }>): Promise<void>;
  leave(session: string): void;
  frame(session: string, frame: string): Promise<void>;
  /** A mod's entry changed: "access" to their pages, or they are cut off. */
  recheck(userId: string): void;
  /** Cut off now (taken away, switched off, no longer a mod): forgotten here; `close` tells the relay to close each page. */
  cutOff(userId: string, close: number | null): void;
  /** Every page forgotten (the line went, or the mod view went off). `quiet`: no presence lines. */
  clear(quiet: boolean): void;
  here(): ModHere[];
  /** Frames dropped because they didn't open or didn't pass the schema (tests, diagnostics). */
  dropped(): number;
  dispose(): void;
}

const FRAME_LETTERS = MODVIEW_LIMITS.frameBytes;
const LINES_PER_FRAME = 50;

export function createSessions(ctx: SessionsContext): Sessions {
  const log = ctx.logger.child("modview-sessions");
  const schedule = ctx.schedule ?? systemSchedule;
  const sessions = new Map<string, Session>();
  let droppedFrames = 0;

  const live = (s: Session): boolean => sessions.get(s.id) === s;

  /** The actor for a session, from the entry now; null when they may no longer use it. */
  function actorFor(s: Session): ModActor | null {
    const entry = ctx.entry(s.who.userId);
    if (!ctx.on() || !isChosen(entry)) return null;
    return actorOf(entry, s.device, s.id, null, ticksShown(entry, ctx.isOn));
  }

  function send(s: Session, frame: ModAppFrame): void {
    const checked = modAppFrameSchema.safeParse(frame);
    if (!checked.success) {
      log.warn("the mod view made a frame for a page that doesn't pass its own contract; it wasn't sent", { t: frame.t });
      return;
    }
    s.out = s.out.then(async () => {
      if (!live(s)) return;
      try {
        const sealed = await sealFrame(s.keys, checked.data);
        if (!live(s)) return;
        if (sealed.length > FRAME_LETTERS) {
          log.warn("a frame for a mod's page was too large to send", { t: frame.t });
          return;
        }
        ctx.send({ type: "frame", session: s.id, frame: sealed });
      } catch (err) {
        log.warn("a frame for a mod's page couldn't be sealed", { reason: err instanceof Error ? err.message : "unknown" });
      }
    });
  }

  const presence = (who: ModWho, device: DeviceKind, came: boolean): void => {
    try {
      ctx.desk.notePresence(who, device, came);
    } catch (err) {
      log.warn("the presence line couldn't be written", { reason: err instanceof Error ? err.message : "unknown" });
    }
  };

  function forget(s: Session, quiet: boolean): void {
    if (!live(s)) return;
    sessions.delete(s.id);
    s.viewsPace.cancel?.();
    s.chatPace.cancel?.();
    s.herePace.cancel?.();
    if (!quiet && ![...sessions.values()].some((o) => o.who.userId === s.who.userId)) presence(s.who, s.device, false);
  }

  /** Runs `run` now, or once PACE_MS has gone by since the last time. Asked again meanwhile, it runs only once. */
  function paced(s: Session, pace: Pace, run: () => void): void {
    if (pace.cancel) return;
    const wait = pace.at === null ? 0 : Math.min(PACE_MS, pace.at + PACE_MS - ctx.now());
    const go = (): void => {
      pace.cancel = null;
      if (!live(s)) return;
      pace.at = ctx.now();
      run();
    };
    if (wait <= 0) go();
    else pace.cancel = schedule(go, wait);
  }

  /** A view for this page now; for chat, fewer lines until it fits one frame. */
  async function sendView(s: Session, view: ModView): Promise<void> {
    const actor = actorFor(s);
    if (!actor || !mayView(actor.ticks, view)) return;
    // The whole chat is about to go, the lines still waiting with it.
    if (view === "chat") s.lines = [];
    let data;
    try {
      data = await ctx.desk.view(actor, view);
    } catch (err) {
      log.warn("a view for a mod's page couldn't be made", { view, reason: err instanceof Error ? err.message : "unknown" });
      return;
    }
    if (!data || !live(s) || !s.watching.has(view)) return;
    if (data.view === "chat") {
      let lines = data.lines.slice(-MODVIEW_LIMITS.chatLines);
      // Base64 of the sealed JSON is about 4/3 of it: keep well inside one frame.
      while (lines.length > 0 && JSON.stringify({ ...data, lines }).length > (FRAME_LETTERS * 3) / 4 - 512) lines = lines.slice(Math.ceil(lines.length / 2));
      send(s, { t: "view", data: { ...data, lines, replace: data.replace || lines.length < data.lines.length } });
      return;
    }
    send(s, { t: "view", data });
  }

  function refresh(s: Session, views: Iterable<ModView>): void {
    const was = s.pending.size;
    for (const view of views) if (s.watching.has(view)) s.pending.add(view);
    if (was > 0 || s.pending.size === 0) return;
    queueMicrotask(() =>
      paced(s, s.viewsPace, () => {
        const now = [...s.pending];
        s.pending.clear();
        for (const view of now) void sendView(s, view);
      }),
    );
  }

  function sendLines(s: Session): void {
    const lines = s.lines;
    s.lines = [];
    const actor = actorFor(s);
    if (!actor || !s.watching.has("chat") || !mayView(actor.ticks, "chat")) return;
    for (let i = 0; i < lines.length; i += LINES_PER_FRAME) send(s, { t: "chat", lines: lines.slice(i, i + LINES_PER_FRAME) });
  }

  const hereFor = (s: Session): Extract<ModAppFrame, { t: "here" }>["here"] =>
    [...sessions.values()].slice(0, 50).map((o) => {
      const e = ctx.entry(o.who.userId);
      return { ...o.who, level: e?.level ?? "helper", device: o.device, me: o.who.userId === s.who.userId };
    });

  /** Who is here may have changed: each page whose list is another one now is told, and so is the rest of ShowSteward. */
  function changed(): void {
    for (const s of sessions.values()) {
      if (JSON.stringify(hereFor(s)) === s.here) continue;
      paced(s, s.herePace, () => {
        const here = hereFor(s);
        const now = JSON.stringify(here);
        // Back as it was, while it waited for its turn.
        if (now === s.here) return;
        s.here = now;
        send(s, { t: "here", here });
      });
    }
    ctx.changed();
  }

  function welcome(s: Session, entry: ModEntry): void {
    const channel = ctx.channel();
    if (!channel) return;
    const here = hereFor(s);
    s.here = JSON.stringify(here);
    send(s, {
      t: "welcome",
      me: { ...whoOfEntry(entry), level: entry.level, ticks: [...ticksShown(entry, ctx.isOn)] },
      channel: { ...channel.who, live: ctx.live() },
      here,
    });
  }

  async function act(s: Session, frame: Extract<ModPageFrame, { t: "act" }>): Promise<void> {
    const actor = actorFor(s);
    if (!actor) return;
    let outcome;
    try {
      outcome = await ctx.desk.act(actor, frame.action);
    } catch (err) {
      log.warn("the desk failed on a mod's action", { type: frame.action.type, reason: err instanceof Error ? err.message : "unknown" });
      outcome = { ok: false as const, refusal: "failed" as const, words: "That didn't work. Try again." };
    }
    if (!live(s)) return;
    send(
      s,
      outcome.ok
        ? { t: "done", id: frame.id, ok: true, words: outcome.words }
        : { t: "done", id: frame.id, ok: false, refusal: outcome.refusal, words: outcome.words },
    );
  }

  async function ask(s: Session, frame: Extract<ModPageFrame, { t: "ask" }>): Promise<void> {
    const actor = actorFor(s);
    if (!actor) return;
    let answer;
    try {
      answer = await ctx.desk.ask(actor, frame.ask);
    } catch (err) {
      log.warn("the desk failed on a mod's question", { type: frame.ask.type, reason: err instanceof Error ? err.message : "unknown" });
      answer = { ok: false as const, refusal: "failed" as const, words: "That couldn't be looked up. Try again." };
    }
    if (!live(s)) return;
    if (!answer.ok) return send(s, { t: "done", id: frame.id, ok: false, refusal: answer.refusal, words: answer.words });
    const checked = MOD_ASK_ANSWER[frame.ask.type].safeParse(answer.answer);
    if (!checked.success) {
      log.warn("the desk's answer to a mod's question doesn't pass its contract; it wasn't sent", { type: frame.ask.type });
      return send(s, { t: "done", id: frame.id, ok: false, refusal: "failed", words: "That couldn't be looked up. Try again." });
    }
    send(s, { t: "answer", id: frame.id, answer: checked.data });
  }

  const unsubscribeViews = ctx.desk.subscribe((changed) => {
    for (const s of sessions.values()) refresh(s, changed);
  });
  const unsubscribeChat = ctx.desk.subscribeChat((lines: ModChatLine[]) => {
    if (lines.length === 0) return;
    for (const s of sessions.values()) {
      if (!s.watching.has("chat")) continue;
      // No more than a page shows: in a chat faster than that, the oldest would be gone from it at once anyway.
      s.lines = [...s.lines, ...lines].slice(-MODVIEW_LIMITS.chatLines);
      paced(s, s.chatPace, () => sendLines(s));
    }
  });

  return {
    async join(message) {
      const entry = ctx.entry(message.mod.userId);
      const channel = ctx.channel();
      if (!ctx.on() || !isChosen(entry) || !channel) {
        ctx.send({ type: "close", session: message.session, code: ctx.on() && channel ? closeCodeFor(entry) : MODVIEW_CLOSE.notGiven });
        return;
      }
      const nonce = newNonce();
      const nonces = { page: message.nonce, app: nonce };
      const keys = await liveKeys(channel.keys.privateKey, message.device.publicKey, nonces, channel.who.login, message.mod.userId, "app");
      // After the wait: still chosen, and still this channel (lesson 18).
      const now = ctx.entry(message.mod.userId);
      const still = ctx.channel();
      if (!keys || !isChosen(now) || still?.who.login !== channel.who.login) {
        ctx.send({ type: "close", session: message.session, code: keys ? closeCodeFor(now) : MODVIEW_CLOSE.bad });
        return;
      }
      const old = sessions.get(message.session);
      if (old) forget(old, true);
      const first = ![...sessions.values()].some((o) => o.who.userId === now.userId);
      const s: Session = {
        id: message.session,
        who: whoOfEntry(now),
        device: message.device.kind,
        since: ctx.now(),
        keys,
        watching: new Set(),
        pending: new Set(),
        lines: [],
        viewsPace: { at: null, cancel: null },
        chatPace: { at: null, cancel: null },
        herePace: { at: null, cancel: null },
        here: "",
        access: accessKey(now, ticksShown(now, ctx.isOn)),
        out: Promise.resolve(),
      };
      sessions.set(s.id, s);
      ctx.joined(now, message.device);
      if (first) presence(s.who, s.device, true);
      // Before the first frame, which the page can open only once it has this nonce.
      ctx.send({ type: "ready", session: s.id, nonce, to: message.nonce });
      welcome(s, now);
      changed();
    },

    leave(session) {
      const s = sessions.get(session);
      if (!s) return;
      forget(s, false);
      changed();
    },

    async frame(session, frame) {
      const s = sessions.get(session);
      if (!s) {
        droppedFrames++;
        return;
      }
      const body = await openFrame(s.keys, frame);
      if (body === null || body === undefined) {
        droppedFrames++;
        log.debug("a frame from a mod's page didn't open (a replay, or another connection's); dropped");
        return;
      }
      const read = modPageFrameSchema.safeParse(body);
      if (!read.success) {
        droppedFrames++;
        log.debug("a frame from a mod's page isn't one the mod view knows; dropped");
        return;
      }
      if (!live(s)) return;
      const entry = ctx.entry(s.who.userId);
      if (!ctx.on() || !isChosen(entry)) {
        ctx.send({ type: "close", session: s.id, code: closeCodeFor(entry) });
        forget(s, false);
        changed();
        return;
      }
      const frameNow = read.data;
      if (frameNow.t === "watch") {
        const ticks = ticksShown(entry, ctx.isOn);
        s.watching = new Set(frameNow.views.filter((view) => mayView(ticks, view)));
        s.pending.clear();
        for (const view of s.watching) void sendView(s, view);
      } else if (frameNow.t === "act") void act(s, frameNow);
      else void ask(s, frameNow);
    },

    recheck(userId) {
      const entry = ctx.entry(userId);
      for (const s of [...sessions.values()]) {
        if (s.who.userId !== userId) continue;
        if (!ctx.on() || !isChosen(entry)) {
          ctx.send({ type: "close", session: s.id, code: closeCodeFor(entry) });
          forget(s, false);
          continue;
        }
        const key = accessKey(entry, ticksShown(entry, ctx.isOn));
        if (key === s.access) continue;
        s.access = key;
        const ticks = ticksShown(entry, ctx.isOn);
        send(s, { t: "access", level: entry.level, ticks: [...ticks] });
        // What went is hidden at once; what came is sent when the page watches it.
        s.watching = new Set([...s.watching].filter((view) => mayView(ticks, view)));
        for (const view of s.watching) refresh(s, [view]);
      }
      changed();
    },

    cutOff(userId, close) {
      for (const s of [...sessions.values()]) {
        if (s.who.userId !== userId) continue;
        if (close !== null) ctx.send({ type: "close", session: s.id, code: close });
        forget(s, false);
      }
      changed();
    },

    clear(quiet) {
      for (const s of [...sessions.values()]) forget(s, quiet);
      changed();
    },

    here() {
      return [...sessions.values()].map((s) => ({ ...s.who, level: ctx.entry(s.who.userId)?.level ?? "helper", device: s.device, since: s.since }));
    },

    dropped: () => droppedFrames,

    dispose() {
      unsubscribeViews();
      unsubscribeChat();
      for (const s of [...sessions.values()]) forget(s, true);
    },
  };
}
