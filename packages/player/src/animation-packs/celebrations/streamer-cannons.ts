/** Two party cannons slide into the bottom corners and fire twice. */
import { css, html } from "../base.js";
import { celebration, PARTY } from "./words.js";

export const streamerCannons = celebration(
  { at: 700, gone: 4800 },
  {
    behind: html`<ss-effect kind="confetti" from="corners" count="180" at="0.42s" for="4.58s" fade="0.6s" colours="${PARTY}" seed="142"></ss-effect>
      <ss-effect kind="streamers" count="140" at="2.4s" for="2.6s" fade="0.5s" colours="${PARTY}" seed="143"></ss-effect>
      <ss-effect kind="streamers" count="140" at="0.4s" for="2.8s" fade="0.4s" colours="${PARTY}" seed="141"></ss-effect>
      <div class="cannon right"><i class="barrel"></i><i class="rim"></i></div>
      <div class="cannon left"><i class="barrel"></i><i class="rim"></i></div>`,
    css: css`
      .cannon {
        position: absolute;
        top: 975px;
        width: 240px;
        height: 110px;
        animation:
          slide-in 0.35s ease-out backwards,
          fire 0.32s 0.38s,
          fire 0.32s 2.38s,
          slide-away 0.6s ease-in-out 4.4s forwards;
      }

      .left {
        left: 0;
        rotate: -38deg;
        --off: -260px;
      }

      .right {
        right: 0;
        rotate: 38deg;
        --off: 260px;
      }

      .cannon i {
        position: absolute;
        box-sizing: border-box;
      }

      .barrel {
        inset: 9px 10px;
        border: 4px solid #ffd166;
        border-radius: 30px;
        background: linear-gradient(180deg, #ff8fc4, #ff5fa8 45%, #a8346c);
        filter: drop-shadow(0 0 16px #00000066);
      }

      /* The mouth, at the end that points in. */
      .rim {
        top: 3px;
        width: 34px;
        height: 104px;
        border: 5px solid #ffd166;
        border-radius: 50%;
        background: #2a1830;
      }

      .left .rim {
        right: 1px;
      }
      .right .rim {
        left: 1px;
      }

      @keyframes slide-in {
        from {
          translate: var(--off) 100px;
        }
      }

      @keyframes slide-away {
        to {
          translate: var(--off) 100px;
        }
      }

      @keyframes fire {
        0% {
          scale: 1;
          animation-timing-function: ease-out;
        }
        21.9% {
          scale: 0.88 1.08;
          /* It shakes a little before it is still. */
          animation-timing-function: linear(0, 0.65 5%, 1.25 10%, 1.35 15%, 1.13 20%, 0.91 25%, 0.88 30%, 0.96 35%, 1.03 40%, 1.04 45%, 0.98 60%, 1);
        }
        100% {
          scale: 1;
        }
      }
    `,
  },
);
