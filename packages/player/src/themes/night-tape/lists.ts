/** The event list, the leaderboard and Top of the stream: a line for each, from the top of the box. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { STRIP } from "./latest.js";
import { CUT_OUT, PLACED, SLIP, TAPE } from "./parts.js";

const LIST = css`${TAPE}${PLACED}${STRIP}${SLIP}
body {
  align-items: flex-start;
}

.card,
.rows {
  display: grid;
  gap: 2px;
  justify-items: start;
}

.rows,
.row {
  min-width: 0;
}

.title {
  height: 26px;
  padding: 0 11px;
  font-size: 22px;
  line-height: 25px;
  text-transform: uppercase;
}
`;
/** A line that something has just happened to has its letters cut out of a bright bar. */
const lit = (row: string): string => css`
${row}::before {
  background: var(--ss-accent);
}

${row},
${row} * {
${CUT_OUT}
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card">
  <div class="title one bk">{label}</div>
  <div class="rows">
    <div class="row strip bk" each="event"><i class="plus">+</i><b class="one">{name}</b><span class="num">{amount}</span></div>
  </div>
</div>`,
  css: css`${LIST}
.row {
  height: 29px;
  line-height: 29px;
}

.plus {
  color: var(--ss-x-second);
}
${lit(".lit")}
/* A new one is typed in, and the oldest is wiped off. */
.new {
  animation: type 0.4s steps(14) backwards;
}

.leaving {
  clip-path: inset(0 0 0 100%);
  transition: clip-path 0.4s steps(12);
}

@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="title one bk">{label}</div>
  <div class="rows">
    <div class="row strip bk" each="viewer"><b class="place">{place}</b><b class="one">{name}</b><i class="up-mark"></i><span class="num">{amount}</span></div>
  </div>
  <div class="nobody strip bk">{nobody}</div>
</div>`,
  css: css`${LIST}
.card {
  min-width: min(340px, 100%);
}

/* Their numbers stand under each other, so the lines are all as long. */
.rows,
.row {
  width: 100%;
}

.place {
  flex: none;
  min-width: 31px;
  margin-left: -11px;
  padding: 0 5px;
  text-align: center;
  background: color-mix(in srgb, var(--ss-card-text) 14%, transparent);
}

.first .place {
  background: var(--ss-x-screen);
}

.num {
  margin-left: auto;
}

.nobody:empty {
  display: none;
}

/* Somebody has moved up. */
.up-mark {
  display: none;
  flex: none;
  align-self: center;
  width: 14px;
  height: 11px;
  background: currentColor;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  animation: rise 0.6s steps(3) infinite;
}

.up .up-mark {
  display: block;
}

@keyframes rise {
  from {
    transform: translateY(5px);
  }

  to {
    transform: translateY(-3px);
  }
}
${lit(".up")}
.up .place {
  background: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card">
  <div class="title one bk">{label}</div>
  <div class="rows">
    <div class="row strip bk" each="row"><span class="lb">{kind}</span><b class="one">{name}</b><span class="num">{amount}</span></div>
  </div>
</div>`,
  css: css`${LIST}
.empty .one {
  color: color-mix(in srgb, var(--ss-card-text) 70%, transparent);
}

/* Somebody new leads, or the same one by more. */
.lead {
  animation: slip 0.6s steps(6) 3;
}

.ahead .num {
  animation: slip 0.6s steps(6) 3;
}
${lit(".lead")}
`,
};
