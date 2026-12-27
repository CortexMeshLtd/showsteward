/**
 * What the stage draws over the player (S-A05 Timeline view, S-A07), and where the layer names go.
 *
 * stageMarks (UX-079): with nothing held, only the chosen layers are outlined, the chosen one is named
 * (in pink, under its box), and the layer under the pointer is outlined and named; so at most two
 * names cover the card being designed. Holding Alt, or the Outlines toggle, outlines and names every
 * layer that is hard to see (pictures, shapes, particles; text shows itself) as before.
 *
 * stackLabels: each name sits in a corner of its layer's box, so layers that share a box (two
 * particle layers on the whole stage) would put their names on top of each other. It moves the later
 * ones along, one under the last, so every name can be read.
 */

/** A layer as stageMarks sees it: text shows itself, a group is drawn by its own rule (S-A07). */
export interface MarkLayer {
  readonly id: string;
  readonly kind: "text" | "group" | "other";
}

export interface MarkState {
  /** The chosen layer the inspector shows (the last one chosen), or null. */
  readonly primary: string | null;
  readonly selected: ReadonlySet<string>;
  /** The layer under the pointer, or null. */
  readonly hovered: string | null;
  /** Alt is held or Outlines is on. */
  readonly all: boolean;
}

export interface StageMarks {
  /** Dashed outlines, for layers that are not chosen (a chosen layer always has its solid one, with handles). */
  readonly outlines: ReadonlySet<string>;
  /** Layers whose names are drawn. */
  readonly names: ReadonlySet<string>;
}

export function stageMarks(layers: readonly MarkLayer[], s: MarkState): StageMarks {
  const outlines = new Set<string>();
  const names = new Set<string>();
  for (const layer of layers) {
    if (layer.kind === "group") continue;
    const chosen = s.selected.has(layer.id);
    const hard = s.all && layer.kind !== "text";
    if (!chosen && (hard || layer.id === s.hovered)) outlines.add(layer.id);
    if (layer.id === s.primary || layer.id === s.hovered || hard || (s.all && chosen)) names.add(layer.id);
  }
  return { outlines, names };
}

/** A name as drawn, in CSS px on the stage, before it is moved. */
export interface LabelPlace {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Which way the name moves to make room: 1 down (a name at the top of its box), -1 up (at the bottom). */
  readonly dir: 1 | -1;
}

/**
 * How far (px, in each name's own direction) each name moves so that no two overlap. Names keep
 * their order: the first stays where it is and each later one moves just past any it would cover,
 * so selecting a layer never makes the names jump. Names that overlap nothing are not in the map.
 */
export function stackLabels(labels: readonly LabelPlace[], gap = 2): Map<string, number> {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const out = new Map<string, number>();
  for (const label of labels) {
    let offset = 0;
    // Each move clears one name for good, so this ends within labels.length moves.
    for (let tries = 0; tries <= placed.length; tries++) {
      const top = label.y + label.dir * offset;
      const hit = placed.find((p) => label.x < p.x + p.w && p.x < label.x + label.w && top < p.y + p.h && p.y < top + label.h);
      if (!hit) break;
      offset = label.dir === 1 ? hit.y + hit.h + gap - label.y : label.y - (hit.y - gap - label.h);
    }
    placed.push({ x: label.x, y: label.y + label.dir * offset, w: label.w, h: label.h });
    if (offset !== 0) out.set(label.id, offset);
  }
  return out;
}
