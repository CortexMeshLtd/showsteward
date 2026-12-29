/** Two spotlights sweep the stage and meet on a name. */
import { css, html } from "../base.js";
import { celebration } from "./words.js";

export const spotlightSweep = celebration(
  { at: 1800, gone: 3400, name: "#fff6d8" },
  {
    behind: html`<div class="beam right"></div>
      <div class="beam left"></div>
      <div class="pool"></div>
      <ss-effect class="sparkles" kind="sparks" count="16" at="1.9s" for="1.5s" size="small" colours="#fff6d8 #ffd166" seed="131"></ss-effect>`,
    css: css`
      .sparkles {
        inset: 350px 410px;
      }

      /* A beam hangs from its lamp, just above the screen, and fades out at its tip so it has no hard end. */
      .beam {
        position: absolute;
        top: -80px;
        width: 240px;
        height: 1150px;
        margin-left: -120px;
        background: linear-gradient(180deg, #fff6d81a, #fff6d84d 65%, #fff6d840 85%, #fff6d800);
        filter: drop-shadow(0 0 40px #fff6d840);
        transform-origin: 50% 0;
        animation:
          sweep 1.9s ease-in-out both,
          fade-in 0.3s ease-out backwards,
          fade-out 0.5s ease-in-out 2.9s forwards;
      }

      /* It starts pointing outwards, swings across, and ends on the name. */
      .left {
        left: 300px;
        --from: 35deg;
        --across: -20deg;
        --on-the-name: -45.9deg;
      }

      .right {
        left: 1620px;
        --from: -35deg;
        --across: 20deg;
        --on-the-name: 45.9deg;
      }

      @keyframes sweep {
        0% {
          rotate: var(--from);
        }
        52.6% {
          rotate: var(--across);
        }
        100% {
          rotate: var(--on-the-name);
        }
      }

      /* Where the two meet on the floor. */
      .pool {
        position: absolute;
        left: 410px;
        top: 390px;
        width: 1100px;
        height: 420px;
        background: radial-gradient(closest-side, #fff6d859, #fff6d81f 55%, #fff6d800);
        animation:
          fade-in 0.5s ease-out 1.7s backwards,
          open 0.6s ease-out 1.7s backwards,
          fade-out 0.5s ease-in-out 2.9s forwards;
      }

      @keyframes open {
        from {
          scale: 0.7;
        }
      }
    `,
  },
);
