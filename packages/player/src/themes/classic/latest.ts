/** The latest follower and the latest donation. */
import { css, html } from "../theme-html.js";
import { BOX, CARD, LABEL, POP } from "./parts.js";
import type { ClassicHtml } from "./classic-html.js";

const latest = (words: string): ClassicHtml => ({
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div>${words}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}${POP}
.name:has(+ .amount:empty) .dot {
  display: none;
}
`,
});
export const LATEST_FOLLOWER = latest("{name}");
export const LATEST_DONATION = latest('<span class="name">{name}<span class="dot"> · </span></span><span class="amount">{amount}</span>');
