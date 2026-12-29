/** Hearts fall gently from the top over a name: big ones near, small ones far away. */
import { css, html } from "../base.js";
import { HEARTS } from "./heart-flood.js";
import { celebration } from "./words.js";

export const heartShower = celebration(
  { at: 500, gone: 4300, smallLine: "#ffc2d4", shadow: "0 4px 18px #5a0020b3" },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.4s" for="3.2s" colours="#ffc2d433 #ff8fb114 #ff8fb100"></ss-effect>
      <ss-effect kind="hearts" from="top" count="70" at="0.3s" fade="0.7s" size="small" speed="slow" colours="${HEARTS}" seed="182"></ss-effect>
      <ss-effect kind="hearts" from="top" count="90" at="0s" fade="0.7s" size="large" speed="slow" colours="${HEARTS}" seed="181"></ss-effect>`,
    css: css`
      .glow {
        inset: 170px 210px 210px;
      }
    `,
  },
);
