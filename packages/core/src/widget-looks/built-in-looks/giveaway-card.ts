/** The built-in look of the giveaway card, as HTML and CSS (packages/player/src/widgets/giveaway-card.ts). */
import { barCss, cardCss, FOOT_CSS, LABEL_HTML, PULSE_CSS } from "./card-parts.js";
import type { BuiltIn } from "./parts.js";

export const GIVEAWAY_CARD: BuiltIn = {
  html: `<div class="card">
  ${LABEL_HTML}
  <div class="head">
    <b class="heading">{heading}</b>
    <span class="time">{time}</span>
    <span class="in">{count} in</span>
  </div>
  <div class="how"><span each="piece">{words}</span></div>
  <div class="bar">
    <div class="fill"></div>
  </div>
  <div class="names">
    <span class="near">{before}</span>
    <b class="name">{name}</b>
    <span class="near">{after}</span>
  </div>
  <div class="wins">wins {prize}</div>
  <div class="entries">
    <div class="entry" each="entry">
      <b class="who">{name}</b>
      <span class="ago">{ago}</span>
    </div>
  </div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="count">{count} entered</span>
    <span>{who}</span>
    <span>{status}</span>
    <b class="claim">{time}</b>
  </div>
</div>`,
  css: `${cardCss(35)}

/* What each stage has, and has not. */
.in,
.bar,
.names,
.wins,
.claim,
.open .prize,
.on-wheel .prize,
.closed .count,
.drawing .count,
.won .count,
.won .prize,
.won .head {
  display: none;
}

.closed .in,
.drawing .in,
.last-call .prize,
.won .wins,
.won.timed .claim {
  display: block;
}

.open.timed .bar {
  display: block;
}

.drawing .names,
.won .names {
  display: flex;
}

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

.open.long .heading,
.on-wheel.long .heading {
  font-size: 1.03em;
}

.open.longer .heading,
.on-wheel.longer .heading {
  font-size: 0.75em;
}

.time,
.in {
  flex: none;
  margin-left: auto;
  font-weight: 800;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.time {
  font-size: 1.43em;
}

.last-call .time {
  color: var(--ss-accent);
  animation: pulse 0.6s ease-in-out infinite alternate;
}

.how {
  margin-top: 0.3em;
  font-weight: 700;
  line-height: 1.25;
  /* The spaces between the pieces are in them. */
  white-space: pre-wrap;
}

.code {
  font-family: Consolas, monospace;
  font-weight: 800;
  color: var(--ss-accent);
}

.reward {
  color: var(--ss-accent);
}

${barCss("0.6em", "var(--ss-accent)", "1s linear")}

.bar {
  margin-top: 0.34em;
}

.entries {
  margin-top: 0.34em;
}

.entry {
  display: flex;
  gap: 0.5em;
  margin: 0 -0.4em;
  padding: 0.24em 0.4em;
  border-radius: 0.4em;
  font-size: 0.83em;
}

.newest {
  background: color-mix(in srgb, var(--ss-accent) 26%, transparent);
}

.entry.new {
  animation: enter 0.5s ease-out;
}

.who {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ago {
  margin-left: auto;
  white-space: nowrap;
}

/* The draw: each name in turn, then the one it stops on. */
.names {
  flex-direction: column;
  align-items: center;
  margin: 0.43em 0 0.1em;
  text-align: center;
}

.near {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.89em;
  opacity: 0.45;
}

.name {
  max-width: 100%;
  font-size: 1.54em;
  font-weight: 800;
  line-height: 1.2;
}

.long .name {
  font-size: 1.26em;
}

.longer .name {
  font-size: 1.03em;
}

.drawing.new .name {
  animation: step 0.18s ease-out;
}

.drawing.landed .name {
  color: var(--ss-accent);
  animation: pulse 0.6s ease-in-out infinite alternate;
}

/* The winner. */
.won .card {
  text-align: center;
}

.won .label,
.won .foot {
  justify-content: center;
}

.won .names {
  margin: 0.23em 0 0;
}

.won .name {
  font-size: 2.3em;
  font-weight: 900;
  line-height: 1.1;
  animation: pulse 0.6s ease-in-out infinite alternate;
}

.won.long .name {
  font-size: 1.7em;
}

.won.longer .name {
  font-size: 1.03em;
}

.wins {
  margin-top: 0.17em;
  font-weight: 700;
}

.claim {
  color: var(--ss-accent);
}

/* The names are on the Wheel: a small tag at the side. */
.on-wheel .card {
  width: 75%;
  margin-left: auto;
}

${FOOT_CSS}

@keyframes enter {
  from {
    opacity: 0;
    transform: translateX(-28px);
  }
}

@keyframes step {
  from {
    opacity: 0.4;
    transform: translateY(-0.35em);
  }
}

${PULSE_CSS}
`,
  empty: "<p>{heading}</p>\n<p>{how}</p>\n<p>{name}</p>\n<p>{status} {time}</p>",
};
