/**
 * What a look of a card that comes and goes is told (decision 72), from the widget's settings and live values alone: for
 * the Studio, which says beside its preview what each value holds. The overlay page asks the widget itself
 * (../../widgets/on-show.ts), which also knows whether it is coming or going.
 */
import type { LookCardType, Result } from "@showsteward/protocol";
import { highlightNow, parseChatHighlightProps } from "../../widgets/chat-highlight.js";
import { giveawayNow, parseGiveawayCardProps } from "../../widgets/giveaway-card.js";
import { heistNow, parseHeistCardProps } from "../../widgets/heist-card.js";
import { hypeTrainNow, parseHypeTrainProps } from "../../widgets/hype-train.js";
import { parsePollProps, parsePredictionProps, pollNow, predictionNow } from "../../widgets/poll.js";
import type { RawProps } from "../../widgets/types.js";
import type { LookNow } from "../look-now.js";

type Say = (raw: RawProps, now: number) => LookNow | null;
const asWritten = (names: readonly string[]): string[] => [...names];
/** Null: `has` says no card shows. */
const card =
  <P>(parse: (raw: RawProps) => Result<P>, has: (props: P) => unknown, say: (props: P, now: number) => LookNow): Say =>
  (raw, now) => {
    const props = parse(raw);
    return props.ok && has(props.value) ? say(props.value, now) : null;
  };

export const CARDS_NOW: Readonly<Record<LookCardType, Say>> = {
  poll: card(parsePollProps, (p) => p.poll, pollNow),
  prediction: card(parsePredictionProps, (p) => p.prediction, predictionNow),
  "hype-train": card(parseHypeTrainProps, (p) => p.train, hypeTrainNow),
  "chat-highlight": card(
    parseChatHighlightProps,
    (p) => p.message,
    (p) => highlightNow(p.message!, p, "left"),
  ),
  "giveaway-card": card(
    parseGiveawayCardProps,
    (p) => p.giveaway,
    (p, now) => giveawayNow(p, now, asWritten),
  ),
  "heist-card": card(
    parseHeistCardProps,
    (p) => p.heist,
    (p, now) => heistNow(p, now, asWritten),
  ),
};
