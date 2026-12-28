/** Patchwork's poll, prediction and hype train. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, COMES, deep, dots, RIBBON, TEST } from "./parts.js";

/** A pale cloth, to be read over. */
const pale = (c: string): string => dots(`color-mix(in srgb, ${c}, var(--cream))`, "color-mix(in srgb, var(--cream) 60%, transparent)");

const CHOICES = css`${BASE}${TEST}${COMES}
.card {
  width: min(100%, 330px);
  padding: 6px 11px 11px;
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 6px;
  line-height: 26px;
}

.q b {
  min-width: 0;
  font-weight: 800;
  overflow-wrap: anywhere;
}

.q .num {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 26px;
  color: var(--strong);
}

.ch {
  --c: var(--rose);
  position: relative;
  margin-top: 4px;
  padding: 0 10px;
  border-radius: 5px;
  overflow: hidden;
  background: var(--dip);
}

.ch > :not(.fill) {
  position: relative;
}

.say {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
  line-height: 24px;
}

.say b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--percent) * 1%);
  background: ${pale("var(--c)")};
  border-right: 2px dashed ${deep("var(--c)")};
  transition: width 0.4s ease-out;
}

/* Who won has a button, and stitches all round; the others fade. */
.tick {
  display: none;
  width: 22px;
  height: 22px;
  margin: 1px 7px 1px -3px;
  float: left;
  background: ${deep("var(--c)")};
}

.tick .ic {
  width: 14px;
  height: 14px;
}

.won .tick {
  display: grid;
}

.won {
  font-weight: 800;
  outline: 2px dashed ${deep("var(--c)")};
  outline-offset: -3px;
}

.lost {
  opacity: 0.74;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  padding: 5px 6px 0;
  font-size: 17px;
  line-height: 22px;
  color: var(--quiet);
}

.foot:not(:has(:not(:empty))) {
  display: none;
}
`;
const TICK = html`<span class="button tick">${icon("check")}</span>`;

export const POLL: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="q"><b>{question}</b><span class="num"><span class="test">{test}</span>{time}</span></div>
  <div class="ch" each="choice"><div class="fill"></div><div class="say"><b>${TICK}{name}</b><span class="num">{share}</span></div></div>
  <div class="foot"><span>{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CHOICES}
/* A cloth each. */
.ch:nth-child(5n + 3) {
  --c: var(--honey);
}

.ch:nth-child(5n + 4) {
  --c: var(--sage);
}

.ch:nth-child(5n + 5) {
  --c: var(--denim);
}

.ch:nth-child(5n + 6) {
  --c: var(--ss-border-colour);
}

/* While people vote, the time at the top says it. */
.open .foot {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="q"><b>{question}</b><span class="num"><span class="test">{test}</span>{time}<span class="button lock">${icon("lock")}</span></span></div>
  <div class="ch" each="outcome"><div class="fill"></div><div class="say"><b>${TICK}{name}</b><span class="num">{share}</span></div><div class="by"><span>{points}</span><span>{people}</span></div></div>
  <div class="foot"><span class="state">{status}</span><span>{points}</span></div>
</div>`,
  css: css`${CHOICES}
.card {
  width: min(100%, 350px);
}

.ch {
  --c: var(--colour);
}

.say {
  padding-bottom: 0;
}

.by {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 4px;
  font-size: 16px;
  line-height: 19px;
  color: color-mix(in srgb, var(--ss-card-text) 85%, var(--ss-fill-top));
}

.by:not(:has(:not(:empty))) {
  display: none;
}

.say:has(+ .by:not(:has(:not(:empty)))) {
  padding-bottom: 4px;
}

/* Three or more are all told the same colour, so each has a cloth of its own. */
.card:has(.ch:nth-child(4)) .ch:nth-child(4n + 2) {
  --c: var(--rose);
}

.card:has(.ch:nth-child(4)) .ch:nth-child(4n + 3) {
  --c: var(--denim);
}

.card:has(.ch:nth-child(4)) .ch:nth-child(4n + 4) {
  --c: var(--honey);
}

.card:has(.ch:nth-child(4)) .ch:nth-child(4n + 5) {
  --c: var(--sage);
}

.lock {
  display: none;
  width: 24px;
  height: 24px;
}

.lock .ic {
  width: 15px;
  height: 15px;
}

.locked .lock {
  display: grid;
}

/* The clock at the top says when it locks. */
.open .state {
  display: none;
}

.cancelled .ch {
  opacity: 0.74;
}
`,
};

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">
  <div class="level"><span>Level</span><b class="num">{level}</b></div>
  <div class="linen sewn">
    <div class="top"><b class="one">Hype Train</b><span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span><span class="num">{time}</span></div>
    <div class="bar"><div class="fill"></div></div>
    <div class="under"><span class="far">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
  </div>
</div>`,
  css: css`${BASE}${TEST}${COMES}${RIBBON}
.card {
  display: flex;
  align-items: center;
  width: min(100%, 480px);
}

/* The level is on a patch, as a counter's number is. */
.level {
  position: relative;
  z-index: 1;
  flex: none;
  min-width: 82px;
  margin-right: -6px;
  padding: 9px 14px 6px;
  text-align: center;
  color: #fff;
  background: ${dots(deep("var(--rose)"), "#ffffff30")};
  border-radius: var(--ss-corners);
  outline: var(--ss-border-width) dashed color-mix(in srgb, var(--rose) 20%, #fff);
  outline-offset: calc(-3px - var(--ss-border-width));
  box-shadow: var(--ss-shadow);
  text-shadow: none;
}

.level span {
  display: block;
  font-size: 17px;
  line-height: 17px;
}

.level b {
  display: block;
  font-size: 48px;
  font-weight: 800;
  line-height: 50px;
}

.linen {
  flex: 1;
  min-width: 0;
  padding: 6px 15px 8px 20px;
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
  line-height: 28px;
}

.top b {
  font-weight: 800;
}

.top .num {
  margin-left: auto;
  color: var(--strong);
}

.kind {
  flex: none;
  padding: 0 9px;
  border-radius: 4px;
  font-size: 15px;
  font-weight: 700;
  line-height: 21px;
  color: #fff;
  background: ${deep("var(--denim)")};
  text-shadow: none;
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: block;
}

/* No name is ever cut short: a line there is no room for wraps between the pieces. */
.under {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  padding-top: 4px;
  font-size: 16px;
  line-height: 20px;
  color: var(--quiet);
}

.under:has(> .far:empty),
.who:not(:has(.piece)) {
  display: none;
}

.piece {
  display: inline-block;
  overflow-wrap: anywhere;
}

/* The last train's level is where a new one starts from. */
.level-up .fill {
  transition: none;
}

.level-up .level {
  animation: jump 0.6s ease-in-out infinite;
}

@keyframes jump {
  35% {
    transform: translateY(-7px) rotate(-3deg);
  }

  70% {
    transform: rotate(2deg);
  }
}

/* Cloth of gold. */
.golden .fill {
  background: repeating-linear-gradient(90deg, #ffe9a3 0 8px, #f2bf3b 8px 12px);
}

.golden .fill::after {
  border-color: #d99a14;
  border-right-color: transparent;
}

.golden .kind {
  color: #3d2a00;
  background: #ffd75e;
}

.golden .level {
  color: #3d2a00;
  background: ${dots("#ffcf4d", "#ffffff80")};
  outline-color: #8a6100;
}
`,
};
