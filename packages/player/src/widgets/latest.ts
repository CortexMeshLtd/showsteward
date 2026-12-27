/**
 * The latest follower and latest donation widgets (O-07): the last one to follow ("mossy_owl"),
 * and the last donation ("DeeDeeBricks · £5.00"), on the look's card.
 *
 * The Core keeps who they were (packages/core/src/overlay/latest.ts) and puts `name` (and, for a
 * donation, the `amount` already written as money) into these widgets' props when it publishes
 * the state, as it does for counters, so a page that loads or reconnects shows them at once. A
 * new one gets a short highlight (CSS only). Without a name yet the widget shows nothing.
 *
 * Props:
 *   name     who (from the Core); absent shows nothing
 *   amount   the donation, written as money (from the Core; donations only)
 *   label    the small line above, up to 60 characters, default "Latest follower" or "Latest donation"
 *   align    "left" (default), "center" or "right"
 *   look     "marquee" (default), "clean", "neon" or "cosy"
 */
import { fail, ok, type Result } from "@showsteward/protocol";
import { buildCard, parseCardProps, type CardProps } from "./card.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "./types.js";

export interface LatestProps extends CardProps {
  readonly name: string | null;
  readonly amount: string | null;
}

/** As the Core sends them: a Twitch display name, or a donor's name as they gave it. */
export const LATEST_LIMITS = { name: 100, amount: 40 } as const;

function parseLatestProps(raw: RawProps, label: string): Result<LatestProps> {
  const card = parseCardProps(raw, { label, align: "left" });
  if (!card.ok) return card;
  const { name, amount } = raw;
  if (name !== undefined && name !== null && (typeof name !== "string" || name.length > LATEST_LIMITS.name)) return fail("name must be text");
  if (amount !== undefined && amount !== null && (typeof amount !== "string" || amount.length > LATEST_LIMITS.amount)) return fail("amount must be text");
  return ok({
    ...card.value,
    name: typeof name === "string" && name.trim() !== "" ? name : null,
    amount: typeof amount === "string" && amount !== "" ? amount : null,
  });
}

function mountLatest(ctx: WidgetContext, first: LatestProps, kind: "follower" | "donation") {
  const doc = ctx.element.ownerDocument;
  const parts = buildCard(ctx.element, `latest-${kind}`);
  const name = doc.createElement("span");
  name.className = "ss-latest__name";
  const sep = doc.createElement("span");
  sep.className = "ss-latest__sep";
  sep.textContent = " · ";
  const amount = doc.createElement("span");
  amount.className = "ss-latest__amount";
  parts.body.append(name, sep, amount);
  let shown: string | null = null;
  let flip = false;

  const show = (p: LatestProps) => {
    parts.show(p);
    parts.card.hidden = p.name === null;
    name.textContent = p.name ?? "";
    amount.textContent = p.amount ?? "";
    sep.hidden = amount.hidden = p.amount === null;
    // A new one (not the first shown after a load) gets the highlight; two names, so one right after another starts it again.
    const key = p.name === null ? null : `${p.name}\n${p.amount ?? ""}`;
    if (key !== null && shown !== null && key !== shown) {
      flip = !flip;
      parts.card.dataset.fresh = flip ? "a" : "b";
    }
    shown = key;
  };
  show(first);
  return { update: show };
}

export const latestFollower: WidgetDefinition<LatestProps> = {
  type: "latest-follower",
  props: (raw) => parseLatestProps(raw, "Latest follower"),
  mount: (ctx, props) => mountLatest(ctx, props, "follower"),
};

export const latestDonation: WidgetDefinition<LatestProps> = {
  type: "latest-donation",
  props: (raw) => parseLatestProps(raw, "Latest donation"),
  mount: (ctx, props) => mountLatest(ctx, props, "donation"),
};
