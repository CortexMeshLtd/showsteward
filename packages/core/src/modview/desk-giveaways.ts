/**
 * Giveaways and the Coins raffle on the mod view (decision 68, MV-19): what a mod sees of them, what each of their
 * actions does, and a saved giveaway prepared while ShowSteward was closed. Everything is done through the giveaways
 * module's own methods (and the games' raffle), with the mod as the actor, so the module's Activity lines and History's
 * "Run by" name the mod. The module writes those lines itself; the desk writes only the ones it doesn't (a reminder
 * sent, a saved giveaway made or changed) and keeps "What you did today" for each mod.
 *
 * Undo is offered only for a saved giveaway made or changed. A giveaway opened, closed, drawn, accepted or cancelled
 * can't be undone: chat has seen it and a draw can't be taken back, so its line has no Undo, as for a poll or a clip.
 *
 * Who entered, and a winner's chat since the draw, are sent only to a mod with "See the giveaway and who entered", and
 * only while their page shows the giveaway: nothing of them is kept on the mod's device or in the copy.
 */
import { randomBytes } from "node:crypto";
import {
  GIVEAWAY_READY_LINES,
  MOD_GIVEAWAY_LIMITS,
  MOD_GIVEAWAY_LINES,
  giveawayCancelWords,
  giveawayLine,
  giveawaySetupSchema,
  newGiveaway,
  type ActivityIcon,
  type GiveawayLines,
  type GiveawayPerson,
  type GiveawayVia,
  type ModGiveawayEntry,
  type GiveawayNow,
  type GiveawaySetup,
  type GiveawaysResult,
  type GiveawaysState,
  type ModAction,
  type ModGiveaway,
  type ModGiveawayNow,
  type ModGiveawaySaved,
  type ModHeldInside,
  type ModRefusal,
  type ModViewData,
} from "@showsteward/protocol";
import type { GiveawayActor, Giveaways } from "../giveaways/index.js";
import type { Games, Points } from "../points/index.js";
import { clip, clockWords, plural, versionOf } from "./desk-words.js";
import type { HeldCheck, ModActor } from "./types.js";

// ---------------------------------------------------------------- a saved giveaway as a mod sees it

/** What a mod sees of a saved giveaway: every line as it will be said, the set's where the streamer kept it. */
export function modGiveawayOf(g: GiveawaySetup): ModGiveaway & { id: string } {
  return {
    id: g.id,
    name: g.name,
    prize: g.prize,
    how: g.how,
    enter: {
      command: { on: g.enter.command.on, word: g.enter.command.word },
      reward: { on: g.enter.reward.on, title: g.enter.reward.title, cost: g.enter.reward.cost },
      anywhere: { on: g.enter.anywhere.on, word: g.enter.anywhere.word },
    },
    who: {
      who: g.who.who,
      followDays: g.who.followDays,
      mods: g.who.only.mods,
      vips: g.who.only.vips,
      accountDays: g.who.accountDays,
      watchMinutes: g.who.watchMinutes,
      leaveOutPastWinners: g.who.leaveOutPastWinners,
    },
    timer: { closeMinutes: g.timer.closeMinutes, remindMinutes: g.timer.remindMinutes },
    winners: { count: g.winners.count, mode: g.winners.mode, inChat: g.winners.inChat, claimSeconds: g.winners.claimSeconds },
    lineSet: g.lineSet,
    lines: Object.fromEntries(MOD_GIVEAWAY_LINES.map((key) => [key, giveawayLine(g.lines, g.lineSet, key)])),
  };
}

/** A version of what a mod sees: a change only to what stays the streamer's (the price, the pin) never stops a mod's. */
export const giveawayVersion = (g: GiveawaySetup): number => versionOf(modGiveawayOf(g));

/**
 * The saved giveaway with a mod's parts laid over it. Its price, replies, announcement, pin, look at the draw, its
 * reward's id on Twitch and the streamer's own roles in "Only…" stay as they are. A line left out, or the same as its
 * set's, is kept as the set's, so a change of set still changes it.
 */
export function withModGiveaway(g: GiveawaySetup, given: ModGiveaway): GiveawaySetup {
  const lines: GiveawayLines = {};
  for (const key of MOD_GIVEAWAY_LINES) {
    const text = given.lines[key];
    if (text !== undefined && text !== GIVEAWAY_READY_LINES[given.lineSet][key]) lines[key] = text;
  }
  return {
    ...g,
    name: given.name,
    prize: given.prize,
    how: given.how,
    enter: {
      command: { ...given.enter.command },
      reward: { ...given.enter.reward, id: g.enter.reward.id },
      anywhere: { ...given.enter.anywhere },
    },
    who: {
      who: given.who.who,
      followDays: given.who.followDays,
      only: { mods: given.who.mods, vips: given.who.vips, roles: g.who.only.roles },
      accountDays: given.who.accountDays,
      watchMinutes: given.who.watchMinutes,
      leaveOutPastWinners: given.who.leaveOutPastWinners,
    },
    timer: { ...given.timer },
    winners: { ...given.winners },
    lineSet: given.lineSet,
    lines,
  };
}

export const newGiveawayId = (): string => `gv-${randomBytes(5).toString("hex")}`;

/** D-50: what a mod's change did to a saved giveaway, in a few words: 'changed the prize to "Elden Ring key (Steam)"'. */
export function giveawayChangeWords(before: GiveawaySetup | null, after: GiveawaySetup): string {
  if (!before) return "made it";
  const a = modGiveawayOf(before);
  const b = modGiveawayOf(after);
  const same = (x: unknown, y: unknown): boolean => JSON.stringify(x) === JSON.stringify(y);
  const parts: string[] = [];
  if (a.name !== b.name) parts.push(`renamed it from "${a.name}"`);
  if (a.prize !== b.prize) parts.push(`changed the prize to "${b.prize}"`);
  if (a.how !== b.how) parts.push("changed how the winner gets it");
  if (!same(a.enter, b.enter)) parts.push("changed how to enter");
  if (!same(a.who, b.who)) parts.push("changed who can enter");
  if (!same(a.timer, b.timer)) parts.push("changed the timer");
  if (!same(a.winners, b.winners)) parts.push("changed the winners");
  if (a.lineSet !== b.lineSet || !same(a.lines, b.lines)) parts.push("changed its chat lines");
  if (parts.length === 0) return "changed nothing";
  return parts.length <= 2 ? parts.join(", ") : `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more`;
}

// ---------------------------------------------------------------- words

/** "9 months", "2 days", "today": how long ago, for a winner's facts (MV-19 "follows 9 months"). */
export function ageWords(since: number, now: number): string {
  const days = Math.floor(Math.max(0, now - since) / 86_400_000);
  if (days < 1) return "today";
  if (days < 60) return plural(days, "day", "days");
  if (days < 730) return plural(Math.floor(days / 30), "month", "months");
  return plural(Math.floor(days / 365), "year", "years");
}

function factsWords(facts: GiveawayNow["winners"][number]["facts"], now: number): string {
  const parts: string[] = [];
  if (facts.inChat === true) parts.push("in chat");
  else if (facts.inChat === false) parts.push("not in chat any more");
  if (facts.followedAt === null) parts.push("doesn't follow");
  else if (facts.followedAt !== undefined) parts.push(`follows ${ageWords(facts.followedAt, now)}`);
  return parts.join(" · ");
}

/** '!join, or the reward "Enter the giveaway"'. */
function waysWords(ways: GiveawayNow["ways"], kind: GiveawayNow["kind"]): string {
  if (kind === "pick") return "Picked from everyone in chat";
  const parts: string[] = [];
  if (ways.command) parts.push(ways.command);
  if (ways.reward) parts.push(`the reward "${ways.reward.title}"`);
  if (ways.word) parts.push(`"${ways.word}" anywhere in chat`);
  return parts.length === 0 ? "No way to enter is switched on" : parts.join(", or ");
}

const money = (n: number): string => n.toLocaleString("en-GB");

/** How somebody came in, as MV-19's rows say it: "!join", "reward", "word", "chat". */
function viaWords(via: GiveawayVia, command: string | null): string {
  switch (via) {
    case "command":
      return command ?? "command";
    case "reward":
      return "reward";
    case "word":
      return "word";
    case "chat":
      return "chat";
    case "pretend":
      return "rehearsal";
  }
}
type Row = { user: GiveawayPerson; via: GiveawayVia; at: number; refused: { why: string } | null };
const rowOf = (r: Row, command: string | null): ModGiveawayEntry => ({
  user: r.user,
  via: viaWords(r.via, command),
  at: r.at,
  refused: r.refused ? clip(r.refused.why, 120) : null,
});

/** "!join · free · 1 winner" (MV-19's saved giveaways). */
function savedLine(g: GiveawaySetup, currencies: GiveawaysState["facts"]["currencies"]): string {
  const ways: string[] = [];
  if (g.enter.command.on) ways.push(`!${g.enter.command.word}`);
  if (g.enter.reward.on) ways.push(`the reward "${g.enter.reward.title}"`);
  if (g.enter.anywhere.on) ways.push(`"${g.enter.anywhere.word}"`);
  const price = g.price ? `${money(g.price.amount)} ${currencies.find((c) => c.id === g.price!.currency)?.name ?? "points"}` : "free";
  return [ways.join(" or ") || "no way to enter", price, plural(g.winners.count, "winner", "winners")].join(" · ");
}

// ---------------------------------------------------------------- the desk's part

export interface GiveawayDeskDeps {
  giveaways: Pick<
    Giveaways,
    "state" | "subscribe" | "save" | "remove" | "run" | "close" | "reopen" | "remind" | "addTime" | "cancel" | "draw" | "accept" | "redraw" | "pick" | "find"
  >;
  games: Pick<Games, "state" | "raffle">;
  points: Pick<Points, "state">;
  now: () => number;
  /** Throws the desk's refusal. */
  refuse: (refusal: ModRefusal, words?: string) => never;
  /** The desk's own line (and "What you did today"): only for what the module doesn't write itself. */
  line: (actor: ModActor, action: object, words: (string | [string])[], icon: ActivityIcon, extra?: { undoId?: string }) => void;
  /** "What you did today" alone, for what the module writes its own Activity line for. */
  did: (actor: ModActor, words: string) => void;
  keepUndo: (record: {
    what: string;
    byHand: string;
    check(): string | null | Promise<string | null>;
    putBack(): string | null | Promise<string | null>;
    done: (string | [string])[];
    icon: ActivityIcon;
  }) => string;
  mark: (key: string, actor: ModActor) => void;
  sinceWords: (key: string, at: number) => string;
}

export interface GiveawayDesk {
  act(actor: ModActor, action: Extract<ModAction, { type: `giveaways.${string}` }>, original: object): Promise<string>;
  view(actor: ModActor): Extract<ModViewData, { view: "giveaways" }>;
  find(actor: ModActor, text: string): { entrants: ModGiveawayNow["recent"] };
  /** Home: where the running giveaway is, for the chip, and its summary line. */
  phase(): ModGiveawayNow["phase"] | null;
  summary(): string;
  copy(): (ModGiveaway & { id: string; version: number })[];
  copyVersion(): number[];
  checkHeld(actor: ModActor, action: Extract<ModAction, { type: "giveaways.save" }>, inside: ModHeldInside): HeldCheck;
}

/** Runs whose drawer is remembered. */
const KEEP_DRAWN = 20;

export function createGiveawayDesk(deps: GiveawayDeskDeps): GiveawayDesk {
  const g = deps.giveaways;
  const L = MOD_GIVEAWAY_LIMITS;
  const actorOf = (actor: ModActor): GiveawayActor => ({ kind: "mod", login: actor.who.login, name: actor.who.name, via: "modview" });
  /**
   * Who drew the latest winner on the mod view, by run: how many winners showed before, and the most that draw can add.
   * A draw made elsewhere since shows more than that, and the page no longer says who drew.
   */
  const drawnBy = new Map<string, { login: string; name: string; before: number; most: number }>();

  const running = (): GiveawayNow | null => {
    const now = g.state().now;
    return now && now.phase !== "done" ? now : null;
  };
  /** The run the page pressed for, if it is still the one running (lesson 32). */
  function runOf(run: string): GiveawayNow {
    const now = running();
    if (!now || now.run !== run) return deps.refuse("not-found", "That giveaway isn't running any more.");
    return now;
  }
  function done(result: GiveawaysResult): string {
    if (!result.ok) return deps.refuse(result.changedElsewhere ? "changed-first" : "not-now", clip(result.reason, 600));
    return clip(result.message, 600);
  }
  function noteDraw(actor: ModActor, result: GiveawaysResult, before: number): void {
    const now = result.state.now;
    if (!result.ok || !now) return;
    drawnBy.set(now.run, { login: actor.who.login, name: actor.who.name, before, most: now.mode === "allAtOnce" ? now.winnersWanted : 1 });
    while (drawnBy.size > KEEP_DRAWN) drawnBy.delete(drawnBy.keys().next().value!);
  }
  function drawnByWords(actor: ModActor, now: GiveawayNow): string | null {
    const drew = drawnBy.get(now.run);
    if (!drew || now.winners.length <= drew.before || now.winners.length > drew.before + drew.most) return null;
    return drew.login === actor.who.login ? "you" : clip(drew.name, 64);
  }

  async function save(actor: ModActor, action: Extract<ModAction, { type: "giveaways.save" }>, original: object): Promise<string> {
    const name = actor.who.name;
    const given = action.giveaway;
    const by = actorOf(actor);
    const valid = (setup: GiveawaySetup): GiveawaySetup => {
      const parsed = giveawaySetupSchema.safeParse(setup);
      return parsed.success ? parsed.data : deps.refuse("invalid", parsed.error.issues[0]?.message ?? undefined);
    };
    if (!given.id) {
      if (action.base !== null) return deps.refuse("invalid");
      if (g.state().saved.length >= L.saved) return deps.refuse("not-now", `There are ${L.saved} giveaways, the most there can be.`);
      const id = newGiveawayId();
      const setup = valid(withModGiveaway(newGiveaway(id, given.name, given.prize), given));
      const result = await g.save({ giveaway: setup, base: null }, by);
      const words = done(result);
      const key = `giveaway:${id}`;
      deps.mark(key, actor);
      const at = deps.now();
      const made = g.state().saved.find((s) => s.id === id);
      const left = made ? giveawayVersion(made) : null;
      const undoId = deps.keepUndo({
        what: given.name,
        byHand: "open Giveaways to change it by hand",
        check: () => {
          const now = g.state().saved.find((s) => s.id === id);
          if (!now) return "It was deleted since.";
          if (g.state().now?.giveaway === id) return "It has been run since.";
          return giveawayVersion(now) === left ? null : deps.sinceWords(key, at);
        },
        putBack: async () => {
          const gone = await g.remove(id);
          return gone.ok ? null : gone.reason;
        },
        done: ["You deleted the giveaway ", [given.name], `, made by ${name}`],
        icon: "gift",
      });
      deps.line(actor, original, ["made the giveaway ", [given.name]], "gift", { undoId });
      return words === "Saved." ? `${given.name} made.` : words;
    }
    const before = g.state().saved.find((s) => s.id === given.id);
    if (!before) return deps.refuse("not-found", "That giveaway has been deleted.");
    // A held change was judged by checkHeld (or the streamer chose it over theirs): its copy's version is not asked again.
    if (!actor.held && (action.base === null || action.base !== giveawayVersion(before))) return deps.refuse("changed-first");
    const result = await g.save({ giveaway: valid(withModGiveaway(before, given)), base: before.version }, by);
    const words = done(result);
    const id = before.id;
    const key = `giveaway:${id}`;
    deps.mark(key, actor);
    const at = deps.now();
    const after = g.state().saved.find((s) => s.id === id) ?? withModGiveaway(before, given);
    const left = giveawayVersion(after);
    const undoId = deps.keepUndo({
      what: before.name,
      byHand: "open Giveaways to change it by hand",
      check: () => {
        const now = g.state().saved.find((s) => s.id === id);
        return now && giveawayVersion(now) === left ? null : now ? deps.sinceWords(key, at) : "It was deleted since.";
      },
      putBack: async () => {
        const now = g.state().saved.find((s) => s.id === id);
        if (!now) return "It was deleted since.";
        // What mods can change goes back; what is the streamer's alone stays as it is now.
        const back = await g.save({ giveaway: withModGiveaway(now, modGiveawayOf(before)), base: now.version });
        return back.ok ? null : back.reason;
      },
      done: ["You put the giveaway ", [before.name], ` back as it was before ${name}'s change`],
      icon: "gift",
    });
    deps.line(actor, original, ["changed the giveaway ", [before.name], `: ${giveawayChangeWords(before, after)}`], "gift", { undoId });
    return words === "Saved." ? `${after.name} saved.` : words;
  }

  function nowOf(actor: ModActor, now: GiveawayNow): ModGiveawayNow {
    const see = actor.ticks.has("giveaways.see");
    const t = deps.now();
    return {
      run: now.run,
      giveawayId: now.giveaway,
      name: clip(now.name, L.name),
      prize: clip(now.prize, L.prize),
      phase: now.phase,
      kind: now.kind,
      openedAt: now.openedAt,
      endsAt: now.endsAt,
      ways: clip(waysWords(now.ways, now.kind), 600),
      whoWords: clip(now.whoWords, 200),
      price: now.price ? clip(`${money(now.price.amount)} ${now.price.currency}`, 80) : null,
      count: now.count,
      lastMinute: now.lastMinute,
      recent: see ? now.recent.slice(0, L.recent).map((r) => rowOf(r, now.ways.command)) : [],
      winnersWanted: now.winnersWanted,
      mode: now.mode,
      claimSeconds: now.claimSeconds,
      // The module leaves out a winner still being drawn: nobody knows the name before the stream does (O-32).
      winners: now.winners.map((w) => ({
        place: w.place,
        user: w.user,
        state: w.state,
        drawnAt: w.drawnAt,
        inDraw: w.inDraw,
        claimUntil: w.claimUntil,
        answeredAt: w.answeredAt,
        facts: clip(factsWords(w.facts, t), 600),
        chatSince: see ? w.chatSince.slice(-L.chatSince).map((c) => ({ at: c.at, text: c.text.slice(0, 500) })) : [],
      })),
      drawingUntil: now.drawingUntil,
      by: clip(now.by, 80),
      drawnBy: drawnByWords(actor, now),
      pretend: now.pretend,
      cancelled: now.cancelled !== undefined,
      cancelWords: clip(giveawayCancelWords(now).body, 400),
    };
  }

  function raffleOf(): Extract<ModViewData, { view: "giveaways" }>["raffle"] {
    const games = deps.games.state();
    const s = games.settings.raffle;
    const currency = deps.points.state().currencies.find((c) => c.id === s.currency)?.name ?? "points";
    const why = !s.on
      ? "The Coins raffle is switched off in Games."
      : !games.pointsOn
        ? "Viewer points are off."
        : !games.live && !games.rehearsing
          ? "A raffle runs only while the stream is live."
          : games.giveawayOpen
            ? "A giveaway is open. Start the raffle once it's done."
            : games.raffle
              ? "A raffle is running."
              : games.nextRaffleAt !== null
                ? `The next raffle can start at ${clockWords(games.nextRaffleAt)}.`
                : null;
    return {
      on: s.on,
      pot: s.pot,
      seconds: s.seconds,
      currency: clip(currency, 40),
      running: games.raffle ? { pot: games.raffle.pot, endsAt: games.raffle.endsAt, joined: games.raffle.joined, pretend: games.raffle.pretend } : null,
      why,
    };
  }

  return {
    async act(actor, action, original) {
      const by = actorOf(actor);
      switch (action.type) {
        case "giveaways.save":
          return save(actor, action, original);
        case "giveaways.run": {
          const saved = g.state().saved.find((s) => s.id === action.giveawayId);
          if (!saved) return deps.refuse("not-found", "That giveaway has been deleted.");
          const words = done(await g.run(saved.id, by));
          deps.did(actor, `opened ${saved.name}`);
          return words;
        }
        case "giveaways.close": {
          const now = runOf(action.run);
          const words = done(await g.close(by));
          deps.did(actor, `closed entries for ${now.name}`);
          return words;
        }
        case "giveaways.reopen": {
          const now = runOf(action.run);
          const words = done(await g.reopen(by));
          deps.did(actor, `opened ${now.name} again`);
          return words;
        }
        case "giveaways.addTime": {
          const now = runOf(action.run);
          const words = done(await g.addTime(by));
          deps.did(actor, `added ${L.addMinutes} minutes to ${now.name}`);
          return words;
        }
        case "giveaways.remind": {
          const now = runOf(action.run);
          const words = done(await g.remind(by));
          // The module writes no line for a reminder: this is the mod's. Said in chat, it can't be taken back.
          deps.line(actor, original, ["sent a reminder for ", [now.name]], "gift");
          return words;
        }
        case "giveaways.cancel": {
          const now = runOf(action.run);
          const words = done(await g.cancel(by));
          deps.did(actor, `cancelled ${now.name}`);
          return words;
        }
        case "giveaways.draw": {
          const now = runOf(action.run);
          const result = await g.draw({ look: null }, by);
          const words = done(result);
          noteDraw(actor, result, now.winners.length);
          deps.did(actor, `drew a winner for ${now.name}`);
          return words;
        }
        case "giveaways.redraw": {
          const now = runOf(action.run);
          const result = await g.redraw({ place: action.place }, by);
          const words = done(result);
          noteDraw(actor, result, now.winners.length);
          deps.did(actor, `drew again for ${now.name}`);
          return words;
        }
        case "giveaways.accept": {
          const now = runOf(action.run);
          const words = done(await g.accept({ place: action.place }, by));
          deps.did(actor, `accepted the winner of ${now.name}`);
          return words;
        }
        case "giveaways.pick": {
          const result = await g.pick({ prize: action.prize, draw: true }, by);
          const words = done(result);
          noteDraw(actor, result, 0);
          deps.did(actor, "picked someone in chat");
          return words;
        }
        case "giveaways.raffle": {
          const result = await deps.games.raffle({ pot: null, seconds: null }, by);
          if (!result.ok) return deps.refuse("not-now", clip(result.reason, 600));
          deps.did(actor, "started a Coins raffle");
          return clip(result.message ?? "The raffle has started.", 600);
        }
      }
      return deps.refuse("invalid");
    },

    view(actor) {
      const state = g.state();
      const change = actor.ticks.has("giveaways.change");
      const saved: ModGiveawaySaved[] = state.saved.slice(0, L.saved).map((s) => ({
        id: s.id,
        name: clip(s.name, L.name),
        prize: clip(s.prize, L.prize),
        line: clip(savedLine(s, state.facts.currencies), 600),
        version: giveawayVersion(s),
        edit: change ? modGiveawayOf(s) : null,
      }));
      return { view: "giveaways", now: state.now ? nowOf(actor, state.now) : null, saved, raffle: raffleOf(), live: state.facts.live };
    },

    find(actor, text) {
      if (!actor.ticks.has("giveaways.see")) return { entrants: [] };
      const command = g.state().now?.ways.command ?? null;
      return {
        entrants: g
          .find(text)
          .slice(0, L.found)
          .map((r) => rowOf(r, command)),
      };
    },

    phase() {
      return running()?.phase ?? null;
    },

    summary() {
      const now = running();
      const saved = g.state().saved.length;
      if (now) return `${clip(now.name, 60)} · ${now.phase === "open" ? `open, ${plural(now.count, "entered", "entered")}` : now.phase}`;
      return plural(saved, "saved giveaway", "saved giveaways");
    },

    copy() {
      return g
        .state()
        .saved.slice(0, L.saved)
        .map((s) => ({ ...modGiveawayOf(s), version: giveawayVersion(s) }));
    },

    copyVersion() {
      return g.state().saved.map((s) => giveawayVersion(s));
    },

    checkHeld(actor, action, inside) {
      if (!action.giveaway.id) return { kind: "apply" };
      const before = g.state().saved.find((s) => s.id === action.giveaway.id);
      if (!before) return { kind: "drop", words: "it was for a giveaway since deleted" };
      if (action.base === giveawayVersion(before)) return { kind: "apply" };
      return {
        kind: "clash",
        what: `the giveaway ${before.name}`,
        yours: { at: deps.now(), words: `${before.name} as it is now` },
        theirs: { at: inside.at, words: `${actor.who.name}: ${giveawayChangeWords(before, withModGiveaway(before, action.giveaway))}` },
      };
    },
  };
}
