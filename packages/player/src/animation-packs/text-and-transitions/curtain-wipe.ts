/** Cinema curtains close across the screen and open again: change scene while they are shut. */
import { css, html, type BaseAnimation } from "../base.js";

export const curtainWipe: BaseAnimation = {
  comesInMs: 850,
  html: html`<div class="curtain right"></div>
    <div class="curtain left"></div>
    <div class="valance"></div> `,
  css: css`
    /* Four folds, each dark at its sides, and a gold hem. */
    .curtain {
      position: absolute;
      top: -20px;
      width: 1000px;
      height: 1120px;
      background:
        linear-gradient(180deg, #ffe6a3, #c9932a) 0 1097px / 100% 14px no-repeat,
        linear-gradient(90deg, #4a0812, #9c1a2c 30%, #c9303f 50%, #9c1a2c 70%, #4a0812) 0 0 / 250px 100%;
      transform-origin: 0 0;
      animation:
        close 0.85s ease-in-out backwards,
        open 0.85s ease-in-out 1.55s forwards;
    }

    .left {
      left: -20px;
      --off: -1000px;
    }

    .right {
      left: 940px;
      --off: 1000px;
    }

    /* The strip along the top, with a fringe of gold beads. */
    .valance {
      position: absolute;
      left: -10px;
      top: 0;
      width: 1940px;
      height: 116px;
      background: linear-gradient(180deg, #5a0a16, #a3182c 70%, #7a1020);
      filter: drop-shadow(0 0 24px #00000099);
      animation:
        down 0.4s ease-out backwards,
        up 0.4s ease-in-out 2.1s forwards;
    }

    .valance::after {
      content: "";
      position: absolute;
      top: 113px;
      width: 100%;
      border-top: 10px dotted #ffd166;
      filter: drop-shadow(0 0 8px #ffd16699);
    }

    /* Pushed together a little while they are open. */
    @keyframes close {
      from {
        translate: var(--off) 0;
        scale: 0.9 1;
      }
    }

    @keyframes open {
      to {
        translate: var(--off) 0;
        scale: 0.9 1;
      }
    }

    @keyframes down {
      from {
        translate: 0 -150px;
      }
    }

    @keyframes up {
      to {
        translate: 0 -150px;
      }
    }
  `,
};
