/** A poll, a prediction and the hype train. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { carved, COMES, GROOVE, GROOVE_HTML, MARKS_CSS, marksInRow, STONE, TEST } from "./parts.js";

/** A question on a slab, and a row in its shade for each answer, lit as far as its share. */
const CHOICES = css`${STONE}${COMES}${TEST}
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
  min-height: 38px;
  padding: 5px 20px 7px 16px;
  line-height: 26px;
}

.q b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.q .test {
  align-self: center;
}

.ch {
  --colour: var(--ember);
  display: flex;
  justify-content: space-between;
  gap: 12px;
  min-height: 34px;
  margin-top: 4px;
  padding: 4px 20px 5px 16px;
  line-height: 25px;
}

.ch > * {
  position: relative;
}

.ch b {
  min-width: 0;
  overflow-wrap: anywhere;
}

.ch .num {
  color: inherit;
}

.ch .fill {
  position: absolute;
  inset: 0 auto 0 0;
  width: calc(var(--percent) * 1%);
  background: linear-gradient(
    hsl(from var(--colour) calc(h - 12) calc(s * 0.65) calc(l * 0.43)),
    hsl(from var(--colour) calc(h - 13) calc(s * 0.64) calc(l * 0.325))
  );
  border-right: 3px solid var(--colour);
  transition: width 0.4s ease-out;
}

/* Nobody has chosen it yet. */
.ch[style*="--percent: 0;"] .fill {
  border: 0;
}

.coming .ch {
  animation: rise 0.4s ease-out backwards;
}

.coming .ch:nth-child(2n) {
  animation-delay: 0.08s;
}

.coming .ch:nth-child(2n + 1) {
  animation-delay: 0.16s;
}

/* The winner is lit from end to end. */
.mark {
  display: none;
  width: 17px;
  height: 17px;
  margin: 0 7px -1px 0;
  color: var(--ember-white);
}

.won .mark {
  display: inline;
}

.won::after {
  content: "";
  position: absolute;
  inset: 0;
  box-shadow: inset 0 0 14px 2px var(--colour);
  animation: glow 1.2s ease-in-out infinite alternate;
}

@keyframes glow {
  to {
    opacity: 0.45;
  }
}

.lost > :not(.fill) {
  opacity: 0.72;
}

.lost .fill {
  opacity: 0.45;
}

.foot {
  display: none;
  justify-content: space-between;
  gap: 12px;
  width: fit-content;
  max-width: 100%;
  margin-top: 4px;
  padding: 2px 18px 4px 14px;
  font-size: 18px;
}

.foot > :empty,
.foot:not(:has(> :not(:empty, svg))) {
  display: none;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="all">
  <div class="q stone"><b>{question}</b><i class="num">{time}</i><span class="test">{test}</span></div>
  <div class="ch under" each="choice"><div class="fill"></div><b>${filled("check").replace("ic ", "ic mark ")}{name}</b><span class="num">{share}</span></div>
  <div class="foot stone"><span>{votes}</span><span class="num">{status}</span></div>
</div>`,
  css: css`${CHOICES}
/* The second in moss, the third in chalk, and two more for a long poll. */
.ch:nth-child(5n + 3) {
  --colour: var(--moss);
}

.ch:nth-child(5n + 3) .fill {
  background: linear-gradient(hsl(from var(--colour) h s calc(l * 0.54)), hsl(from var(--colour) h s calc(l * 0.4)));
}

.ch:nth-child(5n + 4) {
  --colour: var(--ss-card-text);
}

.ch:nth-child(5n + 4) .fill {
  background: linear-gradient(color-mix(in srgb, var(--ss-fill-top) 94%, #fff), color-mix(in srgb, var(--ss-fill-bottom) 92%, #fff));
}

.ch:nth-child(5n + 5) {
  --colour: hsl(from var(--ember) calc(h + 175) calc(s * 0.7) calc(l * 1.08));
}

.ch:nth-child(5n + 6) {
  --colour: hsl(from var(--ember) calc(h + 255) calc(s * 0.6) calc(l * 1.1));
}

.ended .foot {
  display: flex;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="all">
  <div class="q stone"><b>{question}</b><i class="num">{time}</i><span class="test">{test}</span></div>
  <div class="ch under" each="outcome"><div class="fill"></div>
    <div class="words"><b>${filled("check").replace("ic ", "ic mark ")}{name}</b><span class="num">{share}</span></div>
    <div class="who"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="foot stone"><span>{points}</span><span class="num">${filled("lock")}{status}</span></div>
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
  color: var(--soft);
}

.who:not(:has(> :not(:empty))) {
  display: none;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  gap: 0 14px;
}

.foot .num {
  white-space: normal;
}

.foot .ic {
  display: none;
  width: 15px;
  height: 15px;
  margin: 0 6px -1px 0;
  color: inherit;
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

/** The level on a standing stone, and the way to the next one in a groove beside it. */
export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="all">
  <div class="level stone"><span class="lb">Level</span><b class="rune">{level}</b></div>
  <div class="track stone">
    <div class="row"><b class="one">Hype Train</b><span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span><i class="num">{time}</i></div>
    ${GROOVE_HTML}
    <div class="row line"><span class="one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
    <div class="way">${carved("0 0 640 26", marksInRow(10, 0, 17, 38, 3), 4, 2.5)}</div>
  </div>
</div>`,
  css: css`${STONE}${GROOVE}${COMES}${TEST}${MARKS_CSS}
body {
  align-items: flex-start;
}

.all {
  display: flex;
  align-items: flex-end;
  width: 470px;
}

.level {
  z-index: 1;
  flex: none;
  min-width: 92px;
  height: 112px;
  margin-right: -10px;
  padding: 18px 14px 0;
  text-align: center;
  clip-path: polygon(24% 6%, 46% 0, 74% 5%, 94% 26%, 100% 100%, 0 100%, 5% 30%);
}

.level .lb {
  display: block;
  color: var(--moss);
  line-height: 20px;
}

.level b {
  display: block;
  font-size: 46px;
  line-height: 54px;
}

.track {
  flex: 1;
  align-content: center;
  min-width: 0;
  min-height: 98px;
  padding: 4px 20px 8px 24px;
}

.row {
  display: flex;
  align-items: center;
  gap: 8px;
  line-height: 30px;
}

.row .num {
  margin-left: auto;
}

.kind {
  flex: none;
  padding: 0 8px;
  font-size: 16px;
  line-height: 21px;
  color: var(--ember);
  text-shadow: none;
  white-space: nowrap;
  background: var(--groove);
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: inline;
}

.fill {
  transition: width 0.4s ease-out;
}

/* No name is ever cut short: a line there is no room for wraps between the pieces, with each of them whole. */
.line {
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  padding-top: 5px;
  font-size: 18px;
  line-height: 23px;
  color: var(--soft);
}

.line .one:empty,
.who:not(:has(.piece)) {
  display: none;
}

.line:not(:has(.piece, .one:not(:empty))) {
  display: none;
}

.piece {
  display: inline-block;
  white-space: nowrap;
}

/* A new level: the marks under it take light one after another. */
.way {
  display: none;
  position: relative;
  height: 17px;
  margin: 6px 0 2px;
}

.marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.level-up .way {
  display: block;
}

.level-up .line {
  display: none;
}

.level-up .lit {
  animation: light 0.8s ease-out backwards;
}

.level-up .fill {
  transition: none;
}

.level-up .level b {
  color: var(--ember);
  animation: beat 0.6s ease-in-out infinite alternate;
}

@keyframes light {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes beat {
  to {
    transform: scale(1.12);
  }
}

/* The Golden Kappa's is gold leaf in place of embers. */
.golden .all {
  --ember: #ffd23f;
}

.golden .level {
  color: #ffe27a;
}

.golden .fill {
  background: linear-gradient(90deg, #a86d08, #ffd23f 60%, #fff6c9);
}
`,
};
