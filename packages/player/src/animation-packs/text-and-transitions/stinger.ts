/** Your name zooms through with streaks of light, over a soft cover: change scene while it is there. */
import { css, html, type BaseAnimation } from "../base.js";

export const stinger: BaseAnimation = {
  comesInMs: 380,
  html: html`<div class="cover"></div>
    <ss-effect class="glow" kind="light" at="0.15s" for="1.15s" colours="#ffffff59 accent/20 accent/0"></ss-effect>
    <i class="streak back" style="top: 943px; --at: 0.39s"></i>
    <i class="streak thick" style="top: 826px; --at: 0.3s"></i>
    <i class="streak back" style="top: 713px; --at: 0.21s"></i>
    <i class="streak" style="top: 598px; --at: 0.12s"></i>
    <i class="streak back thick" style="top: 481px; --at: 0.39s"></i>
    <i class="streak" style="top: 368px; --at: 0.3s"></i>
    <i class="streak back" style="top: 253px; --at: 0.21s"></i>
    <i class="streak thick" style="top: 136px; --at: 0.12s"></i>
    <p class="words" data-line="main" data-fit dir="auto">SHOWSTEWARD</p> `,
  css: css`
    .glow {
      inset: 40px -40px;
    }

    .cover {
      position: absolute;
      inset: 0;
      background: linear-gradient(120deg, #2a0b2e, #16092a 50%, #06223a);
      opacity: 0;
      animation: cover 1.1s 0.25s;
    }

    /* Each goes across the whole screen: every other one the other way. */
    .streak {
      position: absolute;
      left: -750px;
      width: 700px;
      height: 4px;
      border-radius: 4px;
      background: linear-gradient(90deg, #ffffff00, #ffe6f4);
      filter: drop-shadow(0 0 12px color-mix(in srgb, var(--ss-accent) 70%, transparent));
      animation: across 0.7s ease-in-out var(--at) both;
    }

    .thick {
      height: 8px;
    }

    .back {
      left: 1970px;
      background: linear-gradient(270deg, #ffffff00, #e6fdff);
      filter: drop-shadow(0 0 12px color-mix(in srgb, var(--ss-accent-2) 70%, transparent));
      animation-name: across-back;
    }

    .words {
      position: absolute;
      left: 960px;
      top: 540px;
      max-width: 1700px;
      margin: 0;
      font:
        400 calc(170px * var(--fit, 1)) / 196px "Bungee",
        "Nunito",
        sans-serif;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      white-space: nowrap;
      color: #ffffff;
      text-shadow: 0 0 36px color-mix(in srgb, var(--ss-accent) 90%, transparent);
      translate: -50% -50%;
      transform: skewX(-14deg);
      animation:
        fade-in 0.2s ease-out backwards,
        zoom 1.5s both,
        fade-out 0.3s ease-in-out 1.2s forwards;
    }

    @keyframes cover {
      0% {
        opacity: 0;
        animation-timing-function: ease-out;
      }
      32% {
        opacity: 0.94;
      }
      64% {
        opacity: 0.94;
        animation-timing-function: ease-in-out;
      }
      100% {
        opacity: 0;
      }
    }

    @keyframes across {
      to {
        translate: 2720px 0;
      }
    }

    @keyframes across-back {
      to {
        translate: -2720px 0;
      }
    }

    @keyframes zoom {
      0% {
        scale: 0.25;
        animation-timing-function: ease-out;
      }
      25.3% {
        scale: 1;
        animation-timing-function: linear;
      }
      73.3% {
        scale: 1.12;
        animation-timing-function: ease-in-out;
      }
      100% {
        scale: 3.2;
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
