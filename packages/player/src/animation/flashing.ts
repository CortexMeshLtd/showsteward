/**
 * The flashing check (mock-ups S-A08 "No strong flashing found" and "We'll warn you here if a
 * change flashes more than three times a second", S-A12's checks). Pure: it reads the document's
 * timeline (sample.ts, so "Reduce flashing" is applied exactly as the page plays it) and needs no
 * page.
 *
 * Based on WCAG 2.3.1 (Three Flashes or Below Threshold):
 * - A transition is a change in relative luminance of at least 0.1 (FLASH_LUMINANCE_STEP) between a
 *   high and a low; a flash is a pair of opposing transitions. More than three flashes in any one
 *   second is too many.
 * - A red flash: a saturated red (red at least 80% of R+G+B) whose (R - G - B) x 320 changes by
 *   more than 20 counts too, however small its luminance change.
 * - It is strong (a real risk) when the flashing area together is more than a quarter of a 10°
 *   field of view: 341 x 256 px on a 1024 x 768 screen, scaled to the stage (about 57,500 px² at
 *   1920 x 1080).
 *
 * What it cannot see, so it assumes the worst:
 * - The scene behind the overlay: a layer is compared with the most different background (black
 *   behind light colours, white behind dark), so an opacity change counts fully.
 * - The pixels of pictures and videos: each is taken to be as bright as possible.
 * - Area: a layer's painted area is estimated from its box (text covers about a third of its box;
 *   an outline only its stroke; a glow a band around the box as wide as its size).
 * Particle layers are not checked (each particle is small and soft); they are listed in notChecked.
 */
import {
  colourChannels,
  MARQUEE_THEME_COLOURS,
  relativeLuminance,
  resolveColour,
  type AnimationDocument,
  type Colour,
  type GroupLayer,
  type Paint,
  type ThemeColours,
  type VisualLayer,
} from "@showsteward/protocol";
import { sampleLayer } from "./sample.js";

/** Smallest luminance change that counts as a transition. */
export const FLASH_LUMINANCE_STEP = 0.1;
/** Smallest change in (R - G - B) x 320 of a saturated red that counts as a red transition. */
export const RED_FLASH_STEP = 20;
/** More flashes than this in one second is too many. */
export const MAX_FLASHES_PER_SECOND = 3;
/** How often the timeline is sampled, ms (60 a second, as the page draws). */
const STEP_MS = 1000 / 60;
/** Share of a text box its letters cover. */
const TEXT_COVER = 0.33;

export interface FlashFinding {
  /** When the flashing starts and ends, ms. */
  readonly start: number;
  readonly end: number;
  /** The most flashes in any one second in that time. */
  readonly flashesPerSecond: number;
  /** The layers that flash then, by id. */
  readonly layers: readonly string[];
  /** Their flashing area together, stage px². */
  readonly area: number;
  /** "red": a saturated red flash; "general": a change in brightness. */
  readonly kind: "general" | "red";
  /** The area is over the limit: this is the strong flashing to warn about. */
  readonly strong: boolean;
}

export interface FlashCheck {
  /** No strong flashing found (S-A08). */
  readonly ok: boolean;
  /** Every time something flashes more than three times a second, strong or not, in time order. */
  readonly findings: readonly FlashFinding[];
  /** The area limit for this stage, px². */
  readonly limitArea: number;
  /** Layers the check cannot see into (particles), by id. */
  readonly notChecked: readonly string[];
}

/** A quarter of a 10° field (341 x 256 px at 1024 x 768), scaled to a stage. */
export function flashAreaLimit(stage: { width: number; height: number }): number {
  return 0.25 * ((341 * stage.width) / 1024) * ((256 * stage.height) / 768);
}

/** Something on the stage whose brightness can change: a layer's body or its glow. */
interface Source {
  readonly layer: string;
  /** Brightness against the worst background, 0 to 1, at full opacity. */
  readonly contrast: number;
  /** (R - G - B) x 320 at full opacity, for a saturated red; 0 otherwise. */
  readonly red: number;
  /** Painted area at scale 1, px². */
  readonly area: number;
  /** How strongly it shows at one moment, 0 to 1 (opacity, glow), and its scale's area factor. */
  readonly at: (t: number) => { strength: number; scale: number };
}

const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** Contrast against the worst background, and the red value, of one colour (its own opacity included). */
function colourFacts(hex: string): { contrast: number; red: number } {
  const [r, g, b, a] = colourChannels(hex);
  const L = relativeLuminance(hex);
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  const saturatedRed = R + G + B > 0 && R / (R + G + B) >= 0.8;
  return { contrast: Math.max(L, 1 - L) * a, red: saturatedRed ? Math.max(0, R - G - B) * 320 * a : 0 };
}

/** The most flash-prone colour of a paint: its most contrasting stop. */
function paintFacts(paint: Paint, theme: ThemeColours): { contrast: number; red: number } {
  const colours = paint.kind === "solid" ? [paint.colour] : paint.stops.map((s) => s.colour);
  return colours
    .map((c) => colourFacts(resolveColour(c, theme)))
    .reduce((a, b) => ({ contrast: Math.max(a.contrast, b.contrast), red: Math.max(a.red, b.red) }));
}

function sourcesOf(layer: VisualLayer, group: GroupLayer | null, doc: AnimationDocument, theme: ThemeColours): Source[] {
  const colour = (c: Colour) => colourFacts(resolveColour(c, theme));
  const box = layer.width * layer.height;
  let body: { contrast: number; red: number; area: number } | null = null;
  switch (layer.type) {
    case "text":
      body = { ...colour(layer.colour), area: box * TEXT_COVER };
      break;
    case "shape":
      if (layer.shape === "line") body = layer.stroke ? { ...colour(layer.stroke.colour), area: layer.width * layer.stroke.width } : null;
      else if (layer.fill) body = { ...paintFacts(layer.fill, theme), area: layer.shape === "ellipse" ? (box * Math.PI) / 4 : box };
      else if (layer.stroke) body = { ...colour(layer.stroke.colour), area: 2 * (layer.width + layer.height) * layer.stroke.width };
      break;
    case "image":
    case "animated-image":
    case "video":
      body = { contrast: 1, red: 0, area: box };
      break;
    case "group":
    case "particles":
      body = null;
  }
  const frame = (t: number) => {
    const own = sampleLayer(layer, t, doc);
    const outer = group ? sampleLayer(group, t, doc) : null;
    const shown = own.visible && (outer?.visible ?? true);
    const opacity = shown ? own.opacity * (outer?.opacity ?? 1) : 0;
    const scale = Math.abs(own.scale[0] * own.scale[1] * (outer ? outer.scale[0] * outer.scale[1] : 1));
    return { own, opacity, scale };
  };
  const sources: Source[] = [];
  if (body && body.area > 0) {
    sources.push({
      layer: layer.id,
      contrast: body.contrast,
      red: body.red,
      area: body.area,
      at: (t) => {
        const f = frame(t);
        return { strength: f.opacity, scale: f.scale };
      },
    });
  }
  if (layer.tracks.glow) {
    const facts = colour(layer.glowStyle.colour);
    const band = 2 * (layer.width + layer.height) * layer.glowStyle.size;
    sources.push({
      layer: layer.id,
      contrast: facts.contrast,
      red: facts.red,
      area: band,
      at: (t) => {
        const f = frame(t);
        return { strength: f.opacity * f.own.glow, scale: f.scale };
      },
    });
  }
  return sources;
}

/** Times at which the signal changes direction by at least `step` (hysteresis, so wobbles below the step do not count). */
function transitions(values: readonly number[], step: number, times: readonly number[]): number[] {
  const out: number[] = [];
  let dir = 0;
  let low = values[0] ?? 0;
  let high = low;
  let extreme = low;
  values.forEach((v, i) => {
    const t = times[i] ?? 0;
    if (dir === 0) {
      low = Math.min(low, v);
      high = Math.max(high, v);
      if (v - low >= step) [dir, extreme] = [1, v];
      else if (high - v >= step) [dir, extreme] = [-1, v];
      if (dir !== 0) out.push(t);
    } else if (dir > 0) {
      if (v > extreme) extreme = v;
      else if (extreme - v >= step) {
        [dir, extreme] = [-1, v];
        out.push(t);
      }
    } else if (v < extreme) extreme = v;
    else if (v - extreme >= step) {
      [dir, extreme] = [1, v];
      out.push(t);
    }
  });
  return out;
}

/** Stretches of time with more than MAX_FLASHES_PER_SECOND flashes in some second, and the most in one second. */
function tooFast(times: readonly number[]): { start: number; end: number; flashes: number }[] {
  const spans: { start: number; end: number; flashes: number }[] = [];
  let j = 0;
  for (let i = 0; i < times.length; i++) {
    const from = times[i] as number;
    if (j < i) j = i;
    while (j + 1 < times.length && (times[j + 1] as number) < from + 1000) j++;
    const flashes = Math.floor((j - i + 1) / 2);
    if (flashes <= MAX_FLASHES_PER_SECOND) continue;
    const end = times[j] as number;
    const last = spans[spans.length - 1];
    if (last && from <= last.end) {
      last.end = Math.max(last.end, end);
      last.flashes = Math.max(last.flashes, flashes);
    } else spans.push({ start: from, end, flashes });
  }
  return spans;
}

/** Checks a document for flashing. Theme colours are taken from `theme` (default: the Marquee theme). */
export function checkFlashing(doc: AnimationDocument, theme: ThemeColours = MARQUEE_THEME_COLOURS): FlashCheck {
  const limitArea = flashAreaLimit(doc.stage);
  const notChecked: string[] = [];
  const sources: Source[] = [];
  const visit = (layer: VisualLayer, group: GroupLayer | null) => {
    if (layer.hidden) return;
    if (layer.type === "particles") notChecked.push(layer.id);
    sources.push(...sourcesOf(layer, group, doc, theme));
    if (layer.type === "group") for (const child of layer.children) if (child.type !== "sound") visit(child, layer);
  };
  for (const layer of doc.layers) if (layer.type !== "sound") visit(layer, null);

  const times: number[] = [];
  for (let t = 0; t <= doc.durationMs; t += STEP_MS) times.push(t);
  const spans: { kind: FlashFinding["kind"]; layer: string; area: number; start: number; end: number; flashes: number }[] = [];
  for (const source of sources) {
    const frames = times.map((t) => source.at(t));
    const area = source.area * Math.max(...frames.map((f) => f.scale));
    // A layer that grows from nothing flashes its area: brightness at a point it covers follows its scale.
    const cover = (f: { strength: number; scale: number }) => f.strength * (area > 0 ? Math.min(1, (source.area * f.scale) / area) : 0);
    const general = tooFast(
      transitions(
        frames.map((f) => cover(f) * source.contrast),
        FLASH_LUMINANCE_STEP,
        times,
      ),
    );
    for (const span of general) spans.push({ kind: "general", layer: source.layer, area, ...span });
    if (source.red > 0) {
      const red = tooFast(
        transitions(
          frames.map((f) => cover(f) * source.red),
          RED_FLASH_STEP,
          times,
        ),
      );
      for (const span of red) spans.push({ kind: "red", layer: source.layer, area, ...span });
    }
  }

  // Flashing at the same time adds up: merge overlapping spans of each kind and add their areas.
  const findings: FlashFinding[] = [];
  for (const kind of ["general", "red"] as const) {
    const own = spans.filter((s) => s.kind === kind).sort((a, b) => a.start - b.start);
    let current: { start: number; end: number; flashes: number; areas: Map<string, number> } | null = null;
    const close = () => {
      if (!current) return;
      const area = Math.round([...current.areas.values()].reduce((a, b) => a + b, 0));
      findings.push({
        start: Math.round(current.start),
        end: Math.round(current.end),
        flashesPerSecond: current.flashes,
        layers: [...current.areas.keys()],
        area,
        kind,
        strong: area > limitArea,
      });
      current = null;
    };
    for (const span of own) {
      if (current && span.start <= current.end) {
        current.end = Math.max(current.end, span.end);
        current.flashes = Math.max(current.flashes, span.flashes);
        current.areas.set(span.layer, (current.areas.get(span.layer) ?? 0) + span.area);
      } else {
        close();
        current = { start: span.start, end: span.end, flashes: span.flashes, areas: new Map([[span.layer, span.area]]) };
      }
    }
    close();
  }
  findings.sort((a, b) => a.start - b.start);
  return { ok: !findings.some((f) => f.strong), findings, limitArea: Math.round(limitArea), notChecked };
}
