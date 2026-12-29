/** A name that pops in, holds and fades. It can stay for a set time. */
import { css, html, type BaseAnimation } from "../base.js";

export const namePop: BaseAnimation = {
  comesInMs: 500,
  leavesAt: 2500,
  samples: { user: "PixelWarden" },
  html: html`<ss-effect class="glow" kind="light" at="0.1s" for="1.5s" colours="#ffffff33 accent/10 accent/0"></ss-effect>
    <ss-effect class="sparkles" kind="sparks" count="14" at="0.2s" size="small" colours="#ffffff accent" seed="301"></ss-effect>
    <p class="name" data-line="main" data-fit dir="auto">{user}</p> `,
  css: css`
    .glow {
      inset: 280px 260px;
    }
    .sparkles {
      inset: 360px 260px;
    }

    .name {
      position: absolute;
      left: 960px;
      top: 540px;
      max-width: 1600px;
      margin: 0;
      font:
        900 calc(128px * var(--fit, 1)) / 147px "Nunito",
        "Segoe UI",
        sans-serif;
      letter-spacing: 0.01em;
      white-space: nowrap;
      color: #ffffff;
      text-shadow: 0 0 28px color-mix(in srgb, var(--ss-accent) 70%, transparent);
      translate: -50% -50%;
      animation:
        fade-in 0.312s linear 0.1s backwards,
        pop-in 0.52s 0.1s backwards;
    }

    /* What is here starts when it leaves, however long it stayed. */
    .going-out .name {
      animation: fade-out 0.5s ease-in-out forwards;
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
  `,
};
