/** A hand waves hello beside a card with the viewer's name, in the bottom left corner. */
import { css, html, type BaseAnimation } from "../base.js";

export const wave: BaseAnimation = {
  comesInMs: 600,
  samples: { user: "PixelWarden" },
  html: html`<ss-effect class="sparkles" kind="sparks" count="10" at="0.5s" for="3.3s" size="small" colours="#ffcf4d #ffffff accent" seed="251"></ss-effect>
    <div class="hello">
      <p class="card"><span data-line="main" data-fit dir="auto">Hi {user}, welcome in</span></p>
      <div class="hand">
        <i class="palm"></i>
        <i class="thumb"></i>
        <i style="left: 120px; top: 26px; height: 86px; background: #f0b52e"></i>
        <i style="left: 90px; top: 8px; height: 104px"></i>
        <i style="left: 60px; top: 4px; height: 108px; background: #f0b52e"></i>
        <i style="left: 30px; top: 20px; height: 92px"></i>
      </div>
    </div> `,
  css: css`
    .sparkles {
      inset: 830px 990px 30px 30px;
    }

    /* The hand and the card come and go together. */
    .hello {
      position: absolute;
      inset: 0;
      animation:
        come-in 0.6s ease-out backwards,
        fade-in 0.25s linear backwards,
        go 0.6s ease-in-out 3.4s forwards,
        fade-out 0.3s linear 3.7s forwards;
    }

    /* It swings from the wrist: up, nine times across, and down. */
    .hand {
      position: absolute;
      left: 35px;
      top: 790px;
      width: 170px;
      height: 210px;
      transform-origin: 50% 100%;
      animation:
        raise 0.2s ease-in-out 0.5s forwards,
        swing 0.21s ease-in-out 0.7s 9 alternate forwards,
        rest 0.51s ease-in-out 2.59s forwards;
    }

    .hand i {
      position: absolute;
      width: 28px;
      border-radius: 14px;
      background: #ffcf4d;
    }

    .hand .palm {
      left: 28px;
      top: 106px;
      width: 124px;
      height: 104px;
      border-radius: 44px;
      filter: drop-shadow(0 0 16px #00000066);
    }

    .hand .thumb {
      left: 11px;
      top: 111px;
      width: 30px;
      height: 78px;
      border-radius: 15px;
      rotate: -38deg;
    }

    .card {
      position: absolute;
      left: 214px;
      bottom: 80px;
      width: max-content;
      max-width: 1300px;
      margin: 0;
      padding: 20px 40px 20px 32px;
      box-sizing: border-box;
    }

    .card::before {
      content: "";
      position: absolute;
      inset: 0;
      border: 3px solid var(--ss-accent);
      border-radius: 28px;
      background: color-mix(in srgb, var(--ss-card) 92%, transparent);
      filter: drop-shadow(0 0 22px #00000080);
    }

    .card span {
      display: block;
      position: relative;
      font:
        700 calc(46px * var(--fit, 1)) / 58px "Nunito",
        "Segoe UI",
        sans-serif;
      text-align: center;
      white-space: nowrap;
      color: var(--ss-card-text);
    }

    @keyframes come-in {
      from {
        translate: -760px 0;
      }
    }

    @keyframes go {
      to {
        translate: -1500px 0;
      }
    }

    @keyframes raise {
      to {
        rotate: 18deg;
      }
    }

    @keyframes swing {
      from {
        rotate: 18deg;
      }
      to {
        rotate: -12deg;
      }
    }

    @keyframes rest {
      from {
        rotate: -12deg;
      }
      to {
        rotate: 0deg;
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
