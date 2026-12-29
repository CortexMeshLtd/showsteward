/** A stick figure stretches above a card that says to stand up. */
import { css, html, type BaseAnimation } from "../base.js";

export const standUp: BaseAnimation = {
  comesInMs: 900,
  samples: { user: "PixelWarden" },
  html: html`<ss-effect class="sparkles" kind="sparks" count="14" at="0.9s" for="3.9s" size="small" colours="#7dff9a #ffffff" seed="241"></ss-effect>
    <div class="figure">
      <i class="leg" style="rotate: 65deg"></i>
      <i class="leg" style="rotate: 115deg"></i>
      <i class="arm right"></i>
      <i class="arm left"></i>
      <i class="back"></i>
      <i class="head"></i>
    </div>
    <div class="card">
      <p class="words" data-line="main" data-fit dir="auto">Stand up and stretch</p>
      <p class="thanks" data-line="second" data-hide-blank dir="auto">Thanks, {user}</p>
    </div> `,
  css: css`
    .sparkles {
      inset: 340px 310px 140px;
    }

    .figure {
      position: absolute;
      left: 840px;
      top: 360px;
      width: 240px;
      height: 300px;
      transform-origin: 50% 100%;
      animation:
        figure-up 0.7s ease-out 0.2s backwards,
        fade-in 0.3s linear 0.2s backwards,
        lean 2.5s 1.4s,
        figure-down 0.6s ease-in-out 4.4s forwards,
        fade-out 0.4s linear 4.6s forwards;
    }

    .figure i {
      position: absolute;
      background: #ffffff;
      filter: drop-shadow(0 0 12px #7dff9a99);
    }

    .figure .head {
      left: 90px;
      top: 20px;
      width: 60px;
      height: 60px;
      border-radius: 50%;
    }

    /* Every limb is a line, turned about the end it is joined at. */
    .back,
    .arm,
    .leg {
      left: 120px;
      height: 11px;
      transform-origin: 0 50%;
    }

    .back {
      top: 80.5px;
      width: 120px;
      rotate: 90deg;
    }
    .arm {
      top: 98.5px;
      width: 92px;
    }
    .leg {
      top: 198.5px;
      width: 100px;
    }

    /* From down and out to up, and then they sway. */
    .arm.left {
      --down: 150deg;
      --up: 250deg;
      --in: 238deg;
      --out: 256deg;
    }

    .arm.right {
      --down: 30deg;
      --up: -70deg;
      --in: -58deg;
      --out: -76deg;
    }

    .arm {
      animation: stretch 3.1s 0.8s both;
    }

    .card {
      position: absolute;
      left: 960px;
      top: 690px;
      width: max-content;
      max-width: 1500px;
      padding: 30px 56px 32px;
      box-sizing: border-box;
      font-family: "Nunito", "Segoe UI", sans-serif;
      text-align: center;
      translate: -50% 0;
      animation:
        card-up 0.7s ease-out backwards,
        fade-in 0.3s linear backwards,
        card-down 0.6s ease-in-out 4.4s forwards,
        fade-out 0.4s linear 4.6s forwards;
    }

    .card::before {
      content: "";
      position: absolute;
      inset: 0;
      border: 4px solid #7dff9a;
      border-radius: 36px;
      background: linear-gradient(180deg, #13261bf0, #0b1711f0) border-box;
      filter: drop-shadow(0 0 28px #7dff9a59);
    }

    .card p {
      position: relative;
      margin: 0;
    }

    .words {
      font-size: calc(70px * var(--fit, 1));
      font-weight: 800;
      line-height: 81px;
      white-space: nowrap;
      color: #ffffff;
    }

    .card .thanks {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      margin-top: 8px;
      font-size: 36px;
      font-weight: 600;
      line-height: 1.3;
      overflow-wrap: anywhere;
      color: #c9ffd6;
    }

    @keyframes figure-up {
      from {
        translate: 0 540px;
      }
    }

    @keyframes figure-down {
      to {
        translate: 0 540px;
      }
    }

    @keyframes card-up {
      from {
        translate: -50% 510px;
      }
    }

    @keyframes card-down {
      to {
        translate: -50% 510px;
      }
    }

    @keyframes lean {
      0%,
      100% {
        rotate: 0deg;
        animation-timing-function: ease-in-out;
      }
      28% {
        rotate: -6deg;
        animation-timing-function: ease-in-out;
      }
      52% {
        rotate: 6deg;
        animation-timing-function: ease-in-out;
      }
      76% {
        rotate: -6deg;
        animation-timing-function: ease-in-out;
      }
    }

    @keyframes stretch {
      0% {
        rotate: var(--down);
        animation-timing-function: ease-in-out;
      }
      19.4% {
        rotate: var(--up);
        animation-timing-function: ease-in-out;
      }
      41.9% {
        rotate: var(--in);
        animation-timing-function: ease-in-out;
      }
      61.3% {
        rotate: var(--out);
        animation-timing-function: ease-in-out;
      }
      80.6% {
        rotate: var(--in);
        animation-timing-function: ease-in-out;
      }
      100% {
        rotate: var(--up);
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
