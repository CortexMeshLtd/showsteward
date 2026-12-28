/** The lists: what has just happened, the leaderboard, and Top of the stream. Each row is a black tab with a painted edge. */
import { EVENT_KINDS, icon, iconFor, iconForCss, TOP_KINDS } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, PLATE, WORDS } from "./parts.js";

const LIST = (side: string): string => css`${box(side, "flex-start")}${PLATE}${WORDS}
.card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}

.label {
  padding: 0 12px;
  font-size: 18px;
  line-height: 28px;
}

.row {
  display: flex;
  align-items: center;
  gap: 9px;
  max-width: 100%;
  min-height: 32px;
  padding: 0 12px 0 8px;
  color: var(--on-tab);
  background: color-mix(in srgb, var(--tab) 88%, transparent);
  border-left: 5px solid var(--ss-fill-top);
}

.row .num {
  color: var(--brass-light);
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card">
  <div class="plate head label one">{label}</div>
  <div class="row" each="event">${iconFor(EVENT_KINDS)}<b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${LIST("var(--ss-side)")}${iconForCss(EVENT_KINDS)}
.card {
  justify-items: var(--ss-side);
}

.ic {
  width: 18px;
  height: 18px;
  color: var(--ss-fill-top);
}

/* The one that has just come in is painted. */
.row {
  transition:
    opacity 0.4s ease-out,
    transform 0.4s ease-out;
}

.lit {
  color: #fff;
  background: var(--paint);
  border-left-color: var(--brass);
}

.lit :is(.ic, .num) {
  color: #fff;
}

.row.new {
  animation: come 0.35s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes come {
  0% {
    opacity: 0;
    transform: translateX(-30px);
  }

  60% {
    opacity: 1;
    transform: translateX(4px);
  }
}

.leaving {
  opacity: 0;
  transform: translateX(-16px);
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="plate head label one">{label}</div>
  <div class="row" each="viewer"><span class="place st">{place}</span><b class="one">{name}</b>${icon("crown")}<span class="num">{amount}</span></div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${LIST("var(--ss-side)")}
.card {
  width: min(100%, 352px);
}

.label {
  font-size: 21px;
  line-height: 32px;
}

.row {
  padding-left: 0;
  border-left: 0;
}

.row .num {
  margin-left: auto;
}

/* Their place, stencilled on a bit of the plate. */
.place {
  flex: none;
  align-self: stretch;
  display: grid;
  place-items: center;
  min-width: 32px;
  padding: 0 6px;
  color: var(--ss-card-text);
  background: var(--ss-fill-bottom);
}

/* With little room it gives way before the name does. */
.ic {
  display: none;
  flex: 0 1000 20px;
  min-width: 0;
  color: var(--brass-light);
}

.first .ic {
  display: block;
}

.first .place {
  background: var(--brass);
}

.first {
  min-height: 38px;
  font-size: 24px;
}

.up {
  color: #fff;
  background: var(--paint);
}

.up .num {
  color: #fff;
  animation: up 0.6s ease-in-out infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.08);
  }
}

.nobody {
  padding: 5px 12px;
  background: var(--dark);
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card">
  <div class="plate head label one">{label}</div>
  <div class="row" each="row">
    ${iconFor(TOP_KINDS)}
    <div class="words"><div class="kind one">{kind}</div><b class="one">{name}</b></div>
    <span class="num st">{amount}</span>
  </div>
</div>`,
  css: css`${LIST("var(--ss-side)")}${iconForCss(TOP_KINDS)}
.card {
  width: min(100%, 352px);
}

.label {
  font-size: 21px;
  line-height: 32px;
}

.row {
  min-height: 50px;
  padding-left: 10px;
}

.words {
  flex: 1;
  min-width: 0;
}

.words > * {
  display: block;
}

.words b {
  line-height: 25px;
}

.kind {
  font-size: 17px;
  line-height: 20px;
  color: color-mix(in srgb, var(--on-tab) 82%, var(--tab));
}

.ic {
  width: 26px;
  height: 26px;
  color: var(--ss-fill-top);
}

.empty b {
  color: color-mix(in srgb, var(--on-tab) 70%, var(--tab));
}

/* Somebody new leads. */
.lead {
  background: var(--paint);
  border-left-color: var(--brass);
}

.lead :is(b, .kind, .ic, .num) {
  color: #fff;
}

:is(.lead, .ahead) .num {
  animation: bump 0.6s ease-in-out 5 alternate;
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}
`,
};
