/**
 * Top of the stream (O-13, S-O15): up to three rows the streamer chooses (top cheerer, top gifter,
 * biggest donation, top donor, biggest cheer, biggest raid), each with who leads this stream and by
 * how much, on the look's card.
 *
 * The Core keeps the tops (packages/core/src/overlay/stream-tops.ts) and puts the leaders into
 * this widget's `leaders` prop when it publishes the state, so a page that loads or reconnects shows
 * them at once. For 3 seconds it says which row has somebody new at the top, and whose leader has got
 * further ahead. Before anyone leads, a row says "Be the first" (or is
 * hidden); with no rows at all, nothing shows.
 *
 * Props:
 *   rows        [{ kind, label }] up to 3, default top cheerer, top gifter and biggest donation;
 *               an empty label shows the kind's own name; labels up to 30 characters
 *   leaders     { [kind]: { name, amount } | null } (from the Core)
 *   title       the small line above, up to 60 characters, default "Top of the stream"; empty hides it
 *   emptyText   what a row says before anyone leads, up to 30 characters, default "Be the first"
 *   emptyRows   "show" (default) or "hide": rows nobody leads yet
 *   amounts     show "1,500 bits", "10 subs", "£20.00", default true
 *   look        "marquee" (default), "clean", "neon" or "cosy"
 *
 * Every string goes in as text.
 */
import {
  fail,
  ok,
  STREAM_TOP_KINDS,
  STREAM_TOP_LIMITS,
  STREAM_TOP_NAMES,
  type Result,
  type StreamTopKind,
  type StreamTopLeader,
  type TextIcon,
} from "@showsteward/protocol";
import { streamTopsNow } from "../looks/kinds/tops.js";
import { parseLook, textProp, type OverlayLook } from "./look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface StreamTopRow {
  readonly kind: StreamTopKind;
  /** As shown: the streamer's label, or the kind's own name. */
  readonly label: string;
}

export interface StreamTopsProps {
  readonly rows: readonly StreamTopRow[];
  readonly leaders: Readonly<Partial<Record<StreamTopKind, StreamTopLeader | null>>>;
  readonly title: string;
  readonly emptyText: string;
  readonly emptyRows: "show" | "hide";
  readonly amounts: boolean;
  readonly look: OverlayLook;
}

export const STREAM_TOPS_DEFAULTS = {
  rows: ["top-cheerer", "top-gifter", "biggest-donation"] as readonly StreamTopKind[],
  title: "Top of the stream",
  emptyText: "Be the first",
} as const;

/** How long a new leader's row stays lit. */
export const STREAM_TOPS_LEAD_MS = 3_000;

export const STREAM_TOP_ICONS: Readonly<Record<StreamTopKind, TextIcon>> = {
  "top-cheerer": "zap",
  "top-gifter": "gift",
  "biggest-donation": "dollar",
  "top-donor": "heart",
  "biggest-cheer": "zap",
  "biggest-raid": "send",
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isKind = (v: unknown): v is StreamTopKind => (STREAM_TOP_KINDS as readonly unknown[]).includes(v);

function parseRows(raw: unknown): Result<StreamTopRow[]> {
  if (raw === undefined) return ok(STREAM_TOPS_DEFAULTS.rows.map((kind) => ({ kind, label: STREAM_TOP_NAMES[kind] })));
  if (!Array.isArray(raw) || raw.length > STREAM_TOP_LIMITS.rows) return fail(`rows must be a list of up to ${STREAM_TOP_LIMITS.rows}`);
  const rows: StreamTopRow[] = [];
  for (const row of raw) {
    if (!isObj(row) || !isKind(row.kind)) return fail(`each row's kind must be ${STREAM_TOP_KINDS.join(", ")}`);
    if (rows.some((r) => r.kind === row.kind)) return fail("the same kind can't be chosen twice");
    const label = row.label ?? "";
    if (typeof label !== "string" || label.length > STREAM_TOP_LIMITS.label) return fail(`a row's label must be up to ${STREAM_TOP_LIMITS.label} characters`);
    rows.push({ kind: row.kind, label: label.trim() || STREAM_TOP_NAMES[row.kind] });
  }
  return ok(rows);
}

function parseLeaders(raw: unknown): Result<StreamTopsProps["leaders"]> {
  if (raw === undefined || raw === null) return ok({});
  if (!isObj(raw)) return fail("leaders must be an object");
  const leaders: Partial<Record<StreamTopKind, StreamTopLeader | null>> = {};
  for (const kind of STREAM_TOP_KINDS) {
    const v = raw[kind];
    if (v === undefined || v === null) continue;
    if (!isObj(v) || typeof v.name !== "string" || v.name.trim() === "" || v.name.length > STREAM_TOP_LIMITS.name) return fail("a leader needs a name");
    const amount = v.amount ?? "";
    if (typeof amount !== "string" || amount.length > STREAM_TOP_LIMITS.amount) return fail("a leader's amount must be text");
    leaders[kind] = { name: v.name, amount };
  }
  return ok(leaders);
}

export function parseStreamTopsProps(raw: RawProps): Result<StreamTopsProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const rows = parseRows(raw.rows);
  if (!rows.ok) return rows;
  const leaders = parseLeaders(raw.leaders);
  if (!leaders.ok) return leaders;
  const title = textProp(raw, "title", STREAM_TOP_LIMITS.title, STREAM_TOPS_DEFAULTS.title);
  if (!title.ok) return title;
  const emptyText = textProp(raw, "emptyText", STREAM_TOP_LIMITS.emptyText, STREAM_TOPS_DEFAULTS.emptyText);
  if (!emptyText.ok) return emptyText;
  const { emptyRows = "show", amounts = true } = raw;
  if (emptyRows !== "show" && emptyRows !== "hide") return fail('emptyRows must be "show" or "hide"');
  if (typeof amounts !== "boolean") return fail("amounts must be true or false");
  return ok({
    rows: rows.value,
    leaders: leaders.value,
    title: title.value,
    emptyText: emptyText.value.trim() || STREAM_TOPS_DEFAULTS.emptyText,
    emptyRows,
    amounts,
    look: look.value,
  });
}

/** What has just happened to a row: somebody new leads it, or its leader is further ahead. */
export type StreamTopLit = "lead" | "ahead";

function mountStreamTops(ctx: WidgetContext, first: StreamTopsProps) {
  let props = first;
  const lit = new Map<StreamTopKind, { readonly how: StreamTopLit; readonly stop: () => void }>();

  const light = (kind: StreamTopKind, how: StreamTopLit): void => {
    lit.get(kind)?.stop();
    const stop = ctx.later(() => {
      lit.delete(kind);
      ctx.listsChanged();
    }, STREAM_TOPS_LEAD_MS);
    lit.set(kind, { how, stop });
  };

  return {
    update(p: StreamTopsProps) {
      for (const { kind } of p.rows) {
        const before = props.leaders[kind];
        const leader = p.leaders[kind];
        if (leader && (before?.name !== leader.name || before.amount !== leader.amount)) light(kind, before?.name === leader.name ? "ahead" : "lead");
      }
      props = p;
    },
    shows: () => streamTopsNow(props, (kind) => lit.get(kind)?.how),
  };
}

export const streamTops: WidgetDefinition<StreamTopsProps> = {
  type: "stream-tops",
  props: parseStreamTopsProps,
  mount: mountStreamTops,
};
