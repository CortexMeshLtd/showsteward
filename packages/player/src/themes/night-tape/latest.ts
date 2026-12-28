/** The latest follower and the latest donation: one line, as a camera writes the date. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { PLACED, SLIP, TAPE } from "./parts.js";

/** One line of a list or on its own: small words, a name, and a number in yellow. */
export const STRIP = css`
.strip {
  display: flex;
  gap: 10px;
  width: fit-content;
  max-width: 100%;
  height: 30px;
  padding: 0 11px;
  line-height: 30px;
}

/* Where there is no room, the small words give way before the name does. */
.strip > .lb {
  flex: 0 1000 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.strip > .lb::after {
  content: ":";
}
`;

const CSS = css`${TAPE}${PLACED}${STRIP}${SLIP}
.new .card {
  animation: slip 0.6s steps(6);
}
`;
export const LATEST_FOLLOWER: ThemeHtml = { html: html`<div class="card strip bk"><span class="lb">{label}</span><b class="one">{name}</b></div>`, css: CSS };
export const LATEST_DONATION: ThemeHtml = {
  html: html`<div class="card strip bk"><span class="lb">{label}</span><b class="one">{name}</b><span class="num">{amount}</span></div>`,
  css: CSS,
};
