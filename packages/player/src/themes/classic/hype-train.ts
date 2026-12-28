/** The hype train: its level, a bar to the next one, and who is taking it there. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { LIVE, LIVE_OWN } from "./live-card.js";
import { WIDE } from "./parts.js";

export const HYPE_TRAIN: ClassicHtml = {
  html: html`<div class="card">
  <div class="top">
    <span class="label">Hype Train</span>
    <span class="kind with">Shared</span>
    <span class="kind">{kind}</span>
    <span class="test">{test}</span>
    <span class="time"><span class="clock">{time}</span> left</span>
  </div>
  <div class="far-gone"><div class="level">Level {level}</div><div class="bar"><div class="fill"></div></div></div>
  <div class="line"><span class="far">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
</div>`,
  css: css`${LIVE}
${WIDE("23.5em")}
.top {
  display: flex;
  align-items: baseline;
  gap: 0.45em;
}

.kind {
  flex: none;
  padding: 0 0.45em;
  border-radius: 0.35em;
  font-size: 0.667em;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  background: color-mix(in srgb, var(--ss-main) 25%, transparent);
  white-space: nowrap;
}

.kind:empty,
.with {
  display: none;
}

.shared .with {
  display: inline;
}

.time {
  margin-left: auto;
  font-size: 0.75em;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* A train whose time isn't known, or isn't shown. */
.time:has(> .clock:empty) {
  display: none;
}

/* The level, and the bar to the next one beside it. */
.far-gone {
  display: flex;
  align-items: center;
  gap: 0.5em;
}

.level {
  flex: none;
  font-size: 1.1em;
  font-weight: 900;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.bar {
  flex: 1;
  height: 0.42em;
  margin-top: 0;
  border-radius: 0.42em;
}

/* No name is ever cut short: a line there is no room for wraps between the pieces, with each of them whole. */
.line {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  column-gap: 0.8em;
  row-gap: 0;
  margin-top: 0.1em;
  font-size: 0.694em;
  font-weight: 600;
  opacity: 0.9;
  white-space: nowrap;
}

.line:has(> .far:empty),
.who:not(:has(.piece)) {
  display: none;
}

/* Only the channels of a shared train can be cut. */
.far {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.who {
  margin-left: auto;
  text-align: right;
  white-space: normal;
}

.piece {
  display: inline-block;
  white-space: nowrap;
}

/* The last train's level is where a new one starts from. */
.level-up .fill {
  transition: none;
  box-shadow: 0 0 0.4em var(--ss-main);
}

.level-up .level {
  color: var(--ss-main);
  animation: up 0.6s ease-in-out infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.07);
  }
}

.golden .fill {
  background: linear-gradient(90deg, #ffd23f, #fff2a8, #ffd23f);
}

.golden .kind {
  background: #ffd23f4d;
  color: #ffe27a;
}
`,
  marquee: css`
.time,
.line {
  color: var(--ss-accent);
  opacity: 1;
}
`,
  clean: css`${LIVE_OWN.clean!}
.level {
  font-weight: 300;
}

.top .kind {
  border: 0.083em solid var(--ss-main);
  background: none;
}
`,
  neon: css`${LIVE_OWN.neon!}
.level {
  color: var(--ss-x-number);
  text-shadow: 0 0 0.35em currentColor;
}

.level-up .level {
  color: var(--ss-main);
}
`,
  cosy: css`${LIVE_OWN.cosy!}
.kind {
  letter-spacing: 0.02em;
  text-transform: none;
  background: #fbe1d0;
}

.golden .kind {
  background: #ffeeb0;
  color: #6a5212;
}
`,
};
