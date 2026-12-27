import { STREAM_TOP_KINDS, type StreamTopKind, type StreamTopLeader } from "../overlay-stream-widgets.js";
import type { LeaderboardOnStream } from "../points-on-stream.js";
import { LEADERBOARD_LIMITS, sampleLeaderboard } from "../points-overlay.js";
import { lastStep, LONG_NAME, type LookMadeUp } from "../look-steps.js";

/** As long as the Core lights one up on stream (points/points.ts), after the longest the widget waits before it draws again. */
const LIT_MS = 3_000 + LEADERBOARD_LIMITS.minRedrawMs;

export const LEADERBOARD_MADE_UP: LookMadeUp = {
  viewers: true,
  live({ props, steps, since }) {
    // The name of the points is the streamer's own.
    const { currency } = (props.board ?? {}) as Partial<LeaderboardOnStream>;
    const { rows, ...board } = sampleLeaderboard(currency);
    if (steps.at(-1)?.id === "none") return { board: { ...board, rows: [], movedUp: null } };
    // The second overtakes the first, and then the other way round.
    let [first, second] = rows;
    for (const { id } of steps) if (id === "more") [first, second] = [{ ...second!, balance: first!.balance + 250 }, first];
    const long = lastStep(steps, "long", "none")?.id === "long";
    return {
      board: {
        ...board,
        rows: [first!, second!, ...rows.slice(2)].map((row, i) => ({
          ...row,
          place: i + 1,
          ...(long && i === 1 ? { user: { ...row.user, displayName: LONG_NAME } } : {}),
        })),
        movedUp: steps.at(-1)?.id === "more" ? { userId: first!.user.id, until: since + LIT_MS } : null,
      },
    };
  },
};

const money = (pounds: number): string => `£${pounds}.00`;
/** Who starts in front, who overtakes them, and how far each has got after so many times. */
const LEADERS: Readonly<Record<StreamTopKind, readonly [string, string, (times: number) => string]>> = {
  "top-cheerer": ["tin_can_tom", "mossy_owl", (t) => `${(1_500 + t * 300).toLocaleString("en-GB")} bits`],
  "top-gifter": ["alexplays", "PixelWarden", (t) => `${10 + t * 5} subs`],
  "biggest-donation": ["DeeDeeBricks", "Rookwood", (t) => money(20 + t * 5)],
  "top-donor": ["DeeDeeBricks", "Oakley", (t) => money(35 + t * 10)],
  "biggest-cheer": ["tin_can_tom", "teacup_dragon", (t) => `${(1_000 + t * 100).toLocaleString("en-GB")} bits`],
  "biggest-raid": ["BlockByBlockBea", "CosyCrafts", (t) => `${42 + t * 8} raiders`],
};

export const STREAM_TOPS_MADE_UP: LookMadeUp = {
  viewers: true,
  live({ props, steps }) {
    if (steps.at(-1)?.id === "none") return { leaders: {} };
    // Each press is the next of the rows the widget has.
    const kinds = Array.isArray(props.rows) ? props.rows.flatMap((r: { kind?: unknown } | null) => STREAM_TOP_KINDS.filter((k) => k === r?.kind)) : [];
    const rows = kinds.length > 0 ? kinds : (["top-cheerer", "top-gifter", "biggest-donation"] as const);
    const times = new Map<StreamTopKind, number>();
    let long: StreamTopKind | null = null;
    steps.forEach(({ id }, i) => {
      const kind = rows[i % rows.length]!;
      if (id !== "none") times.set(kind, (times.get(kind) ?? 0) + 1);
      if (id === "long") long = kind;
      else if (long === kind || id === "none") long = null;
    });
    const leaders: Partial<Record<StreamTopKind, StreamTopLeader>> = {};
    for (const kind of STREAM_TOP_KINDS) {
      const [first, second, amount] = LEADERS[kind];
      const t = times.get(kind) ?? 0;
      leaders[kind] = { name: long === kind ? LONG_NAME : t % 2 === 0 ? first : second, amount: amount(t) };
    }
    return { leaders };
  },
};
