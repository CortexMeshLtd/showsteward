/** Fireworks, streamers and confetti, one after another, for the biggest moments. */
import { css, html } from "../base.js";
import { celebration, PARTY } from "./words.js";

export const grandFinale = celebration(
  { at: 500, gone: 8700, nods: 3000 },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.5s" for="3.1s" colours="#ffffff40 accent/12 accent/0"></ss-effect>
      <ss-effect kind="confetti" from="top" count="260" at="5.6s" fade="0.8s" colours="${PARTY}" seed="174"></ss-effect>
      <ss-effect kind="fireworks" count="300" at="5.2s" for="2.4s" colours="${PARTY}" seed="175"></ss-effect>
      <ss-effect kind="streamers" count="120" at="3.6s" for="2.8s" fade="0.5s" colours="${PARTY}" seed="173"></ss-effect>
      <ss-effect kind="fireworks" count="300" at="1.8s" for="2.6s" colours="#ffd166 accent accent-2 #ffffff" seed="172"></ss-effect>
      <ss-effect kind="finale" count="300" at="0s" for="3.8s" colours="${PARTY}" seed="171"></ss-effect>`,
    css: css`
      .glow {
        inset: 120px 110px 160px;
      }
    `,
  },
);
