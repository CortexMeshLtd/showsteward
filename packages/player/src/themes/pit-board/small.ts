/** The small boards: latest follower and donation, counter, goal, countdown, next stream, text and picture. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BOARD, BOX, DROP, STRAIGHT } from "./parts.js";

const latest = (money: string): ThemeHtml => ({
  html: html`<div class="card"><span class="lb">{label}</span><b class="pl one">{name}</b>${money}</div>`,
  css: css`${BOX}${BOARD}${DROP}
.card {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* The label gives way before the name does. */
.lb {
  flex-shrink: 999;
  border: solid transparent;
  border-width: 0 7px 0 6px;
}

.pl {
  padding: 0 11px;
  line-height: 28px;
}

.new .pl {
  animation: slide 0.5s ease-out;
}
`,
});
export const LATEST_FOLLOWER = latest("");
export const LATEST_DONATION = latest('<span class="pl ye num">{amount}</span>');

/** A big plate, as counters and clocks have, with the line across it that its two halves meet at. */
const BIG_PLATE = css`
.n {
  padding: 0 12px;
  font-size: 48px;
  font-weight: 800;
  line-height: 46px;
  color: var(--on-accent);
  background: linear-gradient(#0003 0 2px, transparent 2px calc(50% - 1px), #0002 calc(50% - 1px) calc(50% + 1px), transparent calc(50% + 1px)), var(--ss-accent);
}
`;

export const COUNTER: ThemeHtml = {
  html: html`<div class="card"><span class="one">{name}</span><b class="pl n num">{amount}</b></div>`,
  css: css`${BOX}${BOARD}${DROP}${BIG_PLATE}
body {
  justify-content: center;
}

.at-left {
  justify-content: flex-start;
}

.at-right {
  justify-content: flex-end;
}

.card {
  display: flex;
  align-items: center;
  gap: 4px;
}

.one {
  padding: 0 8px;
}

.one:empty {
  display: none;
}

.new .n {
  animation: slide 0.5s ease-out;
}
`,
};

export const GOAL: ThemeHtml = {
  html: html`<div class="card">
  <div class="row"><b class="one">{name}</b><span class="pl ye num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="bar"><div class="fill"></div><div class="pl done">{reached}</div></div>
</div>`,
  css: css`${BOX}${BOARD}${STRAIGHT}
.card {
  min-width: min(332px, 100%);
  max-width: min(460px, 100%);
  padding-left: 11px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 29px;
}

.pl {
  padding: 0 10px;
}

.bar {
  height: 16px;
  margin: 7px 6px 0 0;
}

/* Over the line: the flag is out along all of it. */
.done,
.raised,
.no-goal :is(.of, .bar) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.reached .bar {
  display: grid;
  place-items: center;
  height: 32px;
  background: var(--flag) 50% 0 / 16px 16px;
}

.reached .fill {
  display: none;
}

.reached .done:not(:empty) {
  display: block;
  line-height: 32px;
  box-shadow:
    -6px 0 var(--ink),
    6px 0 var(--ink);
}

.reached .bar {
  animation: waved 0.8s ease-out;
}

@keyframes waved {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}
`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card">
  <div class="row"><span class="one">{label}</span><b class="pl n num time">{time}</b></div>
  <div class="bar"><div class="fill"></div></div>
</div>`,
  css: css`${BOX}${BOARD}${BIG_PLATE}${STRAIGHT}
/* Where there is no room beside each other, the time goes under its label. */
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 6px;
}

.one {
  padding: 0 8px;
}

.one:empty {
  display: none;
}

.n {
  flex: 1 0 auto;
  min-width: min(118px, 100%);
  max-width: 100%;
  padding-bottom: 4px;
  overflow: hidden;
  text-align: center;
  text-overflow: ellipsis;
}

/* As large as a time of hours has room for. The words for when it is over take as many lines as they need. */
.time {
  font-size: min(48px, (100cqw / var(--ss-size) - 40px) / 3.1);
}

.over .time {
  overflow-wrap: anywhere;
  text-wrap: balance;
  white-space: normal;
}

.bar {
  height: 8px;
  margin-top: 5px;
  background:
    var(--flag) 100% 0 / 8px 8px no-repeat,
    var(--flag) calc(100% - 8px) 0 / 8px 8px no-repeat,
    var(--rail);
}

.fill {
  transition: clip-path 1s linear;
}

/* Time is up: the flag is out. */
.over .fill {
  display: none;
}

.over .bar {
  background: var(--flag) 0 0 / 8px 8px;
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card">
  <div class="lb">{label}</div>
  <div class="pl ye when">{when}</div>
  <div class="what">{what}</div>
</div>`,
  css: css`${BOX}${BOARD}
.card {
  max-width: min(720px, 100%);
}

.lb {
  padding: 1px 9px 5px 7px;
  font-size: 26px;
}

.when {
  padding: 2px 20px 5px;
  font-size: 68px;
  font-weight: 800;
  line-height: 1.02;
  text-align: center;
  text-wrap: balance;
  background: linear-gradient(#ffffff59 0 3px, transparent 3px calc(100% - 4px), #0003 calc(100% - 4px)), var(--ss-accent);
}

/* On holiday, a plain plate. */
.holiday .when {
  color: var(--ink);
  background: var(--bevel), var(--plate);
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin: 6px 8px 4px;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 30px;
  line-height: 1.15;
  text-align: center;
}

.what:empty {
  display: none;
}

@container style(--ss-align: left) {
  .what,
  .when {
    text-align: left;
  }
}

@container style(--ss-align: right) {
  .lb,
  .what,
  .when {
    text-align: right;
  }
}

@container style(--ss-align: center) {
  .lb {
    text-align: center;
  }
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card">
  <span class="lb">{label}</span>
  <div class="text">{text}</div>
</div>`,
  css: css`${BOX}${BOARD}
/* The label is a plate at the end of the board, as on the others. */
.on-card .card {
  display: flex;
  align-items: stretch;
  gap: 4px;
}

.lb {
  flex: none;
  max-width: 45%;
  padding: 0 10px;
  line-height: 32px;
  color: var(--on-accent);
  background: var(--bevel), var(--ss-accent);
}

.text {
  min-width: 0;
  padding: 0 9px 1px 7px;
  overflow-wrap: anywhere;
  font-size: calc(26px * var(--text-fit, 1));
  line-height: calc(32px * var(--text-fit, 1));
  text-align: var(--ss-align);
  white-space: pre-wrap;
}

.new .text {
  animation: seen 0.4s ease-out;
}

@keyframes seen {
  from {
    opacity: 0;
    transform: translateX(-24px);
  }
}

/* Words alone, from the top of the box: nothing of a board is there. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .card {
  padding: 0;
  background: none;
  border: 0;
  box-shadow: none;
}

body:not(.on-card) .card::before {
  content: none;
}

body:not(.on-card) .text {
  padding: 0;
  font-size: calc(48px * var(--text-fit, 1));
  line-height: 1.2;
  text-shadow: 0 2px 3px #000000b3;
}
${WHOLE_LINES(".text")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card">
  <div class="held">{picture}</div>
  <div class="pl ye words">{label}</div>
</div>`,
  css: css`${BOX}${BOARD}
body {
  justify-content: center;
}

.card {
  display: flex;
  flex-direction: column;
  max-height: 100%;
  zoom: 1;
}

/* The board's metal frame, with a bolt in each corner. */
.framed .card {
  --bolt: radial-gradient(circle at 50% 50%, #0008 0 2.500px, transparent 3px);
  padding: 14px;
  background:
    var(--bolt) 0 0 / 14px 14px no-repeat,
    var(--bolt) 100% 0 / 14px 14px no-repeat,
    var(--bolt) 0 100% / 14px 14px no-repeat,
    var(--bolt) 100% 100% / 14px 14px no-repeat,
    linear-gradient(#ffffff80 0 2px, transparent 2px calc(100% - 2px), #0005 calc(100% - 2px)),
    var(--ss-x-metal);
}

.held {
  display: flex;
  justify-content: center;
  min-height: 0;
}

.framed .held {
  background: var(--ink);
  box-shadow: 0 0 0 3px var(--ink);
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

/* The picture gives way, never the words. */
.words {
  flex: none;
  max-width: 100%;
  margin-top: 6px;
  padding: 1px 12px 2px;
  overflow: hidden;
  font-size: calc(24px * var(--ss-size));
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

body:not(.framed) .card {
  padding: 0;
  background: none;
  border: 0;
  box-shadow: none;
}

body:not(.framed) .card::before {
  content: none;
}
`,
};
