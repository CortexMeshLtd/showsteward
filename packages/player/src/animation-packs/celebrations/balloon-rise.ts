/** Eight balloons float up past a name, each at its own speed. */
import { css, html } from "../base.js";
import { celebration } from "./words.js";

/** Where each is, when it sets off, how long it takes, how far it drifts, and its colour. The last is the furthest back. */
const BALLOONS = [
  ["190px", "0.6s", "4.7s", "30px", "#ff5fa8"],
  ["430px", "0s", "5s", "-50px", "#5ff3ff"],
  ["650px", "1.3s", "4.5s", "70px", "#ffd166"],
  ["870px", "0.3s", "4.9s", "-30px", "#7dff9a"],
  ["1070px", "0.9s", "4.6s", "50px", "#b388ff"],
  ["1290px", "0.15s", "5.1s", "-70px", "#ff8a5c"],
  ["1510px", "1.6s", "4.4s", "30px", "#ff5fa8"],
  ["1740px", "0.45s", "4.8s", "-50px", "#5ff3ff"],
] as const;

export const balloonRise = celebration(
  { at: 900, gone: 6700 },
  {
    behind: html`<ss-effect class="sparkles" kind="sparks" count="16" at="0.9s" for="5.7s" size="small" colours="#ffffff #ffd166" seed="121"></ss-effect> ${[
        ...BALLOONS,
      ]
        .reverse()
        .map(
          ([x, wait, rise, drift, colour]) =>
            `<div class="balloon" style="left: ${x}; --wait: ${wait}; --rise: ${rise}; --drift: ${drift}; --colour: ${colour}"><i class="string"></i><i class="skin"></i><i class="shine"></i></div>`,
        )
        .join("\n")}`,
    css: css`
      .sparkles {
        inset: 310px 310px 350px;
      }

      /* Each says where it is, when it sets off, how long it takes and its colour, in its style. */
      .balloon {
        position: absolute;
        top: 0;
        width: 150px;
        height: 430px;
        margin-left: -75px;
        transform-origin: 50% 0;
        animation:
          rise var(--rise) linear var(--wait) both,
          sway 1s ease-in-out var(--wait) infinite alternate both;
      }

      .balloon i {
        position: absolute;
      }

      .skin {
        left: 5px;
        top: 4px;
        width: 140px;
        height: 172px;
        border-radius: 50%;
        background: radial-gradient(
          closest-side,
          color-mix(in srgb, var(--colour), #ffffff 35%),
          var(--colour) 65%,
          color-mix(in srgb, var(--colour), #000000 25%)
        );
        filter: drop-shadow(0 0 14px #00000040);
      }

      .shine {
        left: 36px;
        top: 29px;
        width: 28px;
        height: 46px;
        border-radius: 50%;
        background: #ffffff70;
        rotate: 25deg;
      }

      .string {
        left: 74px;
        top: 176px;
        width: 2px;
        height: 250px;
        background: #ffffffb3;
      }

      @keyframes rise {
        0% {
          translate: 0 1180px;
        }
        50% {
          translate: var(--drift) 360px;
        }
        100% {
          translate: 0 -460px;
        }
      }

      @keyframes sway {
        from {
          rotate: -5deg;
        }
        to {
          rotate: 5deg;
        }
      }
    `,
  },
);
