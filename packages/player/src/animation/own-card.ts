/**
 * Decision 37: "The Alerts part styles the card the alerts are drawn on." With a theme of the
 * streamer's own in use, an alert from one of the four built-in themed alert sets is drawn on the
 * theme's own card: the set's card shapes (its frame, bulbs, stitches, paper edge) give way to one
 * plain shape that player.css paints from the Alerts part (background, picture, border, corners,
 * shadow; `.ss-stage[data-own-theme]`), and its words take the part's colours, font and size. Every
 * movement, particle and sound of the animation stays as it is. The streamer's own animations are
 * never changed ("Your own animations keep their own look").
 *
 * Pure: a new document is made, the one from the library is never touched.
 */
import {
  ALERT_CARD_LAYERS,
  OVERLAY_THEME_IDS,
  OWN_THEME_FONTS,
  OWN_THEME_RANGES,
  shapeLayerSchema,
  type AnimationDocument,
  type FontFaceRef,
  type GroupLayer,
  type LeafLayer,
  type OwnThemeFont,
  type TextLayer,
} from "@showsteward/protocol";

/** The shape player.css paints the Alerts part on. */
export const OWN_CARD_LAYER = "ss-theme-card";

/** The animation stage's `ownCard` prop (the Core's theme.ts puts it there). */
export interface OwnCardStyle {
  readonly text: string;
  readonly accent: string;
  readonly font: OwnThemeFont;
  /** Per cent. */
  readonly size: number;
  readonly ownFont: { readonly asset: string; readonly family: string } | null;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const ASSET = /^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/;

/** The prop, checked; null when it is absent or not right (the set's own card is drawn then). */
export function parseOwnCard(raw: unknown): OwnCardStyle | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const { text, accent, font, size, ownFont } = r;
  if (typeof text !== "string" || !HEX.test(text) || typeof accent !== "string" || !HEX.test(accent)) return null;
  if (typeof font !== "string" || !(OWN_THEME_FONTS as readonly string[]).includes(font)) return null;
  if (typeof size !== "number" || !Number.isInteger(size) || size < OWN_THEME_RANGES.size.min || size > OWN_THEME_RANGES.size.max) return null;
  let own: OwnCardStyle["ownFont"] = null;
  if (ownFont !== null && ownFont !== undefined) {
    const o = ownFont as Record<string, unknown>;
    if (typeof o.asset !== "string" || !ASSET.test(o.asset) || typeof o.family !== "string" || o.family.length === 0 || o.family.length > 120) return null;
    own = { asset: o.asset, family: o.family };
  }
  return { text: text.toLowerCase(), accent: accent.toLowerCase(), font: font as OwnThemeFont, size, ownFont: own };
}

/** The font an animation's text layer is given for a part's font. */
export function ownCardFace(font: OwnThemeFont, ownFont: OwnCardStyle["ownFont"]): FontFaceRef {
  switch (font) {
    case "bungee":
      return { kind: "built-in", id: "bungee" };
    case "system":
      return { kind: "system", family: "Segoe UI" };
    case "condensed":
      return { kind: "system", family: "Bahnschrift SemiCondensed" };
    case "typewriter":
      return { kind: "system", family: "Courier New" };
    case "own":
      return ownFont ? { kind: "asset", asset: ownFont.asset, family: ownFont.family } : { kind: "built-in", id: "nunito" };
    default:
      // Nunito, and Rounded (the bundled Nunito is ShowSteward's rounded face on every computer).
      return { kind: "built-in", id: "nunito" };
  }
}

const CARD_WORDS = new Set<string>(Object.values(ALERT_CARD_LAYERS));
const r2 = (v: number): number => Math.round(v * 100) / 100;

function restyleWords(layer: TextLayer, style: OwnCardStyle): TextLayer {
  const k = style.size / 100;
  const label = layer.id === ALERT_CARD_LAYERS.main;
  const colour = label ? style.accent : style.text;
  const { slant: _slant, ...font } = layer.font;
  void _slant;
  return {
    ...layer,
    colour,
    shadow: null,
    outline: null,
    font: { ...font, face: ownCardFace(style.font, style.ownFont), italic: false, size: Math.min(r2(layer.font.size * k), 1000) },
    icon: layer.icon ? { ...layer.icon, size: Math.min(r2(layer.icon.size * k), 400), colour } : null,
  };
}

/** Whether a document is one of the built-in themed alert sets' (the only ones an own theme restyles). */
export function isThemedSetDocument(doc: AnimationDocument): boolean {
  return doc.set !== undefined && (OVERLAY_THEME_IDS as readonly string[]).includes(doc.set);
}

/** The document drawn on the theme's own card; the same document when it is not one of the themed sets'. */
export function restyleAlertCard(doc: AnimationDocument, style: OwnCardStyle): AnimationDocument {
  if (!isThemedSetDocument(doc)) return doc;
  let changed = false;
  const layers = doc.layers.map((layer) => {
    if (layer.type !== "group" || !layer.children.some((c) => CARD_WORDS.has(c.id) && c.type === "text")) return layer;
    changed = true;
    const isCard = layer.children.some((c) => c.id === ALERT_CARD_LAYERS.title);
    const children: LeafLayer[] = [];
    for (const child of layer.children) {
      if (child.type === "text" && CARD_WORDS.has(child.id)) children.push(restyleWords(child, style));
      else if (isCard && "attach" in child && child.attach !== null && child.type !== "text") continue;
      else children.push(child);
    }
    if (isCard) {
      children.push(
        shapeLayerSchema.parse({
          type: "shape",
          id: OWN_CARD_LAYER,
          name: "Theme card",
          shape: "rect",
          x: layer.width / 2,
          y: layer.height / 2,
          width: layer.width,
          height: layer.height,
          attach: { to: "group", inset: 0 },
        }),
      );
    }
    return { ...layer, children } satisfies GroupLayer;
  });
  return changed ? { ...doc, layers } : doc;
}
