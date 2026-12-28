/** A counter: the record light, its name and its number. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { PLACED, REC, SLIP, TAPE } from "./parts.js";

export const COUNTER: ThemeHtml = {
  html: html`<div class="card bk"><i class="rec"></i><span class="one">{name}</span><b class="n">{amount}</b></div>`,
  css: css`${TAPE}${PLACED}${REC}${SLIP}
body {
  justify-content: center;
}

.at-left {
  justify-content: flex-start;
}

.at-right {
  justify-content: flex-end;
}

.at-top {
  align-items: flex-start;
}

.at-bottom {
  align-items: flex-end;
}

.card {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 34px;
  padding: 0 11px;
}

.n {
  font-size: 34px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.new .card {
  animation: slip 0.6s steps(6);
}
`,
};
