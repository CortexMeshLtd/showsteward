/** A poll and a prediction: a row of ticks for each choice, then the one that won cut out of a bright bar. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CUT_OUT, TAPE, TEST, TRACK, TUBE } from "./parts.js";

/** At the top of the box, on the side it is set to. */
export const HELD = css`
body {
  display: flex;
  align-items: flex-start;
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: 10px;
}

.card {
  width: fit-content;
  max-width: 100%;
  zoom: var(--ss-size);
}
`;

const CHOICES = css`${TAPE}${HELD}${TRACK}${TUBE}${TEST}
.card {
  --tick: 10px;
  min-width: min(320px, 100%);
  max-width: min(560px, 100%);
  padding: 1px 11px 5px;
}

.q,
.foot {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.q {
  line-height: 31px;
}

/* A long question goes over as many lines as it needs, and never makes the card much wider. */
.question {
  min-width: 0;
  max-width: 340px;
  overflow-wrap: anywhere;
}

.choices {
  display: grid;
  grid-template-columns: minmax(min(158px, 24cqw / var(--ss-size)), auto) minmax(min(80px, 12cqw / var(--ss-size)), 1fr) max-content;
  column-gap: 9px;
}

.choice {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  line-height: 29px;
}

.share {
  min-width: 42px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  white-space: nowrap;
}

.track {
  height: 14px;
  background-image: repeating-linear-gradient(90deg, color-mix(in srgb, var(--ss-card-text) 25%, transparent) 0 6px, transparent 6px 10px);
}

.won {
  margin: 0 -11px;
  padding: 0 11px;
  background: var(--ss-accent);
  --fill: currentColor;
${CUT_OUT}
}

.lost {
  opacity: 0.55;
}

.foot {
  gap: 14px;
  width: 0;
  min-width: 100%;
  font-size: 22px;
  line-height: 26px;
  color: color-mix(in srgb, var(--ss-card-text) 84%, #000);
}

.foot > * {
  min-width: 0;
  white-space: nowrap;
}

.foot > .label {
  flex: 0 1 auto;
}

.foot > :not(.label) {
  flex: none;
}

.foot > :empty,
.foot:not(:has(> :not(:empty))),
.live:empty,
.said,
.ended .label {
  display: none;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="q"><b class="question">{question}</b><span class="live num">{time}</span></div>
  <div class="choices">
    <div class="choice" each="choice"><b class="one">{name}</b><div class="track"><div class="fill"></div></div><span class="share">{share}</span></div>
  </div>
  <div class="foot"><span class="label one">{label}</span><span class="said">{status}</span><span>{votes}</span><span class="test">{test}</span></div>
</div>`,
  css: css`${CHOICES}
.choice:first-child:not(.won) {
  --fill: var(--ss-x-second);
}

.ended .said {
  display: inline;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="q"><b class="question">{question}</b><span class="live num">{time}</span></div>
  <div class="choices">
    <div class="choice" each="outcome">
      <b class="one">{name}</b><div class="track"><div class="fill"></div></div><span class="share">{share}</span>
      <div class="on-it"><span>{points}</span><span>{people}</span></div>
    </div>
  </div>
  <div class="state">{status}</div>
  <div class="foot"><span class="label one">{label}</span><span>{points}</span><span class="test">{test}</span></div>
</div>`,
  css: css`${CHOICES}
.choice:not(.won) {
  --fill: var(--colour);
}

.on-it {
  display: flex;
  grid-column: 1 / -1;
  justify-content: space-between;
  gap: 12px;
  margin-top: -5px;
  font-size: 21px;
  line-height: 23px;
  color: color-mix(in srgb, var(--ss-card-text) 80%, #000);
}

.won .on-it {
  color: inherit;
}

.on-it:not(:has(> :not(:empty))) {
  display: none;
}

/* What has become of it, across the card, once nobody can join in. The time says it until then. */
.state {
  width: 0;
  min-width: calc(100% + 22px);
  margin: 4px -11px 2px;
  padding: 0 11px;
  line-height: 30px;
  text-align: center;
  text-transform: uppercase;
  background: var(--ss-x-screen);
}

.state:empty,
.open .state {
  display: none;
}
`,
};
