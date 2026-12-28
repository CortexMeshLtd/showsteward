/** The lists: what has just happened, the leaderboard, and Top of the stream. A pill for each, with a drawing on a round of paint. */
import { EVENT_KINDS, icon, iconFor, iconForCss, TOP_KINDS } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, deep, PILL, WORDS } from "./parts.js";

const LIST = (side: string): string => css`${box(side, "flex-start")}${PILL}${WORDS}
.card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 4px;
}

.label {
  padding: 0 14px;
  font-size: 19px;
  line-height: 28px;
  color: var(--number);
}

.row {
  --thick: 0.92;
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-height: 32px;
  padding: 0 14px 0 5px;
}

/* A round of paint, with dark or light on it as it needs. */
.on {
  --on: var(--second);
  flex: none;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  color: oklch(from var(--on) clamp(0.2, (0.58 - l) * 1000, 1) 0.09 290);
  background: var(--on);
  border-radius: 50%;
}

.ic {
  width: 16px;
  height: 16px;
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card">
  <div class="pill label one hd">{label}</div>
  <div class="row pill" each="event"><i class="on">${iconFor(EVENT_KINDS)}</i><b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${LIST("var(--ss-side)")}${iconForCss(EVENT_KINDS)}
.card {
  justify-items: var(--ss-side);
}

:is(.cheer, .donation) .on {
  --on: var(--third);
}

:is(.raid, .follow) .on {
  --on: var(--paint);
}

.row .num {
  font-size: 19px;
  color: var(--quiet);
}

.row {
  transition:
    opacity 0.4s ease-out,
    transform 0.4s ease-out;
}

/* The one that has just come in is wet. */
.lit::before {
  background: ${deep("var(--paint)")};
}

.lit :is(b, .num) {
  color: #fff;
}

.lit .on {
  --on: #fff;
}

.row.new {
  transform-origin: 0 50%;
  animation: thrown 0.35s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes thrown {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
}

.leaving {
  opacity: 0;
  transform: translateY(14px) scaleY(1.2);
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="label one hd">{label}</div>
  <div class="row" each="viewer"><i class="on place hd">{place}</i><b class="one">{name}</b>${icon("crown")}<span class="num hd">{amount}</span></div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${LIST("var(--ss-side)")}
.card {
  width: min(100%, 352px);
  padding: 5px 8px 8px;
}

.label {
  padding: 0 8px;
  font-size: 23px;
  line-height: 32px;
}

/* Each on glass, as a poll's choices. */
.row {
  min-height: 34px;
  background: var(--glass);
  border-radius: min(var(--r), 17px);
}

.row .num {
  margin-left: auto;
}

.place {
  --on: var(--mixed);
  min-width: 26px;
  width: auto;
  height: 26px;
  padding: 0 6px;
  font-size: 18px;
  line-height: 26px;
  border-radius: 13px;
}

/* The first three have a paint each. */
.row:nth-child(2) .place {
  --on: var(--third);
}

.row:nth-child(3) .place {
  --on: var(--second);
}

.row:nth-child(4) .place {
  --on: var(--paint);
}

/* With little room it gives way before the name does. */
.ic {
  display: none;
  flex: 0 1000 22px;
  min-width: 0;
  height: 22px;
  color: var(--number);
}

.first .ic {
  display: block;
}

.first {
  min-height: 40px;
  font-size: 23px;
  border-radius: min(var(--r), 20px);
}

.up {
  color: #fff;
  background: ${deep("var(--paint)")};
}

.up .num {
  animation: up 0.6s ease-in-out infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.1);
  }
}

.nobody {
  padding: 2px 8px;
  color: var(--quiet);
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card">
  <div class="pill label one hd">{label}</div>
  <div class="row pill" each="row">
    <i class="sp"><svg class="blot" viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS.coin}"></path></svg>${iconFor(TOP_KINDS)}</i>
    <div class="words"><div class="kind one">{kind}</div><b class="one">{name}</b></div>
    <span class="num hd">{amount}</span>
  </div>
</div>`,
  css: css`${LIST("var(--ss-side)")}${iconForCss(TOP_KINDS)}
.card {
  width: min(100%, 352px);
}

.label {
  justify-self: start;
  font-size: 22px;
  line-height: 34px;
}

.row {
  --r: calc(var(--ss-corners) * 1.4);
  min-height: 50px;
  padding: 0 18px 0 0;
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
  color: var(--quiet);
}

.num {
  color: var(--number);
}

.sp {
  --on: var(--paint);
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 58px;
  height: 50px;
  color: oklch(from var(--on) clamp(0.2, (0.58 - l) * 1000, 1) 0.09 290);
}

.row:nth-child(3n) .sp {
  --on: var(--second);
}

.row:nth-child(3n + 1) .sp {
  --on: var(--third);
}

.blot {
  position: absolute;
  top: -8px;
  left: -5px;
  width: 66px;
  height: 66px;
  fill: var(--on);
}

.ic {
  position: relative;
  left: -1px;
  width: 22px;
  height: 22px;
}

.empty .sp {
  opacity: 0.55;
}

.empty b {
  color: var(--quiet);
}

/* Somebody new leads. */
.lead::before {
  background: ${deep("var(--paint)")};
}

.lead :is(b, .kind, .num) {
  color: #fff;
}

.lead .sp {
  --on: var(--third) !important;
}

.lead .blot {
  animation: thrown 0.5s ease-out;
}

:is(.lead, .ahead) .num {
  animation: bump 0.6s ease-in-out 5 alternate;
}

@keyframes thrown {
  from {
    transform: scale(0.2) rotate(40deg);
  }

  60% {
    transform: scale(1.2);
  }
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}
`,
};
