/** A big red FAIL that drops in, shakes, and drops away. */
import { css, html, type BaseAnimation } from "../base.js";

export const fail: BaseAnimation = {
  comesInMs: 500,
  html: html`<div class="edges"></div>
    <div class="stamp">
      <p class="words" data-line="main" data-fit dir="auto">FAIL</p>
    </div> `,
  css: css`
    body {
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
    }

    /* The edges of the screen go a little red. */
    .edges {
      position: absolute;
      inset: 0;
      background: radial-gradient(closest-side, #ff1f3000 70%, #ff1f3024);
      animation:
        fade-in 0.35s ease-out 0.3s backwards,
        fade-out 0.5s ease-in-out 1.4s forwards;
    }

    .stamp {
      position: absolute;
      left: 960px;
      top: 520px;
      width: max-content;
      max-width: 1700px;
      padding: 6px 48px;
      box-sizing: border-box;
      translate: -50% -50%;
      rotate: -6deg;
      animation:
        drop-in 0.5s var(--bounce) backwards,
        fade-in 0.12s linear backwards,
        shake 0.4s ease-in-out 0.52s,
        drop-out 0.4s ease-in-out 1.6s forwards,
        tip-over 0.3s ease-in-out 1.7s forwards,
        fade-out 0.4s ease-in-out 1.6s forwards;
    }

    .stamp::before {
      content: "";
      position: absolute;
      inset: 0;
      border: 12px solid #ff3b4a;
      border-radius: 24px;
      background: #1a050859;
      filter: drop-shadow(0 0 22px #ff3b4a66);
    }

    .words {
      position: relative;
      margin: 0;
      font:
        400 calc(210px * var(--fit, 1)) / 221px "Bungee",
        "Nunito",
        sans-serif;
      letter-spacing: 0.04em;
      text-align: center;
      text-transform: uppercase;
      white-space: nowrap;
      color: #ff3b4a;
      /* White round the letters, behind their own colour. */
      -webkit-text-stroke: 6px #ffffff;
      paint-order: stroke fill;
      text-shadow: 0 8px 24px #4a0008cc;
    }

    @keyframes drop-in {
      from {
        translate: -50% calc(-50% - 780px);
      }
    }

    @keyframes drop-out {
      to {
        translate: -50% calc(-50% + 240px);
      }
    }

    /* Round the -6 degrees it is stamped at. */
    @keyframes shake {
      0%,
      100% {
        rotate: -6deg;
      }
      20% {
        rotate: 0deg;
      }
      40% {
        rotate: -11deg;
      }
      60% {
        rotate: -2deg;
      }
      80% {
        rotate: -9deg;
      }
    }

    @keyframes tip-over {
      to {
        rotate: 8deg;
      }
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
  `,
};
