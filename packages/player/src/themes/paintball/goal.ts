/** A goal: its name and how far it has got, over a tube that fills with wet paint. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, inkOn, PILL, TUBE, TUBE_HTML, WORDS } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="row"><b class="one">{name}</b><span class="num hd">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  ${TUBE_HTML}
  <div class="stamp"><b class="one hd">{reached}</b></div>
</div>`,
  css: css`${box()}${PILL}${WORDS}${TUBE}
.card {
  width: fit-content;
  min-width: min(100%, 352px);
  padding: 4px 8px 10px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 8px;
  line-height: 28px;
}

.row .num {
  font-size: 22px;
  color: var(--number);
}

/* A charity campaign may have no goal: what it has raised, and no tube. */
.raised,
.no-goal :is(.of, .tube, .stamp) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.no-goal .card {
  padding-bottom: 4px;
}

/* A label slapped on the full tube. */
.stamp {
  display: none;
  position: absolute;
  inset: auto 0 6px;
  justify-content: center;
}

.reached .stamp {
  display: flex;
  animation: slap 0.5s cubic-bezier(0.2, 1.5, 0.4, 1) backwards;
}

.stamp b {
  max-width: 86%;
  padding: 0 16px;
  font-size: 19px;
  line-height: 27px;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: 14px;
  transform: rotate(-2deg);
}

.stamp b:empty {
  display: none;
}

@keyframes slap {
  from {
    transform: scale(0);
  }
}
`,
};
