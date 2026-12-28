/** The hype train: its level on the door, and the car on its way to the next one. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOX, CARD, COMES, ROAD, ROAD_HTML } from "./parts.js";

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">
  <div class="door"><span>Level</span><b class="fu num">{level}</b></div>
  <div class="rest">
    <div class="top">
      <span class="names"><b class="title fu">Hype Train</b><span class="tag with">Shared</span><span class="tag kind">{kind}</span><span class="test">{test}</span></span>
      <span class="num fu time">{time}</span>
    </div>
    <div class="way">${ROAD_HTML}<b class="fu num next">{next}</b></div>
    <div class="under"><span class="far">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
  </div>
</div>`,
  css: css`${BOX}${CARD}${COMES}${ROAD}
body {
  align-items: flex-start;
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
  gap: 14px;
  width: min(620px, 100%);
  padding: 7px 18px 7px 10px;
  border-radius: 54px 0 var(--ss-corners) 54px;
}

.door {
  flex: none;
  display: grid;
  align-content: center;
  justify-items: center;
  min-width: 92px;
  height: 92px;
  padding: 0 8px 4px;
  border: 5px solid var(--ink);
  border-radius: 46px;
}

.door span {
  font-size: 18px;
  line-height: 18px;
}

.door b {
  font-size: 46px;
  line-height: 44px;
}

.rest {
  flex: 1;
  min-width: 0;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 32px;
}

.names {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 9px;
  min-width: 0;
}

.title {
  font-size: 25px;
}

.tag {
  flex: none;
  padding: 0 11px;
  border-radius: 10px 0;
  font-size: 18px;
  line-height: 24px;
  color: var(--cream);
  background: var(--ink);
}

.tag:empty,
.with {
  display: none;
}

.shared .with {
  display: block;
}

.time {
  margin-left: auto;
  font-size: 25px;
  color: var(--deep);
}

.way {
  display: flex;
  align-items: center;
  gap: 4px;
}

.road {
  flex: 1;
  height: 28px;
}

.fill {
  height: 15px;
}

/* The next door number, small, at the end of the road. */
.next {
  min-width: 34px;
  height: 34px;
  padding: 0 7px;
  border: 3px solid var(--ink);
  border-radius: 17px;
  font-size: 20px;
  line-height: 27px;
  text-align: center;
}

.under {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  font-size: 18px;
  font-weight: 500;
  font-style: normal;
  line-height: 24px;
  color: var(--soft);
  white-space: nowrap;
}

.under:has(> .far:empty),
.who:not(:has(.piece)) {
  display: none;
}

.far {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* No name is ever cut short: it goes on a line of its own. */
.who {
  margin-left: auto;
  text-align: right;
  white-space: normal;
}

.piece {
  display: inline-block;
  white-space: nowrap;
}

/* With others: a second car behind. */
.shared .car::after {
  content: "";
  position: absolute;
  left: -92px;
  bottom: 3px;
  width: 50px;
  height: 13px;
  border-radius: 14px 10px 4px 4px;
  background: linear-gradient(transparent 7px, var(--cream) 7px 9px, transparent 9px), var(--two);
  box-shadow: 0 0 0 2px var(--cream);
}

/* A Golden Kappa train is gold all over, whatever the accent. */
.golden {
  --one: #a86a00;
  --two: #ffc62e;
  --three: #ffe58a;
}

.golden .door {
  background: linear-gradient(105deg, #ffd75a 30%, #fff6d0 46% 52%, #ffd75a 66%);
  color: #2b2000;
  border-color: #a86a00;
}

.golden .kind {
  color: #2b2000;
  background: #ffc62e;
}

.golden .car .body {
  fill: #a86a00;
}

/* A new level: its number jumps, and the car sets off again. */
.level-up .door b {
  color: var(--deep);
  animation: up 0.5s ease-in-out infinite alternate;
}

.level-up :is(.fill, .car) {
  transition: none;
}

.level-up .car svg {
  animation: off-again 0.9s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.level-up .door {
  background: conic-gradient(from 45deg, var(--one) 0 33%, var(--two) 0 66%, var(--three) 0);
  box-shadow: inset 0 0 0 8px var(--cream), inset 0 0 0 40px color-mix(in srgb, var(--cream) 82%, transparent);
}

@keyframes up {
  to {
    transform: scale(1.14);
  }
}

@keyframes off-again {
  from {
    opacity: 0;
    transform: translateX(-140px);
  }
}
`,
};
