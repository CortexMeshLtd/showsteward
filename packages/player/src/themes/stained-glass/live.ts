/** A poll, a prediction and the hype train. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BAR, COMES, GLASS, ROSE, ROSE_CSS, TEST } from "./parts.js";

/** One window: the question at the top, and a dark pane for each answer, with its colour as far as its share. */
const CHOICES = css`${GLASS}${COMES}${TEST}
body {
  align-items: flex-start;
}

.all {
  width: 330px;
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 12px 4px;
  line-height: 26px;
}

.q b,
.ch b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.q .test {
  align-self: center;
}

.q .num:empty {
  display: none;
}

.ch {
  --colour: var(--red);
  position: relative;
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 12px 5px;
  line-height: 25px;
  background: var(--night);
  border-top: var(--w) solid var(--lead);
}

.ch > * {
  position: relative;
}

/* Always dark enough for the words on it: Twitch's own two colours aren't. */
.ch .fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--percent) * 1%);
  background: var(--light), oklch(from var(--colour) min(l, 0.5) c h);
  border-right: var(--w) solid var(--lead);
  transition: width 0.4s ease-out;
}

/* Nobody has chosen it yet. */
.ch[style*="--percent: 0;"] .fill {
  border: 0;
}

.mark {
  display: none;
  width: 18px;
  height: 18px;
  margin: 0 7px -2px 0;
}

/* The sun is in the winner's pane. */
.won {
  color: var(--ink);
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
}

.won .mark {
  display: inline;
}

.won .fill {
  opacity: 0;
}

.won::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 30%, #ffffff8c 48% 54%, transparent 72%);
  animation: gleam 1.6s ease-out 0.3s both;
}

@keyframes gleam {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(100%);
  }
}

.lost > :not(.fill) {
  opacity: 0.75;
}

.lost .fill {
  opacity: 0.5;
}

.foot {
  display: none;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  padding: 1px 12px 3px;
  font-size: 18px;
  line-height: 24px;
  border-top: var(--w) solid var(--lead);
}

.foot > :empty,
.foot:not(:has(> :not(:empty, svg))) {
  display: none;
}
`;
const CHECKED = filled("check").replace("ic ", "ic mark ");

export const POLL: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="pane q glass"><b>{question}</b><i class="num ray">{time}</i><span class="test">{test}</span></div>
  <div class="pane ch" each="choice"><div class="fill"></div><b>${CHECKED}{name}</b><span class="num">{share}</span></div>
  <div class="pane foot purple"><span>{votes}</span><span class="ray">{status}</span></div>
</div>`,
  css: css`${CHOICES}
.ch:nth-child(5n + 3) {
  --colour: var(--green);
}

.ch:nth-child(5n + 4) {
  --colour: var(--purple);
}

.ch:nth-child(5n + 5) {
  --colour: var(--sky);
}

.ch:nth-child(5n + 6) {
  --colour: var(--rust);
}

.ended .foot {
  display: flex;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="pane q glass"><b>{question}</b><i class="num ray">{time}</i><span class="test">{test}</span></div>
  <div class="pane ch" each="outcome"><div class="fill"></div>
    <div class="words"><b>${CHECKED}{name}</b><span class="num">{share}</span></div>
    <div class="who"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="pane foot purple"><span>{points}</span><span class="ray">${filled("lock")}{status}</span></div>
</div>`,
  css: css`${CHOICES}
.all {
  width: 350px;
}

.ch {
  display: block;
}

.words,
.who {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.who {
  font-size: 18px;
  line-height: 20px;
}

.who:not(:has(> :not(:empty))) {
  display: none;
}

.foot {
  display: flex;
}

.foot .ic {
  display: none;
  width: 15px;
  height: 15px;
  margin: 0 6px -1px 0;
}

.locked .foot .ic {
  display: inline;
}

/* Twitch allows ten: with more than five, each has one line. */
.all:has(.ch:nth-child(7)) .who {
  display: none;
}
`,
};

/** The level in a round window, let into the end of a long one that fills on the way to the next. */
export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="all">
  <div class="level">${ROSE}<span>Level</span><b>{level}</b></div>
  <div class="track frame">
    <div class="pane row glass"><b class="one">Hype Train</b><span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span><i class="num ray">{time}</i></div>
    <div class="bar"><div class="fill"></div><div class="leads"></div></div>
    <div class="pane row line purple"><span class="one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
  </div>
</div>`,
  css: css`${GLASS}${BAR}${COMES}${TEST}${ROSE_CSS}
body {
  align-items: flex-start;
}

.all {
  display: flex;
  align-items: center;
  width: 470px;
}

.level {
  position: relative;
  z-index: 1;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 112px;
  aspect-ratio: 1;
  margin-right: -26px;
  padding: 0 24px 6px;
  color: var(--ink);
}

.level > :not(.rose) {
  position: relative;
}

.level span {
  font-size: 18px;
  line-height: 18px;
}

.level b {
  font-size: 46px;
  line-height: 42px;
}

.track {
  flex: 1;
  min-width: 0;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px 0 34px;
  line-height: 32px;
}

.row .num {
  margin-left: auto;
}

.bar {
  height: calc(20px + var(--w) * 2);
  border: solid var(--lead);
  border-width: var(--w) 0;
}

.fill {
  transition: width 0.4s ease-out;
}

.kind {
  flex: none;
  padding: 0 8px;
  font-size: 17px;
  line-height: 22px;
  color: var(--ink);
  white-space: nowrap;
  background: var(--ray);
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: inline;
}

/* No name is ever cut short: a line there is no room for wraps between the pieces, with each of them whole. */
.line {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  padding-top: 2px;
  padding-bottom: 4px;
  font-size: 18px;
  line-height: 23px;
}

.line .one:empty,
.who:not(:has(.piece)),
.line:not(:has(.piece, .one:not(:empty))) {
  display: none;
}

.track:not(:has(.piece, .line .one:not(:empty))) .bar {
  border-bottom: 0;
}

.piece {
  display: inline-block;
  white-space: nowrap;
}

/* A new level: the round window turns, and light goes along the panes. */
.level-up .fill {
  transition: none;
}

.level-up .rose {
  animation: turn 1.2s ease-in-out;
}

.level-up .level b {
  animation: beat 0.6s ease-in-out infinite alternate;
}

.level-up .bar {
  overflow: hidden;
}

.level-up .bar::after {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(100deg, transparent 20%, var(--ray) 45% 55%, transparent 80%);
  animation: gleam 1s ease-in-out infinite;
}

@keyframes turn {
  from {
    transform: rotate(-180deg);
  }
}

@keyframes beat {
  to {
    transform: scale(1.14);
  }
}

@keyframes gleam {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: translateX(100%);
  }
}

/* The Golden Kappa's is all gold. */
.golden .all {
  --blue: #b07a14;
  --red: #b98a1c;
  --sun: #ffd23f;
}

.golden .fill {
  background: linear-gradient(#fff4bd, #ffd23f 50%, #d9a017);
}
`,
};
