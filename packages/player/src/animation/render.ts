/**
 * Builds an animation document's layers as DOM elements and hands their keyframes to the
 * browser's Web Animations engine (architecture section 5: no third-party animation library).
 *
 * Each visual layer is two elements:
 *   .ss-anim__layer  moves the anchor point to the layer's position (`translate`), and carries the
 *                    layer's on-show window as an opacity step;
 *   .ss-anim__box    the layer's box, offset so its anchor sits on that point, turned and scaled
 *                    around the anchor (`rotate`, `scale`, `transform-origin`), with its opacity
 *                    and its glow (`filter: drop-shadow`, which the compositor animates). The
 *                    offset track moves it from there (`translate`, applied before the turn and
 *                    the scale), so a layer its group places can still slide and bounce.
 * Every animated property is its own Animation with the document's duration, `fill: both`, and
 * keyframes at offset t / duration, so seeking every Animation to t shows exactly the frame that
 * sample.ts computes for t.
 *
 * Colours that name a theme role are resolved from the theme the player was given (read from the
 * page's --ss-* properties). Fonts are named by the family list the player gives for each face, so
 * a font file loaded through the FontFace API is used under its own name.
 *
 * Safety: a document reaches the page only as typed values. Text goes in with textContent; styles
 * are set one property at a time from validated numbers, colours and enums; icons are the
 * player's own path data; media addresses come from the asset resolver, never from the document.
 */
import {
  animationTextVariables,
  builtInFont,
  COUNTDOWN_VARIABLE,
  fontHasItalic,
  resolveColour,
  type AnimationDocument,
  type AnimationLayer,
  type Colour,
  type FontFaceRef,
  type GroupLayer,
  type Paint,
  type ParticleLayer,
  type ShapeLayer,
  type SoundLayer,
  type TextLayer,
  type ThemeColours,
  type VideoLayer,
  type VisualLayer,
} from "@showsteward/protocol";
import type { CardPlace } from "../looks/alert-cards.js";
import { cardScale, cardSize, fadesIn, holdsCard, isCardGroup } from "./card-look.js";
import type { ThemeCard } from "./theme-card.js";
import { cssEasing } from "./easing.js";
import { ICON_PATHS, ICON_STROKE, ICON_VIEWBOX } from "./icons.js";
import { arrivalEasing, layerWindow, type LayerWindow, type TrackFrame, type Vec } from "./sample.js";
import { fillText, isBlank, type Variables } from "./text.js";

/** The parts of a Web Animations `Animation` the player uses. */
export interface AnimationLike {
  currentTime: CSSNumberish | null;
  play(): void;
  pause(): void;
  cancel(): void;
}

/** element.animate, as a port so tests can record animations without a browser. */
export type Animate = (element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => AnimationLike;

export const domAnimate: Animate = (element, keyframes, options) => element.animate(keyframes, options);

/** Where an asset's file is served from. Null: not available (the layer is left out). */
export type AssetResolver = (asset: string) => string | null;

/** Default for the overlay page: the Core serves the asset store under /assets/. */
export const pageAssets: AssetResolver = (asset) => `/assets/${encodeURIComponent(asset)}`;

/** A layer whose playing is driven by the player's clock rather than by Web Animations. */
export type MediaCue =
  | { readonly kind: "video"; readonly layer: VideoLayer; readonly window: LayerWindow; readonly element: HTMLVideoElement }
  | {
      readonly kind: "particles";
      readonly layer: ParticleLayer;
      readonly window: LayerWindow;
      readonly host: HTMLElement;
      /** The layer's box in stage px; an attached layer's is known only after layout(). */
      readonly size: { width: number; height: number };
    }
  | { readonly kind: "sound"; readonly layer: SoundLayer; readonly window: LayerWindow; readonly src: string };

export interface RenderOptions {
  readonly doc: Document;
  readonly animation: AnimationDocument;
  readonly variables: Variables;
  /** New words for text layers, by layer id (an alert's lines); filled from the variables like the layer's own. */
  readonly text?: Readonly<Record<string, string>>;
  readonly assetUrl: AssetResolver;
  readonly animate: Animate;
  /** Colours for theme roles. */
  readonly theme: ThemeColours;
  /** The CSS font-family list for a text layer's face, fallbacks included. Default: its family name, then the system face. */
  readonly fontFamily?: (face: FontFaceRef) => string;
  /** Decision 91: the theme's HTML, in the place of the card's own layers. */
  readonly card?: ThemeCard | null;
  /**
   * Decision 72: the layer of an alert's own look, which moves as the card does, while the theme's card is there out of
   * sight (`uncover`). `still`: the look has a way in and out of its own, so it is only put where the card rests.
   */
  readonly look?: { readonly place: CardPlace; readonly still: boolean };
}

/** A box in stage pixels (inside a group: in the group's box). */
export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What laying out a text layer did (S-A10 "Shrunk to 62% to fit the box"). */
export interface TextFit {
  /** Its words' size against the layer's font size: 1 when not shrunk, at least 0.3. */
  readonly shrink: number;
  /** Its words still did not fit: too long even at the smallest size, cut with "…", or lines left out. */
  readonly overflowed: boolean;
  /** With overflow "wrap": lines past maxLines that were left out. */
  readonly clippedLines: number;
  /**
   * The most width its words may have at full size, px, and the width they need on one line at full
   * size: how many characters fit before it shrinks or wraps (S-10's fit guide, UX-062). Absent when
   * not measured (a wrapping layer that is not in a group that fits its content).
   */
  readonly room?: number;
  readonly needed?: number;
}

/** The result of layout: every placed layer's box at rest (anchor point and size, by layer id) and its text's fit. */
export interface Measured {
  /** x and y are where the anchor point sits; width and height the box. */
  readonly boxes: ReadonlyMap<string, Rect>;
  readonly texts: ReadonlyMap<string, TextFit>;
}

export interface Rendered {
  /** The stage: the document's size; the caller scales and places it. */
  readonly root: HTMLElement;
  readonly animations: AnimationLike[];
  readonly media: MediaCue[];
  /**
   * Measures the text: shrinks text too wide for its box (S-A10), sizes groups that fit their
   * content and the layers attached to them. Call when the root is in the page and its fonts have
   * loaded; the result does not depend on time, so seeking never changes it. Returns what it found.
   */
  layout(): Measured;
  /** New values for some variables (a countdown's next second). The words change in place: nothing is measured again, so a card keeps its size. */
  setVariables(values: Variables): void;
  /** Shows the theme's card in the look's place, as it is by now. */
  uncover(atOnce: boolean): void;
}

export const FONT_FALLBACK = '"Segoe UI", -apple-system, BlinkMacSystemFont, system-ui, sans-serif';

/** A face's family name, then the system face (what a page without loaded fonts uses). */
export function plainFontFamily(face: FontFaceRef): string {
  return `"${face.kind === "built-in" ? (builtInFont(face.id)?.family ?? face.id) : face.family}", ${FONT_FALLBACK}`;
}
const px = (v: number) => `${Math.round(v * 100) / 100}px`;

function paintCss(paint: Paint, colour: (c: Colour) => string): string {
  if (paint.kind === "solid") return colour(paint.colour);
  const stops = paint.stops.map((s) => `${colour(s.colour)} ${Math.round(s.at * 1000) / 10}%`).join(", ");
  return paint.kind === "linear" ? `linear-gradient(${paint.angle}deg, ${stops})` : `radial-gradient(closest-side, ${stops})`;
}

export function renderAnimation(options: RenderOptions): Rendered {
  const { doc, animation, assetUrl, animate, theme } = options;
  let { variables } = options;
  const colour = (c: Colour) => resolveColour(c, theme);
  const fontFamily = options.fontFamily ?? plainFontFamily;
  const overrides = options.text ?? {};
  /** A text layer's words: the play's, if it gives the layer new ones, or the layer's own. */
  const wordsOf = (layer: TextLayer): string => (Object.hasOwn(overrides, layer.id) ? (overrides[layer.id] ?? "") : layer.text);
  const duration = animation.durationMs;
  const animations: AnimationLike[] = [];
  const media: MediaCue[] = [];
  const shrinkers: (() => void)[] = [];
  /** Where each placed layer's anchor sits and its box, by id; layout() moves those it places. */
  const boxes = new Map<string, Rect>();
  const fits = new Map<string, TextFit>();
  /** Text layers' elements, for layout. */
  const texts = new Map<TextLayer, { box: HTMLElement; words: HTMLElement; iconSpace: number }>();
  const placed = new Map<VisualLayer, { outer: HTMLElement; box: HTMLElement }>();
  const particleSizes = new Map<ParticleLayer, { width: number; height: number }>();
  const groups: GroupLayer[] = [];

  const el = (tag: string, className: string): HTMLElement => {
    const node = doc.createElement(tag);
    node.className = className;
    return node;
  };
  const set = (node: Element, styles: Record<string, string>) => {
    const style = (node as HTMLElement).style;
    for (const [name, value] of Object.entries(styles)) style.setProperty(name, value);
  };

  /** One property's keyframes as a paused Animation spanning the whole document. */
  const track = <V>(node: Element, frames: readonly TrackFrame<V>[], css: (value: V) => Record<string, string>, softenHolds = false) => {
    const keyframes: Keyframe[] = [];
    const first = frames[0];
    const last = frames[frames.length - 1];
    if (!first || !last) return;
    if (first.t > 0) keyframes.push({ offset: 0, easing: "linear", ...css(first.value) });
    frames.forEach((frame, i) => {
      const easing = i + 1 < frames.length ? cssEasing(arrivalEasing(frames, i + 1, softenHolds)) : "linear";
      keyframes.push({ offset: frame.t / duration, easing, ...css(frame.value) });
    });
    if (last.t < duration) keyframes.push({ offset: 1, easing: "linear", ...css(last.value) });
    animations.push(animate(node, keyframes, { duration, fill: "both", easing: "linear" }));
  };

  /** The layer's on-show window, as an opacity step on its outer element. */
  const window = (node: Element, w: LayerWindow) => {
    if (w.start <= 0 && w.end >= duration) return;
    const keyframes: Keyframe[] = [];
    const point = (t: number, on: boolean) => keyframes.push({ offset: t / duration, opacity: on ? "1" : "0" });
    point(0, w.start <= 0);
    if (w.start > 0) {
      point(w.start, false);
      point(w.start, true);
    }
    if (w.end < duration) {
      point(w.end, true);
      point(w.end, false);
      point(duration, false);
    } else point(duration, true);
    animations.push(animate(node, keyframes, { duration, fill: "both", easing: "linear" }));
  };

  const translate = (v: Vec) => ({ translate: `${px(v[0])} ${px(v[1])}` });
  const anchorCss = (layer: { width: number; height: number }) => (v: Vec) => ({
    left: px(-v[0] * layer.width),
    top: px(-v[1] * layer.height),
    "transform-origin": `${px(v[0] * layer.width)} ${px(v[1] * layer.height)}`,
  });

  /** Puts a layer's anchor at (x, y) with a w x h box, where its tracks do not say otherwise. */
  const geometry = (layer: VisualLayer, x: number, y: number, w: number, h: number) => {
    const nodes = placed.get(layer);
    if (!nodes) return;
    boxes.set(layer.id, { x, y, width: w, height: h });
    set(nodes.box, { width: px(w), height: px(h) });
    if (!layer.tracks.position) set(nodes.outer, translate([x, y]));
    if (!layer.tracks.anchor) set(nodes.box, anchorCss({ width: w, height: h })(layer.anchor));
  };

  /** A shape's own glow, which the glow track adds to (both are drop-shadows on the box). */
  const ownGlow = (layer: VisualLayer): string | null =>
    layer.type === "shape" && layer.shape !== "line" && layer.glow ? `drop-shadow(0 0 ${px(layer.glow.blur)} ${colour(layer.glow.colour)})` : null;

  /** The glow track at strength s: glowStyle's reach and colour, both scaled by s. */
  const glowCss = (layer: VisualLayer) => {
    const base = colour(layer.glowStyle.colour);
    const alpha = base.length === 9 ? parseInt(base.slice(7, 9), 16) / 255 : 1;
    const own = ownGlow(layer);
    return (s: number) => {
      const a = Math.round(Math.min(1, Math.max(0, alpha * s)) * 255)
        .toString(16)
        .padStart(2, "0");
      const glow = `drop-shadow(0 0 ${px(layer.glowStyle.size * s)} ${base.slice(0, 7)}${a})`;
      return { filter: own ? `${own} ${glow}` : glow };
    };
  };

  const placeLayer = (layer: VisualLayer, outer: HTMLElement, box: HTMLElement) => {
    boxes.set(layer.id, { x: layer.x, y: layer.y, width: layer.width, height: layer.height });
    move(layer, outer, box, layer);
    const t = layer.tracks;
    // Softened like opacity: with "Reduce flashing" on, a sudden glow step becomes a short fade.
    if (t.glow) track(box, t.glow, glowCss(layer), animation.reduceFlashing);
  };

  /** Where a layer is, its size and how it moves, on these two elements. */
  const move = (layer: VisualLayer, outer: HTMLElement, box: HTMLElement, size: { width: number; height: number }) => {
    const t = layer.tracks;
    set(box, { width: px(size.width), height: px(size.height) });
    if (t.position) track<Vec>(outer, t.position, translate);
    else set(outer, translate([layer.x, layer.y]));
    if (t.anchor) track<Vec>(box, t.anchor, anchorCss(size));
    else set(box, anchorCss(size)(layer.anchor));
    if (t.rotation) track(box, t.rotation, (v: number) => ({ rotate: `${v}deg` }));
    else set(box, { rotate: `${layer.rotation}deg` });
    if (t.scale) track<Vec>(box, t.scale, (v) => ({ scale: `${v[0]} ${v[1]}` }));
    else set(box, { scale: `${layer.scale[0]} ${layer.scale[1]}` });
    if (t.opacity) track(box, t.opacity, (v: number) => ({ opacity: String(v) }), animation.reduceFlashing);
    else set(box, { opacity: String(layer.opacity) });
    if (t.offset) track<Vec>(box, t.offset, translate);
    window(outer, layerWindow(layer, duration));
  };

  /** One that only stands where the layer rests: what is in it comes and goes by itself. */
  const rest = (layer: VisualLayer, outer: HTMLElement, box: HTMLElement, size: { width: number; height: number }) => {
    set(box, { width: px(size.width), height: px(size.height), ...anchorCss(size)(layer.anchor), rotate: `${layer.rotation}deg` });
    set(outer, translate([layer.x, layer.y]));
  };

  /** The theme's HTML where the card's group is, moved as the group is. */
  const themed = (card: ThemeCard, layer: GroupLayer, outer: HTMLElement, box: HTMLElement) => {
    const size = cardSize(card.scale);
    if (card.ownFrom === null) move(layer, outer, box, size);
    else {
      rest(layer, outer, box, size);
      window(outer, { start: card.ownFrom, end: duration });
    }
    boxes.set(layer.id, { x: layer.x, y: layer.y, ...size });
    card.draw(box);
  };

  /** The card's groups, each in a layer that hides it while a look is in its place. */
  const under: HTMLElement[] = [];
  const cover = (layer: GroupLayer, outer: HTMLElement): HTMLElement => {
    const { place, still } = options.look!;
    const hider = el("div", "ss-anim__layer ss-anim__under");
    hider.dataset.covered = "";
    hider.append(outer);
    under.push(hider);
    if (holdsCard(layer)) {
      const k = cardScale(animation, layer);
      const size = cardSize(k);
      for (const element of [place.outer, place.box]) element.removeAttribute("style");
      set(place.root, { width: px(animation.stage.width), height: px(animation.stage.height) });
      if (still) rest(layer, place.outer, place.box, size);
      else {
        move(layer, place.outer, place.box, size);
        const { fade, byLine } = fadesIn(layer);
        if (byLine) track(place.outer, fade, (v: number) => ({ opacity: String(v) }), animation.reduceFlashing);
      }
      set(place.box, { "--ss-look-scale": String(k) });
    }
    return hider;
  };

  const text = (layer: TextLayer, box: HTMLElement) => {
    const { font } = layer;
    box.classList.add("ss-anim__text");
    set(box, {
      color: colour(layer.colour),
      "font-family": fontFamily(font.face),
      "font-size": px(font.size),
      "font-weight": String(font.weight),
      // Never a slanted copy of the upright letters: a font with no italic of its own (Bungee) stays
      // upright, as the editor shows it. The browser may still make a weight a font lacks.
      "font-style": font.italic && fontHasItalic(font.face) !== false ? "italic" : "normal",
      "font-synthesis": "weight",
      "letter-spacing": `${font.letterSpacing}em`,
      "line-height": String(font.lineHeight),
      "text-transform": layer.case === "upper" ? "uppercase" : "none",
      "text-align": layer.align === "centre" ? "center" : layer.align,
      "justify-content": layer.align === "left" ? "flex-start" : layer.align === "right" ? "flex-end" : "center",
    });
    if (layer.outline) set(box, { "-webkit-text-stroke": `${px(layer.outline.width)} ${colour(layer.outline.colour)}`, "paint-order": "stroke fill" });
    if (layer.shadow)
      set(box, { "text-shadow": `${px(layer.shadow.offsetX)} ${px(layer.shadow.offsetY)} ${px(layer.shadow.blur)} ${colour(layer.shadow.colour)}` });
    let iconSpace = 0;
    if (layer.icon) {
      const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "ss-anim__icon");
      svg.setAttribute("viewBox", ICON_VIEWBOX);
      svg.setAttribute("aria-hidden", "true");
      set(svg, {
        width: px(layer.icon.size),
        height: px(layer.icon.size),
        "margin-right": px(layer.icon.gap),
        stroke: colour(layer.icon.colour ?? layer.colour),
        "stroke-width": String(ICON_STROKE),
      });
      const path = doc.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", ICON_PATHS[layer.icon.name]);
      svg.append(path);
      box.append(svg);
      iconSpace = layer.icon.size + layer.icon.gap;
    }
    const words = el("span", `ss-anim__words ss-anim__words--${layer.overflow}`);
    words.textContent = fillText(wordsOf(layer), variables);
    // Figures of one width, so the words beside a countdown do not shake each second.
    if (animationTextVariables(wordsOf(layer)).includes(COUNTDOWN_VARIABLE)) set(words, { "font-variant-numeric": "tabular-nums" });
    // Words in a right-to-left script (a name in Arabic or Hebrew) read and are cut from their own end (S-A10).
    words.setAttribute("dir", "auto");
    if (layer.overflow === "wrap") set(words, { "-webkit-line-clamp": String(layer.maxLines) });
    // Slant: the words are skewed about their middle, so the outline and shadow lean with the letters
    // and the box's glow follows them. A transform changes nothing laid out: the box, its handles and
    // the shrink-to-fit measurements stay where they are. The icon stays upright, as italic leaves it.
    if (font.slant) set(words, { transform: `skewX(${-font.slant}deg)` });
    box.append(words);
    texts.set(layer, { box, words, iconSpace });
    if (!layer.flow) {
      shrinkers.push(() => {
        const room = layer.width - iconSpace;
        if (layer.overflow === "shrink") return shrinkTo(layer, words, room, measured(words.scrollWidth));
        fitOf(layer, words, room, 1);
      });
    }
  };

  const shape = (layer: ShapeLayer, box: HTMLElement) => {
    box.classList.add("ss-anim__shape");
    if (layer.shape === "line") {
      const line = el("div", "ss-anim__line");
      const stroke = layer.stroke;
      if (stroke) set(line, { "border-top": `${px(stroke.width)} ${stroke.dash} ${colour(stroke.colour)}`, top: px(layer.height / 2 - stroke.width / 2) });
      if (layer.glow) set(line, { filter: `drop-shadow(0 0 ${px(layer.glow.blur)} ${colour(layer.glow.colour)})` });
      box.append(line);
      return;
    }
    set(box, { "border-radius": layer.shape === "ellipse" ? "50%" : px(layer.radius) });
    if (layer.fill) set(box, { background: paintCss(layer.fill, colour) });
    if (layer.stroke) set(box, { border: `${px(layer.stroke.width)} ${layer.stroke.dash} ${colour(layer.stroke.colour)}` });
    // A glow follows the painted shape (a dotted outline glows dot by dot, like bulbs).
    const own = ownGlow(layer);
    if (own) set(box, { filter: own });
  };

  const picture = (layer: VisualLayer & { asset: string; fit: string }, tag: "img" | "video"): HTMLElement | null => {
    const src = assetUrl(layer.asset);
    if (src === null) return null;
    const node = el(tag, `ss-anim__media`);
    set(node, { "object-fit": layer.fit });
    if (tag === "img") {
      (node as HTMLImageElement).alt = "";
      (node as HTMLImageElement).decoding = "async";
      (node as HTMLImageElement).draggable = false;
    }
    node.setAttribute("src", src);
    return node;
  };

  const build = (layer: AnimationLayer, parent: HTMLElement) => {
    if (layer.hidden) return;
    const w = layerWindow(layer, duration);
    if (layer.type === "sound") {
      const src = assetUrl(layer.asset);
      if (src !== null) media.push({ kind: "sound", layer, window: w, src });
      return;
    }
    // Hidden when its variables are all empty, or when it has no words at all (S-10: an empty second line is hidden).
    const card = parent === root && isCardGroup(layer) ? options.card : null;
    // All its words are in the theme's one card, also those the document has in a group apart.
    if (card && !holdsCard(layer)) return;
    if (layer.type === "text" && layer.hideWhenBlank && (isBlank(wordsOf(layer), variables) || fillText(wordsOf(layer), variables).trim() === "")) return;
    const outer = el("div", "ss-anim__layer");
    outer.dataset.layer = layer.id;
    outer.dataset.type = layer.type;
    const box = el("div", "ss-anim__box");
    outer.append(box);
    if (card && layer.type === "group") {
      themed(card, layer, outer, box);
      parent.append(options.look ? cover(layer, outer) : outer);
      return;
    }
    placed.set(layer, { outer, box });
    placeLayer(layer, outer, box);
    switch (layer.type) {
      case "text":
        text(layer, box);
        break;
      case "shape":
        shape(layer, box);
        break;
      case "image":
      case "animated-image": {
        const img = picture(layer, "img");
        if (img) box.append(img);
        break;
      }
      case "video": {
        const video = picture(layer, "video") as HTMLVideoElement | null;
        if (!video) break;
        // Its sound is the player's: on the page's volumes, and silent while alerts are muted.
        video.muted = true;
        video.loop = layer.loop;
        video.playsInline = true;
        video.preload = "auto";
        box.append(video);
        media.push({ kind: "video", layer, window: w, element: video });
        break;
      }
      case "particles": {
        const size = { width: layer.width, height: layer.height };
        particleSizes.set(layer, size);
        media.push({ kind: "particles", layer, window: w, host: box, size });
        break;
      }
      case "group":
        groups.push(layer);
        // Front to back in the list; later elements paint on top, so add them back to front.
        for (const child of [...layer.children].reverse()) build(child, box);
        break;
    }
    parent.append(options.look && parent === root && isCardGroup(layer) ? cover(layer, outer) : outer);
  };

  const measured = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);
  /** Records how a text layer's words fit, after any shrinking (scale). Reads only. */
  const fitOf = (layer: TextLayer, words: HTMLElement, room: number, shrink: number, tooLong = false, full?: { room: number; needed: number }) => {
    let clippedLines = 0;
    let overflowed = tooLong;
    if (layer.overflow === "wrap") {
      const lineHeight = layer.font.size * shrink * layer.font.lineHeight;
      const lines = lineHeight > 0 ? Math.round(measured(words.scrollHeight) / lineHeight) : 0;
      clippedLines = Math.max(0, lines - layer.maxLines);
      overflowed = clippedLines > 0;
    } else if (layer.overflow === "ellipsis") {
      overflowed = room > 0 && measured(words.scrollWidth) > room + 0.5;
    }
    const widths = full && full.room > 0 && full.needed > 0 ? { room: Math.round(full.room), needed: Math.round(full.needed) } : {};
    fits.set(layer.id, { shrink: Math.round(shrink * 1000) / 1000, overflowed, clippedLines, ...widths });
  };
  /** `most`: the widest its box may be (a group that fits its content may be drawn narrower). */
  const shrinkTo = (layer: TextLayer, words: HTMLElement, room: number, needed: number, most = room) => {
    const wanted = needed > room && room > 0 ? room / needed : 1;
    const shrink = Math.max(0.3, wanted);
    // The spacing between letters is said again here: inherited from the box it would stay full size, and spaced-out words would still be too wide.
    if (wanted < 1)
      set(words, { "font-size": px(Math.max(layer.font.size * 0.3, (layer.font.size * room) / needed)), "letter-spacing": `${layer.font.letterSpacing}em` });
    // Still too wide at the smallest size: cut with "…" like the editor says, never spilling out of the card.
    if (wanted < 0.3) words.classList.add("ss-anim__words--ellipsis");
    fitOf(layer, words, room, shrink, wanted < 0.3, { room: most, needed });
  };

  /**
   * A group's size and the places of the layers it holds. A group that fits its content (O-01's
   * card) is as wide as its widest flowing line, between its limits, and as tall as its lines; a
   * line too wide at the most width shrinks (or wraps, if it wraps). Attached layers then take
   * the group's box, grown by -inset.
   */
  const layoutGroup = (group: GroupLayer) => {
    let width = group.width;
    let height = group.height;
    const fit = group.fit;
    if (fit) {
      const pad = fit.padding;
      const most = fit.maxWidth - pad.left - pad.right;
      const least = Math.min(most, Math.max(0, fit.minWidth - pad.left - pad.right));
      const flows = group.children.flatMap((child) => {
        const nodes = child.type === "text" && child.flow ? texts.get(child) : undefined;
        return child.type === "text" && nodes ? [{ layer: child, ...nodes }] : [];
      });
      // Natural widths, on one line, measured in a box as wide as allowed.
      const natural = flows.map((f) => {
        set(f.box, { width: px(most), height: "auto" });
        set(f.words, { display: "inline", "white-space": "nowrap" });
        const w = measured(f.words.scrollWidth);
        set(f.words, { display: "", "white-space": "" });
        // scrollWidth is rounded to a whole pixel: a line that may wrap gets one more, or a message that
        // sets its card's width would drop its last word onto a second line.
        return w > 0 ? w + f.iconSpace + (f.layer.overflow === "wrap" ? 1 : 0) : 0;
      });
      const inner = Math.min(most, Math.max(least, ...natural));
      let y = pad.top;
      flows.forEach((f, i) => {
        const line = f.layer.font.size * f.layer.font.lineHeight;
        y += f.layer.spaceAbove;
        set(f.box, { width: px(inner) });
        const needed = (natural[i] ?? 0) - f.iconSpace;
        if (f.layer.overflow === "shrink") shrinkTo(f.layer, f.words, inner - f.iconSpace, needed, most - f.iconSpace);
        else fitOf(f.layer, f.words, inner - f.iconSpace, 1, false, { room: most - f.iconSpace, needed });
        const h = f.layer.overflow === "wrap" ? Math.max(line, measured(f.words.offsetHeight)) : line;
        geometry(f.layer, pad.left + f.layer.anchor[0] * inner, y + f.layer.anchor[1] * h, inner, h);
        y += h;
      });
      width = inner + pad.left + pad.right;
      height = y + pad.bottom;
      geometry(group, group.x, group.y, width, height);
    }
    for (const child of group.children) {
      if (child.type === "sound" || !child.attach) continue;
      const inset = child.attach.inset;
      const w = Math.max(0, width - 2 * inset);
      const h = Math.max(0, height - 2 * inset);
      geometry(child, inset + child.anchor[0] * w, inset + child.anchor[1] * h, w, h);
      const size = child.type === "particles" ? particleSizes.get(child) : undefined;
      if (size) {
        size.width = w;
        size.height = h;
      }
    }
  };

  const root = el("div", "ss-anim");
  root.dataset.animation = animation.id;
  set(root, { width: px(animation.stage.width), height: px(animation.stage.height) });
  for (const layer of [...animation.layers].reverse()) build(layer, root);

  return {
    root,
    animations,
    media,
    layout() {
      for (const shrink of shrinkers) shrink();
      for (const group of groups) layoutGroup(group);
      return { boxes, texts: fits };
    },
    setVariables(values) {
      variables = { ...variables, ...values };
      for (const [layer, { words }] of texts) {
        const next = fillText(wordsOf(layer), variables);
        if (words.textContent !== next) words.textContent = next;
      }
    },
    uncover(atOnce) {
      for (const hider of under) {
        if (atOnce) hider.dataset.atOnce = "";
        delete hider.dataset.covered;
      }
    },
  };
}
