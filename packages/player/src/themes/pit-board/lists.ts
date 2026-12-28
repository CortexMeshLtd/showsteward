/** The lists: a square plate with the place, or a drawing, before each name. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX } from "./parts.js";
import { ICONS, iconCss } from "./icons.js";

const ROWS = css`
.ev {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 32px;
}

.ev + .ev {
  border-top: 2px solid var(--rail);
}

.sq {
  flex: none;
  display: grid;
  place-items: center;
  width: 27px;
  height: 27px;
  line-height: 27px;
  text-align: center;
  color: var(--ink);
  text-shadow: none;
  background: var(--plate);
}

.amount {
  margin-left: auto;
  padding: 0 7px 0 6px;
  font-weight: 600;
  color: var(--lit);
}
`;
/** The words over a list. */
const TITLE = css`
.title {
  padding: 0 6px 3px;
  overflow: hidden;
  font-size: 21px;
  font-weight: 600;
  line-height: 25px;
  color: var(--soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title:empty {
  display: none;
}
`;
/** A row that something has just happened to: the accent runs down its edge and into it. */
const LIT = (row: string): string => css`
${row} {
  background: linear-gradient(90deg, color-mix(in srgb, var(--ss-accent) 45%, transparent), transparent);
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card">
  <div class="ev" each="event"><i class="sq"></i><b class="one">{name}</b><span class="num amount">{amount}</span></div>
</div>`,
  css: css`${BOX}${BOARD}${ROWS}${LIT(".lit")}
body {
  align-items: flex-start;
}

[data-newest="bottom"] {
  align-items: flex-end;
}

/* Places one, two and three. */
.card {
  max-width: min(480px, 100%);
  padding: 4px 5px;
  overflow: hidden;
  counter-reset: place;
}

.ev {
  counter-increment: place;
}

.sq::before {
  content: counter(place);
}

/* The newest has the coloured plate. */
body:not([data-newest="bottom"]) .ev:first-child .sq,
[data-newest="bottom"] .ev:last-child .sq {
  color: var(--on-accent);
  background: var(--ss-accent);
}

.new {
  animation: in 0.5s cubic-bezier(0.2, 0.9, 0.3, 1);
}

.leaving {
  opacity: 0;
  transform: translateX(-40px);
  transition:
    opacity 0.4s ease-out,
    transform 0.4s ease-out;
}

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(-60px);
  }
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="title">{label}</div>
  <div class="ev" each="viewer"><b class="sq">{place}</b><b class="one">{name}</b><span class="num amount">{amount}</span></div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${BOX}${BOARD}${ROWS}${TITLE}${LIT(".up")}
body {
  align-items: flex-start;
}

.card {
  width: min(360px, 100%);
  padding: 4px 5px;
}

/* Ten places, and any more. */
.sq {
  width: auto;
  min-width: 27px;
  padding: 0 4px;
}

.first .sq {
  color: var(--on-accent);
  background: var(--ss-accent);
}

/* Up a place. */
.up .amount::before {
  content: "";
  display: inline-block;
  width: 15px;
  height: 12px;
  margin-right: 8px;
  background: var(--lit);
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  animation: climb 0.6s ease-in-out infinite alternate;
}

@keyframes climb {
  from {
    transform: translateY(4px);
  }

  to {
    transform: translateY(-3px);
  }
}

.nobody {
  padding: 2px 6px 4px;
  font-weight: 600;
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card">
  <div class="title">{label}</div>
  <div class="ev" each="row"><i class="sq">${ICONS}</i><div class="words"><div class="kind">{kind}</div><b class="one name">{name}</b></div><span class="pl num amount">{amount}</span></div>
</div>`,
  css: css`${BOX}${BOARD}${ROWS}${TITLE}${LIT(".lead")}${iconCss("26px")}
body {
  align-items: flex-start;
}

.card {
  width: min(400px, 100%);
  overflow: hidden;
}

.ev {
  padding: 4px 0;
}

.sq {
  width: 42px;
  height: 42px;
}

.words {
  min-width: 0;
}

.kind {
  font-size: 19px;
  font-weight: 600;
  line-height: 20px;
  color: var(--soft);
}

.name {
  display: block;
  line-height: 25px;
}

.amount {
  margin-right: 2px;
  padding: 0 10px;
  font-weight: 700;
  line-height: 31px;
  color: var(--on-accent);
  background-color: var(--ss-accent);
}

/* Nobody yet: an empty slot. */
.empty .sq {
  color: var(--soft);
  background: var(--rail);
}

.empty .name {
  font-weight: 600;
  color: var(--soft);
}

:is(.lead, .ahead) .amount {
  animation: bump 0.6s ease-in-out 5 alternate;
}

.new .name {
  animation: drop 0.5s ease-out;
}

@keyframes bump {
  to {
    transform: scale(1.1);
  }
}

@keyframes drop {
  from {
    opacity: 0;
    transform: translateY(-20px);
  }
}
`,
};
