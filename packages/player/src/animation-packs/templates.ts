/**
 * The documents behind an assistant's starting points (the protocol's ANIMATION_TEMPLATES): HTML and CSS it can go on from,
 * laid out for the stage size chosen (1920 x 1080 or 1080 x 1920), with the streamer's own picture or video where the
 * template is built round one. The one round a video is a video animation.
 *
 * Every one but the blank one has a time it leaves at, like the built-ins, so an alert can play it for a set time (S-10).
 * The Lower third stays on screen until it is hidden (`untilHidden`): it waits there until told to leave.
 */
import {
  ANIMATION_FORMAT,
  ANIMATION_LIMITS,
  ANIMATION_VERSION,
  animationDocumentSchema,
  animationTemplate,
  writeSound,
  type AnimationDocument,
  type AnimationTemplateKey,
} from "@showsteward/protocol";
import { css, html } from "../themes/theme-html.js";
import { tidyCss, tidyHtml } from "./tidy.js";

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

/** How long a video template is: the video's own length, within 1 s and the longest an animation may be. */
export function videoTemplateLength(assetDurationMs: number | null | undefined): number {
  if (!assetDurationMs || !Number.isFinite(assetDurationMs)) return 5000;
  return Math.max(1000, Math.min(ANIMATION_LIMITS.maxDurationMs, Math.round(assetDurationMs)));
}

const px = (value: number): string => `${Math.round(value)}px`;

const FADES = css`
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }

  @keyframes fade-out {
    to {
      opacity: 0;
    }
  }
`;
const POP = css`
  /* A little too big, then back. */
  @keyframes pop-in {
    0% {
      scale: 0;
      animation-timing-function: ease-out;
    }
    50% {
      scale: 1.15;
      animation-timing-function: ease-in-out;
    }
    100% {
      scale: 1;
    }
  }
`;

/** One line of words, in the middle of what it is in. */
const line = (name: string, size: number, weight: number, top: number, width: number, more = ""): string => css`
  .${name} {
    position: absolute;
    left: 50%;
    top: ${px(top)};
    max-width: ${px(width)};
    margin: 0;
    font:
      ${weight} calc(${px(size)} * var(--fit, 1)) / ${px(size * 1.2)} "Nunito",
      "Segoe UI",
      sans-serif;
    white-space: nowrap;
    color: #ffffff;
    text-shadow: 0 4px 24px #000000a6;
    translate: -50% -50%;
    ${more}
  }
`;
/** What it does when it leaves, however long it stayed. */
const leaves = (name: string): string => css`
  .going-out .${name} {
    animation: fade-out 0.5s ease-in-out forwards;
  }
`;

interface Page {
  readonly html: string;
  readonly css: string;
}

function pageOf(key: Exclude<AnimationTemplateKey, "video-with-sound">, { stage: { width: W, height: H }, asset, sound }: TemplateOptions): Page {
  const short = Math.min(W, H);
  /** Sizes are set for the short side of the stage, 1080 px either way round. */
  const s = short / 1080;
  switch (key) {
    case "text-pop":
      return {
        // S-A02 '"Soft chime" sound': the built-in sound, from the start.
        html: html`<p class="name" data-line="main" data-fit dir="auto">{user}</p>
          ${sound ? `${writeSound({ asset: sound }, { volume: 0.7 })}\n` : ""}`,
        css: `${line(
          "name",
          120 * s,
          800,
          H / 2,
          W * 0.8,
          css`
            animation:
              fade-in 0.24s linear backwards,
              pop-in 0.4s backwards;
          `,
        )}${leaves("name")}${FADES}${POP}`,
      };
    case "image-drop-in": {
      const side = short * 0.45;
      const middle = H * 0.42;
      return {
        html: html`<img class="picture" src="${asset ?? ""}" alt="" />
          <p class="words" data-line="main" data-fit dir="auto">{user}</p> `,
        css: css`
          /* It drops in from the top and bounces. */
          .picture {
            --bounce: linear(
              0,
              0.016,
              0.063,
              0.141,
              0.25,
              0.391,
              0.563,
              0.766,
              1,
              0.891,
              0.813,
              0.766,
              0.75,
              0.766,
              0.813,
              0.891,
              1,
              0.953,
              0.938,
              0.953,
              1,
              0.984,
              1
            );
            position: absolute;
            left: ${px((W - side) / 2)};
            top: ${px(middle - side / 2)};
            width: ${px(side)};
            height: ${px(side)};
            object-fit: contain;
            animation:
              drop-in 0.6s var(--bounce) backwards,
              fade-in 0.15s linear backwards;
          }

          ${line(
            "words",
            64 * s,
            700,
            middle + side / 2 + 70 * s,
            W * 0.7,
            css`
              animation: fade-in 0.3s ease-in-out 0.45s backwards;
            `,
          )}
          .going-out .picture,
.going-out .words {
            animation: fade-out 0.5s ease-in-out forwards;
          }

          @keyframes drop-in {
            from {
              translate: 0 ${px(-H * 0.3)};
            }
          }

          ${FADES}
        `,
      };
    }
    case "full-screen-celebration":
      return {
        html: html`<ss-effect kind="confetti" from="top" count="220" at="0s" for="4.5s" colours="#ff5fa8 #6fd8ee #f2b84b #5fd38d #ffffff" seed="7"></ss-effect>
          <p class="name" data-line="main" data-fit dir="auto">{user}</p> `,
        css: `${line(
          "name",
          150 * s,
          800,
          H / 2,
          W * 0.86,
          css`
            letter-spacing: 0.04em;
            text-transform: uppercase;
            animation:
              fade-in 0.3s linear 0.2s backwards,
              pop-in 0.5s 0.2s backwards;
          `,
        )}${leaves("name")}${FADES}${POP}`,
      };
    case "lower-third": {
      const height = Math.max(H * 0.18, 150 * s);
      return {
        html: html`<div class="bar">
          <p class="name" data-line="main" data-fit dir="auto">{user}</p>
          <p class="under" data-line="second" data-hide-blank dir="auto">Line two</p>
        </div> `,
        css: css`
          .bar {
            position: absolute;
            left: ${px(W * 0.05)};
            top: ${px(H * 0.81 - height / 2)};
            display: flex;
            flex-direction: column;
            justify-content: center;
            width: ${px(W * 0.44)};
            height: ${px(height)};
            padding: 0 ${px(32 * s)};
            box-sizing: border-box;
            border: ${px(3 * s)} solid #7b5cff;
            border-radius: ${px(12 * s)};
            font-family: "Nunito", "Segoe UI", sans-serif;
            color: #ffffff;
            background: linear-gradient(90deg, #1c1530f0, #120f1ce6) border-box;
            animation:
              slide-in 0.5s ease-out backwards,
              fade-in 0.2s linear backwards;
          }

          .bar p {
            overflow: hidden;
            margin: 0;
            white-space: nowrap;
          }

          .name {
            font-size: calc(${px(52 * s)} * var(--fit, 1));
            font-weight: 800;
            line-height: 1.3;
          }

          .under {
            font-size: ${px(32 * s)};
            line-height: 1.3;
            text-overflow: ellipsis;
            opacity: 0.85;
          }
          ${leaves("bar")}@keyframes slide-in {
            from {
              translate: ${px(-W * 0.3)} 0;
            }
          }

          ${FADES}
        `,
      };
    }
    case "blank":
      return { html: "", css: "" };
  }
}

const tidied = (page: Page) => ({ kind: "html", html: tidyHtml(page.html), css: tidyCss(page.css) });

/** A new document from one of S-A02's templates. Throws if the template needs a file and none is given. */
export function templateDocument(key: AnimationTemplateKey, options: TemplateOptions): AnimationDocument {
  const template = animationTemplate(key);
  if (!template) throw new Error(`There is no template "${key}".`);
  if (template.needs && !options.asset) throw new Error(`The "${template.name}" template needs a ${template.needs === "image" ? "picture" : "video"}.`);
  const { width, height } = options.stage;
  const durationMs = template.durationMs ?? videoTemplateLength(options.assetDurationMs);
  const page =
    key === "video-with-sound"
      ? {
          kind: "video",
          video: {
            asset: options.asset,
            box: { x: width * 0.22, y: height * 0.15, width: width * 0.56, height: height * 0.6 },
            fadeInMs: 300,
            fadeOutMs: 300,
            duck: "half",
          },
        }
      : tidied(pageOf(key, options));
  return animationDocumentSchema.parse({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: options.id,
    name: options.name,
    group: "mine",
    stage: { width, height },
    durationMs,
    reduceFlashing: true,
    untilHidden: key === "lower-third",
    leavesAt: key === "blank" ? null : durationMs - (key === "video-with-sound" ? 300 : 500),
    samples: key === "blank" || key === "video-with-sound" ? {} : { user: "mossy_owl" },
    ...page,
  });
}
