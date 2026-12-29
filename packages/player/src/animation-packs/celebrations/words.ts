/**
 * The words in the middle of every celebration: a small line, the name and a message. The first and the last are empty until
 * an alert or a command has something to say there, so any celebration can be an alert's.
 */
import { css, html, type BaseAnimation } from "../base.js";

export const WORDS = html`<div class="words" data-card>
  <p class="small-line" data-line="main" data-hide-blank data-fit dir="auto"></p>
  <p class="name" data-line="title" data-hide-blank data-fit dir="auto">{user}</p>
  <p class="message" data-line="second" data-hide-blank dir="auto"></p>
</div>`;

const s = (ms: number): string => `${ms / 1000}s`;

export interface WordsLook {
  /** When the name pops in, and when the words have gone, ms. */
  readonly at: number;
  readonly gone: number;
  readonly name?: string;
  readonly smallLine?: string;
  readonly shadow?: string;
  /** The name gives a nod then, ms: at a firework's peak. */
  readonly nods?: number;
}

export const wordsCss = ({
  at,
  gone,
  name = "var(--ss-card-text)",
  smallLine = "var(--ss-accent-2)",
  shadow = "0 4.8px 17.3px #000000b3",
  nods,
}: WordsLook): string => css`
  /* The words, in the middle of the screen. */
  .words {
    position: absolute;
    left: 960px;
    top: 520px;
    display: flex;
    flex-direction: column;
    align-items: center;
    width: max-content;
    max-width: 1600px;
    font-family: "Nunito", "Segoe UI", sans-serif;
    text-align: center;
    text-shadow: ${shadow};
    translate: -50% -50%;
    animation:
      fade-out 0.5s ease-in-out ${s(gone - 500)} forwards,
      drift-closer 0.5s ease-out ${s(gone - 500)} forwards;
  }

  .small-line,
  .name,
  .message {
    max-width: 100%;
    margin: 0;
  }

  .small-line {
    font-size: calc(42.24px * var(--fit, 1));
    font-weight: 700;
    line-height: 60px;
    letter-spacing: 0.2em;
    text-transform: uppercase;
    white-space: nowrap;
    color: ${smallLine};
    animation: fade-in 0.3s ease-in-out ${s(at + 200)} backwards;
  }

  .name {
    font-size: calc(119.04px * var(--fit, 1));
    font-weight: 900;
    line-height: 134px;
    letter-spacing: 0.02em;
    white-space: nowrap;
    color: ${name};
    animation:
      fade-in 0.312s linear ${s(at)} backwards,
      pop-in 0.52s ${s(at)} backwards${nods === undefined ? "" : `,\n    nod 0.5s ${s(nods)}`};
  }

  .message {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    margin-top: 7.7px;
    font-size: 40.32px;
    font-weight: 600;
    line-height: 1.4;
    overflow-wrap: anywhere;
    color: #ffffff;
    animation: fade-in 0.3s ease-in-out ${s(at + 350)} backwards;
  }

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

  @keyframes drift-closer {
    to {
      scale: 1.06;
    }
  }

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
  ${
    nods === undefined
      ? ""
      : css`
          @keyframes nod {
            0% {
              scale: 1;
              animation-timing-function: ease-out;
            }
            40% {
              scale: 1.12;
              animation-timing-function: ease-in-out;
            }
            100% {
              scale: 1;
            }
          }
        `
  }
`;

/** The parts of a celebration that go by when its words come and go. */
export const celebration = (look: WordsLook, { behind, css: more = "" }: { readonly behind: string; readonly css?: string }): BaseAnimation => ({
  html: `${behind}\n${WORDS}\n`,
  css: `${wordsCss(look)}${more === "" ? "" : `\n${more}\n`}`,
  comesInMs: look.at + 312,
  card: { x: 960, y: 520, scale: 1.105, room: 1448, fromMs: look.at, leavesMs: look.gone - 500, goes: { scale: 1.06 } },
  samples: { user: "PixelWarden" },
});

/** Party colours: the theme's two with gold, green, violet and white. */
export const PARTY = "accent accent-2 #ffd166 #7dff9a #b388ff #ffffff";
