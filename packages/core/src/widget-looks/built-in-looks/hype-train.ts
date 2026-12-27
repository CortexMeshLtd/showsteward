/** The built-in look of the hype train bar, as HTML and CSS (packages/player/src/widgets/hype-train.ts). */
import { barCss, cardCss, PULSE_CSS } from "./card-parts.js";
import type { BuiltIn } from "./parts.js";

export const HYPE_TRAIN: BuiltIn = {
  html: `<div class="card">
  <div class="top">
    <span class="label">Hype Train</span>
    <span class="kind shared-mark">Shared</span>
    <span class="kind">{kind}</span>
    <span class="test">{test}</span>
    <span class="time">{time}</span>
  </div>
  <div class="level">Level {level}</div>
  <div class="bar">
    <div class="fill"></div>
  </div>
  <div class="words">
    <span class="line">{line}</span>
    <span class="more">{more}</span>
  </div>
</div>`,
  css: `${cardCss(35)}

.top {
  display: flex;
  align-items: baseline;
  gap: 0.667em;
}

.kind {
  padding: 0.087em 0.609em;
  border-radius: 0.435em;
  font-size: 0.639em;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  background: color-mix(in srgb, var(--ss-accent) 25%, transparent);
}

.shared-mark {
  display: none;
}

.shared .shared-mark {
  display: inline;
}

.time {
  margin-left: auto;
  font-size: 0.833em;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time::after {
  content: " left";
}

.level {
  width: fit-content;
  margin-top: 0.111em;
  font-size: 1.444em;
  font-weight: 900;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.level-up .level {
  color: var(--ss-accent);
  animation: pulse 0.6s ease-in-out infinite alternate;
}

${barCss("0.778em")}

.bar {
  margin-top: 0.333em;
}

/* A new level starts the bar again, so it jumps. */
.level-up .fill {
  box-shadow: 0 0 0.778em var(--ss-accent);
  transition: none;
}

.golden .fill {
  background: linear-gradient(90deg, #ffd23f, #fff2a8, #ffd23f);
}

.golden .kind {
  background: #ffd23f4d;
  color: #ffe27a;
}

/* A name that doesn't fit goes on the next line, never cut short. */
.words {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.1em 0.8em;
  font-size: 0.694em;
  opacity: 0.9;
}

.words * {
  margin-top: 0.48em;
}

.line {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more {
  margin-left: auto;
  text-align: right;
}

${PULSE_CSS}
`,
  empty: "<p>Level {level}</p>\n<p>{line}</p>\n<p>{time}</p>",
};
