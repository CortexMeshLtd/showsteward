/**
 * The Leaderboard (O-29, S-O26; decision record 60): the viewers with the most of one currency, in
 * the theme's look.
 *
 * The points engine in the Core puts the top viewers into `board` (points-on-stream.ts), already
 * in order (a tie keeps whoever got there first) and as many as the widget asks for; the page only
 * draws them.
 *
 * - It keeps up as they earn and spend, at most once every LEADERBOARD_LIMITS.minRedrawMs so it
 *   doesn't flicker: a change that comes sooner waits, and only the newest waiting board is drawn.
 *   A change of settings, the first board, a board in another currency (its title changes: UX-136),
 *   and a board that has just been emptied (Reset everyone) are drawn at once.
 * - Someone who moves up into it or past someone (`movedUp`) has their row lit until `until`.
 * - A long name ends in "…" (CSS). Before anyone has points it says so in one line.
 * - Rows are kept between updates and their words redrawn. It never queues and makes no sound.
 *   Every string goes in as text.
 *
 * Props:
 *   board          the top viewers, from the Core (leaderboardOnStreamSchema); absent or null shows nothing
 *   currency, howMany, title, showAmounts, leaveOutMods, lightUpMoves
 *                  the streamer's settings (S-O26, points-overlay.ts); missing ones are the defaults
 *   look           "marquee" (default), "clean", "neon" or "cosy"
 */
import {
  fail,
  LEADERBOARD_LIMITS,
  LEADERBOARD_WIDGET,
  leaderboardOnStreamSchema,
  leaderboardSettings,
  leaderboardTitle,
  ok,
  type LeaderboardOnStream,
  type LeaderboardSettings,
  type Result,
} from "@showsteward/protocol";
import { leaderboardNow } from "../looks/kinds/tops.js";
import { el, numberWords } from "./live-card.js";
import { applyLook, parseLook, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface LeaderboardProps {
  readonly look: OverlayLook;
  readonly settings: LeaderboardSettings;
  readonly board: LeaderboardOnStream | null;
}

export function parseLeaderboardProps(raw: RawProps): Result<LeaderboardProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const settings = leaderboardSettings(raw);
  if (!settings) return fail("the leaderboard's settings must be ones S-O26 offers");
  const board = leaderboardOnStreamSchema.nullable().safeParse(raw.board ?? null);
  if (!board.success) return fail("board must be a leaderboard from the Core");
  return ok({ look: look.value, settings, board: board.data });
}

/** "Nobody has any Coins yet". */
export const nobodyWords = (currency: string): string => `Nobody has any ${currency} yet`;

interface Row {
  readonly row: HTMLElement;
  readonly place: HTMLElement;
  readonly name: HTMLElement;
  readonly amount: HTMLElement;
}

function mountLeaderboard(ctx: WidgetContext, first: LeaderboardProps) {
  const doc = ctx.element.ownerDocument;
  const root = ctx.element;
  root.classList.add("ss-board");
  const card = el(doc, "div", "ss-card ss-board__card");
  const label = el(doc, "div", "ss-card__label");
  const none = el(doc, "div", "ss-board__none");
  card.append(label);
  root.append(card);
  const rows = new Map<string, Row>();

  let props = first;
  /** What was last drawn: its settings and look as a key, and its board. */
  let drawnLook = "";
  let drawnBoard: LeaderboardOnStream | null = null;
  let drawnAt = Number.NEGATIVE_INFINITY;
  let cancelWait: (() => void) | null = null;
  let cancelLit: (() => void) | null = null;
  let litUntil: number | null = null;

  const lookKey = (p: LeaderboardProps): string => JSON.stringify([p.look, p.settings]);

  const makeRow = (): Row => {
    const row = el(doc, "div", "ss-board__row");
    const place = el(doc, "span", "ss-board__place");
    const name = el(doc, "b", "ss-board__name");
    const amount = el(doc, "em", "ss-board__amount");
    row.append(place, name, amount);
    return { row, place, name, amount };
  };

  /** Lights the moved-up row until its time, and takes the light off then. */
  const light = (board: LeaderboardOnStream, settings: LeaderboardSettings): void => {
    const now = ctx.now();
    const up = settings.lightUpMoves && board.movedUp && now < board.movedUp.until ? board.movedUp : null;
    for (const [id, r] of rows) r.row.classList.toggle("is-up", id === up?.userId);
    if (up?.until === litUntil) return;
    cancelLit?.();
    cancelLit = null;
    litUntil = up?.until ?? null;
    if (up) {
      cancelLit = ctx.later(() => {
        cancelLit = null;
        litUntil = null;
        for (const r of rows.values()) r.row.classList.remove("is-up");
        ctx.listsChanged();
      }, up.until - now);
    }
  };

  const draw = (): void => {
    cancelWait?.();
    cancelWait = null;
    const { board, settings } = props;
    applyLook(root, props.look);
    drawnLook = lookKey(props);
    drawnBoard = board;
    drawnAt = ctx.now();
    card.hidden = board === null;
    if (!board) return;
    const title = leaderboardTitle(settings.title, board.currency);
    label.textContent = title;
    label.hidden = title === "";
    const shown = board.rows.slice(0, settings.howMany);
    if (shown.length === 0) {
      for (const r of rows.values()) r.row.remove();
      rows.clear();
      none.textContent = nobodyWords(board.currency);
      card.append(none);
    } else none.remove();
    const keep = new Set(shown.map((r) => r.user.id));
    for (const [id, r] of rows) {
      if (keep.has(id)) continue;
      r.row.remove();
      rows.delete(id);
    }
    shown.forEach((entry, i) => {
      let r = rows.get(entry.user.id);
      if (!r) {
        r = makeRow();
        rows.set(entry.user.id, r);
      }
      r.place.textContent = String(entry.place);
      r.name.textContent = entry.user.displayName;
      r.amount.textContent = numberWords(entry.balance);
      r.amount.hidden = !settings.showAmounts;
      r.row.classList.toggle("is-first", i === 0);
      // In order after the label: moved only when out of place.
      const at = (card.children as ArrayLike<unknown>)[i + 1];
      if (at !== r.row) card.insertBefore(r.row, (at as Node | undefined) ?? null);
    });
    light(board, settings);
  };

  const update = (next: LeaderboardProps): void => {
    props = next;
    const board = next.board;
    const urgent =
      lookKey(next) !== drawnLook ||
      board === null ||
      drawnBoard === null ||
      board.currency !== drawnBoard.currency ||
      (board.rows.length === 0 && drawnBoard.rows.length > 0);
    if (urgent) return draw();
    if (JSON.stringify(board) === JSON.stringify(drawnBoard)) return;
    const wait = drawnAt + LEADERBOARD_LIMITS.minRedrawMs - ctx.now();
    if (wait <= 0) return draw();
    // Waits its turn; the newest props are drawn when it comes.
    cancelWait ??= ctx.later(() => {
      draw();
      ctx.listsChanged();
    }, wait);
  };

  draw();
  return {
    update,
    shows: () => leaderboardNow(props, drawnBoard, ctx.now()),
    unmount() {
      cancelWait?.();
      cancelLit?.();
      root.replaceChildren();
    },
  };
}

export const leaderboard: WidgetDefinition<LeaderboardProps> = {
  type: LEADERBOARD_WIDGET,
  props: parseLeaderboardProps,
  mount: mountLeaderboard,
};
