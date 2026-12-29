/** A strip along the bottom with the words scrolling past, twice. */
import { css, html, type BaseAnimation } from "../base.js";

export const ticker: BaseAnimation = {
  comesInMs: 400,
  html: html`<div class="strip">
    <p class="words" data-line="main" data-fit dir="auto">Back in five minutes · !mods for the mod list · Thanks for watching</p>
    <div class="tab">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z"></path>
      </svg>
      <span>Info</span>
    </div>
  </div> `,
  css: css`
    .strip {
      position: absolute;
      left: 0;
      top: 984px;
      width: 1920px;
      height: 76px;
      font-family: "Nunito", "Segoe UI", sans-serif;
      background: linear-gradient(180deg, #1a1224eb, #0c0a14f2);
      animation:
        up 0.4s ease-out backwards,
        down 0.5s ease-in-out 29.5s forwards;
    }

    /* A line of light along the top. */
    .strip::before {
      content: "";
      position: absolute;
      top: -2px;
      width: 100%;
      height: 4px;
      background: linear-gradient(90deg, var(--ss-accent), var(--ss-accent-2));
    }

    /* From past the right edge to under the tab, and then again. It has room for about 130 letters. */
    .words {
      position: absolute;
      left: 1940px;
      width: 2400px;
      margin: 0;
      font-size: calc(36px * var(--fit, 1));
      font-weight: 600;
      line-height: 76px;
      text-align: left;
      white-space: nowrap;
      color: #ffffff;
      animation: scroll 14.6s linear 0.4s 2 both;
    }

    .tab {
      position: absolute;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      width: 210px;
      height: 76px;
      font-size: 30px;
      font-weight: 800;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      color: #1a0a14;
      background: linear-gradient(90deg, var(--ss-accent), #ff8fc4);
      filter: drop-shadow(0 0 16px color-mix(in srgb, var(--ss-accent) 50%, transparent));
    }

    .tab svg {
      width: 28px;
      height: 28px;
      fill: none;
      stroke: currentcolor;
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    @keyframes up {
      from {
        translate: 0 140px;
      }
    }

    @keyframes down {
      to {
        translate: 0 140px;
      }
    }

    @keyframes scroll {
      to {
        translate: -4150px 0;
      }
    }
  `,
};
