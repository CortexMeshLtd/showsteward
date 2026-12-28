/** The hype train: its level on a big plate, and the straight to the next one. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX, COMES, DROP, STRAIGHT } from "./parts.js";

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">
  <div class="top">
    <b class="pl ye level">Level {level}</b>
    <span class="names"><b class="title">Hype Train</b><span class="pl tag with">Shared</span><span class="pl tag kind">{kind}</span><span class="pl ye test">{test}</span></span>
    <span class="num time">{time}</span>
  </div>
  <div class="way slides"><div class="bar"><div class="fill"></div><div class="waved"></div></div><b class="pl num next">{next}</b></div>
  <div class="under"><span class="far">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
</div>`,
  css: css`${BOX}${BOARD}${COMES}${DROP}${STRAIGHT}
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
  width: min(580px, 100%);
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
}

.level {
  flex: none;
  padding: 0 14px;
  font-size: 38px;
  font-weight: 800;
  line-height: 44px;
  text-transform: uppercase;
  white-space: nowrap;
}

.names {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 7px;
  align-items: center;
  min-width: 0;
}

.title {
  font-size: 26px;
}

.tag {
  flex: none;
  padding: 0 7px;
  font-size: 19px;
  line-height: 24px;
}

.with {
  display: none;
  background-color: var(--ss-x-second);
}

.shared .with {
  display: block;
}

.time {
  margin-left: auto;
  padding-right: 8px;
  font-size: 30px;
  color: var(--lit);
}

.way {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
}

.bar {
  flex: 1;
  height: 24px;
  background:
    var(--flag) 100% 0 / 16px 16px repeat-y,
    var(--flag) calc(100% - 16px) 0 / 16px 16px repeat-y,
    var(--rail);
}

.next {
  padding: 0 11px;
  font-size: 26px;
  line-height: 28px;
}

.under {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  padding: 4px 6px 0;
  font-size: 21px;
  font-weight: 600;
  line-height: 25px;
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

/* With others: two paints, turn about. */
.shared .fill {
  --to: var(--ss-x-second);
}

/* A Golden Kappa train is gold all over, whatever the accent. */
.golden {
  --from: #ffcf33;
  --to: #fff3b0;
}

.golden .level,
.golden .kind {
  color: #1a1400;
  background: linear-gradient(105deg, transparent 30%, #fffbe0 44% 50%, transparent 64%), var(--bevel), #ffcf33;
}

/* A new level: its plate drops in, and the flag is waved over the straight. */
.level-up .level {
  animation: slide 0.5s ease-out;
}

.level-up .fill {
  transition: none;
}

.waved {
  display: none;
  position: absolute;
  inset: 0;
  background: var(--flag) 0 0 / 24px 24px;
}

.level-up .waved {
  display: block;
  animation: waved 3s ease-in-out both;
}

@keyframes waved {
  0% {
    clip-path: inset(0 100% 0 0);
  }

  20%,
  75% {
    clip-path: inset(0);
  }

  100% {
    clip-path: inset(0 0 0 100%);
  }
}
`,
};
