/** A poll and a prediction: a leaf for each choice, which reddens from its stalk as far as its share. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BERRY, COMES, HELD, TEST, WOOD } from "./parts.js";

const CHOICES = css`${WOOD}${HELD}${COMES}${TEST}${BERRY}
.card {
  --round: 1.33;
  min-width: min(340px, 100%);
  max-width: min(480px, 100%);
  padding: 4px 9px 10px;
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 9px;
  line-height: 34px;
}

/* A long question goes over as many lines as it needs. */
.question {
  min-width: 0;
  max-width: 380px;
  padding: 3px 0;
  font-size: 27px;
  line-height: 28px;
  overflow-wrap: anywhere;
}

.choice {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0 12px;
  margin-top: 4px;
  padding: 0 10px;
  overflow: hidden;
  border-radius: min(3px, var(--ss-corners)) calc(var(--ss-corners) * 0.78);
  line-height: 33px;
  background: var(--bed);
}

.choice > * {
  position: relative;
}

.share {
  flex: none;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* It is pushed in from the left, so its bright end is always where it has got to. */
.choice > .fill {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--ss-card-text) 10%, color-mix(in srgb, var(--ss-x-glow) 60%, var(--ss-fill-bottom))),
    color-mix(in srgb, var(--ss-card-text) 20%, color-mix(in srgb, var(--ss-x-glow) 80%, #1c1c40))
  );
  transform: translateX(calc(var(--percent) * 1% - 100%));
  transition: transform 0.8s;
}

.choice .berry {
  display: none;
  width: 13px;
  height: 13px;
}

.won {
  color: #fff;
}

.won .berry {
  display: block;
}

.lost {
  opacity: 0.6;
}

.foot {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 5px 9px 0;
  font-family: var(--ss-x-label);
  font-size: 18px;
  line-height: 22px;
  color: var(--quiet);
  white-space: nowrap;
}

.foot > .label {
  flex: 0 1 auto;
}

.foot > :empty,
.foot:not(:has(> :not(:empty))),
.live:empty,
.said,
.ended .label {
  display: none;
}
`;
/** A fill in a colour, dark enough for the words that are over it. */
const RED = (colour: string): string =>
  `linear-gradient(90deg, oklch(from ${colour} 0.3 calc(c * 0.55) calc(h - 8)), oklch(from ${colour} 0.44 calc(c * 0.8) calc(h - 5)))`;

export const POLL: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="q"><b class="question jo">{question}</b><span class="live num">{time}</span></div>
  <div class="choice" each="choice"><div class="fill"></div><i class="berry"></i><b class="one">{name}</b><span class="share">{share}</span></div>
  <div class="foot"><span class="label one">{label}</span><span class="said">{status}</span><span>{votes}</span><span class="test">{test}</span></div>
</div>`,
  css: css`${CHOICES}
/* The one that leads, and then the one that has won. */
:is(.q + .choice:not(.lost), .won) > .fill {
  background: ${RED("var(--ss-accent)")};
}

.ended .said {
  display: inline;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="q"><b class="question jo">{question}</b><span class="live num">{time}</span></div>
  <div class="choice" each="outcome">
    <div class="fill"></div><i class="berry"></i><b class="one">{name}</b><span class="share">{share}</span>
    <div class="on-it"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="state jo">{status}</div>
  <div class="foot"><span class="label one">{label}</span><span>{points}</span><span class="test">{test}</span></div>
</div>`,
  css: css`${CHOICES}
.choice {
  flex-wrap: wrap;
}

.choice .one {
  flex: 1;
}

.choice > .fill {
  background: ${RED("var(--colour)")};
}

.on-it {
  display: flex;
  flex: none;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  margin-top: -5px;
  padding-bottom: 4px;
  font-family: var(--ss-x-label);
  font-size: 18px;
  line-height: 20px;
  color: color-mix(in srgb, var(--ss-card-text) 92%, var(--ss-x-glow));
}

.on-it:not(:has(> :not(:empty))) {
  display: none;
}

/* What has become of it, once nobody can join in. The time says it until then. */
.state {
  padding: 7px 9px 0;
  font-size: 28px;
  line-height: 30px;
  text-align: center;
  color: var(--pale);
}

.state:empty,
.open .state {
  display: none;
}
`,
};
