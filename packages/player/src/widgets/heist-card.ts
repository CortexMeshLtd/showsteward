/**
 * The Heist card (O-28, S-O25; decision record 60): on stream only while a heist runs. The crew
 * joining with the countdown, then who got away and who was caught.
 *
 * The points engine in the Core puts the heist into `heist` (points-on-stream.ts), so a page that
 * loads or reconnects halfway draws the same thing; the page only draws it.
 *
 * - It slides in when a heist appears, and slides away when `heist` goes back to null, when the
 *   result has shown until `showUntil`, or at once when another heist replaces it. A page loaded
 *   with a heist already running draws it where it is, without sliding in.
 * - Each person who joins slides in at the top with what they put in; the rows already there stay
 *   (the same elements, their words redrawn). The newest is lit. With more people than the names
 *   limit, the newest are shown and the rest counted ("and 14 more").
 * - The bar and the time count down on the widget's own timer, once a second (no animation
 *   frames). In the last 10 seconds it says "Last call" and the time pulses (CSS).
 * - The result replaces the list: those who got away first, with what they took home, then those
 *   who were caught, crossed out.
 * - No sound. Every string goes in as text.
 *
 * Props:
 *   heist          the heist, from the Core (heistOnStreamSchema); absent or null shows nothing
 *   title, showNames, namesAtMost, showAmounts, joinText, resultSeconds
 *                  the streamer's settings (S-O25, points-overlay.ts); missing ones are the defaults
 *   look           "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  fail,
  HEIST_CARD_LIMITS,
  HEIST_CARD_WIDGET,
  heistCardSettings,
  heistOnStreamSchema,
  ok,
  type HeistCardSettings,
  type HeistOnStream,
  type Result,
} from "@showsteward/protocol";
import { buildMark } from "./icon.js";
import { clockWords, el, LIVE_CARD_MOVE_MS, numberWords, untilNextSecond } from "./live-card.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import { classesOf, itemNumbers, onShow, secondsOf, type CardNow } from "./on-show.js";
import { lookItem } from "../looks/look-now.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

type Heist = NonNullable<HeistOnStream>;
type Gathering = Extract<Heist, { phase: "gathering" }>;
type Outcome = Extract<Heist, { phase: "result" }>;

export interface HeistCardProps {
  readonly look: OverlayLook;
  readonly settings: HeistCardSettings;
  readonly heist: HeistOnStream;
}

export function parseHeistCardProps(raw: RawProps): Result<HeistCardProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const settings = heistCardSettings(raw);
  if (!settings) return fail("the heist card's settings must be ones S-O25 offers");
  const heist = heistOnStreamSchema.safeParse(raw.heist ?? null);
  if (!heist.success) return fail("heist must be a heist from the Core");
  return ok({ look: look.value, settings, heist: heist.data });
}

/** "3 got away", or "Nobody got away". */
export const gotAwayWords = (n: number): string => (n === 0 ? "Nobody got away" : `${n} got away`);
/** "3 in the crew · 1,700 Coins in". */
export const crewWords = (crew: number, coins: number, currency: string): string => `${crew} in the crew · ${numberWords(coins)} ${currency} in`;

/** One row as it should be drawn: its key (who, and which list), its words and its mark. */
interface RowPlan {
  readonly key: string;
  readonly kind: "crew" | "ok" | "no";
  readonly name: string;
  readonly amount: string;
}

/** The rows a heist shows, at most `limit`, newest first while gathering; got away first, then caught. */
export function heistRows(heist: Heist, settings: HeistCardSettings): { rows: RowPlan[]; more: number } {
  const all: RowPlan[] =
    heist.phase === "gathering"
      ? heist.crew.map((m) => ({ key: `crew:${m.user.id}`, kind: "crew" as const, name: m.user.displayName, amount: numberWords(m.bet) }))
      : [
          ...heist.gotAway.map((m) => ({ key: `ok:${m.user.id}`, kind: "ok" as const, name: m.user.displayName, amount: `+${numberWords(m.won)}` })),
          ...heist.caught.map((m) => ({ key: `no:${m.user.id}`, kind: "no" as const, name: m.user.displayName, amount: "caught" })),
        ];
  const rows = all.slice(0, settings.namesAtMost);
  return { rows, more: all.length - rows.length };
}

const totalIn = (h: Gathering): number => h.crew.reduce((sum, m) => sum + m.bet, 0);
const takenHome = (h: Outcome): string => (h.gotAway.length === 0 ? "" : `${numberWords(h.gotAway.reduce((sum, m) => sum + m.won, 0))} ${h.currency}`);
const moreWords = (more: number): string => (more > 0 ? `and ${numberWords(more)} more` : "");
/** How much of the time to join is left, 100 to 0, to a hundredth. */
const timeLeftPercent = (left: number, h: Gathering): number => Math.round(Math.min(1, left / Math.max(1, h.endsAt - h.startedAt)) * 10_000) / 100;

/** What the card says at `now`, for a look of the streamer's own. */
export function heistNow(p: HeistCardProps, now: number, numbers: (names: readonly string[]) => string[]): CardNow {
  const h = p.heist!;
  const { settings } = p;
  const open = h.phase === "gathering";
  const left = open ? Math.max(0, h.endsAt - now) : 0;
  const last = open && left <= HEIST_CARD_LIMITS.lastCallMs;
  // While they gather, names can be switched off, and the count of those that don't fit goes with them.
  const { rows, more } = open && !settings.showNames ? { rows: [], more: 0 } : heistRows(h, settings);
  const keys = numbers(rows.map((row) => row.key));
  return {
    texts: {
      label: settings.title,
      heading: !open ? gotAwayWords(h.gotAway.length) : last ? "Last call" : "Gathering a crew",
      time: open ? clockWords(left) : "",
      crew: open ? crewWords(h.crew.length, totalIn(h), h.currency) : "",
      join: open ? settings.joinText.trim() : "",
      amount: open ? "" : takenHome(h),
      more: moreWords(more),
    },
    vars: { "--percent": open ? timeLeftPercent(left, h) : 0, "--seconds": secondsOf(left) },
    classes: classesOf({ open, "last-call": last, ended: !open }),
    newness: open ? String(h.crew.length) : null,
    lists: {
      person: rows.map((row, i) =>
        lookItem(
          keys[i]!,
          { name: row.name, amount: settings.showAmounts || row.kind === "no" ? row.amount : "" },
          row.kind === "ok" ? ["won"] : row.kind === "no" ? ["lost"] : i === 0 ? ["newest"] : [],
          row.kind === "crew" ? keys[i] : undefined,
        ),
      ),
    },
    size: null,
    align: "left",
  };
}

interface Row {
  readonly li: HTMLElement;
  readonly name: HTMLElement;
  readonly amount: HTMLElement;
}

interface Card {
  readonly id: string;
  readonly card: HTMLElement;
  readonly label: HTMLElement;
  readonly what: HTMLElement;
  readonly time: HTMLElement;
  readonly bar: HTMLElement;
  readonly fill: HTMLElement;
  readonly list: HTMLElement;
  readonly more: HTMLElement;
  readonly foot: HTMLElement;
  readonly count: HTMLElement;
  readonly join: HTMLElement;
  readonly rows: Map<string, Row>;
  /** Rows that come after the first drawing slide in. */
  drawn: boolean;
}

function mountHeistCard(ctx: WidgetContext, first: HeistCardProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-heist");
  let props = first;
  let shown: Card | null = null;
  /** A result that has had its time: it is not shown again when the same state is published again. */
  let finished: string | null = null;
  let cancelTick: (() => void) | null = null;
  const leaving = new Map<HTMLElement, () => void>();
  const numbers = itemNumbers();
  const told = onShow<HeistCardProps>(
    () => ctx.listsChanged(),
    (p, now) => heistNow(p, now, numbers),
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
    const card = el(doc, "div", "ss-card ss-heist__card");
    const label = el(doc, "div", "ss-card__label");
    const head = el(doc, "div", "ss-heist__head");
    const what = el(doc, "b", "ss-heist__what");
    const time = el(doc, "span", "ss-heist__time");
    head.append(what, time);
    const bar = el(doc, "div", "ss-heist__bar");
    const fill = el(doc, "i", "ss-heist__fill");
    bar.append(fill);
    const list = el(doc, "ol", "ss-heist__list");
    const more = el(doc, "li", "ss-heist__row is-more");
    const foot = el(doc, "div", "ss-heist__foot");
    const count = el(doc, "span", "ss-heist__count");
    const join = el(doc, "span", "ss-heist__join");
    foot.append(count, join);
    card.append(label, head, bar, list, foot);
    return { id, card, label, what, time, bar, fill, list, more, foot, count, join, rows: new Map(), drawn: false };
  };

  const makeRow = (plan: RowPlan): Row => {
    const li = el(doc, "li", "ss-heist__row");
    const name = el(doc, "b", "ss-heist__name");
    const amount = el(doc, "em", "ss-heist__amount");
    if (plan.kind === "ok") li.append(buildMark(doc, "check", "ss-heist__icon"));
    if (plan.kind === "no") li.append(buildMark(doc, "x", "ss-heist__icon"));
    li.append(name, amount);
    li.classList.toggle("is-ok", plan.kind === "ok");
    li.classList.toggle("is-no", plan.kind === "no");
    return { li, name, amount };
  };

  /** The list as planned: rows kept by key and moved only when out of place, so nothing there animates again. */
  const drawRows = (c: Card, plans: readonly RowPlan[], more: number, settings: HeistCardSettings, newestLit: boolean): void => {
    const wanted: HTMLElement[] = [];
    const keep = new Set<string>();
    plans.forEach((plan, i) => {
      let row = c.rows.get(plan.key);
      if (!row) {
        row = makeRow(plan);
        c.rows.set(plan.key, row);
        if (c.drawn && plan.kind === "crew") row.li.classList.add("is-arriving");
      }
      keep.add(plan.key);
      row.name.textContent = plan.name;
      row.amount.textContent = plan.amount;
      row.amount.hidden = !settings.showAmounts && plan.kind !== "no";
      row.li.classList.toggle("is-new", newestLit && i === 0);
      wanted.push(row.li);
    });
    for (const [key, row] of c.rows) {
      if (keep.has(key)) continue;
      row.li.remove();
      c.rows.delete(key);
    }
    if (more > 0) {
      c.more.textContent = moreWords(more);
      wanted.push(c.more);
    } else c.more.remove();
    wanted.forEach((li, i) => {
      const at = (c.list.children as ArrayLike<unknown>)[i];
      if (at !== li) c.list.insertBefore(li, (at as Node | undefined) ?? null);
    });
  };

  const drawGathering = (c: Card, h: Gathering, settings: HeistCardSettings, now: number): void => {
    const left = Math.max(0, h.endsAt - now);
    const last = left <= HEIST_CARD_LIMITS.lastCallMs;
    c.card.dataset.phase = last ? "last" : "gathering";
    c.what.textContent = last ? "Last call" : "Gathering a crew";
    c.time.textContent = clockWords(left);
    c.fill.style.setProperty("--ss-heist-p", `${timeLeftPercent(left, h)}%`);
    c.bar.hidden = false;
    c.foot.hidden = false;
    c.count.textContent = crewWords(h.crew.length, totalIn(h), h.currency);
    c.join.textContent = settings.joinText;
    c.join.hidden = settings.joinText.trim() === "";
    c.list.hidden = !settings.showNames;
    const { rows, more } = heistRows(h, settings);
    drawRows(c, rows, more, settings, true);
  };

  const drawResult = (c: Card, h: Outcome, settings: HeistCardSettings): void => {
    c.card.dataset.phase = "result";
    c.what.textContent = gotAwayWords(h.gotAway.length);
    c.time.textContent = takenHome(h);
    c.time.hidden = h.gotAway.length === 0;
    c.bar.hidden = true;
    c.foot.hidden = true;
    c.list.hidden = false;
    const { rows, more } = heistRows(h, settings);
    drawRows(c, rows, more, settings, false);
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
    const h = props.heist;
    if (!c || !h) return;
    const now = ctx.now();
    const { settings } = props;
    c.label.textContent = settings.title;
    c.label.hidden = settings.title === "";
    c.time.hidden = false;
    if (h.phase === "gathering") {
      drawGathering(c, h, settings, now);
      const wait = untilNextSecond(h.endsAt, now);
      if (wait !== null) cancelTick = ctx.later(draw, wait);
    } else {
      if (now >= h.showUntil) {
        finished = h.id;
        return leave();
      }
      drawResult(c, h, settings);
      cancelTick = ctx.later(draw, h.showUntil - now);
    }
    c.drawn = true;
    told.drew(props, now, h.id);
  };

  const show = (p: HeistCardProps, arriving: boolean): void => {
    props = p;
    applyLook(root, p.look);
    const h = p.heist;
    if (!h || (h.phase === "result" && (h.id === finished || ctx.now() >= h.showUntil))) {
      if (h?.phase === "result") finished = h.id;
      return leave();
    }
    if (shown && shown.id !== h.id) {
      // Another heist: the old card goes at once, without sliding away.
      stopTick();
      shown.card.remove();
      shown = null;
    }
    if (!shown) {
      dropLeaving();
      shown = build(h.id);
      if (arriving) shown.card.classList.add("is-coming");
      root.append(shown.card);
    }
    draw();
  };

  show(first, false);
  return {
    update: (p: HeistCardProps) => show(p, true),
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

export const heistCard: WidgetDefinition<HeistCardProps> = {
  type: HEIST_CARD_WIDGET,
  props: parseHeistCardProps,
  mount: mountHeistCard,
};
