/**
 * S-A12 Preview with sample data: the awkward samples to try, the frame the stage is drawn in, and
 * the checks list. Pure: the screen (preview-screen.tsx) gives it what the real player found.
 *
 * The checks reuse the player's own: the flashing check (checkFlashing) and the layout report that
 * laying out the stage produced (shrunk or cut text, each layer's reach, the vertical safe area).
 * On top of those, from the document and the media library: what reaches past the stage, missing
 * files, files and layers heavy for OBS, a document too big to send, and words that are hard to
 * read on what is behind them.
 */
import { spell } from "@showsteward/ui";
import {
  ANIMATION_LIMITS,
  ANIMATION_MAX_BYTES,
  allLayers,
  animationTextVariables,
  colourChannels,
  relativeLuminance,
  resolveColour,
  MARQUEE_THEME_COLOURS,
  type AnimationDocument,
  type AnimationLayer,
  type Asset,
  type Paint,
  type TextLayer,
  type ThemeColours,
} from "@showsteward/protocol";
import { layerWindow, type FlashCheck, type LayerReport, type LayoutReport, type Rect } from "@showsteward/player";
import { LONG_NAME } from "../../animations-format.js";
import { mainTextLayer, smallLineLayer } from "../editor-simple.js";

// ---------- "Try it with" ----------

export type SampleId = "short" | "long" | "amount" | "emoji" | "long-message" | "own";

export interface PreviewSample {
  readonly id: SampleId;
  readonly title: string;
  /** The line under the title. */
  readonly detail: string;
  readonly variables: Readonly<Record<string, string>>;
}

/** What "My own" holds. */
export interface OwnWords {
  readonly name: string;
  readonly amount: string;
  readonly message: string;
}

export const SHORT_NAME = "Bo";
export const AMOUNT_NAME = "DeeDeeBricks";
export const EMOJI_NAME = "tin_can_tom";
export const EMOJI_MESSAGE = "🎉🎉 best stream 🐒💚 ありがとう";
/** Twitch's longest chat message is 500 characters; so is the document's longest value. */
export const LONGEST_MESSAGE_LENGTH = ANIMATION_LIMITS.maxVariableLength;
const MESSAGE_WORDS = "This is the longest message Twitch lets anyone send, so you can see where it wraps, shrinks or gets cut short. ";
export const LONGEST_MESSAGE =
  MESSAGE_WORDS.repeat(Math.ceil(LONGEST_MESSAGE_LENGTH / MESSAGE_WORDS.length))
    .slice(0, LONGEST_MESSAGE_LENGTH - 1)
    .trimEnd() + ".";

/** The big numbers "Big amount" puts in each kind of amount, and how its line reads. */
const BIG: readonly { variable: string; value: string; reads: string }[] = [
  { variable: "amount", value: "£1,000.00", reads: "donated £1,000.00" },
  { variable: "bits", value: "100000", reads: "cheered 100000 bits" },
  { variable: "count", value: "100", reads: "gifted 100 subs" },
  { variable: "months", value: "120", reads: "subscribed for 120 months" },
  { variable: "viewers", value: "9999", reads: "raided with 9999 viewers" },
  { variable: "level", value: "25", reads: "reached level 25" },
];
const AMOUNT_VARIABLES = new Set(BIG.map((b) => b.variable));

/** Every {variable} the document's words use. */
export function documentVariables(doc: Pick<AnimationDocument, "layers">): string[] {
  const out: string[] = [];
  for (const layer of allLayers(doc)) if (layer.type === "text") for (const name of animationTextVariables(layer.text)) if (!out.includes(name)) out.push(name);
  return out;
}

/**
 * S-A12's cards: a short name, a very long one, a big amount, an emoji message, the longest message
 * (only when the words show a message), and "My own".
 */
export function previewSamples(doc: Pick<AnimationDocument, "layers" | "samples">, own: OwnWords): PreviewSample[] {
  const base = doc.samples;
  const used = documentVariables(doc);
  const big = BIG.filter((b) => used.includes(b.variable));
  const bigLine = big[0] ?? BIG[0]!;
  const bigVariables: Record<string, string> = { ...base, user: AMOUNT_NAME };
  for (const b of BIG) bigVariables[b.variable] = b.value;
  const out: PreviewSample[] = [
    { id: "short", title: "Short name", detail: SHORT_NAME, variables: { ...base, user: SHORT_NAME } },
    { id: "long", title: "Very long name", detail: LONG_NAME, variables: { ...base, user: LONG_NAME } },
    { id: "amount", title: "Big amount", detail: `${AMOUNT_NAME} ${bigLine.reads}`, variables: bigVariables },
    { id: "emoji", title: "Emoji message", detail: `${EMOJI_NAME}: ${EMOJI_MESSAGE}`, variables: { ...base, user: EMOJI_NAME, message: EMOJI_MESSAGE } },
  ];
  if (used.includes("message")) {
    out.push({
      id: "long-message",
      title: "Longest message",
      detail: `${LONGEST_MESSAGE_LENGTH} characters, the most Twitch allows`,
      variables: { ...base, message: LONGEST_MESSAGE },
    });
  }
  out.push({ id: "own", title: "My own", detail: "Type a name, amount and message", variables: ownVariables(base, own, used) });
  return out;
}

/** "My own": the name, the amount in every kind of amount the words use, and the message. */
export function ownVariables(base: Readonly<Record<string, string>>, own: OwnWords, used: readonly string[]): Record<string, string> {
  const out: Record<string, string> = { ...base, user: own.name, message: own.message };
  const amounts = used.filter((v) => AMOUNT_VARIABLES.has(v));
  for (const v of amounts.length ? amounts : ["amount"]) out[v] = own.amount;
  return out;
}

/** What "My own" starts with: the animation's own sample words. */
export function ownStart(doc: Pick<AnimationDocument, "layers" | "samples">): OwnWords {
  const s = doc.samples;
  const amount = documentVariables(doc).find((v) => AMOUNT_VARIABLES.has(v));
  return { name: s.user ?? "", amount: (amount ? s[amount] : s.amount) ?? "", message: s.message ?? "" };
}

// ---------- the frame ----------

export type PreviewShape = "wide" | "vertical";

export interface PreviewFrame {
  /** The visible frame, CSS px. */
  readonly width: number;
  readonly height: number;
  /** The whole stage inside it, CSS px, and where its left edge sits (negative: the sides are cropped). */
  readonly stageWidth: number;
  readonly stageHeight: number;
  readonly stageLeft: number;
  /** Stage px to CSS px. */
  readonly scale: number;
  /** The stage area the frame shows, stage px. */
  readonly shows: Rect;
}

/**
 * The stage at its real size scaled to fit the room. "wide" shows the whole stage; "vertical" a
 * 1080 x 1920 (9:16) frame: on a wide stage the middle column a phone crop keeps, as tall as the
 * stage; a stage that is already tall is shown whole either way.
 */
export function previewFrame(stage: { width: number; height: number }, shape: PreviewShape, room: { width: number; height: number }): PreviewFrame {
  const W = stage.width;
  const H = stage.height;
  const cropW = shape === "vertical" && isWide(stage) ? (H * 9) / 16 : W;
  const scale = Math.max(0, Math.min(room.width / cropW, room.height / H));
  const left = -((W - cropW) / 2) * scale;
  return {
    width: cropW * scale,
    height: H * scale,
    stageWidth: W * scale,
    stageHeight: H * scale,
    stageLeft: left,
    scale,
    shows: { x: (W - cropW) / 2, y: 0, width: cropW, height: H },
  };
}

/** Wider than 9:16: a phone crop would cut its sides, so it has a vertical safe area. */
export const isWide = (stage: { width: number; height: number }): boolean => (stage.height * 9) / 16 < stage.width;

/** A stage rectangle placed in the frame, CSS px. */
export function rectInFrame(rect: Rect, frame: PreviewFrame): { left: number; top: number; width: number; height: number } {
  return {
    left: (rect.x - frame.shows.x) * frame.scale,
    top: (rect.y - frame.shows.y) * frame.scale,
    width: rect.width * frame.scale,
    height: rect.height * frame.scale,
  };
}

// ---------- the checks ----------

export type CheckTone = "good" | "warn" | "bad" | "info";

export interface PreviewCheck {
  readonly id: string;
  readonly tone: CheckTone;
  readonly text: string;
  /** The layer it is about: the row links to it. */
  readonly layer?: string;
  /** A fix to offer after the text: its words, and the editor screen that makes it ("text" is S-A10). */
  readonly fix?: { readonly label: string; readonly screen: "text" | "sound" | "timeline" };
  /** More detail, for a tooltip. */
  readonly note?: string;
}

export interface CheckInput {
  readonly doc: AnimationDocument;
  /** The player's layout report for the sample on show; null while it lays out. */
  readonly layout: LayoutReport | null;
  /** The player's flashing check. */
  readonly flashing: FlashCheck;
  /** The media library (built-in files included); null when it could not be read. */
  readonly assets: readonly Asset[] | null;
  /** What the player reported while playing: a font or video that would not load. */
  readonly problems?: readonly string[];
  readonly theme?: ThemeColours;
}

const MB = 1024 * 1024;
/** A file bigger than this can make OBS stutter as the animation starts. */
export const HEAVY_FILE_BYTES = 20 * MB;
/** All the files together. */
export const HEAVY_TOTAL_BYTES = 60 * MB;
/** More layers than this is a lot for OBS (S-A07: "Up to 40 layers per animation keeps OBS smooth; most need fewer than ten"). */
export const MANY_LAYERS = 30;
/** More videos than this playing at once is heavy for OBS. */
export const MAX_VIDEOS_AT_ONCE = 2;
/** Words need at least this contrast with what is behind them (WCAG's figure for large text). */
export const MIN_CONTRAST = 3;
/** What a game behind the overlay might be: a bright scene and a dark one. */
export const BRIGHT_SCENE = "#e6e6e6";
export const DARK_SCENE = "#161616";

const quote = (name: string): string => `“${name}”`;
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const percent = (k: number): string => `${Math.round(k * 100)}%`;
const megabytes = (bytes: number): string => `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;

/** How the checks name a text layer: "The name", "The small line", or its own name. */
export function textName(doc: AnimationDocument, id: string, fallback: string): string {
  const main = mainTextLayer(doc);
  if (main?.id === id && main.text.includes("{user}")) return "The name";
  if (main && smallLineLayer(doc, main)?.id === id) return "The small line";
  return quote(fallback);
}

/** Every check, in the order S-A12 lists them. */
export function previewChecks(input: CheckInput): PreviewCheck[] {
  const { doc, layout } = input;
  const theme = input.theme ?? MARQUEE_THEME_COLOURS;
  const out: PreviewCheck[] = [];
  if (layout) {
    out.push(...fitChecks(doc, layout));
    out.push(...safeAreaChecks(doc, layout));
    out.push(...stageEdgeChecks(doc, layout));
  } else out.push({ id: "fit", tone: "info", text: "Measuring the words…" });
  out.push(...flashingChecks(doc, input.flashing));
  if (layout) out.push(...contrastChecks(doc, layout, theme));
  out.push(...fileChecks(doc, input.assets));
  out.push(...weightChecks(doc, input.assets));
  for (const [i, problem] of [...new Set(input.problems ?? [])].entries()) out.push({ id: `player-${i}`, tone: "warn", text: problem });
  return out;
}

/** S-A12 "The name fits its box (shrunk to 62%)"; words cut short or lines left out. */
function fitChecks(doc: AnimationDocument, layout: LayoutReport): PreviewCheck[] {
  const texts = layout.layers.filter((l) => l.type === "text");
  const out: PreviewCheck[] = [];
  const main = mainTextLayer(doc);
  for (const t of texts) {
    const name = textName(doc, t.id, t.name);
    if (t.clippedLines > 0)
      out.push({
        id: `fit-${t.id}`,
        tone: "warn",
        text: `${name} loses ${t.clippedLines} ${t.clippedLines === 1 ? "line" : "lines"}: it shows at most ${maxLines(doc, t.id)}.`,
        layer: t.id,
        fix: { label: "Change the text box", screen: "text" },
      });
    else if (t.overflowed)
      out.push({
        id: `fit-${t.id}`,
        tone: "bad",
        text: `${name} does not fit its box, even shrunk to ${percent(t.shrink ?? 1)}: it is cut short.`,
        layer: t.id,
        fix: { label: "Make the box wider", screen: "text" },
      });
    else if (t.id === main?.id)
      out.push({
        id: `fit-${t.id}`,
        tone: "good",
        text: `${name} fits its box${t.shrink !== null && t.shrink < 0.995 ? ` (shrunk to ${percent(t.shrink)})` : ""}`,
        layer: t.id,
      });
  }
  if (texts.length > 0 && !out.length) out.push({ id: "fit", tone: "good", text: "All the words fit their boxes" });
  return out;
}

const maxLines = (doc: AnimationDocument, id: string): number => {
  const layer = allLayers(doc).find((l) => l.id === id);
  return layer?.type === "text" ? layer.maxLines : 1;
};

/** S-A12 "Everything stays inside the vertical safe area": the words, which a phone crop must keep. */
function safeAreaChecks(doc: AnimationDocument, layout: LayoutReport): PreviewCheck[] {
  if (!layout.safeArea) return [];
  const outside = layout.layers.filter((l) => l.type === "text" && l.outsideSafeArea);
  if (!outside.length) return [{ id: "safe", tone: "good", text: "All the words stay inside the vertical safe area" }];
  return outside.map((l) => ({
    id: `safe-${l.id}`,
    tone: "warn" as const,
    text: `${textName(doc, l.id, l.name)} goes outside the vertical safe area, so a phone crop cuts it.`,
    layer: l.id,
  }));
}

/** Words and pictures that reach past the stage at some moment: that part is never seen. */
function stageEdgeChecks(doc: AnimationDocument, layout: LayoutReport): PreviewCheck[] {
  const stage: Rect = { x: 0, y: 0, width: doc.stage.width, height: doc.stage.height };
  const seen = (l: LayerReport) => ["text", "image", "animated-image", "video"].includes(l.type);
  return layout.layers
    .filter((l) => seen(l) && l.reach && !inside(l.reach, stage))
    .map((l) => ({
      id: `edge-${l.id}`,
      tone: l.type === "text" ? ("warn" as const) : ("info" as const),
      text: `${l.type === "text" ? textName(doc, l.id, l.name) : quote(l.name)} goes past the edge of the stage at some point; that part is not seen.`,
      layer: l.id,
    }));
}

const inside = (a: Rect, b: Rect): boolean => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.width <= b.x + b.width + 1 && a.y + a.height <= b.y + b.height + 1;

/** S-A12 "No strong flashing", from the player's flashing check. */
function flashingChecks(doc: AnimationDocument, check: FlashCheck): PreviewCheck[] {
  const names = new Map(allLayers(doc).map((l) => [l.id, l.name]));
  const note = check.notChecked.length ? `Particles are not checked: ${check.notChecked.map((id) => names.get(id) ?? id).join(", ")}.` : undefined;
  const strong = check.findings.filter((f) => f.strong);
  if (!strong.length) return [{ id: "flashing", tone: "good", text: "No strong flashing", ...(note ? { note } : {}) }];
  return strong.map((f, i) => ({
    id: `flashing-${i}`,
    tone: "bad" as const,
    text: `Strong ${f.kind === "red" ? "red " : ""}flashing from ${seconds(f.start)} to ${seconds(f.end)}, ${Math.round(f.flashesPerSecond)} times a second${f.layers.length ? ` (${f.layers.map((id) => quote(names.get(id) ?? id)).join(", ")})` : ""}. It can harm viewers with photosensitive epilepsy.`,
    ...(f.layers[0] ? { layer: f.layers[0] } : {}),
    fix: { label: "Slow it down", screen: "timeline" as const },
    ...(note ? { note } : {}),
  }));
}

// ---------- contrast ----------

type Rgb = readonly [number, number, number];

const rgbOf = (hex: string): [number, number, number, number] => colourChannels(hex);
const toHex = ([r, g, b]: Rgb): string =>
  `#${[r, g, b]
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
/** `top` (with its own opacity) painted over an opaque `under`. */
function over(top: string, under: string): string {
  const [r, g, b, a] = rgbOf(top);
  const [R, G, B] = rgbOf(under);
  return toHex([r * a + R * (1 - a), g * a + G * (1 - a), b * a + B * (1 - a)]);
}
/** WCAG contrast ratio of two opaque colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

const paintColours = (paint: Paint, theme: ThemeColours): string[] =>
  (paint.kind === "solid" ? [paint.colour] : paint.stops.map((s) => s.colour)).map((c) => resolveColour(c, theme));
const meanAlpha = (colours: readonly string[]): number => colours.reduce((n, c) => n + rgbOf(c)[3], 0) / Math.max(1, colours.length);

/** What is behind a text layer: the filled shape nearest behind it that covers it, or the game. */
function behind(doc: AnimationDocument, layout: LayoutReport, text: LayerReport, theme: ThemeColours): { name: string | null; colours: string[] } {
  const leaves = layout.layers.filter((l) => l.type !== "group");
  const from = leaves.findIndex((l) => l.id === text.id);
  const layers = new Map(allLayers(doc).map((l) => [l.id, l]));
  for (const l of leaves.slice(from + 1)) {
    const layer = layers.get(l.id);
    if (layer?.type !== "shape" || !layer.fill || !l.reach || !text.reach || !inside(text.reach, l.reach)) continue;
    const fill = paintColours(layer.fill, theme);
    if (meanAlpha(fill) < 0.5) continue;
    // A fill that lets a little through is seen over a bright or a dark game.
    return { name: layer.name, colours: fill.flatMap((c) => [over(c, BRIGHT_SCENE), over(c, DARK_SCENE)]) };
  }
  return { name: null, colours: [BRIGHT_SCENE, DARK_SCENE] };
}

/** Whether a text layer's outline or shadow sets it apart from `ground`. */
function edged(layer: TextLayer, ground: string, theme: ThemeColours): boolean {
  const outline = layer.outline && layer.outline.width >= Math.max(2, layer.font.size / 30) ? over(resolveColour(layer.outline.colour, theme), ground) : null;
  if (outline && contrast(outline, ground) >= MIN_CONTRAST) return true;
  const shadow = layer.shadow;
  if (shadow && shadow.blur <= Math.max(16, layer.font.size / 4) && rgbOf(resolveColour(shadow.colour, theme))[3] >= 0.6) {
    return contrast(over(resolveColour(shadow.colour, theme), ground), ground) >= MIN_CONTRAST;
  }
  return false;
}

/** S-A12 "The small line is hard to read over a bright game. Add an outline". */
function contrastChecks(doc: AnimationDocument, layout: LayoutReport, theme: ThemeColours): PreviewCheck[] {
  const layers = new Map(allLayers(doc).map((l) => [l.id, l]));
  const out: PreviewCheck[] = [];
  let checked = 0;
  for (const t of layout.layers) {
    const layer = layers.get(t.id);
    if (layer?.type !== "text") continue;
    checked++;
    const ground = behind(doc, layout, t, theme);
    const ink = resolveColour(layer.colour, theme);
    const poor = ground.colours.filter((g) => contrast(over(ink, g), g) < MIN_CONTRAST && !edged(layer, g, theme));
    if (!poor.length) continue;
    const name = textName(doc, t.id, t.name);
    const where = ground.name
      ? `on ${quote(ground.name)}`
      : poor.every((g) => relativeLuminance(g) > 0.4)
        ? "over a bright game"
        : poor.every((g) => relativeLuminance(g) <= 0.4)
          ? "over a dark game"
          : "over a game";
    out.push({
      id: `contrast-${t.id}`,
      tone: "warn",
      text: `${name} is hard to read ${where}.`,
      layer: t.id,
      fix: ground.name ? { label: spell("Change its colour"), screen: "text" } : { label: "Add an outline", screen: "text" },
    });
  }
  if (checked > 0 && !out.length) out.push({ id: "contrast", tone: "good", text: "The words stand out from what is behind them" });
  return out;
}

// ---------- files ----------

interface FileUse {
  readonly layer: string;
  readonly layerName: string;
  readonly asset: string;
}

/** The files the animation plays on stream: its pictures, videos, sounds and font files. Hidden layers are left out. */
export function filesUsed(doc: AnimationDocument): FileUse[] {
  const out: FileUse[] = [];
  for (const group of [null, ...doc.layers.filter((l) => l.type === "group")]) {
    if (group?.hidden) continue;
    for (const layer of group ? group.children : doc.layers) {
      if (layer.hidden) continue;
      if (layer.type === "image" || layer.type === "animated-image") out.push({ layer: layer.id, layerName: layer.name, asset: layer.asset });
      else if (layer.type === "video" || layer.type === "sound") out.push({ layer: layer.id, layerName: layer.name, asset: layer.asset });
      else if (layer.type === "text" && layer.font.face.kind === "asset") out.push({ layer: layer.id, layerName: layer.name, asset: layer.font.face.asset });
    }
  }
  return out;
}

/** Files the animation uses that are no longer in the media library. */
function fileChecks(doc: AnimationDocument, assets: readonly Asset[] | null): PreviewCheck[] {
  const uses = filesUsed(doc);
  if (!uses.length) return [];
  if (!assets) return [{ id: "files", tone: "info", text: "Your files could not be checked just now." }];
  const byId = new Map(assets.map((a) => [a.id, a]));
  const out: PreviewCheck[] = [];
  const said = new Set<string>();
  for (const use of uses) {
    const asset = byId.get(use.asset);
    const key = `${use.layer}:${use.asset}`;
    if (said.has(key)) continue;
    said.add(key);
    if (!asset)
      out.push({
        id: `missing-${use.layer}`,
        tone: "bad",
        text: `${quote(use.layerName)} uses a file that is not in your assets (${use.asset}), so it is left out.`,
        layer: use.layer,
        fix: { label: "Choose another file", screen: "timeline" },
      });
  }
  return out;
}

/** Heavy files, too many layers, too many videos or particles at once, a document too big to send. */
function weightChecks(doc: AnimationDocument, assets: readonly Asset[] | null): PreviewCheck[] {
  const out: PreviewCheck[] = [];
  const bytes = new TextEncoder().encode(JSON.stringify(doc)).length;
  if (bytes > ANIMATION_MAX_BYTES)
    out.push({
      id: "doc-size",
      tone: "bad",
      text: `This animation is too big to send to OBS (${Math.ceil(bytes / 1024)} KB; at most ${ANIMATION_MAX_BYTES / 1024} KB). Remove some layers or keyframes.`,
    });

  if (assets) {
    const byId = new Map(assets.map((a) => [a.id, a]));
    const seen = new Set<string>();
    let total = 0;
    for (const use of filesUsed(doc)) {
      const asset = byId.get(use.asset);
      if (!asset || seen.has(asset.id)) continue;
      seen.add(asset.id);
      total += asset.bytes;
      if (asset.bytes > HEAVY_FILE_BYTES)
        out.push({
          id: `heavy-${asset.id}`,
          tone: "warn",
          text: `${quote(asset.name)} is ${megabytes(asset.bytes)}. A file this big can make OBS stutter as the animation starts.`,
          layer: use.layer,
        });
      const big =
        (asset.kind === "video" || asset.kind === "animated-image") &&
        asset.width !== null &&
        asset.height !== null &&
        asset.width * asset.height > doc.stage.width * doc.stage.height * 1.05;
      if (big)
        out.push({
          id: `large-${asset.id}`,
          tone: "warn",
          text: `${quote(asset.name)} is ${asset.width} × ${asset.height}, bigger than the stage. A smaller copy plays more smoothly in OBS.`,
          layer: use.layer,
        });
    }
    if (total > HEAVY_TOTAL_BYTES)
      out.push({ id: "heavy-total", tone: "warn", text: `Its files add up to ${megabytes(total)}. OBS loads all of them each time it plays.` });
  }

  const count = allLayers(doc).length;
  if (count > MANY_LAYERS)
    out.push({ id: "layers", tone: "warn", text: `${count} layers is a lot for OBS. Up to 40 keeps it smooth; most animations need fewer than ten.` });

  const atOnce = (type: "video" | "particles", weight: (layer: AnimationLayer) => number): number => {
    const spans = allLayers(doc)
      .filter((l) => l.type === type && !l.hidden)
      .map((l) => ({ ...layerWindow(l, doc.durationMs), w: weight(l) }));
    let most = 0;
    for (const s of spans)
      most = Math.max(
        most,
        spans.filter((o) => o.start <= s.start && o.end > s.start).reduce((n, o) => n + o.w, 0),
      );
    return most;
  };
  const videos = atOnce("video", () => 1);
  if (videos > MAX_VIDEOS_AT_ONCE)
    out.push({ id: "videos", tone: "warn", text: `${videos} videos play at the same time. More than ${MAX_VIDEOS_AT_ONCE} at once can make OBS stutter.` });
  const pieces = atOnce("particles", (l) => (l.type === "particles" ? l.count : 0));
  if (pieces > ANIMATION_LIMITS.maxParticles)
    out.push({
      id: "particles",
      tone: "warn",
      text: `Up to ${pieces} particles are on screen at once. More than ${ANIMATION_LIMITS.maxParticles} can make OBS stutter.`,
    });
  return out;
}

/** "Sent. Look at OBS…" or why nothing played (S-A12's toast). */
export function sentWords(pages: number, holds = false): { kind: "done" | "warning"; title: string; text?: string } {
  // S-A02 Lower third: the test holds like the real thing.
  if (pages > 0 && holds)
    return {
      kind: "done",
      title: "Sent. Look at OBS: it stays in the scene on air until you hide it",
      text: "Press Hide it when you have seen it. It goes by itself after an hour.",
    };
  if (pages > 0) return { kind: "done", title: "Sent. Look at OBS: it plays once in the scene on air" };
  return {
    kind: "warning",
    title: "Nothing played: no overlay page is open",
    text: "Give the scene on air a layout in Overlay layouts, or check its overlay source is switched on in OBS, then send the test again.",
  };
}

// ---------- the checks as listed (UX-139) ----------

/** One line in S-A12's Checks: a check on its own, or checks of one kind folded into one line with a count. */
export interface CheckGroup {
  readonly id: string;
  readonly tone: CheckTone;
  /** "5 layers go outside the vertical safe area, so a phone crop cuts them."; null for a check on its own. */
  readonly summary: string | null;
  readonly checks: readonly PreviewCheck[];
}

/** What a run of checks of one kind says in one line, by the start of their ids. */
const KIND_WORDS: Readonly<Record<string, (n: number) => string>> = {
  fit: (n) => `${n} text layers don't fit their boxes as they are.`,
  safe: (n) => `${n} layers go outside the vertical safe area, so a phone crop cuts them.`,
  edge: (n) => `${n} layers go past the edge of the stage at some point; those parts are not seen.`,
  flashing: (n) => `${n} stretches of strong flashing. They can harm viewers with photosensitive epilepsy.`,
  contrast: (n) => `${n} layers are hard to read.`,
  missing: (n) => `${n} layers use files that are not in your assets, so they are left out.`,
  heavy: (n) => `${n} files are big enough to make OBS stutter as the animation starts.`,
  large: (n) => `${n} videos are bigger than the stage. Smaller copies play more smoothly in OBS.`,
  player: (n) => `${n} things would not load while it played.`,
};
const TONE_RANK: Readonly<Record<CheckTone, number>> = { good: 0, info: 1, warn: 2, bad: 3 };
const kindOf = (check: PreviewCheck): string | null => {
  const kind = check.id.slice(0, check.id.indexOf("-"));
  return check.id !== "heavy-total" && kind in KIND_WORDS ? kind : null;
};

/**
 * S-A12's Checks as listed: checks with a fix button first, so the one to act on is read first; then the
 * rest in their order, where two or more of one kind without a fix share one line with a count and
 * their names in a fold. Every check, and every fix button, is kept.
 */
export function checkGroups(checks: readonly PreviewCheck[]): CheckGroup[] {
  const alone = (check: PreviewCheck): CheckGroup => ({ id: check.id, tone: check.tone, summary: null, checks: [check] });
  const fixed = checks.filter((c) => c.fix && c.layer);
  const rest = checks.filter((c) => !(c.fix && c.layer));
  const foldable = (c: PreviewCheck): string | null => (c.tone === "good" ? null : kindOf(c));
  const counts = new Map<string, number>();
  for (const c of rest) {
    const kind = foldable(c);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const out: CheckGroup[] = fixed.map(alone);
  const placed = new Set<string>();
  for (const c of rest) {
    const kind = foldable(c);
    if (!kind || (counts.get(kind) ?? 0) < 2) {
      out.push(alone(c));
      continue;
    }
    if (placed.has(kind)) continue;
    placed.add(kind);
    const same = rest.filter((r) => foldable(r) === kind);
    const tone = same.reduce<CheckTone>((worst, r) => (TONE_RANK[r.tone] > TONE_RANK[worst] ? r.tone : worst), "good");
    out.push({ id: `kind-${kind}`, tone, summary: KIND_WORDS[kind]!(same.length), checks: same });
  }
  return out;
}
