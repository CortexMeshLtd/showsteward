/** The event list, the leaderboard and Top of the stream: a slab for each row. */
import { EVENT_ICONS, filledFor, filledForCss, TOP_ICONS } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { STONE } from "./parts.js";

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="all">
  <div class="ev stone" each="event">${filledFor(EVENT_ICONS)}<b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${STONE}${filledForCss(EVENT_ICONS)}
body {
  align-items: flex-start;
}

.all {
  display: grid;
  gap: 4px;
  overflow: hidden;
}

@container style(--ss-side: center) {
  .all {
    justify-items: center;
  }
}

@container style(--ss-side: right) {
  .all {
    justify-items: end;
  }
}

.ev {
  display: flex;
  align-items: center;
  gap: 9px;
  width: fit-content;
  max-width: 100%;
  height: 33px;
  padding: 0 18px 0 13px;
}

.ic {
  width: 18px;
  height: 18px;
}

.lit .ic {
  color: var(--ember);
}

.new {
  animation: come 0.3s ease-out;
}

[data-newest="bottom"] .new {
  animation-name: come-up;
}

/* The oldest goes where it is. */
.leaving {
  opacity: 0;
  transform: translateY(8px);
  transition:
    opacity 0.4s ease-in,
    transform 0.4s ease-in;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(-24px);
  }
}

@keyframes come-up {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
`,
};

/** A title on a slab of its own, and the rows as wide as each other. */
const BOARD = css`${STONE}
body {
  align-items: flex-start;
}

.title {
  width: fit-content;
  max-width: 100%;
  height: 31px;
  padding: 0 20px 0 15px;
  font-size: 18px;
  line-height: 29px;
  color: var(--soft);
}

.title:empty {
  display: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 11px;
  margin-top: 4px;
}

.row:nth-of-type(even) {
  clip-path: var(--chip-too);
}

.row .num {
  margin-left: auto;
}
`;

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="all">
  <div class="title stone one">{label}</div>
  <div class="row stone" each="viewer"><i class="place rune">{place}</i><b class="one">{name}</b><span class="num">{amount}</span></div>
  <div class="nobody stone">{nobody}</div>
</div>`,
  css: css`${BOARD}
.all {
  width: 340px;
}

.row {
  height: 36px;
  padding: 0 20px 0 7px;
}

/* Their place is cut into the end of the slab. */
.place {
  flex: none;
  align-self: stretch;
  min-width: 34px;
  padding: 0 5px 0 8px;
  font-size: 19px;
  line-height: 34px;
  text-align: center;
  text-shadow: none;
  color: var(--moss);
  background: var(--groove);
  clip-path: polygon(0 0, 100% 0, calc(100% - 5px) 50%, 100% 100%, 0 100%);
}

.first {
  height: 44px;
  font-size: 24px;
}

.first .place {
  min-width: 42px;
  font-size: 25px;
  line-height: 42px;
  color: #1b1208;
  background: linear-gradient(var(--ember-white), var(--ember) 30%, var(--ember-deep));
}

.up {
  color: var(--ember);
}

.up .num {
  animation: beat 0.6s ease-in-out infinite alternate;
}

@keyframes beat {
  to {
    transform: scale(1.1);
  }
}

.nobody {
  margin-top: 4px;
  padding: 5px 20px 7px 15px;
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="all">
  <div class="title stone one">{label}</div>
  <div class="row stone" each="row">${filledFor(TOP_ICONS)}<div class="words"><div class="lb one">{kind}</div><b class="one name">{name}</b></div><span class="num">{amount}</span></div>
</div>`,
  css: css`${BOARD}${filledForCss(TOP_ICONS)}
.all {
  width: 360px;
}

.row {
  height: 54px;
  padding: 0 20px 2px 16px;
}

.ic {
  width: 25px;
  height: 25px;
}

.words {
  min-width: 0;
}

.words .lb {
  line-height: 20px;
}

.name {
  display: block;
  font-size: 23px;
  line-height: 27px;
}

.row .num {
  font-size: 22px;
}

.empty .name {
  color: var(--soft);
}

.empty .ic {
  opacity: 0.6;
}

.lead .ic,
.ahead .ic {
  color: var(--ember);
}

.lead .name {
  animation: come 0.5s ease-out;
}

:is(.lead, .ahead) .num {
  animation: beat 0.6s ease-in-out 5 alternate;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
}

@keyframes beat {
  to {
    transform: scale(1.12);
  }
}
`,
};
