/** Four volleys of fireworks: each is over in about two seconds, so they overlap. */
import { css, html } from "../base.js";
import { celebration, PARTY } from "./words.js";

export const fireworks = celebration(
  { at: 700, gone: 6200, nods: 2900 },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.7s" for="2.7s" colours="#ffffff33 #b388ff1a #b388ff00"></ss-effect>
      <ss-effect kind="fireworks" count="300" at="4.3s" for="2.2s" fade="0.3s" colours="#ffd166 #ffffff accent" seed="114"></ss-effect>
      <ss-effect kind="fireworks" count="260" at="3s" for="2.5s" colours="${PARTY}" seed="113"></ss-effect>
      <ss-effect kind="fireworks" count="220" at="1.5s" for="2.5s" colours="#ffd166 accent accent-2 #ffffff" seed="112"></ss-effect>
      <ss-effect kind="fireworks" count="300" at="0s" for="2.6s" colours="${PARTY}" seed="111"></ss-effect>`,
    css: css`
      .glow {
        inset: 140px 160px 180px;
      }
    `,
  },
);
