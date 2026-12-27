/** The built-in looks of the cards that come and go, one file for each kind. ../built-in.ts joins them with the others. */
import type { LookType } from "@showsteward/protocol";
import { CHAT_HIGHLIGHT } from "./chat-highlight.js";
import { GIVEAWAY_CARD } from "./giveaway-card.js";
import { HEIST_CARD } from "./heist-card.js";
import { HYPE_TRAIN } from "./hype-train.js";
import type { BuiltIn } from "./parts.js";
import { POLL, PREDICTION } from "./polls.js";

export const CARD_LOOKS = {
  poll: POLL,
  prediction: PREDICTION,
  "hype-train": HYPE_TRAIN,
  "chat-highlight": CHAT_HIGHLIGHT,
  "giveaway-card": GIVEAWAY_CARD,
  "heist-card": HEIST_CARD,
} as const satisfies Partial<Record<LookType, BuiltIn>>;
