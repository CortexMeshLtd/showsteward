/**
 * The commands S-A10 runs (editor-store.ts: each can be undone; typing and slider drags coalesce),
 * and S-A05's "Match my theme". Pure, so they are tested alone (text-format.unit.test.ts).
 *
 * Fonts: a font is a FontChoice, built in, on this computer, or one of the streamer's own files
 * (text-fonts.ts lists them). Choosing one keeps the weight when the font has it, else takes the
 * nearest weight it has ("only the weights the font has").
 *
 * Colours: written out ("#ffffff"), or a theme colour ({ theme: "text" }) that follows the overlay's
 * theme (animation-look.ts). "Match my theme" turns every written-out colour that is one of the
 * theme's into that theme colour, so the animation changes with the theme; other colours stay.
 */
import { spell } from "@showsteward/ui";
import {
  ANIMATION_LIMITS,
  matchThemeColour,
  MARQUEE_THEME_COLOURS,
  type AnimationDocument,
  type AnimationLayer,
  type ColourValue,
  type FontFaceRef,
  type Paint,
  type TextLayer,
  type ThemeColours,
} from "@showsteward/protocol";
import { applyPreset, presetTracks } from "@showsteward/player";
import { patchDocument, patchLayer } from "../editor-commands.js";
import { layerRows, updateLayer } from "../editor-model.js";
import type { EditorCommand } from "../editor-store.js";
import { nearestWeight, withCountForms } from "./text-format.js";

type Colour = TextLayer["colour"];

/** A change to a text layer; any other layer is left alone. */
function patchText(name: string, id: string, change: (layer: TextLayer) => TextLayer, coalesce?: string): EditorCommand {
  return patchLayer(name, id, (layer) => (layer.type === "text" ? change(layer) : layer), coalesce);
}

const round = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;
const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));

// ---------- fonts ----------

/** A font in S-A10's menu. */
export interface FontChoice {
  /** "built-in:bungee", "system:Segoe UI", "asset:<id>". */
  readonly key: string;
  readonly face: FontFaceRef;
  /** "Bungee", "Segoe UI", "BlockyCraft". */
  readonly label: string;
  readonly group: "built-in" | "system" | "mine";
  /** The weights it has, lightest first. */
  readonly weights: readonly number[];
  /**
   * It has italics of its own; false when it has none (Bungee, one of the streamer's own files), so
   * Italic is dimmed and its text stays upright; null when that is not known here.
   */
  readonly italic: boolean | null;
  /** A font file of the streamer's own: its name in the media library ("rocket-display-heavy.ttf"), shown as a tooltip. */
  readonly fileName?: string;
}

export function faceKey(face: FontFaceRef): string {
  return face.kind === "built-in" ? `built-in:${face.id}` : face.kind === "system" ? `system:${face.family}` : `asset:${face.asset}`;
}

const sameFace = (a: FontFaceRef, b: FontFaceRef): boolean =>
  faceKey(a) === faceKey(b) && (a.kind !== "asset" || (b.kind === "asset" && a.family === b.family));

/** A font with no italic of its own takes the text upright. */
export function setFont(id: string, choice: Pick<FontChoice, "face" | "weights"> & Partial<Pick<FontChoice, "italic">>): EditorCommand {
  return patchText("Change font", id, (layer) => {
    const weight = choice.weights.includes(layer.font.weight) ? layer.font.weight : nearestWeight(choice.weights, layer.font.weight);
    const italic = layer.font.italic && choice.italic !== false;
    if (sameFace(layer.font.face, choice.face) && weight === layer.font.weight && italic === layer.font.italic) return layer;
    return { ...layer, font: { ...layer.font, face: choice.face, weight, italic } };
  });
}

export function setFontSize(id: string, size: number): EditorCommand {
  const v = round(clamp(size, 4, ANIMATION_LIMITS.maxFontSize), 1);
  return patchText("Change text size", id, (layer) => (layer.font.size === v ? layer : { ...layer, font: { ...layer.font, size: v } }), `font-size:${id}`);
}

export function setWeight(id: string, weight: number): EditorCommand {
  const v = Math.round(clamp(weight, 100, 900));
  return patchText("Change weight", id, (layer) => (layer.font.weight === v ? layer : { ...layer, font: { ...layer.font, weight: v } }));
}

export function setItalic(id: string, italic: boolean): EditorCommand {
  return patchText(italic ? "Make italic" : "Make upright", id, (layer) =>
    layer.font.italic === italic ? layer : { ...layer, font: { ...layer.font, italic } },
  );
}

/**
 * How far the letters lean, degrees (-20 to 20; positive leans right, like italic). Works for any
 * font, Bungee included. Upright leaves no slant in the document, so it reads as it did before Slant.
 */
export function setSlant(id: string, degrees: number): EditorCommand {
  const v = round(clamp(degrees, -ANIMATION_LIMITS.maxTextSlant, ANIMATION_LIMITS.maxTextSlant), 1);
  return patchText(
    "Change slant",
    id,
    (layer) => {
      if ((layer.font.slant ?? 0) === v) return layer;
      const { slant: _old, ...font } = layer.font;
      return { ...layer, font: v === 0 ? font : { ...font, slant: v } };
    },
    `slant:${id}`,
  );
}

/** Extra space between letters, em (-0.5 to 2). */
export function setLetterSpacing(id: string, em: number): EditorCommand {
  const v = round(clamp(em, -0.5, 2), 2);
  return patchText(
    "Change letter spacing",
    id,
    (layer) => (layer.font.letterSpacing === v ? layer : { ...layer, font: { ...layer.font, letterSpacing: v } }),
    `letter-spacing:${id}`,
  );
}

/** The height of a line against the size (0.5 to 3). */
export function setLineHeight(id: string, ratio: number): EditorCommand {
  const v = round(clamp(ratio, 0.5, 3), 2);
  return patchText(
    "Change line height",
    id,
    (layer) => (layer.font.lineHeight === v ? layer : { ...layer, font: { ...layer.font, lineHeight: v } }),
    `line-height:${id}`,
  );
}

// ---------- look ----------

const sameColour = (a: ColourValue, b: ColourValue): boolean => JSON.stringify(a) === JSON.stringify(b);

export function setTextColour(id: string, colour: Colour): EditorCommand {
  return patchText(spell("Change text colour"), id, (layer) => (sameColour(layer.colour, colour) ? layer : { ...layer, colour }), `text-colour:${id}`);
}

export function setAlign(id: string, align: TextLayer["align"]): EditorCommand {
  return patchText("Change alignment", id, (layer) => (layer.align === align ? layer : { ...layer, align }));
}

export function setCase(id: string, textCase: TextLayer["case"]): EditorCommand {
  return patchText(textCase === "upper" ? "Show in capitals" : "Show as typed", id, (layer) =>
    layer.case === textCase ? layer : { ...layer, case: textCase },
  );
}

/** S-A10's outline when it is first switched on: the theme's card colour, 4 px. */
export const DEFAULT_OUTLINE = {
  colour: { theme: "card" } as Colour,
  width: 4,
};
/** S-A10's shadow when it is first switched on: soft and below. */
export const DEFAULT_SHADOW = {
  colour: "#000000a0" as Colour,
  blur: 12,
  offsetX: 0,
  offsetY: 4,
};

export function setOutline(id: string, outline: TextLayer["outline"]): EditorCommand {
  const clean = outline ? { colour: outline.colour, width: round(clamp(outline.width, 0, 40), 1) } : null;
  const name = clean === null ? "Remove outline" : "Change outline";
  return patchText(
    name,
    id,
    (layer) => (JSON.stringify(layer.outline) === JSON.stringify(clean) ? layer : { ...layer, outline: clean }),
    clean ? `outline:${id}` : undefined,
  );
}

/** The shadow's one slider: how soft and far it is (0 to 60). The offset follows the softness. */
export function shadowOf(amount: number, colour: Colour = DEFAULT_SHADOW.colour): NonNullable<TextLayer["shadow"]> {
  const blur = Math.round(clamp(amount, 0, 60));
  return { colour, blur, offsetX: 0, offsetY: Math.round(blur / 3) };
}

export function setShadow(id: string, shadow: TextLayer["shadow"]): EditorCommand {
  const name = shadow === null ? "Remove shadow" : "Change shadow";
  return patchText(
    name,
    id,
    (layer) => (JSON.stringify(layer.shadow) === JSON.stringify(shadow) ? layer : { ...layer, shadow }),
    shadow ? `shadow:${id}` : undefined,
  );
}

// ---------- long words ----------

export function setOverflow(id: string, overflow: TextLayer["overflow"]): EditorCommand {
  const words = {
    shrink: "Shrink to fit",
    wrap: "Wrap onto more lines",
    ellipsis: 'Cut off with "…"',
  } as const;
  return patchText(words[overflow], id, (layer) => (layer.overflow === overflow ? layer : { ...layer, overflow }));
}

export function setMaxLines(id: string, lines: number): EditorCommand {
  const v = Math.round(clamp(lines, 1, 10));
  return patchText("Change most lines", id, (layer) => (layer.maxLines === v ? layer : { ...layer, maxLines: v }));
}

/**
 * Grow the card with the words (the group fits its content and places this line), or let the line
 * keep its own box. Only inside a group that fits its content; a line that flows has no position
 * keyframes or attachment of its own (the document's rule).
 */
export function setFlow(id: string, flow: boolean): EditorCommand {
  return patchDocument(flow ? "Grow the card with the words" : "Keep the text's own box", (doc) =>
    updateLayer(doc, id, (layer, parent) => {
      if (layer.type !== "text" || layer.flow === flow) return layer;
      if (flow) {
        if (!parent?.fit) return layer;
        const tracks = { ...layer.tracks };
        delete tracks.position;
        delete tracks.anchor;
        // A Slide or Bounce it had is made again, to move it from where the group puts it (the offset track).
        const flowing: TextLayer = { ...layer, flow: true, attach: null, tracks };
        return layer.presets.reduce((out, use) => (presetTracks(out, use).includes("offset") ? applyPreset(out, use) : out), flowing);
      }
      return { ...layer, flow: false };
    }),
  );
}

/** The widest a card that fits its words may grow, stage px (inside it, the padding). */
export function setCardMaxWidth(groupId: string, width: number): EditorCommand {
  return patchLayer(
    "Change the card's widest",
    groupId,
    (layer) => {
      if (layer.type !== "group" || !layer.fit) return layer;
      const room = layer.fit.padding.left + layer.fit.padding.right;
      const v = Math.round(clamp(width, Math.max(room + 1, layer.fit.minWidth), ANIMATION_LIMITS.maxCoordinate));
      return layer.fit.maxWidth === v ? layer : { ...layer, fit: { ...layer.fit, maxWidth: v } };
    },
    `card-width:${groupId}`,
  );
}

// ---------- words ----------

/** S-A10's count editor: how a number variable reads, or the plain number again (null). */
export function setCountForms(id: string, name: string, forms: { one: string; other: string } | null): EditorCommand {
  return patchText(
    forms ? "Change how a number reads" : "Show the plain number",
    id,
    (layer) => {
      const text = withCountForms(layer.text, name, forms);
      return text === null || text === layer.text ? layer : { ...layer, text };
    },
    forms ? `count:${id}:${name}` : undefined,
  );
}

// ---------- samples ----------

export function setSample(name: string, value: string): EditorCommand {
  const v = value.replace(/[\r\n]+/g, " ").slice(0, ANIMATION_LIMITS.maxVariableLength);
  return patchDocument(
    "Change sample value",
    (doc) => {
      if (doc.samples[name] === v) return null;
      if (!(name in doc.samples) && Object.keys(doc.samples).length >= ANIMATION_LIMITS.maxSamples) return null;
      return { ...doc, samples: { ...doc.samples, [name]: v } };
    },
    `sample:${name}`,
  );
}

/** Several samples at once ("Try it with", "Reset"); `replace` drops the others. */
export function setSamples(name: string, values: Readonly<Record<string, string>>, replace = false): EditorCommand {
  return patchDocument(name, (doc) => {
    const samples = { ...(replace ? {} : doc.samples), ...values };
    const keys = Object.keys(samples);
    if (keys.length > ANIMATION_LIMITS.maxSamples) return null;
    const same = keys.length === Object.keys(doc.samples).length && keys.every((k) => doc.samples[k] === samples[k]);
    return same ? null : { ...doc, samples };
  });
}

// ---------- Match my theme (S-A05) ----------

/** Every colour in a layer, changed by `fn`. */
function recolourLayer(layer: AnimationLayer, fn: (c: Colour) => Colour): AnimationLayer {
  const paint = (p: Paint): Paint =>
    p.kind === "solid" ? { ...p, colour: fn(p.colour) } : { ...p, stops: p.stops.map((s) => ({ ...s, colour: fn(s.colour) })) };
  if (layer.type === "sound") return layer;
  const glowStyle = { ...layer.glowStyle, colour: fn(layer.glowStyle.colour) };
  switch (layer.type) {
    case "text":
      return {
        ...layer,
        glowStyle,
        colour: fn(layer.colour),
        outline: layer.outline && {
          ...layer.outline,
          colour: fn(layer.outline.colour),
        },
        shadow: layer.shadow && {
          ...layer.shadow,
          colour: fn(layer.shadow.colour),
        },
        icon: layer.icon && (layer.icon.colour === undefined ? layer.icon : { ...layer.icon, colour: fn(layer.icon.colour) }),
      };
    case "shape":
      return {
        ...layer,
        glowStyle,
        fill: layer.fill && paint(layer.fill),
        stroke: layer.stroke && {
          ...layer.stroke,
          colour: fn(layer.stroke.colour),
        },
        glow: layer.glow && { ...layer.glow, colour: fn(layer.glow.colour) },
      };
    case "particles":
      return { ...layer, glowStyle, colours: layer.colours.map(fn) };
    case "group":
      return {
        ...layer,
        glowStyle,
        children: layer.children.map((c) => recolourLayer(c, fn) as typeof c),
      };
    default:
      return { ...layer, glowStyle };
  }
}

/** How many colours in a document follow the theme, and how many are written out. */
export function themeCount(doc: AnimationDocument): {
  theme: number;
  fixed: number;
} {
  let theme = 0;
  let fixed = 0;
  for (const { layer, parent } of layerRows(doc)) {
    if (parent) continue;
    recolourLayer(layer, (c) => {
      if (typeof c === "string") fixed++;
      else theme++;
      return c;
    });
  }
  return { theme, fixed };
}

/**
 * S-A05 "Match my theme": every written-out colour that is one of the theme's becomes that theme
 * colour (its own opacity kept), so it follows the overlay's theme. Returns the document and how
 * many colours changed; the same document when none did.
 */
export function matchTheme(doc: AnimationDocument, theme: ThemeColours = MARQUEE_THEME_COLOURS): { doc: AnimationDocument; changed: number } {
  let changed = 0;
  const fn = (c: Colour): Colour => {
    const next = matchThemeColour(c, theme);
    if (next !== c) changed++;
    return next;
  };
  const layers = doc.layers.map((l) => recolourLayer(l, fn));
  return changed === 0 ? { doc, changed } : { doc: { ...doc, layers }, changed };
}

export function matchThemeCommand(theme?: ThemeColours): EditorCommand {
  return patchDocument("Match my theme", (doc) => {
    const out = matchTheme(doc, theme);
    return out.changed === 0 ? null : out.doc;
  });
}
