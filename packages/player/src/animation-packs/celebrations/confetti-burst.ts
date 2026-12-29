/** Confetti from both bottom corners, then a second burst, round a name. */
import { css, html } from "../base.js";
import { celebration, PARTY } from "./words.js";

export const confettiBurst = celebration(
  { at: 250, gone: 3800 },
  {
    behind: html`<ss-effect class="glow" kind="light" at="0.2s" for="2.4s" colours="#ffffff40 accent/12 accent/0"></ss-effect>
      <ss-effect class="sparkles" kind="sparks" count="18" at="0.4s" for="3.3s" size="small" colours="#ffffff #ffd166" seed="102"></ss-effect>
      <ss-effect kind="confetti" from="bottom" count="220" at="1.3s" for="2.7s" fade="0.6s" colours="${PARTY}" seed="103"></ss-effect>
      <ss-effect kind="confetti" from="corners" count="300" at="0.15s" for="2.85s" fade="0.5s" size="large" colours="${PARTY}" seed="101"></ss-effect>`,
    css: css`
      /* An effect fills the screen unless it is told where to be. */
      .glow {
        inset: 170px 210px 210px;
      }
      .sparkles {
        inset: 310px 310px 350px;
      }
    `,
  },
);
