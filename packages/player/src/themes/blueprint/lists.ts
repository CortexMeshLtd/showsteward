/** Blueprint's parts lists, numbered as they are drawn. */
import type { TextIcon } from "@showsteward/protocol";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, icon, TABLE } from "./parts.js";

const LIST = css`${BASE}${TABLE}
body {
  align-items: flex-start;
}

.row:not(:first-child) {
  border-top: var(--rule);
}

/* Something has just happened to this one. */
.row {
  position: relative;
}

.row::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--warm-hatch), var(--shade);
  opacity: 0;
  transition: opacity 0.4s;
}

:is(.lit, .up, .lead)::before {
  opacity: 1;
}

@keyframes pulse {
  50% {
    transform: scale(1.12);
  }
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="row" each="event"><i class="no"></i><b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${LIST}
.card {
  max-width: min(100%, 380px);
  counter-reset: part;
}

.card:not(:has(.row)) {
  display: none;
}

.row {
  counter-increment: part;
}

.no::before {
  content: counter(part);
}

.new {
  animation: draw 0.5s ease-out;
}

.leaving {
  clip-path: inset(0 0 0 100%);
  transition: clip-path 0.4s ease-in;
}

.row:not(.leaving) {
  clip-path: inset(0);
}
`,
};

const HEAD = css`
.card {
  width: min(100%, 350px);
}

.label {
  padding: 0 11px;
  line-height: 28px;
}

.label:empty + .row {
  border-top: 0;
}
`;

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="label one">{label}</div>
  <div class="row" each="viewer"><i class="no">{place}</i><b class="one">{name}</b><span class="num"><span class="amount">{amount}</span></span></div>
  <div class="nobody under">{nobody}</div>
</div>`,
  css: css`${LIST}${HEAD}
.num:has(.amount:empty) {
  display: none;
}

.amount {
  display: inline-block;
}

/* The one at the top is ringed. */
.first .no {
  color: var(--warm);
}

.first .no::before {
  content: "";
  position: absolute;
  left: 4px;
  top: 3px;
  width: 24px;
  height: 24px;
  border: 2px solid var(--warm);
  border-radius: 50%;
}

.up .amount {
  animation: pulse 0.6s ease-in-out 5;
}

.nobody {
  padding: 0 11px;
  line-height: 32px;
}

body:not(.empty) .nobody {
  display: none;
}
`,
};

const TOPS = {
  "top-cheerer": "zap",
  "top-gifter": "gift",
  "biggest-donation": "dollar",
  "top-donor": "heart",
  "biggest-cheer": "star",
  "biggest-raid": "send",
} as const satisfies Record<string, TextIcon>;
export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="label one">{label}</div>
  <div class="row" each="row"><i class="no">${Object.entries(TOPS)
    .map(([kind, name]) => icon(name, `on-${kind}`))
    .join(
      "",
    )}</i><div class="words"><div class="kind one">{kind}</div><b class="one">{name}</b></div><span class="num"><span class="amount">{amount}</span></span></div>
</div>`,
  css: css`${LIST}${HEAD}
.row .no {
  display: grid;
  place-items: center;
  width: 42px;
}

.no .ic {
  display: none;
}

${Object.keys(TOPS)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: block;
}

.words {
  flex: 1;
  min-width: 0;
  padding: 2px 11px 4px;
}

.kind {
  font-size: 18px;
  line-height: 21px;
  color: var(--quiet);
}

.words b {
  display: block;
  line-height: 25px;
}

.empty b {
  color: var(--quiet);
}

.row .num {
  display: flex;
  align-items: center;
}

.num:has(.amount:empty) {
  display: none;
}

.amount {
  display: inline-block;
}

:is(.lead, .ahead) .amount {
  animation: pulse 0.6s ease-in-out 5;
}
`,
};
