/** A mint GG stamp that slams down in the top right corner, tilted 8 degrees (O-05). */
import { css, html, type BaseAnimation } from "../base.js";

export const ggStamp: BaseAnimation = {
  comesInMs: 420,
  html: html`<ss-effect class="sparkles" kind="sparks" count="10" at="0.25s" for="2.15s" size="small" colours="#b8ffcf #ffffff" seed="211"></ss-effect>
    <div class="stamp">
      <div class="frame"></div>
      <div class="ring"></div>
      <p class="words" data-line="main" data-fit>GG</p>
    </div> `,
  css: css`
    .sparkles {
      inset: 30px 0 710px 1360px;
    }

    .stamp {
      position: absolute;
      right: 96px;
      top: 97.2px;
      width: max-content;
      max-width: 1100px;
      padding: 11.5px 38.4px;
      box-sizing: border-box;
      transform-origin: 100% 0;
      rotate: 8deg;
      animation:
        fade-in 0.12s linear backwards,
        slam 0.42s backwards,
        rock 0.3s 0.24s,
        fade-out 0.45s ease-in-out 2.05s forwards;
    }

    .words {
      position: relative;
      margin: 0;
      font:
        400 calc(172.8px * var(--fit, 1)) / 172.8px "Bungee",
        "Nunito",
        sans-serif;
      text-align: center;
      text-transform: uppercase;
      white-space: nowrap;
      color: #b8ffcf;
      text-shadow: 0 0 23px #5fd38dcc;
    }

    .frame {
      position: absolute;
      inset: 0;
      border: 11.5px solid #b8ffcf;
      border-radius: 26.9px;
      background: #0b2a1a40;
      filter: drop-shadow(0 0 30.7px #5fd38d99);
    }

    /* It spreads from the stamp as it hits. */
    .ring {
      position: absolute;
      inset: -6px;
      border: 4px solid #b8ffcfb3;
      border-radius: 34.6px;
      opacity: 0;
      animation: spread 0.56s ease-out 0.24s;
    }

    @keyframes slam {
      0% {
        scale: 2.6;
        animation-timing-function: ease-out;
      }
      57% {
        scale: 1;
        animation-timing-function: ease-out;
      }
      71% {
        scale: 0.94;
        animation-timing-function: ease-out;
      }
      100% {
        scale: 1;
      }
    }

    @keyframes rock {
      0% {
        rotate: 8deg;
        animation-timing-function: ease-out;
      }
      27% {
        rotate: 4deg;
        animation-timing-function: ease-in-out;
      }
      60% {
        rotate: 10deg;
        animation-timing-function: ease-in-out;
      }
      100% {
        rotate: 8deg;
      }
    }

    @keyframes spread {
      from {
        opacity: 0.9;
        scale: 1;
      }
      to {
        opacity: 0;
        scale: 1.35 1.5;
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
