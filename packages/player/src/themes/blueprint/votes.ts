/** Blueprint's poll, prediction and hype train. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, COMES, DIM, hatched, icon, pencil, TEST } from "./parts.js";

const CHOICES = css`${BASE}${TEST}${COMES}
.card {
  width: min(100%, 330px);
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 11px;
  line-height: 26px;
}

.q b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.q .num {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 26px;
}

.ch {
  --c: var(--line);
  position: relative;
  border-top: var(--rule);
}

.ch > :not(.fill) {
  position: relative;
}

.say {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 11px;
  line-height: 26px;
}

.say b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.say .num {
  color: inherit;
}

.fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--percent) * 1%);
  background: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--c) 35%, transparent) 0 2px, transparent 2px 9px), var(--shade);
  border-right: 2px solid var(--c);
  transition: width 0.4s ease-out;
}

/* Who won is ticked and ringed in the second pencil; the others are left as they were, fainter. */
.tick {
  display: none;
  width: 24px;
  height: 24px;
  margin: 1px 7px 1px -2px;
  float: left;
  stroke-width: 2.6;
}

.won .tick {
  display: block;
}

.won {
  --c: var(--warm);
  color: var(--warm);
}

.won::after {
  content: "";
  position: absolute;
  inset: 2px;
  border: 2px solid var(--warm);
}

.lost .say,
.lost .by {
  opacity: 0.78;
}

.lost .fill {
  opacity: 0.55;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  padding: 2px 11px 1px;
  font-size: 19px;
  line-height: 25px;
  color: var(--quiet);
  border-top: var(--rule);
}

.foot:not(:has(:not(:empty))) {
  display: none;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="q"><b>{question}</b><span class="num"><span class="test">{test}</span>{time}</span></div>
  <div class="ch" each="choice"><div class="fill"></div><div class="say"><b>${icon("check", "tick")}{name}</b><span class="num">{share}</span></div></div>
  <div class="foot"><span>{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CHOICES}
.open .ch:nth-child(2) {
  --c: var(--warm);
}

/* While people vote, the time at the top says it. */
.open .foot {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="q"><b>{question}</b><span class="num"><span class="test">{test}</span>{time}${icon("lock")}</span></div>
  <div class="ch" each="outcome"><div class="fill"></div><div class="say"><b>${icon("check", "tick")}{name}</b><span class="num">{share}</span></div><div class="by"><span>{points}</span><span>{people}</span></div></div>
  <div class="foot"><span class="state">{status}</span><span>{points}</span></div>
</div>`,
  css: css`${CHOICES}
.card {
  width: min(100%, 350px);
}

.ch:not(.won) {
  --c: ${pencil("var(--colour)")};
}

.say {
  padding-bottom: 0;
}

.by {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 11px 4px;
  font-size: 18px;
  line-height: 20px;
}

.by:not(:has(:not(:empty))) {
  display: none;
}

.say:has(+ .by:not(:has(:not(:empty)))) {
  padding-bottom: 4px;
}

.lock {
  display: none;
}

.locked .lock {
  display: block;
}

/* The clock at the top says when it locks. */
.open .state {
  display: none;
}

.cancelled .say b {
  text-decoration: line-through 2px var(--red);
}

.cancelled .fill {
  opacity: 0.5;
}

.cancelled .state {
  color: var(--red);
}
`,
};

/** Its bar is a stretch of railway on a map. */
export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">
  <div class="level"><b class="num">{level}</b><span>Level</span></div>
  <div class="sheet">
    <div class="top"><b class="one">Hype Train</b><span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span><span class="num">{time}</span></div>
    <div class="dim"><div class="fill"></div></div>
    <div class="far"><span class="line">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
  </div>
</div>`,
  css: css`${BASE}${TEST}${COMES}${DIM}
.card {
  --gold: var(--warm);
  display: flex;
  align-items: center;
  width: min(100%, 480px);
}

/* The bubble a counter has, over the edge of the sheet. */
.level {
  position: relative;
  isolation: isolate;
  z-index: 1;
  flex: none;
  width: 96px;
  height: 96px;
  margin-right: -14px;
  padding-top: 10px;
  text-align: center;
  border-radius: 50%;
  outline: calc(var(--w) + 0.5px) solid var(--line);
  outline-offset: -6px;
}

.level::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: 50%;
  background: linear-gradient(var(--line), var(--line)) 0 58px / 100% calc(var(--w) + 0.5px) no-repeat, var(--ss-fill-top);
  clip-path: circle(calc(50% - 1px));
}

.level b {
  display: block;
  font-size: 46px;
  line-height: 48px;
}

.level span {
  display: block;
  margin-top: 4px;
  font-size: 20px;
  line-height: 20px;
}

.sheet {
  flex: 1;
  min-width: 0;
  padding: 7px 16px 9px 26px;
}

.top {
  display: flex;
  align-items: center;
  gap: 9px;
  line-height: 30px;
}

.top .num {
  margin-left: auto;
}

.kind {
  flex: none;
  padding: 0 8px;
  font-size: 18px;
  line-height: 21px;
  border: 1.5px solid currentColor;
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: block;
}

.dim {
  background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--line) 55%, transparent) 0 2px, transparent 2px 11px);
}

.fill {
  background: ${hatched("var(--gold)")}, var(--ss-fill-top);
  border-color: var(--gold);
}

/* No name is ever cut short: a line there is no room for wraps between the pieces. */
.far {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  padding-top: 4px;
  font-size: 18px;
  line-height: 21px;
  color: var(--quiet);
}

.far:has(> .line:empty),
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

.level-up .level b {
  animation: write 0.75s ease-in-out infinite alternate;
}

.level-up .level {
  outline-color: var(--gold);
}

@keyframes write {
  from {
    transform: scale(0.9) rotate(-4deg);
  }

  to {
    transform: scale(1.14) rotate(3deg);
  }
}

.golden .card {
  --gold: #ffd23f;
}

.golden .level {
  outline: 3px double var(--gold);
  outline-width: 6px;
  outline-offset: -8px;
}

.golden :is(.level b, .kind) {
  color: var(--gold);
}
`,
};
