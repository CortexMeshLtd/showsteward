/** Text (O-07): plain words in a colour and size of their own, or on the card. */
import { css, html, WHOLE_LINES } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { BOX, CARD, LABEL } from "./parts.js";

export const TEXT_LABEL: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="text">{text}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}
/* The same size whatever size the text is. */
.label {
  font-size: 16px;
}

.text {
  font-size: calc(35px * var(--ss-size) * var(--text-fit, 1));
  white-space: pre-wrap;
}

/* Words alone, from the top of the box: nothing of a card is there. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .card {
  padding: 0;
  font-weight: 400;
  font-style: normal;
  line-height: 1.2;
  text-align: var(--ss-align);
  text-shadow: none;
  background: none;
  border: 0;
  box-shadow: none;
}

body:not(.on-card) .card::before {
  content: none;
}

body:not(.on-card) .text {
  font-size: calc(48px * var(--ss-size) * var(--text-fit, 1));
}
${WHOLE_LINES(".text")}`,
};
