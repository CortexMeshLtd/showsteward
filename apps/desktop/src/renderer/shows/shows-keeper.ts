/**
 * Saves one show as it is changed (S-37, S-38). The screens change it here: it shows at once, and goes
 * to the Core with the revision it was made on, one save at a time. A change waits while the Core is
 * away, and one made on an older copy is made again on the newer one, so two windows never undo each
 * other and nothing typed is lost.
 *
 * Something a part does that isn't finished yet (a message with no words) would make the Core refuse
 * the whole show, so it is held here, in its place, until it is.
 */
import type { Show, ShowEntry, ShowsResult, ShowThing } from "@showsteward/protocol";
import { failureText } from "../commands/commands-format.js";
import { createPlaces, putBack, type Places } from "../shell/put-back.js";
import { moveThing, placeAfter, putPartBack, putThing, putThingBack, removePart, removeThing, sameShow, thingGap, type ShowChange } from "./show-things.js";

/** Typing is sent this long after the last key. */
const TYPING_MS = 600;
/** Another window saving at the same moment, over and over, is given up on after this many goes. */
const MOST_TRIES = 5;
/** No answer, though the Core seems to be there: tried again this soon. */
const AGAIN_MS = 3_000;
const NO_ANSWER = "ShowSteward's background service isn't answering. It is saved when it is back.";

export interface ShowKeeperDeps {
  send: (rev: number, show: Show) => Promise<ShowsResult>;
  /** Something to draw again. */
  changed: () => void;
  typingMs?: number;
  /** A text box is half typed: what was typed waits for `left` (shell/typing.ts, decision 94). */
  typing?: () => boolean;
  /** For Undo. The page's keepers share one that outlives them, as the toast with Undo stays when the page is left. */
  places?: ShowPlaces;
}

/** The order of each show's parts and each part's things, with those taken out still in it (shell/put-back.ts). */
export interface ShowPlaces {
  parts(show: string): Places;
  things(show: string, part: string): Places;
}

export function createShowPlaces(): ShowPlaces {
  const lists = new Map<string, Places>();
  const of = (list: string): Places => {
    const places = lists.get(list) ?? createPlaces();
    lists.set(list, places);
    return places;
  };
  return { parts: (show) => of(show), things: (show, part) => of(`${show}/${part}`) };
}

interface Waiting {
  key: string | null;
  change: ShowChange;
}

interface Held {
  part: string;
  thing: ShowThing;
  /** The thing it comes after; null when it is the first. */
  after: string | null;
}

export interface ShowKeeper {
  /** The show to draw: the Core's, with every change made here. */
  now(): Show;
  /** The same without what isn't finished yet: what a copy is made from, and what Undo of a whole show puts back. */
  saved(): Show;
  /** The Core's newest. */
  follow(entry: ShowEntry): void;
  connected(on: boolean): void;
  /** `key`: the next change with the same key takes its place. `typing`: waits for the keys to stop and the box to be left. */
  change(change: ShowChange, options?: { key?: string; typing?: boolean }): void;
  /** A thing as it is now, new or changed; sent once it is finished. `after` places a new one. */
  put(part: string, thing: ShowThing, after: string | null, typing?: boolean): void;
  move(part: string, id: string, after: string | null): void;
  /** Takes a thing out. What it answers is its Undo: back between the same neighbours, whatever changed since. */
  remove(part: string, id: string): () => void;
  /** The same for a whole part; null when the Core doesn't have it yet. */
  removePart(id: string): (() => void) | null;
  /** Why the last save was refused, or null. */
  problem(): string | null;
  /** Anything the Core doesn't have yet. */
  dirty(): boolean;
  /** Sends everything: true once the Core has it, else why not. `part`: what isn't finished in the others doesn't count. Never throws. */
  settle(part?: string): Promise<true | string>;
  /** Takes back the change that was refused, and sends what was made after it. */
  undo(): void;
  /** Throws away everything the Core doesn't have yet. */
  discard(): void;
  /** The box being typed in was left: what was typed goes now. */
  left(): void;
  stop(): void;
}

export function createShowKeeper(first: ShowEntry, deps: ShowKeeperDeps): ShowKeeper {
  let core = { show: first.show, rev: first.rev };
  let waiting: Waiting[] = [];
  let held: Held[] = [];
  let problem: string | null = null;
  let online = true;
  /** The Core started again, and may count its revisions from the beginning. */
  let anew = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Something typed waits for its box to be left. */
  let typed = false;
  let sending: Promise<true | string> | null = null;
  let drawn: Show | null = null;
  const places = deps.places ?? createShowPlaces();

  const saved = (): Show => waiting.reduce((show, w) => w.change(show), core.show);
  const withHeld = (): Show => held.reduce((show, h) => putThing(h.part, h.thing, h.after)(show), saved());
  const now = (): Show => (drawn ??= withHeld());
  const draw = (): void => {
    // A part that has gone takes what was being written in it along.
    if (held.length > 0) {
      const { parts } = saved();
      held = held.filter((h) => parts.some((p) => p.id === h.part));
    }
    drawn = null;
    deps.changed();
  };

  const run = async (): Promise<true | string> => {
    let tries = 0;
    /** After a refusal fewer go at once, until the one that was refused is the first that waits. */
    let most = Infinity;
    while (waiting.length > 0) {
      const sent = waiting.slice(0, most);
      const show = sent.reduce((s, w) => w.change(s), core.show);
      if (sameShow(show, core.show)) {
        waiting = waiting.filter((w) => !sent.includes(w));
        continue;
      }
      let result: ShowsResult | null = null;
      let refused = "";
      try {
        result = await deps.send(core.rev, show);
      } catch (err) {
        if ((err as { code?: unknown } | null)?.code !== "bad_request") return NO_ANSWER;
        refused = failureText(err, "save");
      }
      if (result) {
        const newest = result.state.shows.find((e) => e.show.id === core.show.id);
        if (result.ok) waiting = waiting.filter((w) => !sent.includes(w));
        if (newest) core = { show: newest.show, rev: newest.rev };
        if (result.ok) {
          tries = 0;
          if (most === Infinity) problem = null;
          else most = 1;
          draw();
          continue;
        }
        if (!newest) return result.reason;
        if (result.changedElsewhere) {
          if (++tries >= MOST_TRIES) return result.reason;
          continue;
        }
        refused = result.reason;
      }
      // Taken back, or changed again, while it was on its way.
      if (!sent.some((w) => waiting.includes(w))) continue;
      if (sent.length === 1) return refused;
      most = sent.length - 1;
    }
    problem = null;
    return true;
  };
  const send = (): Promise<true | string> => {
    clearTimeout(timer);
    timer = undefined;
    typed = false;
    sending ??= run()
      .then((result) => {
        problem = result === true || result === NO_ANSWER ? null : result;
        if (result === NO_ANSWER && online) timer = setTimeout(() => void send(), AGAIN_MS);
        return result;
      })
      .finally(() => {
        sending = null;
        draw();
      });
    return sending;
  };
  const later = (typing: boolean): void => {
    clearTimeout(timer);
    timer = undefined;
    if (!online) return;
    typed = typing;
    if (typing) timer = setTimeout(() => void (deps.typing?.() || send()), deps.typingMs ?? TYPING_MS);
    else void send();
  };

  const change: ShowKeeper["change"] = (next, { key, typing = false } = {}) => {
    const k = key ?? null;
    // Only the last one is replaced: those made after it start from what it did ("after that part").
    const replaces = k !== null && waiting.at(-1)?.key === k;
    waiting = [...(replaces ? waiting.slice(0, -1) : waiting), { key: k, change: next }];
    draw();
    later(typing);
  };

  /** Where each held thing is, taken from the order they are drawn in. */
  const keepPlaces = (part: string, ids: readonly string[]): void => {
    held = held.map((h) => (h.part === part && ids.includes(h.thing.id) ? { ...h, after: ids[ids.indexOf(h.thing.id) - 1] ?? null } : h));
    held = [...held].sort((a, b) => ids.indexOf(a.thing.id) - ids.indexOf(b.thing.id));
  };
  const drawnIds = (part: string): string[] =>
    now()
      .parts.find((p) => p.id === part)
      ?.things.map((t) => t.id) ?? [];
  /** A thing taken out goes back, one that wasn't finished too. */
  const putThingAgain = (part: string, thing: ShowThing, order: readonly string[]): void => {
    const ids = drawnIds(part);
    if (ids.includes(thing.id)) return;
    const wanted = putBack(
      ids.map((id) => ({ id })),
      thing,
      order,
    ).map((x) => x.id);
    const unfinished = thingGap(thing.action) !== null;
    if (unfinished) held = [...held, { part, thing, after: null }];
    // Those not finished yet stay beside the same ones as well.
    keepPlaces(part, wanted);
    if (unfinished) draw();
    else change(putThingBack(part, thing, order));
  };
  const savedIds = (part: string): string[] =>
    saved()
      .parts.find((p) => p.id === part)
      ?.things.map((t) => t.id) ?? [];
  /** The nearest thing before `id`, in the drawn order, that the Core can be told about. */
  const savedBefore = (part: string, ids: readonly string[], id: string | null): string | null => {
    if (id === null) return null;
    const known = savedIds(part);
    return (
      ids
        .slice(0, ids.indexOf(id))
        .reverse()
        .find((x) => known.includes(x)) ?? null
    );
  };

  return {
    now,
    saved,
    follow(entry) {
      if (entry.rev < core.rev && !anew) return;
      anew = false;
      core = { show: entry.show, rev: entry.rev };
      draw();
    },
    connected(on) {
      if (on === online) return;
      online = on;
      anew = on;
      if (on && waiting.length > 0) void send();
    },
    change,
    put(part, thing, after, typing = false) {
      const at = held.findIndex((h) => h.thing.id === thing.id);
      const place = drawnIds(part).includes(thing.id) ? (held[at]?.after ?? null) : after;
      if (thingGap(thing.action) !== null) {
        const next: Held = { part, thing, after: place };
        held = at < 0 ? [...held, next] : held.map((h, i) => (i === at ? next : h));
        // What was typed before it, and hasn't gone yet, goes nowhere: a title 150 letters long isn't its first 140.
        waiting = waiting.filter((w) => w.key !== `thing:${thing.id}`);
        return draw();
      }
      const ids = drawnIds(part);
      const before = ids.includes(thing.id) ? thing.id : after;
      const from = before !== null && before !== thing.id && savedIds(part).includes(before) ? before : savedBefore(part, ids, before);
      held = held.filter((h) => h.thing.id !== thing.id);
      change(putThing(part, thing, from), { key: `thing:${thing.id}`, typing });
    },
    move(part, id, after) {
      const ids = placeAfter(
        drawnIds(part).map((x) => ({ id: x })),
        id,
        after,
      ).map((x) => x.id);
      const known = savedIds(part).includes(id);
      const from = savedBefore(part, ids, id);
      keepPlaces(part, ids);
      if (known) change(moveThing(part, id, from), { key: `place:${id}` });
      else draw();
    },
    remove(part, id) {
      const thing = now()
        .parts.find((p) => p.id === part)
        ?.things.find((t) => t.id === id);
      const order = places.things(core.show.id, part).order(drawnIds(part));
      const ids = drawnIds(part).filter((x) => x !== id);
      const known = savedIds(part).includes(id);
      held = held.filter((h) => h.thing.id !== id);
      keepPlaces(part, ids);
      if (known) change(removeThing(part, id));
      else draw();
      return () => {
        if (thing) putThingAgain(part, thing, order);
      };
    },
    removePart(id) {
      const part = saved().parts.find((p) => p.id === id);
      const order = places.parts(core.show.id).order(now().parts.map((p) => p.id));
      change(removePart(id));
      return part ? () => change(putPartBack(part, order)) : null;
    },
    problem: () => problem,
    dirty: () => waiting.length > 0 || sending !== null || held.length > 0,
    async settle(part) {
      while (waiting.length > 0 || sending) {
        const result = await send();
        if (result !== true) return result;
      }
      const left = held.find((h) => part === undefined || h.part === part);
      const gap = left && thingGap(left.thing.action);
      if (!left || !gap) return true;
      return part === undefined ? `In ${now().parts.find((p) => p.id === left.part)?.name}: ${gap}` : gap;
    },
    undo() {
      waiting = waiting.slice(1);
      problem = null;
      draw();
      later(false);
    },
    discard() {
      clearTimeout(timer);
      timer = undefined;
      waiting = [];
      held = [];
      problem = null;
      draw();
    },
    left() {
      if (typed && online) void send();
    },
    stop: () => clearTimeout(timer),
  };
}
