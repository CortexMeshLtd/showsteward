/** A poll and a prediction: the question, a bar for each choice, and how it stands. Then who or what won. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { CHECK, LIVE, LIVE_OWN, LOCK } from "./live-card.js";
import { ROOM } from "./parts.js";

const CHOICES = css`
.top {
  display: flex;
  align-items: center;
  gap: 0.33em;
}

.test {
  font-size: 0.567em;
}

.question {
  font-size: 0.95em;
  font-weight: 800;
  line-height: 1.2;
}

.choice {
  margin-top: 0.16em;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 0.5em;
  font-size: 0.806em;
}

.name {
  min-width: 0;
}

.share {
  flex: none;
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
  white-space: nowrap;
}

.winner {
  display: none;
  align-items: baseline;
  gap: 0.35em;
  margin-left: 0.414em;
  color: var(--colour, var(--ss-main));
  font-size: 0.828em;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  white-space: nowrap;
}

.check {
  flex: none;
  align-self: center;
  width: 1.208em;
  height: 1.208em;
}

.won .winner {
  display: inline-flex;
}

.won .row {
  font-weight: 800;
}

.won .fill {
  box-shadow: 0 0 0.4em var(--colour, var(--ss-main));
}

.lost {
  opacity: 0.5;
}

.small {
  display: flex;
  justify-content: space-between;
  gap: 0.6em;
  margin-top: 0.3em;
  font-size: 0.667em;
  font-variant-numeric: tabular-nums;
  opacity: 0.85;
}

/* One on its own starts at the left, and neither takes no room. */
.small > :empty,
.small:not(:has(> :not(:empty))) {
  display: none;
}
`;

const OWN = {
  marquee: css`
.small {
  color: var(--ss-accent);
  opacity: 1;
}
`,
  clean: css`${LIVE_OWN.clean!}
.winner {
  color: var(--ss-card-text);
}
`,
  neon: css`${LIVE_OWN.neon!}
.winner {
  text-shadow: 0 0 0.4em currentColor;
}

.won .share {
  color: var(--ss-x-number);
}
`,
  cosy: css`${LIVE_OWN.cosy!}
.winner {
  font-size: 0.931em;
  letter-spacing: 0.02em;
  text-transform: none;
}
`,
};

export const POLL: ClassicHtml = {
  html: html`<div class="card">
  <div class="top"><div class="label">{label}</div><span class="test">{test}</span></div>
  <div class="question">{question}</div>
  <div class="choice" each="choice">
    <div class="row"><span class="name">{name}<span class="winner">${CHECK}Winner</span></span><span class="share">{share}</span></div>
    <div class="bar"><div class="fill"></div></div>
  </div>
  <div class="small"><span>{votes}</span><span>{status}</span></div>
</div>`,
  css: css`${LIVE}${CHOICES}`,
  ...OWN,
};

export const PREDICTION: ClassicHtml = {
  html: html`<div class="card">
  <div class="top"><div class="label">{label}</div><span class="test">{test}</span></div>
  <div class="question">{question}</div>
  <div class="outcomes">
    <div class="choice" each="outcome">
      <div class="row"><span class="name">{name}<span class="winner">${CHECK}Won</span></span><span class="share">{share}</span></div>
      <div class="bar"><div class="fill"></div></div>
      <div class="small"><span>{points}</span><span>{people}</span></div>
    </div>
  </div>
  <div class="small"><span>{points}</span><span class="status">${LOCK}{status}</span></div>
</div>`,
  css: css`${LIVE}${CHOICES}
.choice .small {
  margin-top: 0.1em;
}

.status {
  display: inline-flex;
  align-items: center;
  gap: 0.35em;
}

.lock {
  display: none;
  flex: none;
  width: 1.2em;
  height: 1.2em;
}

.locked .lock {
  display: block;
}

/* Twitch allows ten outcomes: many are drawn no larger than all of them fit the box, so none is off the stream. */
${[5, 6, 7, 8, 9, 10]
  .map(
    (outcomes) => css`.card:has(.choice:nth-child(${outcomes})) {
  --most: calc((100cqh - 2 * ${ROOM}) / ${5 + outcomes * 2.4});
}`,
  )
  .join("\n")}
`,
  ...OWN,
};
