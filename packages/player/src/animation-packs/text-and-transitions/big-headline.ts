/** Big words in the middle of the screen, a rule that draws itself under them, and a smaller line below. It can stay for a set time. */
import { css, html, type BaseAnimation } from "../base.js";

export const bigHeadline: BaseAnimation = {
  comesInMs: 450,
  leavesAt: 3500,
  samples: { user: "PixelWarden" },
  html: html`<ss-effect class="glow" kind="light" at="0.1s" for="2.3s" colours="#ffffff26 accent/10 accent/0"></ss-effect>
    <div class="headline">
      <p class="words" data-line="main" data-fit dir="auto">Big news</p>
      <div class="rule"></div>
      <p class="under" data-line="second" dir="auto">{user}</p>
    </div> `,
  css: css`
    .glow {
      inset: 190px 160px;
    }

    .headline {
      position: absolute;
      left: 960px;
      top: 540px;
      width: max-content;
      max-width: 1760px;
      padding: 24px 40px;
      box-sizing: border-box;
      text-align: center;
      translate: -50% -50%;
      animation:
        fade-in 0.3s ease-out backwards,
        grow 0.45s ease-out backwards;
    }

    .headline p {
      margin: 0;
      white-space: nowrap;
    }

    .words {
      font:
        400 calc(150px * var(--fit, 1)) / 165px "Bungee",
        "Nunito",
        sans-serif;
      letter-spacing: 0.02em;
      text-transform: uppercase;
      color: var(--ss-card-text);
      text-shadow: 0 6px 26px #000000b3;
    }

    /* As wide as the words and the space beside them. */
    .rule {
      height: 7.7px;
      margin: 13.6px -40px 12.7px;
      background: var(--ss-accent);
      filter: drop-shadow(0 0 12px color-mix(in srgb, var(--ss-accent) 50%, transparent));
      animation: draw 0.5s ease-out 0.25s backwards;
    }

    .under {
      overflow: hidden;
      font:
        700 48px / 1.25 "Nunito",
        "Segoe UI",
        sans-serif;
      letter-spacing: 0.04em;
      text-overflow: ellipsis;
      color: var(--ss-accent-2);
      text-shadow: 0 4.8px 17.3px #000000b3;
      animation: fade-in 0.4s ease-in-out 0.5s backwards;
    }

    .going-out .headline {
      animation: leave 0.5s ease-in-out forwards;
    }

    .going-out .rule,
    .going-out .under {
      animation: none;
    }

    @keyframes fade-in {
      from {
        opacity: 0;
      }
    }

    @keyframes grow {
      from {
        scale: 0.86;
      }
    }

    @keyframes draw {
      from {
        scale: 0 1;
      }
    }

    @keyframes leave {
      to {
        opacity: 0;
        scale: 1.04;
      }
    }
  `,
};
