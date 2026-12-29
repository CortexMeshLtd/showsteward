/** Hearts rise from the bottom and fill the screen. */
import { css, html } from "../base.js";
import { celebration } from "./words.js";

export const HEARTS = "#ff5f8f #ff8fb1 #ff3d6e #ffc2d4 #e8456b";

export const heartFlood = celebration(
  { at: 400, gone: 3800, name: "#ffffff", smallLine: "#ffc2d4", shadow: "0 4px 18px #5a0020b3" },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.3s" for="3.1s" colours="#ff8fb140 #ff5f8f1f #ff5f8f00"></ss-effect>
      <ss-effect kind="hearts" from="bottom" count="140" at="0s" fade="0.6s" speed="fast" colours="${HEARTS}" seed="161"></ss-effect>`,
    css: css`
      .glow {
        inset: 160px;
      }
    `,
  },
);
