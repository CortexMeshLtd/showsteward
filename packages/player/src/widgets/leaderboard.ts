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
 * - Before anyone has points it says so in one line. It never queues and makes no sound.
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
  ok,
  type LeaderboardOnStream,
  type LeaderboardSettings,
  type Result,
} from "@showsteward/protocol";
import { leaderboardNow } from "../looks/kinds/tops.js";
import { parseLook, type OverlayLook } from "./look.js";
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

function mountLeaderboard(ctx: WidgetContext, first: LeaderboardProps) {
  let props = first;
  /** What was last drawn: its settings as a key, and its board. */
  let drawnSettings = "";
  let drawnBoard: LeaderboardOnStream | null = null;
  let drawnAt = Number.NEGATIVE_INFINITY;
  let cancelWait: (() => void) | null = null;
  let cancelLit: (() => void) | null = null;

  /** The board there is now is the one on show from here on, and whoever moved up in it is lit until their time. */
  const draw = (): void => {
    cancelWait?.();
    cancelWait = null;
    cancelLit?.();
    cancelLit = null;
    drawnSettings = JSON.stringify(props.settings);
    drawnBoard = props.board;
    drawnAt = ctx.now();
    const lit = (drawnBoard?.movedUp?.until ?? 0) - drawnAt;
    if (lit > 0) cancelLit = ctx.later(() => ctx.listsChanged(), lit);
  };

  const update = (next: LeaderboardProps): void => {
    props = next;
    const board = next.board;
    const urgent =
      JSON.stringify(next.settings) !== drawnSettings ||
      board === null ||
      drawnBoard === null ||
      board.currency !== drawnBoard.currency ||
      (board.rows.length === 0 && drawnBoard.rows.length > 0);
    if (urgent) return draw();
    if (JSON.stringify(board) === JSON.stringify(drawnBoard)) return;
    const wait = drawnAt + LEADERBOARD_LIMITS.minRedrawMs - ctx.now();
    if (wait <= 0) return draw();
    // Waits its turn; the newest is drawn when it comes.
    cancelWait ??= ctx.later(() => {
      draw();
      ctx.listsChanged();
    }, wait);
  };

  draw();
  return { update, shows: () => leaderboardNow(props, drawnBoard, ctx.now()) };
}

export const leaderboard: WidgetDefinition<LeaderboardProps> = {
  type: LEADERBOARD_WIDGET,
  props: parseLeaderboardProps,
  mount: mountLeaderboard,
};
