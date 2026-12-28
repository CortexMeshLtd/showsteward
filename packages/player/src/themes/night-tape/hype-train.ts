/** The hype train: its level, the tracking bar to the next one, and who is taking it there. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CUT_OUT, REC, SLIP, TAPE, TEST, TRACK, TUBE } from "./parts.js";
import { HELD } from "./polls.js";

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="top">
    <i class="rec"></i><b class="one">Hype Train</b>
    <span class="kind with">Shared</span><span class="kind">{kind}</span><span class="test">{test}</span>
    <span class="num">{time}</span>
  </div>
  <div class="way"><b class="level">Level {level}</b><div class="track"><div class="fill"></div></div><b class="next">{next}</b></div>
  <div class="line"><span class="one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
</div>`,
  css: css`${TAPE}${HELD}${TRACK}${TUBE}${TEST}${REC}${SLIP}
.card {
  width: 500px;
  padding: 1px 11px 6px;
}

.top {
  display: flex;
  align-items: center;
  gap: 9px;
  line-height: 31px;
}

.top .one {
  flex: none;
  text-transform: uppercase;
}

.top .num {
  margin-left: auto;
}

.kind {
  flex: none;
  padding: 0 7px;
  font-size: 21px;
  line-height: 22px;
  text-shadow: none;
  text-transform: uppercase;
  background: var(--ss-x-screen);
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
  gap: 12px;
  line-height: 40px;
}

.level {
  flex: none;
  margin-left: -11px;
  padding: 0 11px;
  font-size: 38px;
}

.track {
  flex: 1;
  height: 24px;
}

.next {
  font-size: 32px;
  color: color-mix(in srgb, var(--ss-card-text) 60%, transparent);
}

/* The last train's level is where a new one starts from. */
.level-up .fill {
  transition: none;
}

.level-up .level {
  background: var(--ss-accent);
${CUT_OUT}
}

.level-up .way {
  animation: slip 0.6s steps(6) 3;
}

/* Golden: the ticks and its name in gold, whatever the theme's colours are. */
.golden {
  --fill: #ffd23f;
}

.golden .card::after {
  content: "";
  position: absolute;
  inset: 0;
  border: solid #ffd23f;
  border-width: 3px 0;
}

.golden .kind:not(.with) {
  color: #1a1400;
  background: #ffd23f;
}

/* No name is ever cut short: a line there is no room for goes on between the pieces. */
.line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  font-size: 22px;
  line-height: 25px;
}

.line:has(> .one:empty),
.who:not(:has(.piece)) {
  display: none;
}

.who {
  color: color-mix(in srgb, var(--ss-card-text) 84%, #000);
}

.piece {
  display: inline-block;
  white-space: nowrap;
}
`,
};
