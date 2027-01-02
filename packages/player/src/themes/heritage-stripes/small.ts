/** The small cards: latest follower and donation, counter, goal, countdown, next stream, text and picture. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BOX, CAR, CAR_COLOURS, CARD, COLOURS, ROAD, ROAD_HTML } from "./parts.js";

const latest = (money: string): ThemeHtml => ({
  html: html`<div class="card"><i class="st"></i><span class="lb">{label}</span><b class="one fu">{name}</b>${money}</div>`,
  css: css`${BOX}${CARD}
.card {
  --round: min(18px, var(--ss-corners));
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 19px 0 0;
  overflow: hidden;
  line-height: 36px;
  border-radius: 0 var(--round) var(--round) 0;
}

.st {
  align-self: stretch;
  flex: none;
  width: 30px;
  margin-left: -6px;
  background: linear-gradient(90deg, var(--stripes));
  transform: skewX(-18deg);
}

.lb,
.one {
  line-height: 36px;
}

/* The label gives way before the name does. */
.lb {
  flex-shrink: 999;
}

.num {
  color: var(--deep);
}

.new .st {
  animation: rush 0.6s ease-out;
}

@keyframes rush {
  from {
    transform: translateX(300px) skewX(-18deg);
  }
}
`,
});
export const LATEST_FOLLOWER = latest("");
export const LATEST_DONATION = latest('<span class="num">{amount}</span>');

/** A door number: round, and longer only when its number or its name needs the room. */
export const COUNTER: ThemeHtml = {
  html: html`<div class="card"><div class="bands"></div><span class="one name">{name}</span><b class="n num fu">{amount}</b></div>`,
  css: css`${BOX}${CARD}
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
  flex-direction: column;
  align-items: center;
  min-width: 92px;
  height: 92px;
  padding: 2px 0 0;
  border: 4px solid var(--ink);
  border-radius: 46px;
}

.bands {
  position: absolute;
  inset: 0;
  overflow: hidden;
  border-radius: 42px;
}

.bands::before {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  top: 55px;
  height: 18px;
  background: linear-gradient(var(--stripes));
}

.name {
  position: relative;
  max-width: 100%;
  min-height: 20px;
  padding: 0 21px;
  font-size: 18px;
  line-height: 20px;
}

.n {
  position: relative;
  padding: 0 18px;
  font-size: 38px;
  line-height: 32px;
}

.new .n {
  animation: bump 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes bump {
  35% {
    transform: scale(1.2);
    color: var(--deep);
  }
}
`,
};

/** The stripes are the bar: they run as far as the car has got. */
export const GOAL: ThemeHtml = {
  html: html`<div class="card">
  <div class="row"><b class="one">{name}</b><span class="num fu">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="fu done">{reached}</div>
  ${ROAD_HTML}
</div>`,
  css: css`${BOX}${CARD}${ROAD}
.card {
  min-width: min(364px, 100%);
  max-width: min(480px, 100%);
  padding: 2px 16px 8px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 34px;
}

.row .num {
  color: var(--deep);
  font-size: 20px;
}

.raised,
.no-goal :is(.of, .road),
.done:empty {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.no-goal .card {
  padding-bottom: 2px;
}

/* Home: the flag is out over the road. */
.done {
  display: flex;
  align-items: center;
  gap: 9px;
  margin: 1px 0 4px;
  font-size: 24px;
  line-height: 28px;
}

.done::before,
.done::after {
  content: "";
  flex: 1;
  height: 16px;
  background: conic-gradient(var(--ink) 25%, transparent 0 50%, var(--ink) 0 75%, transparent 0) 50% 50% / 16px 16px;
}

.reached .done {
  animation: wave 0.7s ease-out;
}

@keyframes wave {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}
`,
};

/** The car is on its way home, with what is left of the time before it. */
export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card">
  <div class="row"><span class="label">{label}</span><b class="num fu time">{time}</b></div>
  ${ROAD_HTML}
</div>`,
  css: css`${BOX}${CARD}${ROAD}
.card {
  min-width: min(230px, 100%);
  padding: 2px 16px 8px;
}

/* Where there is no room beside each other, the time goes under its label. */
.row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 14px;
}

.label {
  max-width: 100%;
  overflow: hidden;
  line-height: 30px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.label:empty {
  display: none;
}

.time {
  flex: 0 1 auto;
  max-width: 100%;
  overflow: hidden;
  margin: 0 auto;
  /* As large as a time of hours has room for. */
  font-size: min(46px, (100cqw / var(--ss-size) - 44px) / 4);
  line-height: 50px;
  text-overflow: ellipsis;
}

.label:not(:empty) + .time {
  margin-right: 0;
}

.road {
  --far: calc(100% - var(--percent) * 1%);
}

.fill {
  transition: clip-path 1s linear;
}

.car {
  transition: transform 1s linear;
}

.over .time {
  overflow-wrap: anywhere;
  text-align: center;
  text-wrap: balance;
  white-space: normal;
  color: var(--deep);
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card">
  <div class="lb">{label}</div>
  <div class="fu when">{when}</div>
  <div class="what">{what}</div>
  <div class="way"><svg class="coupe" viewBox="0 0 110 36" width="110" height="36" aria-hidden="true">${CAR}</svg></div>
</div>`,
  css: css`${BOX}${CARD}${CAR_COLOURS}
.card {
  max-width: min(760px, 100%);
  min-width: min(440px, 100%);
  padding: 16px 32px 0;
  overflow: hidden;
  border-radius: calc(var(--ss-corners) * 1.7) 0;
  text-align: var(--ss-align);
}

.lb {
  font-size: 26px;
  line-height: 32px;
  font-weight: 600;
  color: var(--deep);
}

.when {
  font-size: 66px;
  line-height: 1.12;
  letter-spacing: -0.01em;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 4px;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 27px;
  font-style: normal;
  font-weight: 500;
  line-height: 34px;
}

.what:empty {
  display: none;
}

/* The three stripes along the bottom, and the car that tows them. */
.way {
  position: relative;
  height: 56px;
  margin: 8px -32px 0;
}

.way::before {
  content: "";
  position: absolute;
  left: 0;
  right: 96px;
  bottom: 14px;
  height: 27px;
  background: linear-gradient(var(--stripes));
}

.way::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 7px;
  height: 2px;
  background: repeating-linear-gradient(90deg, var(--soft) 0 22px, transparent 22px 34px);
}

.coupe {
  position: absolute;
  right: 26px;
  bottom: 5px;
  z-index: 1;
  width: 122px;
  height: 40px;
}

/* On holiday, the car stays where it is. */
.holiday .way::before {
  display: none;
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card">
  <span class="lb">{label}</span>
  <div class="text">{text}</div>
</div>`,
  css: css`${BOX}${CARD}
.on-card .card {
  --round: min(18px, var(--ss-corners));
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 10px;
  padding: 1px 19px 3px 23px;
  background: var(--edge), var(--ss-card);
  border-radius: 0 var(--round) var(--round) 0;
}

.lb {
  font-size: 19px;
  color: var(--deep);
}

.text {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: calc(24px * var(--text-fit, 1));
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

/* Words alone, from the top of the box: nothing of a card is there. */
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
  font-synthesis-weight: none;
  font: 700 calc(48px * var(--text-fit, 1)) / 1.2 var(--ss-x-big);
  text-shadow: 0 2px 3px #000000b3;
}
${WHOLE_LINES(".text")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card">
  <div class="held">{picture}</div>
  <div class="fu words">{label}</div>
</div>`,
  css: css`${COLOURS}${CARD}
body {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 3px 4px 6px;
}

.card {
  display: flex;
  flex-direction: column;
  max-height: 100%;
  zoom: 1;
}

/* Paint round the picture, with the stripes along the bottom. */
.framed .card {
  padding: 12px 12px 36px;
  overflow: hidden;
  background: linear-gradient(var(--stripes)) 0 calc(100% - 9px) / 100% 18px no-repeat, var(--ss-card);
  border-radius: calc(var(--ss-corners) * 1.4) 0;
}

.held {
  display: flex;
  justify-content: center;
  min-height: 0;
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
  align-self: center;
  max-width: 100%;
  margin-top: 6px;
  overflow: hidden;
  font-size: calc(26px * var(--ss-size));
  line-height: 1.25;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.words:empty {
  display: none;
}

body:not(.framed) .card {
  padding: 0;
  background: none;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

body:not(.framed) .card::before {
  content: none;
}

/* Alone, its words are on paint of their own. */
body:not(.framed) .words {
  padding: 0 22px;
  background: var(--edge), var(--cream);
  border-radius: 0 18px 18px 0;
}
`,
};
