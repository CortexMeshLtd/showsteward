/** The event list, the leaderboard and Top of the stream: panes in a row for each. */
import { EVENT_ICONS, filledFor, filledForCss, TOP_ICONS } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { GLASS } from "./parts.js";

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="all">
  <div class="ev" each="event"><div class="sun d">${filledFor(EVENT_ICONS)}</div><b class="one">{name}</b><span class="num purple">{amount}</span></div>
</div>`,
  css: css`${GLASS}${filledForCss(EVENT_ICONS)}
body {
  align-items: flex-start;
}

/* Rows there is no room for are cut off, and a shadow isn't. */
.all {
  overflow: clip;
  overflow-clip-margin: 34px;
}

.ev {
  display: flex;
  width: fit-content;
  max-width: 100%;
  height: calc(30px + var(--w) * 2);
  overflow: hidden;
  line-height: 29px;
  border: var(--w) solid var(--lead);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.ev + .ev {
  margin-top: calc(var(--w) * -1);
}

@container style(--ss-side: center) {
  .ev {
    margin-inline: auto;
  }
}

@container style(--ss-side: right) {
  .ev {
    margin-left: auto;
  }
}

.d {
  flex: none;
  display: grid;
  place-items: center;
  width: 34px;
}

.ic {
  width: 18px;
  height: 18px;
}

.ev b {
  padding: 0 11px;
  background: var(--light), var(--green);
  border-left: var(--w) solid var(--lead);
}

.cheer b {
  background: var(--light), var(--red);
}

.raid b {
  background: var(--light), var(--blue);
}

.num {
  padding: 0 12px;
  border-left: var(--w) solid var(--lead);
}

.num:empty {
  display: none;
}

/* The sun reaches the new one. */
.new {
  animation: sun 0.9s ease-out;
}

.lit .d {
  background: linear-gradient(var(--ray), var(--sun));
}

/* The oldest goes dark where it is. */
.leaving {
  opacity: 0;
  transition: opacity 0.4s ease-in;
}

@keyframes sun {
  from {
    opacity: 0;
  }
}
`,
};

/** One window: a title pane, and three to a row. */
const BOARD = css`${GLASS}
body {
  align-items: flex-start;
}

.title {
  padding: 0 13px 1px;
  font-size: 19px;
  line-height: 29px;
}

.title:empty {
  display: none;
}

.row {
  display: flex;
  align-items: stretch;
  border-top: var(--w) solid var(--lead);
}

.title:empty + .row {
  border-top: 0;
}

.row > * + * {
  border-left: var(--w) solid var(--lead);
}

.row .num {
  padding: 0 12px;
}

@keyframes beat {
  to {
    opacity: 0.72;
  }
}
`;

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="title purple one">{label}</div>
  <div class="row" each="viewer"><i class="place">{place}</i><b class="one glass">{name}</b><span class="num green">{amount}</span></div>
  <div class="nobody glass">{nobody}</div>
</div>`,
  css: css`${BOARD}
.all {
  width: 330px;
}

.row {
  height: calc(32px + var(--w));
  line-height: 31px;
}

.place {
  flex: none;
  min-width: 34px;
  padding: 0 6px;
  text-align: center;
  background: var(--night);
}

.row b {
  flex: 1;
  padding: 0 12px;
}

/* The first has the sun. */
.first {
  height: calc(42px + var(--w));
  font-size: 25px;
  line-height: 40px;
}

.first .place {
  color: var(--ink);
  background: radial-gradient(ellipse at 30% 0%, #ffffff40, transparent 60%), linear-gradient(120deg, var(--sun), var(--dusk));
}

.up .num {
  color: var(--ink);
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
  animation: beat 0.6s ease-in-out infinite alternate;
}

.nobody {
  padding: 5px 13px 7px;
  border-top: var(--w) solid var(--lead);
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="title purple one">{label}</div>
  <div class="row" each="row"><div class="sun d">${filledFor(TOP_ICONS)}</div><div class="words glass"><div class="kind one">{kind}</div><b class="one name">{name}</b></div><span class="num">{amount}</span></div>
</div>`,
  css: css`${BOARD}${filledForCss(TOP_ICONS)}
.all {
  width: 360px;
}

.row {
  height: calc(52px + var(--w));
}

.d {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
}

.ic {
  width: 23px;
  height: 23px;
}

.words {
  flex: 1;
  min-width: 0;
  padding: 1px 12px 0;
}

.row:nth-of-type(3n + 3) .words::before {
  background: var(--light), var(--green);
}

.row:nth-of-type(3n + 4) .words::before {
  background: var(--light), var(--red);
}

.kind {
  font-size: 17px;
  line-height: 21px;
}

.name {
  display: block;
  font-size: 23px;
  line-height: 27px;
}

.row .num {
  align-content: center;
  background: var(--night);
}

.num:empty {
  display: none;
}

/* No sun behind the ones nobody has yet. */
.empty :is(.d, .words) {
  color: color-mix(in srgb, var(--ss-card-text) 78%, transparent);
  background: var(--night);
}

.empty .words::before {
  content: none;
}

.lead .name {
  animation: dawn 0.9s ease-out;
}

:is(.lead, .ahead) .num {
  color: var(--ink);
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
  animation: beat 0.6s ease-in-out 5 alternate;
}

@keyframes dawn {
  from {
    opacity: 0;
  }
}
`,
};
