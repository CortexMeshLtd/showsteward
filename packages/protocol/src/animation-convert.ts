/**
 * Makes HTML and CSS of an animation from before version 3 (animation-layers.ts), so that one a streamer made, or was sent,
 * looks and moves as it did. Every way a document can come in goes through parseAnimationDocument, which asks this.
 *
 * - A layer is an element that stands at its place and turns, grows and fades about its anchor. Its tracks are CSS keyframes
 *   over the time the track moves; "bounce" and "elastic" are `linear()` curves. Moves after the "exit" marker are in a rule
 *   for `.going-out`, so an animation played for longer still leaves as it did.
 * - A group that fitted its words is a column as wide as the widest, and the shapes attached to it are laid over it by their
 *   distance to its edges.
 * - Theme colours are the page's own values (`var(--ss-accent)`), and variables in the words stay as they are.
 * - Particles, sounds and videos are tags. One that is nothing but a video, with a sound or without, is a video animation.
 *
 * What is written has only what the strict reading let through: numbers, colours, names of files and fonts, and words, which
 * are escaped. Pure, and the only place that still knows the layers.
 */
import { builtInFont, THEME_COLOUR_VARS, type ColourValue } from "./animation-look.js";
import {
  EXIT_MARKER,
  type AnimationLayer,
  type AnimationTracks,
  type Easing,
  type FontFaceRef,
  type GroupLayer,
  type LayerDocument,
  type Paint,
  type ShapeLayer,
  type SoundLayer,
  type TextLayer,
  type VideoLayer,
  type VisualLayer,
} from "./animation-layers.js";
import { writeEffect, writeSound, writeVideo } from "./animation-tags.js";
import { ICON_PATHS } from "./text-icons.js";

const n = (value: number): string => String(Math.round(value * 100) / 100);
const px = (value: number): string => (Math.abs(value) < 0.005 ? "0" : `${n(value)}px`);
const secs = (ms: number): string => `${Math.round(ms) / 1000}s`;
const escaped = (words: string): string => words.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function cssColour(colour: ColourValue): string {
  if (typeof colour === "string") return colour.toLowerCase();
  const value = `var(${THEME_COLOUR_VARS[colour.theme]})`;
  const { alpha } = colour;
  return alpha === undefined || alpha >= 1 ? value : `color-mix(in srgb, ${value} ${n(alpha * 100)}%, transparent)`;
}

// ---- easings ----

function bounce(p: number): number {
  const by = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return by * p * p;
  if (p < 2 / d) return by * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return by * (p -= 2.25 / d) * p + 0.9375;
  return by * (p -= 2.625 / d) * p + 0.984375;
}
const elastic = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 2 ** (-10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1);
const curve = (of: (p: number) => number, steps: number): string =>
  `linear(${Array.from({ length: steps + 1 }, (_, i) => Math.round(of(i / steps) * 1000) / 1000).join(", ")})`;
/** Written out each time: a browser takes no `var()` for the easing inside `@keyframes`. */
const EASING: Readonly<Record<Easing, string>> = {
  linear: "linear",
  "ease-out": "ease-out",
  "ease-in-out": "ease-in-out",
  // Steps that meet each of its landings.
  bounce: curve(bounce, 22),
  elastic: curve(elastic, 40),
  hold: "step-end",
};

/**
 * The easing a track's animation has, which its keyframes only say when theirs is another. A curve is some 300 characters, so
 * one used again and again is written once: hundreds of springy keyframes made an animation too long to be one.
 */
function mostWritten(easings: readonly string[]): string {
  const times = new Map<string, number>();
  for (const easing of easings) if (easing.startsWith("linear(")) times.set(easing, (times.get(easing) ?? 0) + 1);
  const [most] = [...times].filter(([, n]) => n > 1).sort((a, b) => b[1] * b[0].length - a[1] * a[0].length);
  return most?.[0] ?? "linear";
}

/** With "Reduce flashing" on, a sudden step this soon after the last one was a short fade. */
const FLASH_MS = 334;

// ---- the parts of one page ----

type Styles = Record<string, string | null | undefined>;
interface Frame<V> {
  readonly t: number;
  readonly value: V;
  readonly easing: Easing;
}

class Page {
  private readonly rules: string[] = [];
  private readonly frames: string[] = [];
  private readonly names = new Set<string>();
  constructor(
    readonly doc: LayerDocument,
    /** When it starts to leave, and how long that takes; null for one that can't. */
    readonly exit: number | null,
  ) {}

  /** A class for a layer, by its name: "big-line". */
  name(from: string): string {
    const words = (from.toLowerCase().match(/[a-z0-9]+/g) ?? []).join("-");
    const plain = (/^\d/.test(words) ? `n${words}` : words).slice(0, 32) || "part";
    let name = plain;
    for (let i = 2; this.names.has(name) || RESERVED.has(name); i++) name = `${plain}-${i}`;
    this.names.add(name);
    return name;
  }
  rule(selector: string, styles: Styles): void {
    const lines = Object.entries(styles).filter(([, value]) => value !== null && value !== undefined);
    if (lines.length > 0) this.rules.push(`${selector} {\n${lines.map(([name, value]) => `  ${name}: ${value};`).join("\n")}\n}`);
  }
  keyframes(name: string, points: readonly { readonly at: number; readonly styles: Styles; readonly easing?: string }[]): string {
    const unique = this.name(name);
    const lines = points.map(({ at, styles, easing }) => {
      const all = { ...styles, ...(easing ? { "animation-timing-function": easing } : {}) };
      return `  ${n(at)}% { ${Object.entries(all)
        .map(([k, v]) => `${k}: ${v};`)
        .join(" ")} }`;
    });
    this.frames.push(`@keyframes ${unique} {\n${lines.join("\n")}\n}`);
    return unique;
  }
  css(): string {
    return `${[...this.rules, ...this.frames].join("\n\n")}\n`;
  }

  /** The easing into `frames[i]`. */
  private easing<V>(frames: readonly Frame<V>[], i: number, soften: boolean): string {
    const frame = frames[i]!;
    const sudden = soften && this.doc.reduceFlashing && frame.easing === "hold" && frame.t - frames[i - 1]!.t < FLASH_MS;
    return sudden ? "linear" : EASING[frame.easing];
  }

  /**
   * One track as animations: the part before it leaves, and the part after in `going`. Keyframes count from the start, or
   * from the exit marker.
   */
  track<V>(name: string, frames: readonly Frame<V>[], css: (value: V) => Styles, soften = false): { base: Styles; on: string[]; going: string[]; end: Styles } {
    const { exit } = this;
    const first = frames[0]!;
    const cut = exit === null ? frames.length : frames.findIndex((f) => f.t > exit);
    const split = cut < 0 ? frames.length : cut;
    const make = (part: readonly { readonly frame: Frame<V>; readonly i: number }[], from: number, suffix: string): string[] => {
      if (part.length < 2) return [];
      const start = part[0]!.frame.t;
      const length = part.at(-1)!.frame.t - start;
      if (length <= 0) return [];
      const easings = part.slice(1).map(({ i }) => this.easing(frames, i, soften));
      const most = mostWritten(easings);
      const made = this.keyframes(
        `${name}${suffix}`,
        part.map(({ frame }, at) => ({
          at: ((frame.t - start) / length) * 100,
          styles: css(frame.value),
          ...(at < easings.length && easings[at] !== most ? { easing: easings[at] } : {}),
        })),
      );
      return [`${made} ${secs(length)} ${most} ${secs(start - from)} both`];
    };
    const all = frames.map((frame, i) => ({ frame, i }));
    const before = all.slice(0, split);
    // Between two keyframes when it leaves: it goes on from where it is towards the next.
    const after = split < frames.length ? all.slice(Math.max(0, split - 1)) : [];
    const late = after.length > 0 && after[0]!.frame.t < exit! && split > 0;
    if (late && exit !== null) {
      // A move that has started before it leaves is only cut there when a longer play can wait in the middle of it.
      const [a, b] = [after[0]!, after[1]!];
      const flat = JSON.stringify(a.frame.value) === JSON.stringify(b.frame.value);
      if (flat || b.frame.t - exit < 1) after[0] = { frame: { ...a.frame, t: exit }, i: a.i };
      else
        after[0] = { frame: { t: exit, value: between(a.frame.value, b.frame.value, (exit - a.frame.t) / (b.frame.t - a.frame.t)), easing: "linear" }, i: a.i };
      if (!flat) before.push({ frame: { ...after[0].frame, easing: b.frame.easing }, i: b.i });
    }
    return {
      base: css(first.value),
      on: make(before, 0, ""),
      going: exit === null ? [] : make(after, exit, "-out"),
      end: css(frames.at(-1)!.value),
    };
  }
}
/** Classes the page itself has while it plays, for an alert too, and names CSS reads as something else. */
const RESERVED = new Set(
  (
    "coming-in on-show going-out none initial inherit unset revert big small at-top at-right counts-down follow subscription resub gift cheer raid " +
    "donation reward hype-train catch-up membership shop-order commission chat-gift wishlist-gift watch-streak sub-upgrade pay-it-forward bits-badge mod-anniversary " +
    "twitch-reward power-up slots-jackpot big-heist"
  ).split(" "),
);

/** Straight between two, which is near enough for the moment a move is cut in. */
function between<V>(a: V, b: V, k: number): V {
  const mix = (x: number, y: number): number => Math.round((x + (y - x) * k) * 1000) / 1000;
  if (typeof a === "number") return mix(a, b as number) as V;
  const numbers = (v: unknown): readonly number[] => v as readonly number[];
  return numbers(a).map((v, i) => mix(v, numbers(b)[i]!)) as V;
}

// ---- what a layer looks like ----

function family(face: FontFaceRef): string {
  const own = face.kind === "built-in" ? (builtInFont(face.id)?.family ?? face.id) : face.family;
  return own === "Nunito" ? `"Nunito", "Segoe UI", sans-serif` : `"${own}", "Nunito", "Segoe UI", sans-serif`;
}
/** Each of the streamer's own fonts under a name of its own: two files may have one name, or that of a font of ShowSteward's. */
function nameFonts(layers: readonly AnimationLayer[]): { readonly layers: AnimationLayer[]; readonly named: ReadonlyMap<string, string> } {
  const named = new Map<string, string>();
  const nameOf = (asset: string, family: string): string => {
    const taken = (name: string): boolean => /^(?:bungee|nunito)$/i.test(name) || [...named.values()].some((n) => n.toLowerCase() === name.toLowerCase());
    let name = named.get(asset);
    if (name === undefined) {
      name = family;
      for (let i = 2; taken(name); i++) name = `${family} ${i}`;
      named.set(asset, name);
    }
    return name;
  };
  const one = <L extends AnimationLayer>(layer: L): L =>
    layer.type === "text" && !layer.hidden && layer.font.face.kind === "asset"
      ? { ...layer, font: { ...layer.font, face: { ...layer.font.face, family: nameOf(layer.font.face.asset, layer.font.face.family) } } }
      : layer;
  return { layers: layers.map((l) => (l.type === "group" ? { ...l, children: l.children.map(one) } : one(l))), named };
}

function paint(fill: Paint): string {
  if (fill.kind === "solid") return cssColour(fill.colour);
  const stops = fill.stops.map((s) => `${cssColour(s.colour)} ${n(s.at * 100)}%`).join(", ");
  // A browser mixes in another colour space as soon as one of the stops is a `color-mix`.
  const space = stops.includes("color-mix(") ? " in srgb" : "";
  return fill.kind === "linear" ? `linear-gradient(${n(fill.angle)}deg${space}, ${stops})` : `radial-gradient(closest-side${space}, ${stops})`;
}

const LINES: Readonly<Record<string, string>> = { "small-line": "main", words: "main", name: "title", message: "second" };

/** Lines as one, with a space for each break and what is round it. */
const oneLine = (text: string): string => {
  const [first = "", ...rest] = text.split("\n");
  if (rest.length === 0) return first;
  const last = rest.pop()!;
  return [first.trimEnd(), ...rest.map((line) => line.trim()).filter((line) => line !== ""), last.trimStart()].join(" ");
};

/** The words as they are written in HTML. A literal brace is kept apart from what follows it, so it is never read as a value's; a line's own words have it doubled, as before. */
const wordsOf = (text: string, line: boolean): string =>
  oneLine(line ? escaped(text) : escaped(text.replaceAll("{{", "{\u0000").replaceAll("}}", "}")).replaceAll("\u0000", "<!-- -->"));

function textStyles(layer: TextLayer): Styles {
  const { font } = layer;
  const upright = font.face.kind === "built-in" && builtInFont(font.face.id)?.italicAsset === null;
  return {
    color: cssColour(layer.colour),
    "font-family": family(font.face),
    "font-size": layer.overflow === "shrink" ? `calc(${px(font.size)} * var(--fit, 1))` : px(font.size),
    "font-weight": String(font.weight),
    "font-style": font.italic && !upright ? "italic" : null,
    "font-synthesis": "weight",
    "letter-spacing": font.letterSpacing === 0 ? null : `${n(font.letterSpacing)}em`,
    "line-height": layer.overflow === "shrink" ? px(font.size * font.lineHeight) : n(font.lineHeight),
    "text-transform": layer.case === "upper" ? "uppercase" : null,
    "text-align": layer.align === "centre" ? "center" : layer.align,
    "-webkit-text-stroke": layer.outline ? `${px(layer.outline.width)} ${cssColour(layer.outline.colour)}` : null,
    "paint-order": layer.outline ? "stroke fill" : null,
    "text-shadow": layer.shadow ? `${px(layer.shadow.offsetX)} ${px(layer.shadow.offsetY)} ${px(layer.shadow.blur)} ${cssColour(layer.shadow.colour)}` : null,
    transform: font.slant ? `skewX(${n(-font.slant)}deg)` : null,
    ...(layer.overflow === "wrap"
      ? {
          display: "-webkit-box",
          "-webkit-box-orient": "vertical",
          "-webkit-line-clamp": String(layer.maxLines),
          overflow: "hidden",
          "overflow-wrap": "anywhere",
        }
      : { "white-space": "nowrap" }),
    ...(layer.overflow === "ellipsis" ? { overflow: "hidden", "text-overflow": "ellipsis" } : {}),
    "min-width": "0",
  };
}

const drop = (blur: number, colour: ColourValue): string => `drop-shadow(0 0 ${px(blur)} ${cssColour(colour)})`;
const ownGlow = (layer: VisualLayer): string | null =>
  layer.type === "shape" && layer.shape !== "line" && layer.glow ? drop(layer.glow.blur, layer.glow.colour) : null;

/** How a layer's glow track looks at one strength, on top of a shape's own glow. */
function glowAt(layer: VisualLayer, strength: number): Styles {
  const { colour, size } = layer.glowStyle;
  const alpha =
    (typeof colour === "string" ? (colour.length === 9 ? Number.parseInt(colour.slice(7), 16) / 255 : 1) : (colour.alpha ?? 1)) *
    Math.min(1, Math.max(0, strength));
  const now: ColourValue =
    typeof colour === "string"
      ? `${colour.slice(0, 7)}${Math.round(alpha * 255)
          .toString(16)
          .padStart(2, "0")}`
      : { theme: colour.theme, alpha: Math.min(0.999, alpha) };
  return { filter: [ownGlow(layer), drop(size * strength, now)].filter(Boolean).join(" ") };
}

interface Moves {
  /** On the element itself: how it is at the start. */
  readonly styles: Styles;
  readonly on: readonly string[];
  readonly going: readonly string[];
}
const NAMES: Readonly<Record<keyof AnimationTracks, string>> = {
  position: "moves",
  scale: "grows",
  rotation: "turns",
  opacity: "fades",
  anchor: "swings",
  glow: "glows",
  offset: "slides",
};

/** A layer's tracks. `position` and `offset` both use `translate`, so one goes on the element round it (`outer`). */
function movesOf(page: Page, name: string, layer: VisualLayer, placed: boolean): { readonly outer: Moves; readonly inner: Moves } {
  const { tracks } = layer;
  const inner = { styles: {} as Styles, on: [] as string[], going: [] as string[] };
  const outer = { styles: {} as Styles, on: [] as string[], going: [] as string[] };
  const add = <V>(
    to: typeof inner,
    track: keyof AnimationTracks,
    frames: readonly Frame<V>[] | undefined,
    css: (value: V) => Styles,
    still: Styles,
    soften = false,
  ): void => {
    if (!frames) return void Object.assign(to.styles, still);
    const made = page.track(`${name}-${NAMES[track]}`, frames, css, soften);
    if (made.on.length + made.going.length === 0 || frames.length === 1) Object.assign(to.styles, made.end);
    else if (made.on.length === 0) Object.assign(to.styles, made.base);
    to.on.push(...made.on);
    to.going.push(...made.going);
  };
  const at = (v: readonly [number, number]): Styles => ({ translate: `${px(v[0])} ${px(v[1])}` });
  const { anchor } = layer;
  if (placed) {
    add(outer, "position", tracks.position, (v) => ({ translate: `${px(v[0] - anchor[0] * layer.width)} ${px(v[1] - anchor[1] * layer.height)}` }), {});
    add(
      inner,
      "anchor",
      tracks.anchor,
      (v) => ({
        "transform-origin": `${n(v[0] * 100)}% ${n(v[1] * 100)}%`,
        "margin-left": px((anchor[0] - v[0]) * layer.width),
        "margin-top": px((anchor[1] - v[1]) * layer.height),
      }),
      {},
    );
  }
  add(inner, "offset", tracks.offset, at, {});
  add(inner, "rotation", tracks.rotation, (v) => ({ rotate: `${n(v)}deg` }), layer.rotation === 0 ? {} : { rotate: `${n(layer.rotation)}deg` });
  add(
    inner,
    "scale",
    tracks.scale,
    (v) => ({ scale: `${n3(v[0])} ${n3(v[1])}` }),
    layer.scale.every((s) => s === 1) ? {} : { scale: layer.scale.map(n3).join(" ") },
  );
  add(inner, "opacity", tracks.opacity, (v) => ({ opacity: n3(v) }), layer.opacity === 1 ? {} : { opacity: n3(layer.opacity) }, true);
  add(inner, "glow", tracks.glow, (v) => glowAt(layer, v), {}, true);
  return { outer, inner };
}
const n3 = (value: number): string => String(Math.round(value * 1000) / 1000);

/** When a layer is there, as steps of `visibility`: what is in it goes on by itself. */
function windowOf(page: Page, name: string, { start, end }: { readonly start: number; readonly end?: number | undefined }): Moves {
  const { durationMs } = page.doc;
  const until = end ?? durationMs;
  const styles: Styles = {};
  const on: string[] = [];
  const going: string[] = [];
  const { exit } = page;
  if (start > 0) {
    const shown = page.keyframes(`${name}-is-there`, [{ at: 0, styles: { visibility: "hidden" } }]);
    if (exit !== null && start > exit) {
      styles.visibility = "hidden";
      going.push(`${page.keyframes(`${name}-comes`, [{ at: 100, styles: { visibility: "visible" } }])} 1ms linear ${secs(start - exit)} forwards`);
    } else on.push(`${shown} ${secs(start)} step-end backwards`);
  }
  if (until < durationMs) {
    const gone = page.keyframes(`${name}-is-gone`, [{ at: 100, styles: { visibility: "hidden" } }]);
    if (exit !== null && until > exit) going.push(`${gone} 1ms linear ${secs(until - exit)} forwards`);
    else on.push(`${gone} 1ms linear ${secs(until)} forwards`);
  }
  return { styles, on, going };
}

/** The rules of one element that moves. */
function moveRules(page: Page, name: string, styles: Styles, ...moves: readonly Moves[]): void {
  const on = moves.flatMap((m) => m.on);
  const going = moves.flatMap((m) => m.going);
  page.rule(`.${name}`, {
    ...styles,
    ...moves.reduce<Styles>((all, m) => ({ ...all, ...m.styles }), {}),
    animation: on.length > 0 ? on.join(",\n    ") : null,
  });
  // What it did before is said again: a rule for `animation` replaces the one before it, and these have to stay where they got to.
  if (going.length > 0) page.rule(`.going-out .${name}`, { animation: [...on, ...going].join(",\n    ") });
}

const indent = (text: string): string => text.replace(/^(?=.)/gm, "  ");
const element = (tag: string, name: string, inside: string, more = ""): string =>
  inside === "" ? `<${tag} class="${name}"${more}></${tag}>` : `<${tag} class="${name}"${more}>\n${indent(inside)}\n</${tag}>`;

// ---- one layer ----

const attached = (layer: AnimationLayer): number | null => (layer.type !== "group" && layer.type !== "sound" && layer.attach ? layer.attach.inset : null);

function textOf(page: Page, name: string, layer: TextLayer): string {
  const words = page.name(`${name}-words`);
  const line = LINES[layer.id];
  const counts = /\{ad_left[|}]/.test(layer.text);
  page.rule(`.${words}`, { ...textStyles(layer), "font-variant-numeric": counts ? "tabular-nums" : null });
  const said = ` dir="auto"${layer.overflow === "shrink" ? " data-fit" : ""}${line ? ` data-line="${line}"` : ""}`;
  const span = `<span class="${words}"${said}>${wordsOf(layer.text, line !== undefined)}</span>`;
  if (!layer.icon) return span;
  const { icon } = layer;
  const mark = page.name(`${name}-icon`);
  page.rule(`.${mark}`, {
    flex: "none",
    width: px(icon.size),
    height: px(icon.size),
    "margin-right": px(icon.gap),
    fill: "none",
    stroke: cssColour(icon.colour ?? layer.colour),
    "stroke-width": "1.8",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  return `<svg class="${mark}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON_PATHS[icon.name]}"></path></svg>\n${span}`;
}

function shapeStyles(layer: ShapeLayer): Styles {
  const { stroke, fill, glow } = layer;
  if (layer.shape === "line") return {};
  return {
    background: fill ? paint(fill) : null,
    border: stroke && stroke.width > 0 ? `${px(stroke.width)} ${stroke.dash} ${cssColour(stroke.colour)}` : null,
    "border-radius": layer.shape === "ellipse" ? "50%" : layer.radius > 0 ? px(layer.radius) : null,
    filter: glow ? drop(glow.blur, glow.colour) : null,
  };
}

function effectOfLayer(layer: Extract<AnimationLayer, { type: "particles" }>, durationMs: number): string {
  return writeEffect(layer.preset, {
    from: layer.from,
    count: layer.count,
    at: layer.start,
    for: layer.end === undefined || layer.end >= durationMs ? null : layer.end - layer.start,
    speed: layer.speed,
    spread: layer.spread,
    size: layer.size,
    colours: layer.colours,
    seed: layer.seed,
  });
}
const videoTag = (layer: VideoLayer, durationMs: number): string =>
  writeVideo(layer.asset, {
    at: layer.start,
    for: layer.end === undefined || layer.end >= durationMs ? null : layer.end - layer.start,
    volume: layer.volume,
    loop: layer.loop,
    fit: layer.fit,
    trimStart: layer.clipStartMs,
    duck: layer.duck ?? "off",
    bus: layer.bus,
  });

/** When a sound starts: at its marker, if it has one that is there. */
const startOf = (doc: LayerDocument, layer: SoundLayer): number => doc.markers.find((m) => m.name === layer.startMarker)?.t ?? layer.start;

/** What is in a layer's box. */
function insideOf(page: Page, name: string, layer: VisualLayer): string {
  const { durationMs } = page.doc;
  switch (layer.type) {
    case "text":
      return textOf(page, name, layer);
    case "image":
    case "animated-image":
      page.rule(`.${name} img`, { display: "block", width: "100%", height: "100%", "object-fit": layer.fit });
      return `<img src="${layer.asset}" alt="">`;
    case "video":
      return videoTag(layer, durationMs);
    case "particles":
      return effectOfLayer(layer, durationMs);
    case "shape": {
      if (layer.shape !== "line" || !layer.stroke) return "";
      const { width, dash, colour } = layer.stroke;
      const line = page.name(`${name}-line`);
      page.rule(`.${line}`, {
        position: "absolute",
        inset: `${px(layer.height / 2 - width / 2)} 0 auto`,
        "border-top": `${px(width)} ${dash} ${cssColour(colour)}`,
        filter: layer.glow ? drop(layer.glow.blur, layer.glow.colour) : null,
      });
      return `<i class="${line}"></i>`;
    }
    case "group":
      return groupOf(page, layer);
  }
}

const boxStyles = (layer: VisualLayer): Styles =>
  layer.type === "text"
    ? {
        display: "flex",
        "align-items": "center",
        "justify-content": layer.align === "left" ? "flex-start" : layer.align === "right" ? "flex-end" : "center",
      }
    : layer.type === "shape"
      ? shapeStyles(layer)
      : {};
const originOf = ([x, y]: readonly [number, number]): Styles => (x === 0.5 && y === 0.5 ? {} : { "transform-origin": `${n(x * 100)}% ${n(y * 100)}%` });
const hideBlank = (layer: VisualLayer): string => (layer.type === "text" && layer.hideWhenBlank ? " data-hide-blank" : "");

/** One layer as HTML, its rules written as well. `fitted`: the group it is in is as big as its words. */
function layerOf(page: Page, layer: AnimationLayer, fitted: GroupLayer | null): string {
  if (layer.type === "sound" || layer.hidden) return "";
  const name = page.name(layer.name);
  const inset = attached(layer);
  const flows = layer.type === "text" && layer.flow && fitted;
  const fits = layer.type === "group" && layer.fit !== null;
  const { outer, inner } = movesOf(page, name, layer, !flows && inset === null && !fits);
  const there = layer.type === "particles" || layer.type === "video" ? { styles: {}, on: [], going: [] } : windowOf(page, name, layer);
  if (flows) {
    moveRules(
      page,
      name,
      { ...boxStyles(layer), ...originOf(layer.anchor), "margin-top": layer.spaceAbove > 0 ? px(layer.spaceAbove) : null, "max-width": "100%" },
      inner,
      there,
    );
    return element("div", name, insideOf(page, name, layer), hideBlank(layer));
  }
  const size: Styles =
    inset !== null
      ? { position: "absolute", inset: px(inset) }
      : fits
        ? // Held by its anchor whatever its size turns out to be.
          { position: "absolute", left: "0", top: "0" }
        : { position: "absolute", left: "0", top: "0", width: px(layer.width), height: px(layer.height) };
  if (layer.type === "group" && layer.fit) {
    const { padding, minWidth, maxWidth } = layer.fit;
    const place = page.name(`${name}-place`);
    const at = (v: readonly [number, number]): Styles => ({ translate: `${px(v[0])} ${px(v[1])}` });
    const moved = { styles: {} as Styles, on: [] as string[], going: [] as string[] };
    if (layer.tracks.position) {
      const made = page.track(`${name}-moves`, layer.tracks.position, at);
      Object.assign(moved.styles, made.on.length + made.going.length === 0 ? made.end : made.on.length === 0 ? made.base : {});
      moved.on.push(...made.on);
      moved.going.push(...made.going);
    } else Object.assign(moved.styles, at([layer.x, layer.y]));
    const card = page.doc.layers.find(holdsCard) === layer;
    moveRules(page, place, { position: "absolute", left: "0", top: "0", width: "0", height: "0" }, moved);
    // Laid out as wide as its words, from a point: so the point is where its anchor is, whatever they say.
    moveRules(
      page,
      name,
      {
        position: "absolute",
        left: "0",
        top: "0",
        "box-sizing": "border-box",
        width: "max-content",
        "min-width": minWidth > 0 ? px(minWidth) : null,
        "max-width": px(maxWidth),
        padding: [padding.top, padding.right, padding.bottom, padding.left].map(px).join(" "),
        transform: `translate(${n(-layer.anchor[0] * 100)}%, ${n(-layer.anchor[1] * 100)}%)`,
        // The anchor again, as the transform above has put the box's corner away from it.
        "transform-origin": "0 0",
      },
      inner,
      there,
    );
    return element("div", place, element("div", name, insideOf(page, name, layer)), card ? " data-card" : "");
  }
  if (inset === null && layer.tracks.position) {
    // It moves, and slides, turns and grows about its own anchor: two elements.
    const place = page.name(`${name}-place`);
    moveRules(page, place, { position: "absolute", left: "0", top: "0" }, outer);
    moveRules(page, name, { ...size, ...boxStyles(layer), ...originOf(layer.anchor), "box-sizing": "border-box" }, inner, there);
    return element("div", place, element("div", name, insideOf(page, name, layer), hideBlank(layer)));
  }
  const rest: Styles = inset === null ? { left: px(layer.x - layer.anchor[0] * layer.width), top: px(layer.y - layer.anchor[1] * layer.height) } : {};
  moveRules(page, name, { ...size, ...rest, ...boxStyles(layer), ...originOf(layer.anchor), "box-sizing": "border-box" }, inner, there);
  return element("div", name, insideOf(page, name, layer), hideBlank(layer));
}

/** Its words from the top down, and what is attached to it behind or in front of them, as the list had them: front first. */
function groupOf(page: Page, group: GroupLayer): string {
  const flows = (l: AnimationLayer): boolean => l.type === "text" && l.flow && group.fit !== null;
  const words = group.children.filter(flows);
  const first = group.children.findIndex(flows);
  const parts = (some: readonly AnimationLayer[]): string[] => [...some].reverse().map((l) => layerOf(page, l, group));
  if (words.length === 0) return parts(group.children).filter(Boolean).join("\n");
  const behind = group.children.filter((l, i) => !flows(l) && i > first);
  const front = group.children.filter((l, i) => !flows(l) && i < first);
  // Its words are laid out in the page's order, so they are over what is behind them only by being put there.
  const column = page.name(`${group.name}-lines`);
  page.rule(`.${column}`, { position: "relative", display: "flex", "flex-direction": "column", "min-width": "0" });
  const lines = words.map((l) => layerOf(page, l, group)).filter(Boolean);
  return [...parts(behind), element("div", column, lines.join("\n")), ...parts(front)].filter(Boolean).join("\n");
}

const holdsCard = (layer: AnimationLayer): layer is GroupLayer => layer.type === "group" && layer.children.some((c) => c.type === "text" && c.id === "name");

// ---- the card, which a streamer's own HTML for alerts goes in the place of ----

function cardOf(doc: LayerDocument): Record<string, unknown> | null {
  const group = doc.layers.find(holdsCard);
  if (!group) return null;
  const texts = doc.layers.flatMap((l) => (l.type === "group" ? l.children : [])).filter((l): l is TextLayer => l.type === "text");
  const icon = texts.find((t) => t.id === "small-line")?.icon;
  const second = texts.find((t) => t.id === "message");
  const title = texts.find((t) => t.id === "name")!;
  // Beside an ordinary alert's words, where a card is its full size.
  const scale = Math.min(3, Math.max(0.25, icon ? icon.size / 42.24 : second ? second.font.size / 36.48 : title.font.size / 84));
  const own = group.tracks.opacity ?? [];
  const { fade, byTitle } = fadesIn(group);
  const seen = fade.findIndex((f) => f.value > 0.02);
  const most = Math.max(0, ...own.map((f) => f.value)) * 0.98;
  const leaves = [...own].reverse().find((f) => f.value >= most)?.t ?? null;
  const [first, last] = [group.tracks.position?.[0]?.value, group.tracks.position?.at(-1)?.value];
  const [small, big] = [group.tracks.scale?.[0]?.value[0], group.tracks.scale?.at(-1)?.value[0]];
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  const clamped = (value: number): number => Math.min(1, Math.max(0, value));
  return {
    x: group.x,
    y: group.y,
    anchor: group.anchor.map(clamped),
    scale: round(scale),
    room: Math.min(20_000, round((group.fit?.maxWidth ?? 960 * scale) / scale)),
    fromMs: seen > 0 ? fade[seen - 1]!.t : 0,
    leavesMs: leaves !== null && leaves < doc.durationMs ? leaves : null,
    comes: { x: round((first?.[0] ?? group.x) - group.x), y: round((first?.[1] ?? group.y) - group.y), scale: Math.max(0, round(byTitle ? 1 : (small ?? 1))) },
    goes: { x: round((last?.[0] ?? group.x) - group.x), y: round((last?.[1] ?? group.y) - group.y), scale: Math.max(0, round(big ?? 1)) },
  };
}

/** How a card fades in: as one, or where it is there from the start (Celebrations), as its big line does. */
function fadesIn(group: GroupLayer): { readonly fade: NonNullable<AnimationTracks["opacity"]>; readonly byTitle: boolean } {
  const own = group.tracks.opacity ?? [];
  const title = group.children.find((c): c is TextLayer => c.type === "text" && c.id === "name")?.tracks.opacity ?? [];
  const byTitle = (own[0]?.value ?? 1) > 0.98 && (title[0]?.value ?? 1) < 0.02;
  return { fade: byTitle ? title : own, byTitle };
}

/** When it is in, ms: its card, if it has one. */
function comesIn(doc: LayerDocument, exit: number | null): number {
  const group = doc.layers.find(holdsCard);
  const fade = group ? fadesIn(group).fade : [];
  const arrived = (fade[0]?.value ?? 1) < 0.02 ? fade.find((f) => f.value > 0.9)?.t : undefined;
  return Math.min(exit ?? doc.durationMs, arrived ?? 500);
}

// ---- the document ----

/** Nothing but one video that fills its box and stays put, with one sound or none. */
function videoOnly(doc: LayerDocument): Record<string, unknown> | null {
  const layers = doc.layers.filter((l) => !l.hidden);
  const videos = layers.filter((l): l is VideoLayer => l.type === "video");
  const sounds = layers.filter((l): l is SoundLayer => l.type === "sound");
  const [video] = videos;
  const [sound] = sounds;
  if (!video || videos.length !== 1 || sounds.length > 1 || layers.length !== videos.length + sounds.length) return null;
  const { opacity, ...others } = video.tracks;
  if (Object.values(others).some(Boolean) || video.start !== 0 || (video.end ?? doc.durationMs) < doc.durationMs) return null;
  if (video.rotation !== 0 || video.opacity !== 1 || video.scale.some((s) => s !== 1)) return null;
  // Only fades at its two ends.
  let [fadeIn, fadeOut] = [0, 0];
  if (opacity) {
    const seen = opacity.filter((f) => f.value >= 0.98);
    const [first, last] = [opacity[0]!, opacity.at(-1)!];
    if (seen.length === 0 || opacity.some((f) => f.value < 0.98 && f !== first && f !== last)) return null;
    if (first.value < 0.98 ? first.t > 0 || first.value > 0.02 : false) return null;
    if (last.value < 0.98 ? last.t < doc.durationMs || last.value > 0.02 : false) return null;
    if (first.value < 0.98) fadeIn = seen[0]!.t;
    if (last.value < 0.98) fadeOut = doc.durationMs - seen.at(-1)!.t;
  }
  const box = {
    x: Math.round((video.x - video.anchor[0] * video.width) * 100) / 100,
    y: Math.round((video.y - video.anchor[1] * video.height) * 100) / 100,
    width: video.width,
    height: video.height,
  };
  const whole = box.x === 0 && box.y === 0 && box.width === doc.stage.width && box.height === doc.stage.height;
  return {
    kind: "video",
    video: {
      asset: video.asset,
      volume: video.volume,
      bus: video.bus,
      box: whole ? null : box,
      fit: video.fit,
      loop: video.loop,
      trimStartMs: video.clipStartMs,
      fadeInMs: Math.min(10_000, fadeIn),
      fadeOutMs: Math.min(10_000, fadeOut),
      duck: video.duck ?? "off",
    },
    sound: sound
      ? {
          asset: sound.asset,
          volume: sound.volume,
          bus: sound.bus,
          startMs: startOf(doc, sound),
          trimStartMs: sound.trimStartMs,
          trimEndMs: sound.trimEndMs,
          fadeInMs: sound.fadeInMs,
          fadeOutMs: sound.fadeOutMs,
          duck: sound.duck,
          whenMuted: sound.whenMuted,
        }
      : null,
  };
}

/** A document of layers as version 3 writes it, for the schema to read. */
export function convertLayers(given: LayerDocument): Record<string, unknown> {
  const { layers: ours, named } = nameFonts(given.layers);
  const doc: LayerDocument = { ...given, layers: ours };
  const { version: _version, layers, markers, ...same } = doc;
  const exit = markers.find((m) => m.name === EXIT_MARKER)?.t ?? null;
  const base = { ...same, version: 3, leavesAt: exit, comesInMs: comesIn(doc, exit) };
  const video = videoOnly(doc);
  if (video) return { ...base, ...video };

  const page = new Page(doc, exit);
  const body = [...layers].reverse().flatMap((layer) => layerOf(page, layer, null) || []);
  const sounds = layers
    .flatMap((l): AnimationLayer[] => (l.type === "group" ? (l.hidden ? [] : [...l.children]) : [l]))
    .filter((l): l is SoundLayer => l.type === "sound" && !l.hidden)
    .map((l) => {
      const at = startOf(doc, l);
      return writeSound(
        { asset: l.asset },
        {
          at,
          for: l.end === undefined || l.end >= doc.durationMs ? null : Math.max(0, l.end - at),
          volume: l.volume,
          trimStart: l.trimStartMs,
          trimEnd: l.trimEndMs,
          fadeIn: l.fadeInMs,
          fadeOut: l.fadeOutMs,
          duck: l.duck,
          whenMuted: l.whenMuted,
          bus: l.bus,
        },
      );
    });
  const faces = [...named].map(([asset, family]) => `@font-face {\n  font-family: "${family}";\n  src: url("${asset}");\n}\n\n`);
  return {
    ...base,
    kind: "html",
    html: [...body, ...sounds].map((line) => `${line}\n`).join(""),
    css: faces.join("") + page.css(),
    fills: "stage",
    card: cardOf(doc),
  };
}
