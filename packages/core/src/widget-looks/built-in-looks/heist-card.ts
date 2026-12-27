/** The built-in look of the heist card, as HTML and CSS (packages/player/src/widgets/heist-card.ts). */
import { barCss, cardCss, FOOT_CSS, PULSE_CSS } from "./card-parts.js";
import type { BuiltIn } from "./parts.js";

export const HEIST_CARD: BuiltIn = {
  html: `<div class="card">
  <div class="label">{label}</div>
  <div class="head">
    <b class="heading">{heading}</b>
    <span class="time">{time}</span>
    <span class="amount">{amount}</span>
  </div>
  <div class="bar">
    <div class="fill"></div>
  </div>
  <div class="crew">
    <div class="person" each="person">
      <span class="tick">✓</span>
      <span class="cross">✗</span>
      <b class="name">{name}</b>
      <span class="coins">{amount}</span>
    </div>
    <div class="person">{more}</div>
  </div>
  <div class="foot">
    <span>{crew}</span>
    <span>{join}</span>
  </div>
</div>`,
  css: `${cardCss(35)}

.head {
  display: flex;
  align-items: baseline;
  gap: 0.55em;
  margin-top: 0.17em;
}

.heading {
  font-size: 1.2em;
  font-weight: 800;
  line-height: 1.2;
}

.time,
.amount {
  margin-left: auto;
  font-weight: 900;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time {
  font-size: 1.43em;
}

.last-call .time {
  color: var(--ss-accent);
  animation: pulse 0.6s ease-in-out infinite alternate;
}

${barCss("0.6em", "var(--ss-accent)", "1s linear")}

.bar {
  margin-top: 0.34em;
}

.ended .bar,
.ended .foot {
  display: none;
}

.crew {
  margin-top: 0.34em;
}

.person {
  display: flex;
  gap: 0.5em;
  margin: 0 -0.4em;
  padding: 0.24em 0.4em;
  border-radius: 0.4em;
  font-size: 0.83em;
  white-space: nowrap;
}

.newest {
  background: color-mix(in srgb, var(--ss-accent) 26%, transparent);
}

.person.new {
  animation: enter 0.5s ease-out;
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
}

.coins {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}

.tick,
.cross {
  display: none;
}

.won .tick,
.lost .cross {
  display: inline;
}

.won .tick,
.won .coins {
  font-weight: 800;
  color: var(--ss-accent);
}

.lost {
  opacity: 0.55;
}

.lost .name {
  font-weight: 600;
  text-decoration: line-through;
}

${FOOT_CSS}

@keyframes enter {
  from {
    opacity: 0;
    transform: translateX(-28px);
  }
}

${PULSE_CSS}
`,
  empty: '<p>{heading}</p>\n<p>{time}</p>\n<p each="person">{name} {amount}</p>',
};
