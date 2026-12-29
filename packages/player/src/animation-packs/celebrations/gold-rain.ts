/** Gold confetti and glints fall over a name in gold. */
import { css, html } from "../base.js";
import { celebration } from "./words.js";

export const goldRain = celebration(
  { at: 300, gone: 4300, name: "#ffd166", smallLine: "#ffe6a3", shadow: "0 4px 18px #3a2400cc" },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.25s" for="2.95s" colours="#ffd16640 #f5b9421f #f5b94200"></ss-effect>
      <ss-effect kind="sparks" count="26" at="0.3s" for="4.1s" colours="#fff4d6 #ffd166" seed="152"></ss-effect>
      <ss-effect kind="confetti" from="top" count="260" at="0s" fade="0.7s" colours="#ffd166 #ffe6a3 #f5b942 #fff4d6 #e0a526" seed="151"></ss-effect>`,
    css: css`
      .glow {
        inset: 170px 210px 210px;
      }
    `,
  },
);
