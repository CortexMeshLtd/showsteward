/**
 * The card of every alert (O-01 to O-04, O-09): a small line with its icon, the name, and what they wrote. The Catch-up has
 * columns of numbers where the name is. The animation moves it, brings it in and takes it out (animation/html-page.ts);
 * what is here comes in on it.
 */
import { css, html } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import type { ClassicHtml } from "./classic-html.js";
import { ICON, icon } from "./icons.js";

export const ALERT: ClassicHtml = {
  html: html`<div class="card">
  <div class="back"></div>
  <div class="face"></div>
  <div class="trim"></div>
  ${wish(icon("gift"))}
  <div class="label">${(["heart", "star", "repeat", "gift", "zap", "send", "dollar", "award", "sparkle", "history"] as const).map(icon).join("")}<span class="main" data-fit dir="auto">{main}</span></div>
  <div class="rule"></div>
  <div class="missed"><div class="column" each="missed"><b class="amount" data-fit>{amount}</b><span class="what">{what}</span></div></div>
  <div class="name"><div class="words" data-fit dir="auto">{title}</div></div>
  <div class="message" dir="auto">{second}</div>
</div>`,
  css: css`${ICON}${WISH}
html,
body {
  overflow: visible;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

.card {
  /* When each line comes in, and for how long. */
  --label-at: 0.45s;
  --label-for: 0.3s;
  --name-at: 0.3s;
  --name-for: 0.4s;
  --message-at: 0.6s;
  --message-for: 0.3s;
  --label-colour: var(--ss-accent);
  --label-size: 33.6px;
  --name-colour: var(--ss-card-text);
  --name-font: var(--ss-font);
  position: relative;
  width: max-content;
  max-width: calc(var(--room) * 1px);
  padding: 42.2px 88.3px;
  border: var(--ss-border-width) solid transparent;
  font: 400 calc(36.5px * var(--ss-size)) / 1.45 var(--ss-font);
  color: var(--ss-card-text);
  text-align: center;
  text-shadow: var(--ss-text-shadow);
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

/* What it is drawn on. Its edge is outside the words, whatever it is. */
.back,
.face,
.trim {
  position: absolute;
  inset: calc(var(--ss-border-width) * -1);
}

.face {
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.face::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: calc(var(--ss-corners) - var(--ss-border-width));
  background: var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.label,
.missed,
.name,
.message {
  position: relative;
}

.label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 15.4px;
  font-size: calc(var(--label-size) * var(--ss-size));
  font-weight: 700;
  /* In em, so words made smaller to fit take as much room. */
  line-height: 1.45em;
  text-transform: uppercase;
  color: var(--label-colour);
  animation: seen var(--label-for) ease-in-out var(--label-at) backwards;
}

.main,
.words,
.amount {
  min-width: 0;
  white-space: nowrap;
}

/* Set here, so it is made smaller with the letters. */
.main {
  font-size: calc(1em * var(--fit, 1));
  letter-spacing: 0.3em;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

.icon {
  display: none;
  width: calc(42.2px * var(--ss-size));
  height: calc(42.2px * var(--ss-size));
}

.follow .heart,
.sub .star,
.upgrade .star,
.resub .repeat,
.gift .gift,
.forward .gift,
.cheer .zap,
.badge .zap,
.power-up .zap,
.raid .send,
:is(.donation, .membership, .order, .commission, .chat-gift) .dollar,
:is(.reward, .twitch-reward, .jackpot, .heist) .award,
:is(.hype, .streak, .mod) .sparkle,
.catch-up .history,
.wishlist-gift .card:has(.wish img) .label .gift {
  display: block;
}

.rule {
  display: none;
}

.name {
  font: 400 calc(72px * var(--ss-size)) / 1.15em var(--name-font);
  color: var(--name-colour);
}

.words {
  font-size: calc(1em * var(--fit, 1));
  animation:
    pop var(--name-for) ease-out var(--name-at) backwards,
    seen calc(var(--name-for) * 0.6) linear var(--name-at) backwards;
}

.message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  margin-top: 9.6px;
  overflow: hidden;
  overflow-wrap: anywhere;
  opacity: 0.92;
  animation: seen var(--message-for) ease-in-out var(--message-at) backwards;
}

.message:empty {
  display: none;
}

/* The Catch-up: from the middle outwards. */
.missed {
  display: flex;
  justify-content: center;
  gap: 12px;
  margin-top: 19.2px;
}

.missed:empty,
.missed:not(:empty) + .name {
  display: none;
}

.card:has(.column) {
  width: calc(var(--room) * 1px);
}

.column {
  width: 208px;
}

.amount {
  display: block;
  font: 400 calc(76.8px * var(--ss-size) * var(--fit, 1)) / calc(85px * var(--ss-size)) var(--name-font);
  color: var(--name-colour);
  animation:
    pop var(--name-for) ease-out calc(var(--name-at) + var(--from-middle) * 40ms) backwards,
    seen calc(var(--name-for) * 0.6) linear calc(var(--name-at) + var(--from-middle) * 40ms) backwards;
}

.what {
  display: block;
  font-size: calc(var(--label-size) * 0.772 * var(--ss-size));
  font-weight: 700;
  line-height: 1.466em;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--label-colour);
  animation: seen var(--label-for) ease-in-out calc(var(--label-at) + var(--from-middle) * 40ms) backwards;
}

.catch-up .message {
  -webkit-line-clamp: 2;
  margin-top: 21.1px;
  font-size: calc(30.7px * var(--ss-size));
}

/* A Wishlist gift: what it is on the left, as high as the words, and who and what beside it. */
.wishlist-gift .card {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  /* The label, the line, the name and the message, in the middle of what the picture leaves above and below them. */
  grid-template-rows: minmax(0, 1fr) repeat(4, auto) minmax(0, 1fr);
  column-gap: calc(38.4px * var(--ss-size));
  text-align: left;
}

.wishlist-gift .card > :is(.label, .rule, .name, .message) {
  grid-column: 2;
}

.wishlist-gift .label {
  grid-row: 2;
  justify-content: start;
}

.wishlist-gift .rule {
  grid-row: 3;
}

.wishlist-gift .name {
  grid-row: 4;
}

.wishlist-gift .name .words[data-cut] {
  font-size: calc(40px * var(--ss-size));
  line-height: 1.2;
}

.wishlist-gift .wish {
  position: relative;
  grid-area: 1 / 1 / -1 / auto;
  align-self: center;
  width: calc(184px * var(--ss-size));
  height: calc(184px * var(--ss-size));
  border-radius: max(12px, calc(var(--ss-corners) * 0.6));
  color: var(--label-colour);
  background: color-mix(in srgb, var(--ss-accent) 18%, transparent);
  box-shadow: 0 0 0 4px var(--ss-main);
  animation:
    pop var(--name-for) ease-out var(--name-at) backwards,
    seen calc(var(--name-for) * 0.6) linear var(--name-at) backwards;
}

.wish .icon {
  stroke-width: 1.5;
  fill: none;
}

.wishlist-gift .message {
  grid-row: 5;
  -webkit-line-clamp: 2;
}

@keyframes seen {
  from {
    opacity: 0;
  }
}

@keyframes pop {
  from {
    scale: 0.6;
  }
}
`,
  copied: css`
/* Nothing can stick out of a card of your own, so all of this is a little smaller, and the message is inside. */
.card {
  zoom: var(--copied, 0.78);
  margin: 29px;
}

.card .message {
  position: relative;
  inset: auto;
  width: auto;
  translate: none;
}
`,
  /** A cinema sign, with bulbs round it that go on and off. */
  marquee: css`
.card {
  --name-font: var(--ss-x-name);
}

.trim {
  inset: calc(-28.8px - var(--ss-border-width));
  border: 16.3px dotted var(--ss-x-bulbs);
  border-radius: calc(var(--ss-corners) + 15.4px);
  filter: drop-shadow(0 0 9.6px #ffb347);
  animation: bulbs 1s step-end infinite;
}

@keyframes bulbs {
  50% {
    opacity: 0.55;
  }
}

.name {
  text-transform: uppercase;
}

.words {
  letter-spacing: 0.04em;
}
`,
  /** No card: white words over the game, with a line between them. */
  clean: css`
.card {
  /* How large a copy of it is: its message is inside, so there is more in the box. */
  --copied: 0.7;
  --label-at: 0.42s;
  --label-for: 0.32s;
  --name-for: 0.45s;
  --message-at: 0.62s;
  --message-for: 0.32s;
  --label-colour: var(--ss-card-text);
}

.label {
  font-weight: 600;
}

.main {
  letter-spacing: 0.32em;
}

.main,
.icon {
  opacity: 0.85;
}

.rule {
  display: block;
  position: relative;
  height: 3px;
  margin: 19.2px 0 9.6px;
  background: var(--ss-main);
  box-shadow: 0 0 15.4px #00000099;
  animation: draw 0.5s ease-out 0.25s backwards;
}

@keyframes draw {
  from {
    scale: 0 1;
  }
}

.name {
  font-size: calc(99.8px * var(--ss-size));
  font-weight: 300;
}

/* With no card to be on, it is under the name and as wide as it needs to be, and the line stays as wide as the name. */
@container style(--ss-card: none) and style(--ss-border-width: 0px) {
  .message {
    position: absolute;
    top: calc(100% - 42.2px);
    left: 50%;
    width: max-content;
    max-width: calc(var(--room) * 1px - 176.6px);
    translate: -50%;
  }

  .at-right .message {
    right: 88.3px;
    left: auto;
    translate: none;
  }
}

.card:has(.column) .rule {
  display: none;
}

/* Beside the picture there is room for it under the name, where every other theme has it. */
.wishlist-gift .card .message {
  position: static;
  width: auto;
  max-width: none;
  translate: none;
}

.wishlist-gift .wish {
  color: var(--ss-card-text);
  background: #00000066;
  box-shadow:
    0 0 0 3px var(--ss-main),
    0 0 15.4px #00000099;
}

.amount {
  font-weight: 300;
}
`,
  /** A glowing outline with a block of the second colour behind it, and slanted words. */
  neon: css`
.card {
  --label-for: 0.26s;
  --name-at: 0.28s;
  --name-for: 0.42s;
  --message-for: 0.26s;
  --name-colour: var(--ss-x-number);
  --name-font: var(--ss-x-name);
}

.back {
  border-radius: var(--ss-corners);
  background: var(--ss-accent);
  box-shadow: 0 0 19.2px color-mix(in srgb, var(--ss-accent) 50%, transparent);
  transform: scale(1.02, 1.06);
  transform-origin: 0 0;
}

.trim {
  inset: 0;
  border: 4.8px solid color-mix(in srgb, var(--ss-main) 18%, transparent);
}

.label,
.what {
  font-style: italic;
  font-weight: 800;
  text-shadow: 0 0 19.2px var(--ss-accent);
}

.main {
  letter-spacing: 0.2em;
}

.main,
.icon,
.what,
.amount {
  transform: skewX(-12deg);
}

.name {
  font-size: calc(84.5px * var(--ss-size));
  text-transform: uppercase;
  animation: flicker 3.4s linear infinite;
}

.words,
.amount {
  text-shadow: 0 0 26.9px var(--ss-x-number);
  animation-name: bounce, seen;
  animation-timing-function: linear;
}

.words {
  transform: skewX(-20deg);
}

.message {
  font-style: italic;
  font-weight: 700;
  transform: skewX(-12deg);
}

.what {
  letter-spacing: 0.14em;
}

@keyframes bounce {
  from {
    scale: 0;
    animation-timing-function: ease-out;
  }

  50% {
    scale: 1.15;
    animation-timing-function: ease-in-out;
  }
}

@keyframes flicker {
  46%,
  50%,
  54% {
    opacity: 1;
  }

  48% {
    opacity: 0.55;
  }

  52% {
    opacity: 0.7;
  }
}
`,
  /** A paper label with a row of stitches. */
  cosy: css`
.card {
  --label-at: 0.48s;
  --label-for: 0.38s;
  /* The accent alone is a little pale on cream: with this much of the words' colour, Rose is 3 to 1 (decision 108). */
  --label-colour: color-mix(in srgb, var(--ss-accent) 90%, var(--ss-card-text));
  --label-size: 38.4px;
  --name-for: 0.52s;
  --message-at: 0.66s;
  --message-for: 0.38s;
}

.trim {
  inset: calc(19.2px - var(--ss-border-width));
  border: 4.2px dashed var(--ss-border-colour);
  border-radius: calc(var(--ss-corners) - 19.2px);
}

.label,
.what {
  text-transform: none;
}

.main,
.what {
  letter-spacing: 0.02em;
}

.name {
  font-size: calc(84.5px * var(--ss-size));
}

.name,
.amount {
  font-weight: 800;
}

.what {
  font-size: calc(30.7px * var(--ss-size));
}

.donation .dollar,
.catch-up .history {
  display: none;
}

:is(.donation, .catch-up) .heart {
  display: block;
}
`,
};
