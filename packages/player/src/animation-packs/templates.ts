/**
 * The documents behind S-A02's starting points (the protocol's ANIMATION_TEMPLATES): each already
 * has its layers, timing and sample text, laid out for the stage size chosen (1920 x 1080 or
 * 1080 x 1920). Made only from shapes, text and ShowSteward's own particle presets, plus the
 * streamer's own picture or video where the template is built round one; nothing third-party.
 *
 * Every timed template has an "exit" marker where it starts to go, like the built-ins, so an alert
 * can play it for a set time (S-10). The Lower third stays on screen until it is hidden
 * (`untilHidden`): it holds at that marker until told to leave.
 */
import {
  ANIMATION_FORMAT,
  ANIMATION_LIMITS,
  ANIMATION_VERSION,
  animationDocumentSchema,
  animationTemplate,
  EXIT_MARKER,
  leafLayerSchema,
  type AnimationDocument,
  type AnimationLayerInput,
  type AnimationTemplateKey,
  type FontFaceRef,
  type LeafLayer,
  type PresetUseInput,
} from "@showsteward/protocol";
import { applyPreset } from "../animation/presets.js";

export interface TemplateOptions {
  /** The new document's id and name. */
  readonly id: string;
  readonly name: string;
  readonly stage: { readonly width: number; readonly height: number };
  /** The streamer's picture (image-drop-in) or video (video-with-sound): its asset id. */
  readonly asset?: string;
  /** The video's length, ms, if known (video-with-sound). */
  readonly assetDurationMs?: number | null;
  /**
   * Text pop's "Soft chime": the asset id of the built-in sound of that name, as the window finds it
   * in the media library (`assets.list`). Without it Text pop has no sound.
   */
  readonly sound?: string;
}

const SAMPLES = { user: "mossy_owl" };
const PARTY = ["#ff5fa8", "#6fd8ee", "#f2b84b", "#5fd38d", "#ffffff"];
const SHADOW = { colour: "#000000a6", blur: 24, offsetX: 0, offsetY: 4 };
/** The built-in Nunito: the same on every computer and in OBS (no font from the computer). */
const FONT: FontFaceRef = { kind: "built-in", id: "nunito" };

const r = (v: number): number => Math.round(v * 100) / 100;

function layer(input: AnimationLayerInput, presets: readonly PresetUseInput[] = []): LeafLayer {
  let made = leafLayerSchema.parse(input);
  for (const use of presets) {
    if (made.type === "sound") break;
    made = applyPreset(made, use);
  }
  return made;
}

/** How long a video template is: the video's own length, within 1 s and the longest an animation may be. */
export function videoTemplateLength(assetDurationMs: number | null | undefined): number {
  if (!assetDurationMs || !Number.isFinite(assetDurationMs)) return 5000;
  return Math.max(1000, Math.min(ANIMATION_LIMITS.maxDurationMs, Math.round(assetDurationMs)));
}

/** A new document from one of S-A02's templates. Throws if the template needs a file and none is given. */
export function templateDocument(key: AnimationTemplateKey, options: TemplateOptions): AnimationDocument {
  const template = animationTemplate(key);
  if (!template) throw new Error(`There is no template "${key}".`);
  if (template.needs && !options.asset) throw new Error(`The "${template.name}" template needs a ${template.needs === "image" ? "picture" : "video"}.`);
  const W = options.stage.width;
  const H = options.stage.height;
  /** Sizes are set for the short side of the stage, 1080 px either way round. */
  const s = Math.min(W, H) / 1080;
  const D = template.durationMs ?? videoTemplateLength(options.assetDurationMs);
  const exitAt = D - 500;
  const fadeOut: PresetUseInput = { kind: "exit", preset: "fade", at: exitAt, durationMs: 500 };
  let layers: AnimationLayerInput[] = [];
  let markers: { name: string; t: number }[] = [{ name: EXIT_MARKER, t: exitAt }];

  switch (key) {
    case "text-pop":
      layers = [
        layer(
          {
            type: "text",
            id: "name",
            name: "Name",
            x: W / 2,
            y: H / 2,
            width: r(W * 0.8),
            height: r(170 * s),
            text: "{user}",
            font: { face: FONT, size: r(120 * s), weight: 800 },
            shadow: SHADOW,
          },
          [{ kind: "entrance", preset: "pop", at: 0, durationMs: 400, feel: "springy" }, fadeOut],
        ),
      ];
      // S-A02 '"Soft chime" sound': the built-in sound, from the start.
      if (options.sound) layers.push({ type: "sound", id: "chime", name: "Soft chime", asset: options.sound, volume: 0.7 });
      break;
    case "image-drop-in": {
      const side = r(Math.min(W, H) * 0.45);
      const picY = r(H * 0.42);
      layers = [
        layer(
          {
            type: "text",
            id: "line",
            name: "Text",
            x: W / 2,
            y: r(picY + side / 2 + 70 * s),
            width: r(W * 0.7),
            height: r(100 * s),
            text: "{user}",
            font: { face: FONT, size: r(64 * s), weight: 700 },
            shadow: SHADOW,
          },
          [{ kind: "entrance", preset: "fade", at: 450, durationMs: 300 }, fadeOut],
        ),
        layer({ type: "image", id: "picture", name: "Picture", x: W / 2, y: picY, width: side, height: side, asset: options.asset!, fit: "contain" }, [
          { kind: "entrance", preset: "bounce", at: 0, durationMs: 600, from: "top", distance: r(H * 0.3), feel: "springy" },
          fadeOut,
        ]),
      ];
      break;
    }
    case "video-with-sound":
      layers = [
        layer(
          {
            type: "video",
            id: "video",
            name: "Video",
            x: W / 2,
            y: r(H * 0.45),
            width: r(W * 0.56),
            height: r(H * 0.6),
            asset: options.asset!,
            fit: "contain",
            volume: 0,
          },
          [
            { kind: "entrance", preset: "fade", at: 0, durationMs: 300 },
            { kind: "exit", preset: "fade", at: D - 300, durationMs: 300 },
          ],
        ),
        // The video's own sound, on its own row so its volume can be set (S-A02).
        { type: "sound", id: "sound", name: "Video sound", asset: options.asset!, volume: 1 },
      ];
      markers = [{ name: EXIT_MARKER, t: D - 300 }];
      break;
    case "full-screen-celebration":
      layers = [
        layer(
          {
            type: "text",
            id: "name",
            name: "Name",
            x: W / 2,
            y: H / 2,
            width: r(W * 0.86),
            height: r(220 * s),
            text: "{user}",
            case: "upper",
            font: { face: FONT, size: r(150 * s), weight: 800, letterSpacing: 0.04 },
            shadow: SHADOW,
          },
          [{ kind: "entrance", preset: "pop", at: 200, durationMs: 500, feel: "springy" }, fadeOut],
        ),
        {
          type: "particles",
          id: "confetti",
          name: "Confetti",
          x: W / 2,
          y: H / 2,
          width: W,
          height: H,
          preset: "confetti",
          count: 220,
          colours: PARTY,
          from: "top",
          spread: "wide",
          seed: 7,
          end: exitAt,
        },
      ];
      break;
    case "lower-third": {
      const barW = r(W * 0.44);
      const barH = r(Math.max(H * 0.18, 150 * s));
      const left = r(W * 0.05);
      const cy = r(H * 0.81);
      const slide: PresetUseInput = { kind: "entrance", preset: "slide", at: 0, durationMs: 500, from: "left", distance: r(W * 0.3) };
      const textW = r(barW - 64 * s);
      layers = [
        layer(
          {
            type: "text",
            id: "name",
            name: "Name",
            x: r(left + barW / 2),
            y: r(cy - barH * 0.17),
            width: textW,
            height: r(barH * 0.42),
            text: "{user}",
            align: "left",
            font: { face: FONT, size: r(52 * s), weight: 800 },
          },
          [slide, fadeOut],
        ),
        layer(
          {
            type: "text",
            id: "line-two",
            name: "Line two",
            x: r(left + barW / 2),
            y: r(cy + barH * 0.22),
            width: textW,
            height: r(barH * 0.3),
            text: "Line two",
            align: "left",
            opacity: 0.85,
            font: { face: FONT, size: r(32 * s), weight: 400 },
          },
          [slide, fadeOut],
        ),
        layer(
          {
            type: "shape",
            id: "bar",
            name: "Name bar",
            shape: "rect",
            x: r(left + barW / 2),
            y: cy,
            width: barW,
            height: barH,
            radius: r(12 * s),
            fill: {
              kind: "linear",
              angle: 90,
              stops: [
                { colour: "#1c1530f0", at: 0 },
                { colour: "#120f1ce6", at: 1 },
              ],
            },
            stroke: { colour: "#7b5cff", width: r(3 * s) },
          },
          [slide, fadeOut],
        ),
      ];
      break;
    }
    case "blank":
      layers = [];
      markers = [];
      break;
  }

  return animationDocumentSchema.parse({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: options.id,
    name: options.name,
    group: "mine",
    stage: { width: W, height: H },
    durationMs: D,
    reduceFlashing: true,
    untilHidden: key === "lower-third",
    markers,
    samples: key === "blank" ? {} : SAMPLES,
    layers,
  });
}
