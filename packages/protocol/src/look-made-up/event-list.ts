import type { EventListItem } from "../overlay-stream-widgets.js";
import { LONG_NAME, oneOf, type LookMadeUp, type LookStep } from "../look-steps.js";

type Row = Omit<EventListItem, "at">;
const START: readonly Row[] = [
  { id: "made-up-a", kind: "follow", name: "mossy_owl", amount: "followed" },
  { id: "made-up-b", kind: "gift", name: "alexplays", amount: "5 gift subs" },
  { id: "made-up-c", kind: "cheer", name: "tin_can_tom", amount: "500 bits" },
  { id: "made-up-d", kind: "raid", name: "BlockByBlockBea", amount: "42 raiders" },
  { id: "made-up-e", kind: "donation", name: "DeeDeeBricks", amount: "£5.00" },
];
const MORE: readonly Omit<Row, "id">[] = [
  { kind: "sub", name: "Rookwood", amount: "7 months" },
  { kind: "follow", name: "quiet_harbour", amount: "followed" },
  { kind: "cheer", name: "teacup_dragon", amount: "100 bits" },
  { kind: "gift", name: "PixelWarden", amount: "1 gift sub" },
  { kind: "raid", name: "CosyCrafts", amount: "18 raiders" },
];
const rowOf = ({ n, id }: LookStep): Row => ({
  id: `made-up-${n}`,
  ...(id === "donation"
    ? { kind: "donation", name: "Oakley", amount: "£10.00" }
    : id === "long"
      ? { kind: "donation", name: LONG_NAME, amount: "£1,234.56" }
      : oneOf(MORE, n)),
});

/** Newest first, as the Core has them. */
export const EVENT_LIST_MADE_UP: LookMadeUp = {
  viewers: true,
  live: ({ steps }) => ({ events: [...steps.map(rowOf).reverse(), ...START].slice(0, 20) }),
};
