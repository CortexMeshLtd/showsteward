/**
 * Changes mods prepared while ShowSteward was closed, and the copies they prepare them from (MV-09, D-51; decision
 * record 64).
 *
 * Held changes, as the relay hands them over after the hello:
 * - Each is opened with the channel's own key and the key of a device this mod was known here to use before the relay
 *   was connected to (MODVIEW_SEAL.held + channel; `openSealedFrom`). A page prepares changes from the copy, and only a
 *   device known here is ever sent one. One no such device made, that doesn't open, or whose inner user id or id isn't
 *   the one the relay gives beside it, is not made: the relay can't make one up from the public keys it knows.
 * - The mod must still be chosen now, with the tick the change needs, and the change must be of MOD_HELD_TYPES.
 *   Otherwise it is dropped with a line.
 * - Then the desk says: make it (with `actor.held`), ask the streamer (a clash: kept here, asked once after the
 *   start-up checks of each start, "Not now" leaves it for MODVIEW_LIMITS.clashMs), or drop it with a line.
 * - The relay is told "handled" once each is made, dropped or answered (kept in `mod-view-held` until it has been).
 *   A clash isn't reported until it is answered, so the relay keeps it meanwhile, and a second start doesn't ask it
 *   twice (its id is known here).
 *
 * Copies: what each chosen mod may prepare (desk.copyParts), their level and ticks, and what became of their held
 * changes, sealed for each device they used (MODVIEW_SEAL.copy + channel + " " + userId), sent when ShowSteward
 * closes, every MODVIEW_LIMITS.copyEveryMs while it runs if anything in it changed, and to a device they open the
 * channel with for the first time.
 */
import {
  MOD_ACTION_TICK,
  MODVIEW_LIMITS,
  MODVIEW_SEAL,
  isHeldType,
  modCopySchema,
  modHeldInsideSchema,
  openSealedFrom,
  sealFor,
  ticksOf,
  type ModClash,
  type ModDevice,
  type ModEntry,
  type ModHeldInside,
  type ModKeyPair,
  type ModTick,
  type ModViewClashParams,
  type ModWho,
  type MvAppToRelay,
  type MvRelayToApp,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { MOST_HANDLED, modViewHeldArea, type HeldOutcome, type KeptClash, type ModViewHeld } from "./area.js";
import { actorOf, isChosen, ticksShown, whoOfEntry, type DeviceKind } from "./sessions.js";
import type { ModDesk, ModOutcome } from "./types.js";

export interface HeldContext {
  desk: ModDesk;
  settings: Settings;
  logger: Logger;
  now(): number;
  channel(): { who: ModWho; keys: ModKeyPair } | null;
  entry(userId: string): ModEntry | undefined;
  /** The mods' entries now. */
  mods(): readonly ModEntry[];
  devices(userId: string): readonly ModDevice[];
  /** The public keys of those already known when the line to the relay opened: only what they made is opened. */
  knownBefore(userId: string): readonly string[];
  on(): boolean;
  /** As SessionsContext's: what is off isn't in a copy either. */
  isOn: (tick: ModTick) => boolean;
  send(message: MvAppToRelay): boolean;
  changed(): void;
}

export interface Held {
  /** The relay's "held" list. */
  handle(items: Extract<MvRelayToApp, { type: "held" }>["items"]): Promise<void>;
  answerClash(params: ModViewClashParams): Promise<{ ok: boolean; message: string | null }>;
  clashes(): ModClash[];
  /** Clashes left past their time go, each with a line. */
  expire(): Promise<void>;
  /** Tells the relay what was handled, when the line is up. */
  flushHandled(): Promise<void>;
  /**
   * Seals and sends copies. "close": every device of every chosen mod. Otherwise only where something in it changed.
   * `only`: one device (seen for the first time).
   */
  sendCopies(why: "close" | "timer" | "device" | "outcomes", only?: { userId: string; publicKey: string }): Promise<number>;
  /** A mod's copies are made again from scratch (their level or ticks changed). */
  forget(userId: string): void;
}

const WORDS = {
  unreadable: "It couldn't be read, so it wasn't made.",
  ended: "Not made: their mod view had ended.",
  notPrepared: "Not made: that isn't something that can be prepared.",
  notTicked: "Not made: they may no longer change that.",
  kept: (by: string) => `Not made: ${by} kept their own.`,
  expired: "Not made: it waited too long for an answer.",
  gone: "That change has already been answered.",
  theirsEnded: (name: string) => `${name}'s mod view has ended, so their change can't be made.`,
} as const;

const SEALED_LETTERS = Math.ceil((MODVIEW_LIMITS.copyBytes * 4) / 3) + 200;

export function createHeld(ctx: HeldContext): Held {
  const log = ctx.logger.child("modview-held");
  const data = (): ModViewHeld => ctx.settings.get(modViewHeldArea);
  /** Last copy sent to each device, by "userId|publicKey". */
  const copiesSent = new Map<string, string>();
  /** Clashes left with "Not now" since this start: not kept, so the next start asks them again. */
  const leftForLater = new Set<string>();
  let work: Promise<unknown> = Promise.resolve();
  /** One change to held changes at a time. */
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = work.then(run, run);
    work = next.catch(() => undefined);
    return next;
  };

  const deviceOf = (userId: string): DeviceKind => ctx.devices(userId).at(-1)?.kind ?? "computer";

  async function save(change: (held: ModViewHeld) => ModViewHeld): Promise<void> {
    await ctx.settings.update(modViewHeldArea, change);
    ctx.changed();
  }

  const withOutcomes = (held: ModViewHeld, add: Record<string, HeldOutcome[]>): Record<string, HeldOutcome[]> => {
    const outcomes = { ...held.outcomes };
    for (const [userId, list] of Object.entries(add)) outcomes[userId] = [...(outcomes[userId] ?? []), ...list].slice(-MODVIEW_LIMITS.heldPerMod);
    return outcomes;
  };

  async function flushHandled(): Promise<void> {
    const items = data().handled;
    if (items.length === 0) return;
    if (!ctx.send({ type: "handled", items: items.slice(0, MOST_HANDLED) })) return;
    const sent = new Set(items.map((h) => h.id));
    await ctx.settings.update(modViewHeldArea, (held) => ({ ...held, handled: held.handled.filter((h) => !sent.has(h.id)) }));
  }

  async function open(keys: ModKeyPair, login: string, userId: string, sealed: string): Promise<ModHeldInside | null> {
    const inside = await openSealedFrom(keys, ctx.knownBefore(userId), `${MODVIEW_SEAL.held}${login}`, sealed);
    const read = modHeldInsideSchema.safeParse(inside);
    return read.success ? read.data : null;
  }

  async function handle(items: Extract<MvRelayToApp, { type: "held" }>["items"]): Promise<void> {
    const channel = ctx.channel();
    if (!channel || items.length === 0) return;
    const before = data();
    // Asked, answered, or reported already: a change handed over again (the line went before "handled" arrived) isn't made twice.
    const known = new Set([
      ...before.clashes.map((c) => c.clash.id),
      ...before.handled.map((h) => h.id),
      ...Object.values(before.outcomes).flatMap((list) => list.map((o) => o.id)),
    ]);
    const byMod = new Map<string, { who: ModWho; items: typeof items }>();
    for (const item of items) {
      if (known.has(item.id)) continue;
      known.add(item.id);
      const group = byMod.get(item.mod.userId) ?? { who: item.mod, items: [] };
      group.items.push(item);
      byMod.set(item.mod.userId, group);
    }
    const handled: { id: string; made: boolean }[] = [];
    const clashes: KeptClash[] = [];
    const outcomes: Record<string, HeldOutcome[]> = {};
    for (const [userId, group] of byMod) {
      const made: { inside: ModHeldInside; outcome: ModOutcome }[] = [];
      const dropped: { inside: ModHeldInside; words: string }[] = [];
      const note = (id: string, words: string, ok: boolean): void => {
        (outcomes[userId] ??= []).push({ id, words: words.slice(0, 600), at: ctx.now(), made: ok });
        handled.push({ id, made: ok });
      };
      for (const item of group.items) {
        const inside = await open(channel.keys, channel.who.login, item.mod.userId, item.sealed);
        if (!inside || inside.userId !== item.mod.userId || inside.id !== item.id) {
          log.warn("a held change couldn't be opened, or isn't from the mod the relay says; not made");
          note(item.id, WORDS.unreadable, false);
          continue;
        }
        // Who may do what is read now, after each wait (lesson 18).
        const entry = ctx.entry(userId);
        if (!ctx.on() || !isChosen(entry)) {
          dropped.push({ inside, words: WORDS.ended });
          note(item.id, WORDS.ended, false);
          continue;
        }
        if (!isHeldType(inside.action.type)) {
          dropped.push({ inside, words: WORDS.notPrepared });
          note(item.id, WORDS.notPrepared, false);
          continue;
        }
        if (!ticksOf(entry).has(MOD_ACTION_TICK[inside.action.type])) {
          dropped.push({ inside, words: WORDS.notTicked });
          note(item.id, WORDS.notTicked, false);
          continue;
        }
        const actor = actorOf(entry, deviceOf(userId), null, { heldAt: inside.at, copyAt: inside.copyAt });
        let check;
        try {
          check = await ctx.desk.checkHeld(actor, inside);
        } catch (err) {
          // Left with the relay: it comes again at the next connection.
          log.warn("a held change couldn't be checked; it waits for the next start", { reason: err instanceof Error ? err.message : "unknown" });
          continue;
        }
        if (check.kind === "drop") {
          dropped.push({ inside, words: check.words });
          note(item.id, check.words, false);
        } else if (check.kind === "clash") {
          clashes.push({
            clash: {
              id: item.id,
              mod: whoOfEntry(entry),
              what: check.what.slice(0, 600),
              yours: { at: check.yours.at, words: check.yours.words.slice(0, 600) },
              theirs: { at: check.theirs.at, words: check.theirs.words.slice(0, 600) },
              until: ctx.now() + MODVIEW_LIMITS.clashMs,
              asked: false,
            },
            inside,
          });
        } else {
          let outcome: ModOutcome;
          try {
            outcome = await ctx.desk.act(actor, inside.action);
          } catch (err) {
            log.warn("the desk failed on a held change", { reason: err instanceof Error ? err.message : "unknown" });
            outcome = { ok: false, refusal: "failed", words: "Not made: it didn't work." };
          }
          made.push({ inside, outcome });
          note(item.id, outcome.words, outcome.ok);
        }
      }
      if (made.length > 0 || dropped.length > 0) {
        try {
          ctx.desk.noteHeld(group.who, made, dropped);
        } catch (err) {
          log.warn("the held changes' line couldn't be written", { reason: err instanceof Error ? err.message : "unknown" });
        }
      }
    }
    await save((held) => ({
      ...held,
      clashes: [...held.clashes, ...clashes],
      outcomes: withOutcomes(held, outcomes),
      handled: [...held.handled, ...handled].slice(-MOST_HANDLED),
    }));
    log.info("held changes handled", { made: handled.filter((h) => h.made).length, notMade: handled.filter((h) => !h.made).length, clashes: clashes.length });
    await flushHandled();
    await sendCopies("outcomes");
  }

  async function answerClash(params: ModViewClashParams): Promise<{ ok: boolean; message: string | null }> {
    const kept = data().clashes.find((c) => c.clash.id === params.clashId);
    if (!kept) return { ok: false, message: WORDS.gone };
    const { clash, inside, lineId } = kept;
    if (params.answer === "later") {
      // A line in Activity with Choose, once, until it is answered (D-51).
      let line = lineId;
      if (line === undefined && ctx.desk.noteClashLater) {
        try {
          line = ctx.desk.noteClashLater(clash.mod, clash.what, clash.id);
        } catch (err) {
          log.warn("the line for a clash left for later couldn't be written", { reason: err instanceof Error ? err.message : "unknown" });
        }
      }
      leftForLater.add(clash.id);
      await save((held) => ({
        ...held,
        clashes: held.clashes.map((c) => (c.clash.id === clash.id && line ? { ...c, lineId: line } : c)),
      }));
      return { ok: true, message: null };
    }
    let outcome: HeldOutcome;
    if (params.answer === "keep") {
      outcome = { id: clash.id, words: WORDS.kept(ctx.channel()?.who.name ?? "the streamer"), at: ctx.now(), made: false };
      ctx.desk.noteClash(clash.mod, clash.what, "keep", lineId);
    } else {
      const entry = ctx.entry(clash.mod.userId);
      if (!ctx.on() || !isChosen(entry) || !isHeldType(inside.action.type) || !ticksOf(entry).has(MOD_ACTION_TICK[inside.action.type]))
        return { ok: false, message: WORDS.theirsEnded(clash.mod.name) };
      // The streamer chose theirs over what they had: it is made as if from the copy of now.
      const actor = actorOf(entry, deviceOf(entry.userId), null, { heldAt: inside.at, copyAt: ctx.now() });
      let result: ModOutcome;
      try {
        result = await ctx.desk.act(actor, inside.action);
      } catch (err) {
        log.warn("the desk failed on a clash's change", { reason: err instanceof Error ? err.message : "unknown" });
        result = { ok: false, refusal: "failed", words: "That didn't work. Try again." };
      }
      if (!result.ok) return { ok: false, message: result.words };
      outcome = { id: clash.id, words: result.words, at: ctx.now(), made: true };
      ctx.desk.noteClash(clash.mod, clash.what, "theirs", lineId);
    }
    await save((held) => ({
      ...held,
      clashes: held.clashes.filter((c) => c.clash.id !== clash.id),
      outcomes: withOutcomes(held, { [clash.mod.userId]: [outcome] }),
      handled: [...held.handled, { id: clash.id, made: outcome.made }].slice(-MOST_HANDLED),
    }));
    await flushHandled();
    void sendCopies("outcomes");
    return { ok: true, message: null };
  }

  async function expire(): Promise<void> {
    const now = ctx.now();
    const old = data().clashes.filter((c) => c.clash.until <= now);
    if (old.length === 0) return;
    for (const { clash, lineId } of old) ctx.desk.noteClash(clash.mod, clash.what, "dropped", lineId);
    const gone = new Set(old.map((c) => c.clash.id));
    const add: Record<string, HeldOutcome[]> = {};
    for (const { clash } of old) (add[clash.mod.userId] ??= []).push({ id: clash.id, words: WORDS.expired, at: now, made: false });
    await save((held) => ({
      ...held,
      clashes: held.clashes.filter((c) => !gone.has(c.clash.id)),
      outcomes: withOutcomes(held, add),
      handled: [...held.handled, ...old.map((c) => ({ id: c.clash.id, made: false }))].slice(-MOST_HANDLED),
    }));
    await flushHandled();
  }

  async function sendCopies(why: "close" | "timer" | "device" | "outcomes", only?: { userId: string; publicKey: string }): Promise<number> {
    const channel = ctx.channel();
    if (!channel || !ctx.on()) return 0;
    let version: number;
    try {
      version = ctx.desk.copyVersion();
    } catch {
      return 0;
    }
    const outcomesNow = data().outcomes;
    let sent = 0;
    for (const entry of ctx.mods()) {
      if (!isChosen(entry) || (only && only.userId !== entry.userId)) continue;
      for (const device of ctx.devices(entry.userId)) {
        if (only && only.publicKey !== device.publicKey) continue;
        const has = ticksShown(entry, ctx.isOn);
        const ticks = [...has].sort();
        const outcomes = outcomesNow[entry.userId] ?? [];
        const signature = `${version}|${entry.level}|${ticks.join(",")}|${outcomes.map((o) => o.id).join(",")}`;
        const key = `${entry.userId}|${device.publicKey}`;
        if (why !== "close" && copiesSent.get(key) === signature) continue;
        let parts;
        try {
          parts = ctx.desk.copyParts(actorOf(entry, device.kind, null, null, has));
        } catch (err) {
          log.warn("a mod's copy couldn't be made", { reason: err instanceof Error ? err.message : "unknown" });
          continue;
        }
        const copy = modCopySchema.safeParse({ at: ctx.now(), level: entry.level, ticks, ...parts, outcomes });
        if (!copy.success) {
          log.warn("a mod's copy doesn't pass its own contract; it wasn't sent");
          continue;
        }
        let sealed: string;
        try {
          sealed = await sealFor(device.publicKey, `${MODVIEW_SEAL.copy}${channel.who.login} ${entry.userId}`, copy.data);
        } catch {
          continue;
        }
        if (sealed.length > SEALED_LETTERS) {
          log.warn("a mod's copy was too large to send");
          continue;
        }
        if (!ctx.send({ type: "copy", userId: entry.userId, publicKey: device.publicKey, sealed })) return sent;
        copiesSent.set(key, signature);
        sent++;
      }
    }
    if (sent > 0) log.info("copies sent to mods' devices", { why, copies: sent });
    return sent;
  }

  return {
    handle: (items) => serial(() => handle(items)),
    answerClash: (params) => serial(() => answerClash(params)),
    clashes: () => data().clashes.map((c) => ({ ...c.clash, asked: leftForLater.has(c.clash.id) })),
    expire: () => serial(expire),
    flushHandled: () => serial(flushHandled),
    sendCopies: (why, only) => sendCopies(why, only),
    forget(userId) {
      for (const key of [...copiesSent.keys()]) if (key.startsWith(`${userId}|`)) copiesSent.delete(key);
    },
  };
}
