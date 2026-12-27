/**
 * The Giveaway card (O-32, S-O30; decision 68): on stream only while a giveaway runs. The prize, how to
 * enter, the time left and the last few names in; Last call at the end; the names shuffling at the draw;
 * then the winner, with the claim countdown.
 *
 * The giveaways module in the Core puts the giveaway into `giveaway` (GiveawayOnStream), so a page that
 * loads or reconnects halfway draws the same thing. The winner is drawn in the Core before the shuffle
 * starts: the page only shows the name it is given, so every copy of the overlay lands on the same one.
 *
 * - It slides in when a giveaway appears, and slides away when `giveaway` goes back to null (cancelled,
 *   or done), when the accepted winner has shown until `showUntil`, or at once when another giveaway
 *   replaces it. A page loaded with a giveaway already running draws it where it is, without sliding in.
 * - Open: the prize (two lines at most), the time left with a bar running down (neither with no timer),
 *   how to enter with the command in type, the newest names with how long ago ("just now", "4 s"), the
 *   count and who can enter. In the last GIVEAWAY_LAST_CALL_MS it says "Last call" and the time pulses.
 * - Drawing: `shuffle` steps through the middle line, fast at first and slowing, for GIVEAWAY_DRAW_MS
 *   from `startedAt`, and lands on `winner`. Where it is comes from the clock (shuffleStep), so a page that
 *   reloads mid-draw shows the same name at the same moment. With the names on the Wheel (`onWheel`), the
 *   card steps aside into a small tag while the wheel spins (O-33).
 * - The winner, with "Type in chat to claim" and the countdown when the claim timer is on; then accepted,
 *   until `showUntil`. Several winners show one after another, each with its own reveal.
 * - Counting down redraws on the widget's own timer, once a second; the shuffle steps on timers too. No
 *   animation frames, no sound. Every string goes in as text, and a name longer than 25 characters ends
 *   in "…".
 * - Moving pictures switched off (reduced-motion.css, ShowSteward's own windows): the shuffle is a fade
 *   to the winner, and nothing pulses.
 *
 * Props:
 *   giveaway       the giveaway, from the Core (giveawayOnStreamSchema); absent or null shows nothing
 *   title, names, showWho, showClaim, winnerSeconds
 *                  the streamer's settings (S-O30, giveawayCardSettings); missing ones are the defaults
 *   look           "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  fail,
  GIVEAWAY_CARD_WIDGET,
  GIVEAWAY_DRAW_MS,
  GIVEAWAY_LAST_CALL_MS,
  giveawayCardSettings,
  giveawayOnStreamSchema,
  ok,
  type GiveawayCardSettings,
  type GiveawayOnStream,
  type Result,
} from "@showsteward/protocol";
import { clockWords, el, LIVE_CARD_MOVE_MS, numberWords, testTag, untilNextSecond } from "./live-card.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import { classesOf, itemNumbers, onShow, secondsOf, type CardNow } from "./on-show.js";
import { lookItem } from "../looks/look-now.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

type Giveaway = NonNullable<GiveawayOnStream>;
type Open = Extract<Giveaway, { phase: "open" }>;
type Drawing = Extract<Giveaway, { phase: "drawing" }>;
type Won = Extract<Giveaway, { phase: "winner" | "accepted" }>;

export interface GiveawayCardProps {
  readonly look: OverlayLook;
  readonly settings: GiveawayCardSettings;
  readonly giveaway: GiveawayOnStream;
}

export function parseGiveawayCardProps(raw: RawProps): Result<GiveawayCardProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const settings = giveawayCardSettings(raw);
  if (!settings) return fail("the giveaway card's settings must be ones S-O30 offers");
  const giveaway = giveawayOnStreamSchema.safeParse(raw.giveaway ?? null);
  if (!giveaway.success) return fail("giveaway must be a giveaway from the Core");
  return ok({ look: look.value, settings, giveaway: giveaway.data });
}

// ---------------------------------------------------------------- words

/** Twitch's longest name: a longer one (a covered name, a name from elsewhere) ends in "…". */
export const GIVEAWAY_NAME_MAX = 25;

/** A name as the card shows it: at most 25 characters, the last "…" when cut. Counts characters, not UTF-16 units. */
export function cardName(name: string): string {
  const chars = Array.from(name);
  return chars.length > GIVEAWAY_NAME_MAX ? `${chars.slice(0, GIVEAWAY_NAME_MAX - 1).join("")}…` : name;
}

/** How long ago someone came in: "just now", "4 s", "2 min". */
export function agoWords(ms: number): string {
  if (ms < 2_000) return "just now";
  if (ms < 60_000) return `${Math.floor(ms / 1000)} s`;
  return `${Math.floor(ms / 60_000)} min`;
}

/**
 * A size for words that must fit the card at their longest (lesson 71): "l" up to `large` characters, "m" up to
 * `medium`, "s" beyond. player.css gives each its letter size.
 */
export function sizeFor(text: string, large: number, medium: number): "l" | "m" | "s" {
  const n = Array.from(text).length;
  return n <= large ? "l" : n <= medium ? "m" : "s";
}

/** "214 entered". */
export const enteredWords = (n: number): string => `${numberWords(n)} entered`;

/** One piece of "how to enter": words, or a word set in type (the command, the word) or lit (the reward). */
export type HowPiece = { readonly text: string; readonly kind: "words" | "code" | "reward" };

/**
 * How to enter, in pieces: "Type !join or redeem Enter the giveaway"; at the last call, "Type !join now".
 * Every way the giveaway has, joined with commas and "or". Empty when it has none.
 */
export function howPieces(enter: Open["enter"], lastCall: boolean): HowPiece[] {
  const ways: HowPiece[][] = [];
  if (enter.command)
    ways.push([
      { text: "type ", kind: "words" },
      { text: enter.command, kind: "code" },
    ]);
  if (enter.reward)
    ways.push([
      { text: "redeem ", kind: "words" },
      { text: enter.reward, kind: "reward" },
    ]);
  if (enter.word)
    ways.push([
      { text: "say ", kind: "words" },
      { text: enter.word, kind: "code" },
      { text: " in chat", kind: "words" },
    ]);
  if (ways.length === 0) return [];
  const out: HowPiece[] = [];
  ways.forEach((way, i) => {
    if (i > 0) out.push({ text: i === ways.length - 1 ? " or " : ", ", kind: "words" });
    out.push(...way);
  });
  if (lastCall) out.push({ text: " now", kind: "words" });
  const first = out[0]!;
  out[0] = { ...first, text: first.text.charAt(0).toUpperCase() + first.text.slice(1) };
  return out;
}

// ---------------------------------------------------------------- the shuffle

/** Steps in the shuffle, the first gap, and how much longer each gap is than the one before (ms). */
export const SHUFFLE_STEPS = 25;
const FIRST_GAP_MS = 70;
const GROWTH_MS = (GIVEAWAY_DRAW_MS - SHUFFLE_STEPS * FIRST_GAP_MS) / ((SHUFFLE_STEPS * (SHUFFLE_STEPS + 1)) / 2);

/** When step `k` (1 to SHUFFLE_STEPS) comes, in ms from the start: fast at first, slowing to the last at GIVEAWAY_DRAW_MS. */
export function shuffleStepAt(k: number): number {
  return Math.round(FIRST_GAP_MS * k + (GROWTH_MS * k * (k + 1)) / 2);
}

/** The step the shuffle is on `elapsed` ms after it started: 0 before the first, SHUFFLE_STEPS once it has landed. */
export function shuffleStep(elapsed: number): number {
  let k = 0;
  while (k < SHUFFLE_STEPS && shuffleStepAt(k + 1) <= elapsed) k++;
  return k;
}

/**
 * The names on show at step `k`: the one in the middle, the one before it and the one after. The last
 * step is the winner. Taken in turn from `shuffle` (whose order the Core made from the fair draw).
 */
export function shuffleNames(shuffle: readonly string[], winner: string, k: number): { before: string; pick: string; after: string } {
  const names = shuffle.includes(winner) ? shuffle : [...shuffle, winner];
  const n = names.length;
  const w = names.indexOf(winner);
  const at = (step: number): string => names[(((w - (SHUFFLE_STEPS - step)) % n) + n) % n] ?? winner;
  return { before: at(k - 1), pick: at(k), after: at(k + 1) };
}

// ---------------------------------------------------------------- a look of the streamer's own

const wonLabel = (g: Won, title: string): string => (title === "" ? "" : `${title} winner${g.of > 1 ? ` ${g.place} of ${g.of}` : ""}`);
const claimLeft = (g: Won, settings: GiveawayCardSettings, now: number): number =>
  g.phase === "winner" && settings.showClaim && g.claimUntil !== null ? Math.max(0, g.claimUntil - now) : 0;
const LONG_CLASSES = { l: [], m: ["long"], s: ["longer"] } as const;
/** Everything, empty: each stage fills in what the built-in card shows at it. */
const NOTHING = { label: "", heading: "", prize: "", how: "", count: "", who: "", time: "", name: "", before: "", after: "", status: "", test: "" };

/**
 * What the card says at `now`, for a look. As on the card, a name in the draw is given when the shuffle reaches it and not
 * before, and nothing at all is said of the draw while the names are on the Wheel.
 */
export function giveawayNow(p: GiveawayCardProps, now: number, numbers: (names: readonly string[]) => string[]): CardNow {
  const g = p.giveaway!;
  const { settings } = p;
  const say = (
    texts: Partial<typeof NOTHING>,
    classes: readonly string[],
    more: { readonly newness?: string; readonly vars?: CardNow["vars"]; readonly lists?: CardNow["lists"] } = {},
  ): CardNow => ({
    texts: { ...NOTHING, label: settings.title, prize: g.prize, ...texts, test: g.test ? "Test" : "" },
    vars: { "--percent": 0, "--seconds": 0, ...more.vars },
    classes,
    newness: more.newness ?? null,
    lists: { entry: [], piece: [], ...more.lists },
    size: null,
    align: "left",
  });
  const count = "count" in g ? numberWords(g.count) : "";
  switch (g.phase) {
    case "open": {
      const left = g.endsAt === null ? null : Math.max(0, g.endsAt - now);
      const last = left !== null && left <= GIVEAWAY_LAST_CALL_MS;
      const entries = last ? [] : g.last.slice(0, settings.names);
      const keys = numbers(entries.map((entry) => `${entry.name}@${entry.at}`));
      const pieces = howPieces(g.enter, last);
      return say(
        {
          heading: last ? "Last call" : g.prize,
          how: pieces.map((piece) => piece.text).join(""),
          count,
          who: !last && settings.showWho ? g.who : "",
          time: left === null ? "" : clockWords(left),
        },
        ["open", ...classesOf({ "last-call": last, timed: left !== null }), ...LONG_CLASSES[last ? "l" : sizeFor(g.prize, 24, 40)]],
        {
          newness: String(g.count),
          vars: left === null ? {} : { "--percent": timeLeftPercent(left, g), "--seconds": secondsOf(left) },
          lists: {
            entry: entries.map((entry, i) =>
              lookItem(keys[i]!, { name: cardName(entry.name), ago: agoWords(Math.max(0, now - entry.at)) }, i === 0 ? ["newest"] : [], keys[i]),
            ),
            piece: pieces.map((piece, i) => lookItem(`${i} ${piece.kind}`, { words: piece.text }, piece.kind === "words" ? [] : [piece.kind])),
          },
        },
      );
    }
    case "closed":
      return say({ heading: "Entries closed", count, status: "Drawing soon" }, ["closed"]);
    case "drawing": {
      if (g.onWheel) return say({ heading: g.prize, count }, ["on-wheel", ...LONG_CLASSES[sizeFor(g.prize, 24, 40)]]);
      const draw = drawingNow(g, now);
      return say(
        { heading: "Drawing a winner", count, name: draw.pick, before: draw.before, after: draw.after, status: "Good luck!" },
        ["drawing", ...classesOf({ landed: draw.step >= SHUFFLE_STEPS }), ...LONG_CLASSES[sizeFor(draw.pick, 12, 18)]],
        { newness: `draw ${draw.step}` },
      );
    }
    case "winner":
    case "accepted": {
      const left = claimLeft(g, settings, now);
      const name = cardName(g.winner);
      return say(
        {
          label: wonLabel(g, settings.title),
          name,
          time: left > 0 ? clockWords(left) : "",
          status: g.phase === "accepted" ? "Congratulations!" : left > 0 ? "Type in chat to claim" : "",
        },
        ["won", ...classesOf({ accepted: g.phase === "accepted", timed: left > 0 }), ...LONG_CLASSES[sizeFor(name, 10, 16)]],
        { vars: { "--seconds": secondsOf(left) } },
      );
    }
  }
}

// ---------------------------------------------------------------- the card

/** How much of the time to enter is left, 100 to 0, to a hundredth. */
const timeLeftPercent = (left: number, g: Open): number => Math.round(Math.min(1, left / Math.max(1, (g.endsAt ?? 0) - g.openedAt)) * 10_000) / 100;

/** The names the draw has on show at `now`. With one name in it there is none before or after. */
function drawingNow(g: Drawing, now: number): { step: number; before: string; pick: string; after: string } {
  const step = shuffleStep(Math.max(0, now - g.startedAt));
  const names = shuffleNames(g.shuffle, g.winner, step);
  const alone = new Set([...g.shuffle, g.winner]).size < 2;
  return { step, pick: cardName(names.pick), before: alone ? "" : cardName(names.before), after: alone ? "" : cardName(names.after) };
}

interface Row {
  readonly li: HTMLElement;
  readonly name: HTMLElement;
  readonly ago: HTMLElement;
  readonly at: number;
}

interface Card {
  readonly id: string;
  readonly card: HTMLElement;
  readonly label: HTMLElement;
  readonly labelWords: HTMLElement;
  readonly head: HTMLElement;
  readonly what: HTMLElement;
  readonly time: HTMLElement;
  readonly how: HTMLElement;
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
  readonly shuffle: HTMLElement;
  readonly before: HTMLElement;
  readonly pick: HTMLElement;
  readonly after: HTMLElement;
  readonly winner: HTMLElement;
  readonly prize: HTMLElement;
  readonly list: HTMLElement;
  readonly foot: HTMLElement;
  readonly left: HTMLElement;
  readonly right: HTMLElement;
  readonly rows: Map<string, Row>;
  /** The phase last drawn and, for a winner, whose: a new one is a new reveal. */
  reveal: string;
  /** Rows that come after the first drawing slide in. */
  drawn: boolean;
}

function mountGiveawayCard(ctx: WidgetContext, first: GiveawayCardProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-giveaway");
  let props = first;
  let shown: Card | null = null;
  /** An accepted winner who has had their time ("id:place"): not shown again when the same state is published again. */
  let finished: string | null = null;
  let cancelTick: (() => void) | null = null;
  const leaving = new Map<HTMLElement, () => void>();
  const numbers = itemNumbers();
  const told = onShow<GiveawayCardProps>(
    () => ctx.listsChanged(),
    (p, now) => giveawayNow(p, now, numbers),
  );

  const stopTick = (): void => {
    cancelTick?.();
    cancelTick = null;
  };

  const dropLeaving = (): void => {
    for (const [card, cancel] of leaving) {
      cancel();
      card.remove();
    }
    leaving.clear();
  };

  const build = (id: string): Card => {
    const card = el(doc, "div", "ss-card ss-giveaway__card");
    const label = el(doc, "div", "ss-card__label ss-giveaway__label");
    const labelWords = el(doc, "span", "ss-giveaway__label-words");
    label.append(labelWords);
    const head = el(doc, "div", "ss-giveaway__head");
    const what = el(doc, "b", "ss-giveaway__what");
    const time = el(doc, "span", "ss-giveaway__time");
    head.append(what, time);
    const how = el(doc, "div", "ss-giveaway__how");
    const bar = el(doc, "div", "ss-giveaway__bar");
    const fill = el(doc, "i", "ss-giveaway__fill");
    bar.append(fill);
    const shuffle = el(doc, "div", "ss-giveaway__shuffle");
    const before = el(doc, "span", "ss-giveaway__near");
    const pick = el(doc, "b", "ss-giveaway__pick");
    const after = el(doc, "span", "ss-giveaway__near");
    shuffle.append(before, pick, after);
    const winner = el(doc, "b", "ss-giveaway__winner");
    const prize = el(doc, "div", "ss-giveaway__prize");
    const list = el(doc, "ol", "ss-giveaway__list");
    const foot = el(doc, "div", "ss-giveaway__foot");
    const left = el(doc, "span", "ss-giveaway__left");
    const right = el(doc, "span", "ss-giveaway__right");
    foot.append(left, right);
    card.append(label, head, how, bar, shuffle, winner, prize, list, foot);
    return {
      id,
      card,
      label,
      labelWords,
      head,
      what,
      time,
      how,
      bar,
      fill,
      shuffle,
      before,
      pick,
      after,
      winner,
      prize,
      list,
      foot,
      left,
      right,
      rows: new Map(),
      reveal: "",
      drawn: false,
    };
  };

  /** Shows only these parts of the card; the rest are hidden. */
  const only = (c: Card, parts: readonly HTMLElement[]): void => {
    for (const part of [c.head, c.how, c.bar, c.shuffle, c.winner, c.prize, c.list, c.foot]) part.hidden = !parts.includes(part);
  };

  const setLabel = (c: Card, words: string, test: boolean): void => {
    c.labelWords.textContent = words;
    const tag = c.label.children[1] as HTMLElement | undefined;
    if (test && !tag) c.label.append(testTag(doc));
    if (!test && tag) tag.remove();
    c.label.hidden = words === "" && !test;
  };

  const setFoot = (c: Card, left: string, right: string): void => {
    c.left.textContent = left;
    c.left.hidden = left === "";
    c.right.textContent = right;
    c.right.hidden = right === "";
  };

  const drawHow = (c: Card, g: Open, lastCall: boolean): void => {
    const pieces = howPieces(g.enter, lastCall);
    c.how.replaceChildren(
      ...pieces.map((p) => {
        if (p.kind === "words") return p.text;
        return el(doc, p.kind === "code" ? "code" : "i", p.kind === "code" ? "ss-giveaway__code" : "ss-giveaway__reward", p.text);
      }),
    );
    if (pieces.length === 0) c.how.hidden = true;
  };

  /** The names coming in, newest first, kept by who and when so those already there don't slide in again. */
  const drawRows = (c: Card, g: Open, settings: GiveawayCardSettings, now: number): void => {
    const plans = g.last.slice(0, settings.names);
    const wanted: HTMLElement[] = [];
    const keep = new Set<string>();
    plans.forEach((entry, i) => {
      const key = `${entry.name}@${entry.at}`;
      let row = c.rows.get(key);
      if (!row) {
        const li = el(doc, "li", "ss-giveaway__row");
        const name = el(doc, "b", "ss-giveaway__name");
        const ago = el(doc, "em", "ss-giveaway__ago");
        li.append(name, ago);
        row = { li, name, ago, at: entry.at };
        c.rows.set(key, row);
        if (c.drawn) li.classList.add("is-arriving");
      }
      keep.add(key);
      row.name.textContent = cardName(entry.name);
      row.ago.textContent = agoWords(Math.max(0, now - entry.at));
      row.li.classList.toggle("is-new", i === 0);
      wanted.push(row.li);
    });
    for (const [key, row] of c.rows) {
      if (keep.has(key)) continue;
      row.li.remove();
      c.rows.delete(key);
    }
    wanted.forEach((li, i) => {
      const at = (c.list.children as ArrayLike<unknown>)[i];
      if (at !== li) c.list.insertBefore(li, (at as Node | undefined) ?? null);
    });
  };

  /** Draws an open giveaway; the milliseconds until it needs drawing again. */
  const drawOpen = (c: Card, g: Open, settings: GiveawayCardSettings, now: number): number => {
    const left = g.endsAt === null ? null : Math.max(0, g.endsAt - now);
    const last = left !== null && left <= GIVEAWAY_LAST_CALL_MS;
    c.card.dataset.phase = last ? "last" : "open";
    setLabel(c, settings.title, g.test);
    const timed = left !== null;
    const showRows = !last && settings.names > 0 && g.last.length > 0;
    only(c, [c.head, c.how, ...(timed ? [c.bar] : []), ...(showRows ? [c.list] : []), c.foot]);
    c.what.textContent = last ? "Last call" : g.prize;
    // The prize takes two lines at most, however long (60 characters).
    c.what.dataset.size = last ? "l" : sizeFor(g.prize, 24, 40);
    c.time.textContent = left === null ? "" : clockWords(left);
    c.time.hidden = left === null;
    c.time.classList.remove("is-small");
    if (left !== null) c.fill.style.setProperty("--ss-giveaway-p", `${timeLeftPercent(left, g)}%`);
    drawHow(c, g, last);
    if (showRows) drawRows(c, g, settings, now);
    if (last) setFoot(c, g.prize, enteredWords(g.count));
    else setFoot(c, enteredWords(g.count), settings.showWho ? g.who : "");
    // Once a second: the time left, and how long ago each name came in.
    return (g.endsAt !== null ? untilNextSecond(g.endsAt, now) : null) ?? 1000;
  };

  /** Draws the shuffle where it is now; the milliseconds until its next step, or null once it has landed. */
  const drawDrawing = (c: Card, g: Drawing, settings: GiveawayCardSettings, now: number): number | null => {
    if (g.onWheel) {
      // O-33: the names spin on the Wheel; the card steps aside into a small tag until it lands.
      c.card.dataset.phase = "aside";
      setLabel(c, settings.title, g.test);
      only(c, [c.head, c.foot]);
      c.what.textContent = g.prize;
      c.what.dataset.size = sizeFor(g.prize, 24, 40);
      c.time.hidden = true;
      setFoot(c, enteredWords(g.count), "");
      return null;
    }
    c.card.dataset.phase = "drawing";
    setLabel(c, settings.title, g.test);
    only(c, [c.head, c.shuffle, c.foot]);
    c.what.textContent = "Drawing a winner";
    c.what.dataset.size = "l";
    c.time.textContent = `${numberWords(g.count)} in`;
    c.time.hidden = false;
    c.time.classList.add("is-small");
    const { step: k, pick, before, after } = drawingNow(g, now);
    c.pick.textContent = pick;
    c.pick.dataset.size = sizeFor(pick, 12, 18);
    c.before.textContent = before;
    c.after.textContent = after;
    c.shuffle.classList.toggle("is-landed", k >= SHUFFLE_STEPS);
    // The step changes the name, and the name pops (player.css): the class goes on again at each step.
    c.shuffle.dataset.step = String(k % 2);
    setFoot(c, g.prize, "Good luck!");
    return k >= SHUFFLE_STEPS ? null : g.startedAt + shuffleStepAt(k + 1) - now;
  };

  /** Draws the winner (or the accepted winner); the milliseconds until it needs drawing again, or null. */
  const drawWon = (c: Card, g: Won, settings: GiveawayCardSettings, now: number): number | null => {
    c.card.dataset.phase = g.phase;
    const reveal = `${g.phase === "accepted" ? "winner" : g.phase}:${g.place}:${g.winner}`;
    if (c.reveal !== reveal) {
      // A new winner is a new reveal: the name comes in again (player.css).
      c.winner.classList.remove("is-revealed");
      void (c.winner as { offsetWidth?: number }).offsetWidth;
      c.winner.classList.add("is-revealed");
      c.reveal = reveal;
    }
    setLabel(c, wonLabel(g, settings.title), g.test);
    only(c, [c.winner, c.prize, c.foot]);
    c.winner.textContent = cardName(g.winner);
    c.winner.dataset.size = sizeFor(c.winner.textContent, 10, 16);
    c.prize.textContent = `wins ${g.prize}`;
    c.prize.dataset.size = sizeFor(g.prize, 24, 40);
    if (g.phase === "accepted") {
      setFoot(c, "Congratulations!", "");
      return Math.max(0, g.showUntil - now);
    }
    const left = claimLeft(g, settings, now);
    if (left > 0) {
      setFoot(c, "Type in chat to claim", clockWords(left));
      return untilNextSecond(g.claimUntil!, now);
    }
    c.foot.hidden = true;
    return null;
  };

  /** Slides the card away, then takes it off. */
  const leave = (): void => {
    stopTick();
    const c = shown;
    shown = null;
    if (!c) return;
    c.card.classList.remove("is-coming");
    c.card.classList.add("is-going");
    const gone = told.left();
    const cancel = ctx.later(() => {
      leaving.delete(c.card);
      c.card.remove();
      gone();
    }, LIVE_CARD_MOVE_MS);
    leaving.set(c.card, cancel);
  };

  const draw = (): void => {
    stopTick();
    const c = shown;
    const g = props.giveaway;
    if (!c || !g) return;
    const now = ctx.now();
    const { settings } = props;
    let wait: number | null;
    switch (g.phase) {
      case "open":
        wait = drawOpen(c, g, settings, now);
        break;
      case "closed":
        c.card.dataset.phase = "closed";
        setLabel(c, settings.title, g.test);
        only(c, [c.head, c.foot]);
        c.what.textContent = "Entries closed";
        c.what.dataset.size = "l";
        c.time.textContent = `${numberWords(g.count)} in`;
        c.time.hidden = false;
        c.time.classList.add("is-small");
        setFoot(c, g.prize, "Drawing soon");
        wait = null;
        break;
      case "drawing":
        wait = drawDrawing(c, g, settings, now);
        break;
      case "winner":
        wait = drawWon(c, g, settings, now);
        break;
      case "accepted":
        if (now >= g.showUntil) {
          finished = `${g.id}:${g.place}`;
          return leave();
        }
        wait = drawWon(c, g, settings, now);
        break;
    }
    c.drawn = true;
    told.drew(props, now, g.id);
    if (wait !== null) cancelTick = ctx.later(draw, Math.max(1, wait));
  };

  const show = (p: GiveawayCardProps, arriving: boolean): void => {
    props = p;
    applyLook(root, p.look);
    const g = p.giveaway;
    if (!g || (g.phase === "accepted" && (`${g.id}:${g.place}` === finished || ctx.now() >= g.showUntil))) {
      if (g?.phase === "accepted") finished = `${g.id}:${g.place}`;
      return leave();
    }
    if (shown && shown.id !== g.id) {
      // Another giveaway: the old card goes at once, without sliding away.
      stopTick();
      shown.card.remove();
      shown = null;
    }
    if (!shown) {
      dropLeaving();
      shown = build(g.id);
      if (arriving) shown.card.classList.add("is-coming");
      root.append(shown.card);
    }
    draw();
  };

  show(first, false);
  return {
    update: (p: GiveawayCardProps) => show(p, true),
    busy: () => shown !== null,
    shows: told.shows,
    unmount() {
      stopTick();
      dropLeaving();
      shown?.card.remove();
      shown = null;
    },
  };
}

export const giveawayCard: WidgetDefinition<GiveawayCardProps> = {
  type: GIVEAWAY_CARD_WIDGET,
  props: parseGiveawayCardProps,
  mount: mountGiveawayCard,
};
