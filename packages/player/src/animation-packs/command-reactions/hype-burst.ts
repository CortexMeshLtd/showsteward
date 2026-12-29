/** A huge HYPE, slanted, with a copy in each of the theme's colours behind it, light rays and confetti (O-05). */
import { css, html, type BaseAnimation } from "../base.js";

export const hypeBurst: BaseAnimation = {
  comesInMs: 640,
  html: html`<div class="rays"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <ss-effect class="glow" kind="light" at="0.15s" for="3.45s" colours="#ffffff59 #ff5fa82e #ff5fa800"></ss-effect>
    <ss-effect kind="confetti" from="centre" count="220" at="0.2s" fade="0.6s" colours="accent accent-2 #ffd166 #7dff9a #b388ff #ffffff" seed="201"></ss-effect>
    <b class="hype second" aria-hidden="true">HYPE</b>
    <b class="hype first" aria-hidden="true">HYPE</b>
    <b class="hype">HYPE</b> `,
  css: css`
    .glow {
      inset: 0 110px 180px;
    }

    .hype {
      position: absolute;
      left: 960px;
      top: 450px;
      font:
        400 307.2px / 1.1 "Bungee",
        "Nunito",
        sans-serif;
      letter-spacing: 0.02em;
      color: #ffffff;
      text-shadow: 0 0 30.7px #ffffffb3;
      translate: -50% -50%;
      rotate: -4deg;
      transform: skewX(-14deg);
      animation:
        fade-in 0.312s linear 0.12s backwards,
        pop-in 0.52s 0.12s backwards,
        shake 0.6s ease-in-out 0.9s,
        pop-out 0.6s 3.4s forwards,
        fade-out 0.42s linear 3.58s forwards;
    }

    /* The two copies stick out below, to the right. */
    .first {
      margin: 9.6px 0 0 9.6px;
      color: var(--ss-accent);
      text-shadow: none;
    }

    .second {
      margin: 19.2px 0 0 19.2px;
      color: var(--ss-accent-2);
      text-shadow: 0 0 30.7px color-mix(in srgb, var(--ss-accent-2) 60%, transparent);
    }

    .rays {
      position: absolute;
      left: -140px;
      top: -650px;
      width: 2200px;
      height: 2200px;
      opacity: 0.9;
      animation:
        turn 4s linear both,
        fade-in 0.5s ease-out 0.1s backwards,
        open 0.6s ease-out 0.1s backwards,
        fade-out 0.7s ease-in-out 3.3s forwards;
    }

    .rays i {
      position: absolute;
      inset: 1065px 0;
      background: linear-gradient(90deg, #ffffff00, #ffe6f447 32%, #ffffff00 50%, #e6fdff47 68%, #ffffff00);
    }

    .rays i:nth-child(even) {
      inset: 1080px 0;
    }
    .rays i:nth-child(2) {
      rotate: 22.5deg;
    }
    .rays i:nth-child(3) {
      rotate: 45deg;
    }
    .rays i:nth-child(4) {
      rotate: 67.5deg;
    }
    .rays i:nth-child(5) {
      rotate: 90deg;
    }
    .rays i:nth-child(6) {
      rotate: 112.5deg;
    }
    .rays i:nth-child(7) {
      rotate: 135deg;
    }
    .rays i:nth-child(8) {
      rotate: 157.5deg;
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

    @keyframes pop-out {
      0% {
        scale: 1;
        animation-timing-function: ease-out;
      }
      30% {
        scale: 1.1;
        animation-timing-function: ease-in-out;
      }
      100% {
        scale: 0;
      }
    }

    /* Round the -4 degrees it leans at. */
    @keyframes shake {
      0%,
      100% {
        rotate: -4deg;
      }
      16.7% {
        rotate: 5deg;
      }
      33.3% {
        rotate: -13deg;
      }
      50% {
        rotate: 2deg;
      }
      66.7% {
        rotate: -10deg;
      }
      83.3% {
        rotate: -1deg;
      }
    }

    @keyframes turn {
      to {
        rotate: 70deg;
      }
    }

    @keyframes open {
      from {
        scale: 0.6;
      }
    }
  `,
};
