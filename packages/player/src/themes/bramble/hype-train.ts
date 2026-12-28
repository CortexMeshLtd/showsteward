/** The hype train: its level, the stem that grows to the next one, and who is taking it there. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOUGH, COMES, HELD, TEST, VINE, VINE_CSS, WOOD } from "./parts.js";

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">${BOUGH}<div class="hole">
  <div class="top">
    <b class="one jo">Hype Train</b>
    <span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span>
    <span class="num">{time}</span>
  </div>
  <div class="way"><b class="level jo">Level {level}</b>${VINE}<b class="next jo">{next}</b></div>
  <div class="line"><span class="one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
</div></div>`,
  css: css`${WOOD}${HELD}${COMES}${VINE_CSS}${TEST}
.card {
  position: relative;
  width: 500px;
  padding: 20px 0 0 8px;
}

.bough {
  top: 0;
  left: 0;
}

.hole {
  --round: 1.33;
  padding: 12px 18px 10px 20px;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 34px;
}

.top .one {
  flex: none;
  font-size: 29px;
}

.top .num {
  margin-left: auto;
}

.kind {
  flex: none;
  padding: 0 10px 1px;
  border-radius: 3px 10px;
  font-family: var(--ss-x-label);
  font-size: 18px;
  line-height: 22px;
  color: #fff;
  background: var(--stem);
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: block;
}

.way {
  display: flex;
  align-items: center;
  gap: 14px;
  line-height: 46px;
}

.level {
  flex: none;
  font-size: 44px;
}

.vine {
  flex: 1;
}

.next {
  font-size: 34px;
  color: var(--quiet);
}

/* The last train's level is where a new one starts from. */
.level-up :is(.ripe, .tip) {
  transition: none;
}

.level-up .level {
  color: var(--pale);
  animation: more 0.7s ease-out 2;
}

.level-up .bough {
  animation: grow 1s ease-out;
}

@keyframes more {
  35% {
    transform: scale(1.14);
  }
}

/* Golden: golden berries, whatever the theme's colours are. */
.golden {
  --fruit: #f2b63a;
}

.golden .kind:not(.with) {
  color: #1a1204;
  background: #f2b63a;
}

/* No name is ever cut short: a line there is no room for goes on between the pieces. */
.line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  font-size: 19px;
  line-height: 24px;
}

.line:has(> .one:empty),
.who:not(:has(.piece)) {
  display: none;
}

.who {
  color: var(--quiet);
}

.piece {
  display: inline-block;
  white-space: nowrap;
}
`,
};
