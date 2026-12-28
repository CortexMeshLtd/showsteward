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
import { parseCardProps, type CardProps } from "./card.js";
import { settingsOnly, type RawProps, type WidgetDefinition } from "./types.js";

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

export const latestFollower: WidgetDefinition<LatestProps> = {
  type: "latest-follower",
  props: (raw) => parseLatestProps(raw, "Latest follower"),
  mount: settingsOnly,
};

export const latestDonation: WidgetDefinition<LatestProps> = {
  type: "latest-donation",
  props: (raw) => parseLatestProps(raw, "Latest donation"),
  mount: settingsOnly,
};
