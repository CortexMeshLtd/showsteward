/** Water rises up the screen, a drop bounces in, and a reminder to drink (O-06). */
import { css, html, type BaseAnimation } from "../base.js";

export const waterBreak: BaseAnimation = {
  comesInMs: 900,
  samples: { user: "PixelWarden" },
  html: html`<div class="water">
      <i class="body"></i>
      <i class="surface"></i>
      <i class="wave" style="left: 1570px; --drift: -260px"></i>
      <i class="wave" style="left: 1050px; --drift: 260px"></i>
      <i class="wave" style="left: 530px; --drift: -260px"></i>
      <i class="wave" style="left: 10px; --drift: 260px"></i>
    </div>
    <ss-effect class="sparkles" kind="sparks" count="22" at="0.4s" for="4.5s" colours="#bfefff #ffffff" seed="221"></ss-effect>
    <div class="drop">
      <i class="round"></i>
      <i class="tip"></i>
      <i class="shine"></i>
    </div>
    <div class="words">
      <p class="main" data-line="main" data-fit dir="auto">Time for a drink</p>
      <p class="from" data-line="second" data-hide-blank data-fit dir="auto">Courtesy of {user}</p>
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

    .sparkles {
      inset: 40px 60px 280px;
    }

    /* It comes up, bobs a little, and goes down again. */
    .water {
      position: absolute;
      left: -40px;
      top: 640px;
      width: 2000px;
      height: 440px;
      animation: rise 5s both;
    }

    .water i {
      position: absolute;
    }

    .body {
      inset: 8px 0 -8px;
      background: linear-gradient(180deg, #78d2ff00, #46a0ff99);
    }

    .surface {
      top: 5px;
      width: 100%;
      height: 6px;
      background: #beebff8c;
      filter: drop-shadow(0 0 10px #beebff66);
    }

    .wave {
      top: 13px;
      width: 380px;
      height: 26px;
      background: radial-gradient(closest-side, #e6f8ff66, #e6f8ff00);
      animation: drift 5s linear both;
    }

    .drop {
      position: absolute;
      left: 870px;
      top: 172.8px;
      width: 180px;
      height: 200px;
      transform-origin: 50% 0;
      animation:
        drop-in 0.7s var(--bounce) backwards,
        dangle 3s 0.9s,
        fall 0.6s ease-in-out 3.9s forwards,
        fade-out 0.2s ease-in-out 4.3s forwards;
    }

    .drop i {
      position: absolute;
    }

    /* A circle, and a square on its corner whose sides meet it: together they make a drop. */
    .round,
    .tip {
      filter: drop-shadow(0 0 20px #4aa8ff59);
    }

    .round {
      left: 19px;
      top: 55px;
      width: 142px;
      height: 142px;
      border-radius: 50%;
      background: linear-gradient(180deg, #9fdcff, #4aa8ff);
    }

    .tip {
      left: 54.5px;
      top: 40.3px;
      width: 71px;
      height: 71px;
      border-radius: 6px;
      background: linear-gradient(135deg, #d6f5ff, #7cc4ff);
      rotate: 45deg;
    }

    .shine {
      left: 52px;
      top: 106px;
      width: 24px;
      height: 44px;
      border-radius: 50%;
      background: #ffffffaa;
      rotate: 20deg;
    }

    .words {
      position: absolute;
      left: 960px;
      top: 453.6px;
      width: max-content;
      max-width: 1700px;
      font-family: "Nunito", "Segoe UI", sans-serif;
      text-align: center;
      transform-origin: 50% 0;
      translate: -50% 0;
      animation:
        fade-in 0.4s ease-out 0.5s backwards,
        grow 0.45s ease-out 0.5s backwards,
        fade-out 0.5s ease-in-out 4.3s forwards;
    }

    .words p {
      margin: 0;
      white-space: nowrap;
    }

    .main {
      font-size: calc(88.3px * var(--fit, 1));
      font-weight: 800;
      line-height: 102px;
      color: #ffffff;
      text-shadow: 0 5.8px 26.9px #001e50cc;
    }

    .words .from {
      margin-top: 8px;
      font-size: calc(38.4px * var(--fit, 1));
      font-weight: 600;
      line-height: 50px;
      color: #e6f8ff;
      text-shadow: 0 3.8px 19.2px #001e50cc;
      animation: fade-in 0.4s ease-in-out 1.1s backwards;
    }

    @keyframes rise {
      0% {
        translate: 0 450px;
        animation-timing-function: ease-out;
      }
      18% {
        translate: 0 0;
        animation-timing-function: ease-in-out;
      }
      38% {
        translate: 0 12px;
        animation-timing-function: ease-in-out;
      }
      58% {
        translate: 0 -4px;
        animation-timing-function: ease-in-out;
      }
      78% {
        translate: 0 8px;
        animation-timing-function: ease-in-out;
      }
      86% {
        translate: 0 0;
        animation-timing-function: ease-in-out;
      }
      100% {
        translate: 0 450px;
      }
    }

    @keyframes drift {
      to {
        translate: var(--drift) 0;
      }
    }

    @keyframes drop-in {
      from {
        translate: 0 -432.8px;
      }
    }

    @keyframes dangle {
      0%,
      100% {
        rotate: 0deg;
        animation-timing-function: ease-in-out;
      }
      33.3% {
        rotate: 4deg;
        animation-timing-function: ease-in-out;
      }
      66.7% {
        rotate: -4deg;
        animation-timing-function: ease-in-out;
      }
    }

    @keyframes fall {
      to {
        translate: 0 435.2px;
      }
    }

    @keyframes grow {
      from {
        scale: 0.9;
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
