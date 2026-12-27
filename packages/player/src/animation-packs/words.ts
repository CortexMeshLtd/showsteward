/**
 * The words in the middle of a celebration or reaction: a small line, a big line and a message
 * line, stacked by a group that fits them (hidden lines close up), so an alert's or command's own
 * lines (S-10 "Main line" and "Second line") always have a place.
 */
import { ALERT_CARD_LAYERS, type AnimationLayerInput, type Colour, type FontFaceRef, type PresetUseInput } from "@showsteward/protocol";
import { CQW, kf, NUNITO, r2, THEME, withPresets } from "./kit.js";

/** The built-in rounded face: friendly, and the same on every computer and in OBS. */
export const FONT: FontFaceRef = NUNITO;
/** A dark soft shadow that keeps white words readable over any game. */
export const READABLE = { colour: "#000000b3", blur: r2(0.9 * CQW), offsetX: 0, offsetY: r2(0.25 * CQW) };

export interface CentreWordsOptions {
  /** The big line's words ("{user}"); hidden when blank. */
  readonly title: string;
  readonly at: number;
  /** When the words have gone. */
  readonly out: number;
  readonly x?: number;
  readonly y?: number;
  readonly nameSize?: number;
  readonly nameColour?: Colour;
  readonly labelColour?: Colour;
  readonly messageColour?: Colour;
  readonly shadow?: { colour: Colour; blur: number; offsetX?: number; offsetY?: number };
  /** Extra emphasis presets on the big line (a pulse at a firework's peak). */
  readonly emphasis?: readonly PresetUseInput[];
  readonly upper?: boolean;
}

/** The three lines, in a fitted group in the middle of the stage. */
export function centreWords(o: CentreWordsOptions): AnimationLayerInput {
  const nameSize = o.nameSize ?? r2(6.2 * CQW);
  const labelSize = r2(2.2 * CQW);
  const messageSize = r2(2.1 * CQW);
  const shadow = o.shadow ?? READABLE;
  const width = 1200;
  const line = (y: number, h: number) => ({ x: width / 2, y: r2(y + h / 2), width, height: h });
  const outMs = 500;
  const label = withPresets(
    {
      type: "text",
      id: ALERT_CARD_LAYERS.main,
      name: "Small line",
      ...line(0, Math.ceil(labelSize * 1.4)),
      flow: true,
      text: "",
      font: { face: FONT, size: labelSize, weight: 700, letterSpacing: 0.2, lineHeight: 1.4 },
      colour: o.labelColour ?? THEME.accent2,
      case: "upper",
      shadow,
      hideWhenBlank: true,
    },
    [{ kind: "entrance", preset: "fade", at: o.at + 200, durationMs: 300 }],
  );
  const name = withPresets(
    {
      type: "text",
      id: ALERT_CARD_LAYERS.title,
      name: "Name",
      ...line(60, Math.ceil(nameSize * 1.12)),
      flow: true,
      text: o.title,
      font: { face: FONT, size: nameSize, weight: 900, letterSpacing: 0.02, lineHeight: 1.12 },
      colour: o.nameColour ?? THEME.text,
      ...(o.upper ? { case: "upper" as const } : {}),
      shadow,
      hideWhenBlank: true,
    },
    [{ kind: "entrance", preset: "pop", at: o.at, durationMs: 520, feel: "springy" }, ...(o.emphasis ?? [])],
  );
  const message = withPresets(
    {
      type: "text",
      id: ALERT_CARD_LAYERS.second,
      name: "Message",
      ...line(200, Math.ceil(messageSize * 1.4)),
      flow: true,
      spaceAbove: r2(0.4 * CQW),
      text: "",
      font: { face: FONT, size: messageSize, weight: 600, lineHeight: 1.4 },
      colour: o.messageColour ?? "#ffffff",
      shadow,
      overflow: "wrap",
      maxLines: 2,
      hideWhenBlank: true,
    },
    [{ kind: "entrance", preset: "fade", at: o.at + 350, durationMs: 300 }],
  );
  const x = o.x ?? 960;
  const y = o.y ?? 520;
  return {
    type: "group",
    id: "words",
    name: "Words",
    x,
    y,
    anchor: [0.5, 0.5],
    width,
    height: 300,
    fit: { padding: { top: 0, bottom: 0, left: 0, right: 0 }, maxWidth: 1600 },
    tracks: {
      opacity: [kf(0, 1), kf(o.out - outMs, 1), kf(o.out, 0, "ease-in-out")],
      scale: [kf(o.out - outMs, [1, 1]), kf(o.out, [1.06, 1.06], "ease-out")],
    },
    children: [label, name, message],
  };
}
