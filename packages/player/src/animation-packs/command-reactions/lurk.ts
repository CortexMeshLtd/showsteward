/** A pair of eyes peeks out of a bush in the bottom left corner, blinks, and looks at the lurker's name. */
import { css, html, type BaseAnimation } from "../base.js";

export const lurk: BaseAnimation = {
  comesInMs: 1200,
  samples: { user: "mossy_owl" },
  html: html`<div class="peeker">
      <div class="bush"></div>
      <div class="leaf right"></div>
      <div class="leaf left"></div>
      <div class="eye right"><i></i></div>
      <div class="eye left"><i></i></div>
    </div>
    <p class="pill"><span data-line="main" data-fit dir="auto">{user} is lurking</span></p> `,
  css: css`
    .peeker {
      position: absolute;
      left: 0;
      top: 840px;
      width: 380px;
      height: 260px;
      animation:
        peek 0.6s ease-out backwards,
        hide 0.6s ease-in-out 3.4s forwards;
    }

    .bush {
      position: absolute;
      top: 80px;
      width: 380px;
      height: 240px;
      border-radius: 50%;
      background: radial-gradient(closest-side, #2f6a3c, #245431 70%, #173a22);
      filter: drop-shadow(0 0 20px #00000066);
    }

    .leaf {
      position: absolute;
      top: 120px;
      width: 110px;
      height: 60px;
      border-radius: 50%;
      background: #3f7a4c;
    }

    .leaf.left {
      left: 15px;
      rotate: -30deg;
    }
    .leaf.right {
      left: 255px;
      rotate: 30deg;
    }

    .eye {
      position: absolute;
      top: 69px;
      width: 62px;
      height: 78px;
      border-radius: 50%;
      background: #ffffff;
      animation:
        blink 0.18s ease-in-out 1.5s,
        blink 0.18s ease-in-out 2.9s;
    }

    .eye.left {
      left: 127px;
    }
    .eye.right {
      left: 199px;
    }

    /* The pupil looks at the words, away, and back. */
    .eye i {
      position: absolute;
      left: 17px;
      top: 30px;
      width: 28px;
      height: 34px;
      border-radius: 50%;
      background: #14100c;
      animation: look-round 2.2s ease-in-out 0.6s both;
    }

    .pill {
      position: absolute;
      left: 360px;
      top: 990px;
      width: max-content;
      max-width: 1400px;
      margin: 0;
      padding: 16px 30px;
      box-sizing: border-box;
      transform-origin: 0 50%;
      translate: 0 -50%;
      animation:
        fade-in 0.3s ease-out 0.9s backwards,
        grow 0.35s ease-out 0.9s backwards,
        fade-out 0.4s ease-in-out 3.4s forwards;
    }

    .pill::before {
      content: "";
      position: absolute;
      inset: 0;
      border: 3px solid #7dd69a99;
      border-radius: 40px;
      background: #101814e0;
      filter: drop-shadow(0 0 18px #00000066);
    }

    .pill span {
      display: block;
      position: relative;
      font:
        700 calc(40px * var(--fit, 1)) / 48px "Nunito",
        "Segoe UI",
        sans-serif;
      text-align: center;
      white-space: nowrap;
      color: #ffffff;
    }

    @keyframes peek {
      from {
        translate: 0 280px;
      }
    }

    @keyframes hide {
      to {
        translate: 0 280px;
      }
    }

    @keyframes blink {
      0%,
      100% {
        scale: 1;
      }
      44% {
        scale: 1 0.1;
      }
    }

    @keyframes look-round {
      0% {
        translate: -10px 0;
      }
      13.6%,
      68.2% {
        translate: 12px -4px;
      }
      81.8% {
        translate: -8px 2px;
      }
      100% {
        translate: 12px -4px;
      }
    }

    @keyframes grow {
      from {
        scale: 0.85;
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
