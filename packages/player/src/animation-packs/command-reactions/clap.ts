/** CLAP claps three times, each with a ring of light and a burst of lines. */
import { css, html, type BaseAnimation } from "../base.js";

export const clap: BaseAnimation = {
  comesInMs: 600,
  html: html`<ss-effect class="sparkles" kind="sparks" count="18" at="0.25s" for="2.65s" size="small" colours="#ffd166 #ffffff" seed="231"></ss-effect>
    <i class="ring" style="--at: 1.7s"></i>
    <i class="ring" style="--at: 1s"></i>
    <i class="ring" style="--at: 0.3s"></i>
    <div class="lines">
      <i style="left: 819.6px; top: 391.8px; rotate: 14deg"></i>
      <i style="left: 603.1px; top: 521.7px; rotate: 55.4deg"></i>
      <i style="left: 296.9px; top: 521.7px; rotate: 124.6deg"></i>
      <i style="left: 80.4px; top: 391.8px; rotate: 166deg"></i>
      <i style="left: 80.4px; top: 208.2px; rotate: -166deg"></i>
      <i style="left: 296.9px; top: 78.3px; rotate: -124.6deg"></i>
      <i style="left: 603.1px; top: 78.3px; rotate: -55.4deg"></i>
      <i style="left: 819.6px; top: 208.2px; rotate: -14deg"></i>
    </div>
    <p class="words" data-line="main" data-fit dir="auto">CLAP</p> `,
  css: css`
    .sparkles {
      inset: 240px 310px;
    }

    .words {
      position: absolute;
      left: 960px;
      top: 540px;
      max-width: 1400px;
      margin: 0;
      font:
        400 calc(190px * var(--fit, 1)) / 209px "Bungee",
        "Nunito",
        sans-serif;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      white-space: nowrap;
      color: #ffd166;
      text-shadow: 0 0 30px #ff8a1fb3;
      translate: -50% -50%;
      transform: skewX(-14deg);
      animation:
        fade-in 0.25s ease-in-out backwards,
        first-clap 0.6s backwards,
        clap 0.3s 1s,
        clap 0.3s 1.7s,
        grow-away 0.4s ease-out 2.6s forwards,
        fade-out 0.4s ease-in-out 2.6s forwards;
    }

    .ring {
      position: absolute;
      left: 680px;
      top: 260px;
      width: 560px;
      height: 560px;
      border: 8px solid #ffd166;
      border-radius: 50%;
      filter: drop-shadow(0 0 18px #ffd16699);
      opacity: 0;
      animation: spread 0.8s ease-out var(--at);
    }

    .lines {
      position: absolute;
      left: 510px;
      top: 240px;
      width: 900px;
      height: 600px;
      opacity: 0;
      animation:
        flash 0.42s 0.3s,
        flash 0.42s 1s,
        flash 0.42s 1.7s;
    }

    .lines i {
      position: absolute;
      width: 110px;
      height: 7px;
      margin: -3.5px 0 0 -55px;
      background: #ffffff;
      filter: drop-shadow(0 0 10px #ffd166b3);
    }

    @keyframes first-clap {
      0% {
        scale: 0.3;
        animation-timing-function: ease-out;
      }
      65% {
        scale: 1.18;
        animation-timing-function: ease-in-out;
      }
      100% {
        scale: 1;
      }
    }

    @keyframes clap {
      0% {
        scale: 1;
        animation-timing-function: ease-out;
      }
      30% {
        scale: 1.18;
        animation-timing-function: ease-in-out;
      }
      100% {
        scale: 1;
      }
    }

    @keyframes grow-away {
      to {
        scale: 1.25;
      }
    }

    @keyframes spread {
      from {
        opacity: 0.9;
        scale: 0.5;
      }
      to {
        opacity: 0;
        scale: 2.2;
      }
    }

    @keyframes flash {
      0% {
        opacity: 0;
        scale: 0.85;
        animation-timing-function: ease-out;
      }
      14% {
        opacity: 1;
        scale: 0.92;
        animation-timing-function: ease-out;
      }
      100% {
        opacity: 0;
        scale: 1.15;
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
