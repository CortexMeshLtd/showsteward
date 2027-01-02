import { TEXT_CARD_SIZE, type TextLabelProps } from "../../widgets/text-label.js";
import type { LookNow } from "../look-now.js";

/** As a chat highlight's: smaller than this, nobody reads it. */
const LEAST_PX = 16;

/** Plain text always has a size and colour of its own; on a card they are the theme's. */
export function textNow({ card, label, text, size, color, align }: TextLabelProps): LookNow | null {
  if (!card && text === "") return null;
  const said = { vars: {}, newness: text, align, fit: { words: "text", beside: "label", leastPx: LEAST_PX, share: true } } as const;
  if (!card) return { ...said, texts: { label: "", text }, classes: [], size: size / 48, exact: true, colour: color };
  return { ...said, texts: { label, text }, classes: ["on-card"], size: size === TEXT_CARD_SIZE ? null : size / TEXT_CARD_SIZE };
}
