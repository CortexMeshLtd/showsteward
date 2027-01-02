/**
 * The card of every alert: the blue screen a tape shows when there is nothing on it, with the name across it. It comes on
 * as a line and goes off as one, by its own CSS (alertWay). What each kind has beside that is a player's sign by its small
 * line, and for the biggest ones the colour bars of a test card.
 */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { NOISE, slipped } from "./parts.js";

const SIGNS = {
  record: "M20 3a17 17 0 1 0 0 34 17 17 0 1 0 0-34z",
  forward: "M2 5l17 15L2 35zM20 5l17 15-17 15z",
  back: "M38 5L21 20l17 15zM20 5L3 20l17 15z",
  eject: "M20 4l17 19H3zM3 28h34v8H3z",
  plus: "M15 4h10v11h11v10H25v11H15V25H4V15h11z",
  play: "M6 3l30 17L6 37z",
} as const;

/** In steps, as a player draws what it has to say. */
const GIFT = html`<svg viewBox="0 0 40 40"><path d="M2 12h16v6H2zM22 12h16v6H22zM4 21h14v17H4zM22 21h14v17H22zM8 2h8v4h4V6h4V2h8v8H8z"></path></svg>`;

export const ALERT: ThemeHtml = {
  html: html`<div class="tube">
  <div class="noise n1"></div><div class="noise n2"></div>
  <svg class="sign" viewBox="0 0 40 40">${Object.entries(SIGNS)
    .map(([name, d]) => `<path class="${name}" d="${d}"></path>`)
    .join("")}</svg>
  <div class="main" data-fit dir="auto">{main}</div>
  <div class="missed"><div class="column" each="missed"><b class="amount" data-fit>{amount}</b><span class="what">{what}</span></div></div>
  ${wish(GIFT)}
  <div class="title"><div class="words" data-fit dir="auto">{title}</div></div>
  <div class="second"><div class="message" dir="auto">{second}</div></div>
  <div class="scan"></div>
</div>`,
  css: css`${NOISE}${WISH}
html,
body {
  overflow: visible;
}

/* The blue screen a tape shows when there is nothing on it, brighter in the middle. */
.tube {
  position: relative;
  width: 960px;
  height: 360px;
  overflow: hidden;
  color: var(--ss-card-text);
  font-family: var(--ss-font);
  text-shadow: var(--ss-text-shadow);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  zoom: min(var(--ss-size), max(1, var(--room, 960) / 960));
}

.tube::before {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(ellipse at 50% 45%, hsl(from var(--ss-fill-bottom) h s calc(l + 5)), hsl(from var(--ss-fill-bottom) h s 0) 90%),
    var(--ss-card);
  background-blend-mode: screen, normal;
  opacity: var(--ss-card-opacity);
}

.tube > * {
  position: absolute;
  right: 0;
  left: 0;
}

.main,
.title,
.second {
  padding: 0 60px;
  white-space: nowrap;
}

.main {
  top: 34px;
  font-size: calc(48px * var(--fit, 1));
  line-height: 50px;
  text-transform: uppercase;
}

.title {
  top: 92px;
  font-size: 150px;
  line-height: 150px;
  letter-spacing: -0.01em;
  text-shadow: ${slipped(3.5, 70)};
}

.long-name .title {
  font-size: 84px;
}

.words {
  font-size: calc(1em * var(--fit, 1));
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* One line in the middle of its place, or two. */
.second {
  top: 250px;
  display: flex;
  align-items: center;
  height: 74px;
}

.message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 40px;
  line-height: 35px;
  overflow-wrap: anywhere;
  white-space: normal;
}

/* With no message, the two lines are in the middle. */
body:not(.has-message) .main {
  top: 66px;
}

body:not(.has-message) .title {
  top: 126px;
}

.scan {
  inset: 0;
  background: repeating-linear-gradient(0deg, #00000038 0 2px, transparent 2px 5px);
}

.n1 {
  top: 4px;
}

.n2 {
  bottom: 2px;
  transform: scaleX(-1);
}

.on-show .n1 {
  animation: track 3s linear infinite;
}

.on-show .title {
  animation: slip 2.4s steps(1) infinite;
}

/* A player's sign for what sort of alert it is, on the right of its small line. */
.sign {
  display: none;
  top: 34px;
  right: 60px;
  left: auto;
  width: 46px;
  height: 46px;
  fill: currentColor;
}

body:not(.has-message) .sign {
  top: 66px;
}

.sign path {
  display: none;
}

:is(.follow, .cheer, .badge, .power-up, .raid, .hype, .catch-up, .streak, .mod, .gift, .forward, .chat-gift, .wishlist-gift, .order, .commission) .sign,
:is(.reward, .twitch-reward, .jackpot, .heist) .sign,
.follow .record,
:is(.cheer, .badge, .power-up) .plus,
:is(.raid, .hype) .forward,
:is(.catch-up, .streak, .mod) .back,
:is(.gift, .forward, .chat-gift, .wishlist-gift, .order, .commission) .eject,
:is(.reward, .twitch-reward, .jackpot, .heist) .play {
  display: block;
}

.record {
  fill: var(--ss-x-second);
}

:is(.follow, .cheer, .badge, .power-up, .raid, .hype, .catch-up, .streak, .mod, .gift, .forward, .chat-gift, .wishlist-gift, .order, .commission) .main,
:is(.reward, .twitch-reward, .jackpot, .heist) .main {
  right: 70px;
}

.on-show :is(.record, .forward, .back) {
  animation: blink 1.2s steps(2) infinite;
}

/* Money, and what was won, in the yellow of the numbers. */
:is(.donation, .membership, .order, .commission, .jackpot, .heist) .title {
  color: var(--ss-accent);
}

/* A Wishlist gift: what it is under the small line, its colours slipped to both sides as the words' are. */
.wishlist-gift .wish {
  top: 100px;
  right: auto;
  left: 60px;
  width: 216px;
  height: 216px;
  border-radius: 14px;
  background: color-mix(in srgb, var(--ss-card-text) 14%, transparent);
  box-shadow:
    -5px 0 color-mix(in srgb, var(--ss-x-left) 70%, transparent),
    5px 0 color-mix(in srgb, var(--ss-x-right) 70%, transparent);
}

.wishlist-gift :is(.title, .second) {
  padding-left: 310px;
}

.wishlist-gift .title {
  font-size: 150px;
}

/* The Catch-up counts what was missed, where the name would be. */
.missed {
  top: 88px;
  display: flex;
  gap: 12px;
  padding: 0 60px;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  flex: 1;
  min-width: 0;
  max-width: 200px;
}

.amount {
  display: block;
  font-size: calc(110px * var(--fit, 1));
  font-weight: 400;
  line-height: 100px;
  white-space: nowrap;
  color: var(--ss-accent);
  text-shadow: ${slipped(2.5, 70)};
}

.what {
  display: block;
  font-size: 34px;
  line-height: 34px;
  text-transform: uppercase;
  white-space: nowrap;
}

/* The biggest have the bars of a test card along both edges, and tear more. */
.big .n1,
.big .n2 {
  height: 30px;
  background: linear-gradient(
    90deg,
    var(--ss-card-text) 0 14.3%,
    var(--ss-accent) 14.3% 28.6%,
    var(--ss-x-left) 28.6% 42.9%,
    color-mix(in srgb, var(--ss-x-left), var(--ss-accent)) 42.9% 57.2%,
    color-mix(in srgb, var(--ss-x-right), var(--ss-x-left)) 57.2% 71.5%,
    var(--ss-x-right) 71.5% 85.8%,
    #101214 85.8%
  );
}

.big .n1 {
  top: 0;
  animation: none;
}

.big .n2 {
  bottom: 0;
}

.big.on-show .title {
  animation-duration: 1.2s;
}

/* The set comes on as a line, and goes off as one. */
.coming-in .tube {
  animation: on var(--alert-in) ease-out both;
}

.going-out .tube {
  animation: gone var(--alert-out) ease-in both;
}

@keyframes track {
  to {
    transform: translateY(330px);
  }
}

@keyframes slip {
  0%,
  86%,
  94%,
  100% {
    transform: none;
  }

  88% {
    transform: translateX(-16px) skewX(-6deg);
  }

  91% {
    transform: translateX(11px) skewX(4deg);
  }
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}

@keyframes on {
  0% {
    transform: scale(0, 0.012);
  }

  35% {
    transform: scale(1, 0.012);
  }

  65% {
    transform: scale(1, 1.03);
  }

  80% {
    transform: translateX(8px);
  }
}

@keyframes gone {
  50% {
    transform: scale(1, 0.012);
    opacity: 1;
  }

  100% {
    transform: scale(0, 0.012);
    opacity: 1;
  }
}
`,
};
