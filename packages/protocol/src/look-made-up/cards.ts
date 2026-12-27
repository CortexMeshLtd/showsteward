/**
 * What the Studio's preview shows of the cards that come and go (decision 72): the poll, the prediction, the hype train
 * bar, the chat highlight, the giveaway and the heist. All of it is made up, so the preview never has a viewer's words, a
 * real poll or a real draw in it.
 */
import { GIVEAWAY_CARD_PROP } from "../giveaways.js";
import type { LookMadeUp } from "../look-steps.js";
import { HEIST_CARD_PROP } from "../points-on-stream.js";
import { CHAT_HIGHLIGHT_STAGES } from "./chat-highlight.js";
import { GIVEAWAY_CARD_STAGES } from "./giveaway-card.js";
import { HEIST_CARD_STAGES } from "./heist-card.js";
import { HYPE_TRAIN_STAGES } from "./hype-train.js";
import { POLL_STAGES, PREDICTION_STAGES } from "./polls.js";
import { cardMadeUp } from "./scenes.js";

export const CARDS_MADE_UP = {
  poll: cardMadeUp("poll", POLL_STAGES),
  prediction: cardMadeUp("prediction", PREDICTION_STAGES),
  "hype-train": cardMadeUp("train", HYPE_TRAIN_STAGES),
  "chat-highlight": cardMadeUp("message", CHAT_HIGHLIGHT_STAGES),
  "giveaway-card": cardMadeUp(GIVEAWAY_CARD_PROP, GIVEAWAY_CARD_STAGES),
  "heist-card": cardMadeUp(HEIST_CARD_PROP, HEIST_CARD_STAGES),
} as const satisfies Record<string, LookMadeUp>;
export type LookCardType = keyof typeof CARDS_MADE_UP;
/** A kind whose card comes and goes by itself. */
export const isLookCardType = (type: string): type is LookCardType => Object.hasOwn(CARDS_MADE_UP, type);
