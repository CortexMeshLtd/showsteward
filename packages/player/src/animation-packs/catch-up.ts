/**
 * The catch-up alert (mock-up O-09; decision record 36): when held alerts are let play as one, a
 * single alert in the set's look says "While you were away", shows each kind of event once with how
 * many (followers, subs, gifted subs, bits, donations), and thanks up to six people.
 *
 * It is the set's own card (card.ts: the same small line, entrance, way out, decorations, Cosy's bob
 * and Neon's flicker), with three changes O-09 draws:
 * - no big name: where it would be, a row of columns, each a big number over its kind's word. A
 *   card cannot lay out a row of words by itself, so the columns are nine fixed places on half
 *   steps across the card (`catchUpSlots` in the protocol says which hold the kinds, so one, three
 *   or five kinds sit centred, and two or four sit between them). Empty places are hidden. The name
 *   line is kept, empty, as a spacer as tall as the columns, so the thank-you line flows under them.
 * - the card is a fixed width (about O-09's: its thank-you line is at most 56cqw), so the columns
 *   always have room for all five kinds;
 * - the message line is the thank-you line: smaller, at most two lines.
 *
 * Words and variables are the protocol catalogue's (`<set>-catch-up`). Its preview sample is O-09's
 * short break (3 followers, 2 subs, 500 bits, six names).
 */
import {
  CATCH_UP_LIMITS,
  CATCH_UP_SAMPLE,
  catchUpSlotVariables,
  catchUpVariables,
  type AnimationDocument,
  type AnimationLayerInput,
  type Colour,
  type FontFaceRef,
  type PresetUseInput,
} from "@showsteward/protocol";
import type { SetTheme } from "./alert-set.js";
import { buildCard, ordinary, type CardLook, type LineLook } from "./card.js";
import { builtInDocument, CQW, entryFor, lightBurst, particles, r2, withPresets } from "./kit.js";

/** How a set draws the columns (O-09 `.sum b` and `.sum span`, per theme). */
export interface CatchUpLook {
  /** The big number. */
  readonly number: LineLook & { readonly font: FontFaceRef };
  /** The kind's word under it. */
  readonly kind: LineLook;
  /** The small line's icon: O-09's clock turning back, a heart for Cosy. */
  readonly icon: "history" | "heart";
  /** Clean has no rule here, so it has no decorations. */
  readonly bare?: boolean;
  readonly particles: { colours: readonly Colour[]; count: number; seed: number };
}

/** O-09 at 1080p: the thank-you line is 1.6cqw, 1.1cqw under the columns, at most 56cqw wide. */
const NAMES = { size: r2(1.6 * CQW), gap: r2(1.1 * CQW), lines: 2 } as const;
/** The words' width inside the card: O-09's 56cqw thank-you line. */
const INNER = 1090;
/** From one column place to the next (half the distance between two kinds). */
const HALF_STEP = 110;
/** Each column's box: a little less than two half steps. */
const COLUMN_W = 208;
/** O-09 `.sum`: 1cqw above the columns. */
const SUM_ABOVE = r2(1 * CQW);
const NUMBER_LINE = 1.1;
const KIND_LINE = 1.45;

export function catchUpDocument(theme: SetTheme, look: CatchUpLook): AnimationDocument {
  const entry = entryFor(`${theme.id}-catch-up`);
  const D = entry.durationMs;
  const base = theme.look;
  const numberH = Math.ceil(look.number.size * NUMBER_LINE);
  const kindH = Math.ceil(look.kind.size * KIND_LINE);
  const columnsH = SUM_ABOVE + numberH + kindH;
  const spacerLine = base.name.lineHeight;
  // The name line, empty, reserves the columns' height.
  const cardLook: CardLook = {
    ...base,
    name: { ...base.name, size: r2(columnsH / spacerLine), spaceAbove: 0 },
    message: { ...base.message, size: NAMES.size, gap: NAMES.gap, lines: NAMES.lines },
    ...(look.bare ? { decorations: () => [] } : {}),
  };
  const width = r2(INNER + 2 * (base.padX + base.border));
  const place = { ...ordinary(cardLook), maxWidth: width };
  const words = { label: entry.lines.main?.text ?? "", title: "", message: entry.lines.second?.text ?? "", icon: look.icon };
  const card = buildCard(cardLook, place, words, D);
  const group = card.layers[0];
  if (!group || group.type !== "group") throw new Error("The card has no group.");

  // Where the columns sit in the card's box, at its fixed width.
  const rowTop = r2(base.border + base.padY);
  const labelH = Math.ceil(base.label.size * base.label.lineHeight);
  const columnsTop = rowTop + labelH + SUM_ABOVE;
  const middle = width / 2;
  const shift = (uses: readonly PresetUseInput[], by = 0) => uses.map((u) => ({ ...u, at: Math.round(u.at + by) }));
  const lineFont = (l: LineLook, face: FontFaceRef, lineHeight: number) => ({
    face: l.font ?? face,
    size: l.size,
    weight: l.weight,
    lineHeight,
    ...(l.letterSpacing !== undefined ? { letterSpacing: l.letterSpacing } : {}),
    ...(l.italic ? { italic: true } : {}),
    ...(l.slant ? { slant: l.slant } : {}),
  });
  const lineExtras = (l: LineLook) => ({
    ...(l.colour !== undefined ? { colour: l.colour } : {}),
    ...(l.upper ? { case: "upper" as const } : {}),
    ...(l.opacity !== undefined ? { opacity: l.opacity } : {}),
    ...(l.shadow ? { shadow: { colour: l.shadow.colour, blur: l.shadow.blur, offsetX: l.shadow.offsetX ?? 0, offsetY: l.shadow.offsetY ?? 0 } } : {}),
  });
  const columns: AnimationLayerInput[] = [];
  for (let slot = 1; slot <= CATCH_UP_LIMITS.slots; slot++) {
    const v = catchUpSlotVariables(slot);
    const x = r2(middle + (slot - 5) * HALF_STEP);
    // Columns come in one after another from the middle out, as the name would pop.
    const delay = Math.abs(slot - 5) * 40;
    columns.push(
      withPresets(
        {
          type: "text",
          id: `column-${slot}-number`,
          name: `Column ${slot}: number`,
          x,
          y: r2(columnsTop + numberH / 2),
          width: COLUMN_W,
          height: numberH,
          text: `{${v.count}}`,
          font: lineFont(look.number, look.number.font, NUMBER_LINE),
          ...lineExtras(look.number),
          hideWhenBlank: true,
        },
        shift(base.entrances.name, delay),
      ),
      withPresets(
        {
          type: "text",
          id: `column-${slot}-kind`,
          name: `Column ${slot}: kind`,
          x,
          y: r2(columnsTop + numberH + kindH / 2),
          width: COLUMN_W,
          height: kindH,
          text: `{${v.kind}}`,
          font: lineFont(look.kind, base.font, KIND_LINE),
          ...lineExtras(look.kind),
          hideWhenBlank: true,
        },
        shift(base.entrances.label, delay),
      ),
    );
  }
  // The words in the card: the small line, the spacer and (unless it sits apart, as in Clean) the thank-you line.
  const lines = cardLook.messageApart ? 2 : 3;
  // The card is a fixed width: as wide as five columns need, whatever is held.
  const fixed: AnimationLayerInput = {
    ...group,
    width,
    ...(group.fit ? { fit: { ...group.fit, minWidth: width, maxWidth: width } } : {}),
    // The columns sit over the card's face, under nothing: after the words, before the decorations.
    children: [...group.children.slice(0, lines), ...(columns as typeof group.children), ...group.children.slice(lines)],
  };
  const [cx, cy] = card.centre;
  const p = look.particles;
  const layers: AnimationLayerInput[] = [
    fixed,
    ...card.layers.slice(1),
    particles({ preset: "sparks", colours: p.colours, count: p.count, start: 300, end: 2800, box: { x: cx, y: cy, width: 1760, height: 640 }, seed: p.seed }),
  ];
  if (theme.burst) layers.push(lightBurst({ x: cx, y: cy, width: 1760, height: 820, colours: theme.burst, end: 2600 }));

  const first = base.entrances.name[0];
  const hit = first?.at ?? 300;
  const markers = [
    { name: "hit", t: hit },
    { name: "name lands", t: hit + (first?.durationMs ?? 400) },
  ];
  const all = catchUpVariables(CATCH_UP_SAMPLE);
  const samples = Object.fromEntries(entry.variables.map((name) => [name, all[name] ?? ""]));
  return builtInDocument(entry, { layers, samples, markers, exitAt: card.exitAt });
}
