/** Patchwork's alert, a quilt with a linen panel, and the small label for a sound somebody played. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { icon, iconPath, type Icon } from "./icons.js";
import { BASE, deep, ink, quilt, quiltCss } from "./parts.js";

/** What is sewn at the top, for each alert. */
const MOTIFS: Readonly<Partial<Record<Icon, string>>> = {
  heart: ".follow, .resub, .membership, .donation, .wishlist-gift",
  star: ".sub, .upgrade, .hype, .streak",
  gift: ".gift, .forward, .chat-gift, .order",
  bolt: ".cheer, .badge, .power-up",
  arrow: ".raid",
  coin: ".commission, .jackpot",
  rosette: ".reward, .twitch-reward",
  crown: ".mod",
  mask: ".heist",
  clock: ".catch-up",
};

export const ALERT: ThemeHtml = {
  html: html`<div class="card">
  ${quilt(10, 4)}
  <div class="middle linen">
    ${wish(icon("gift"))}
    <svg class="motif" viewBox="0 0 700 60"><path class="seam" d="M20 30H290M410 30H680"></path>${Object.keys(MOTIFS)
      .map((name) => iconPath(name as Icon, `class="m-${name}" transform="translate(326 6) scale(2)"`))
      .join("")}</svg>
    <div class="missed"><div class="column" each="missed"><b class="amount" data-fit>{amount}</b><span class="what">{what}</span></div></div>
    <div class="title" data-fit dir="auto">{title}</div>
    <div class="main" data-fit dir="auto">{main}</div>
    <div class="second" dir="auto">{second}</div>
  </div>
</div>`,
  css: css`${BASE}${quiltCss(10, 4)}${WISH}
html,
body {
  overflow: visible;
}

body {
  --tone: var(--rose);
  display: grid;
  place-items: center;
  place-content: center;
  padding: 0;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

/* The cloth it is lettered in goes with what happened. */
:is(.cheer, .badge, .power-up, .jackpot, .commission) {
  --tone: var(--honey);
}

:is(.raid, .heist, .mod) {
  --tone: var(--sage);
}

:is(.reward, .twitch-reward, .catch-up, .streak) {
  --tone: var(--denim);
}

.card {
  position: relative;
  zoom: min(var(--ss-size), calc(var(--room, 1920) / 960));
  width: 960px;
  max-width: none;
  height: 360px;
  transform-origin: 50% 0;
}

.quilt {
  position: absolute;
  inset: 0;
  border-radius: calc(var(--ss-corners) * 0.85);
}

.middle {
  position: absolute;
  inset: 40px 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 6px 40px;
  text-align: center;
  outline: var(--stitch);
  outline-offset: calc(-8px - var(--ss-border-width));
  box-shadow:
    0 0 0 5px var(--ss-fill-top),
    0 5px 12px #00000066;
}

.middle > * {
  flex: none;
  max-width: 100%;
}

/* It gives way to a message of two lines. */
.motif {
  flex: 0 1 60px;
  width: 700px;
  min-height: 36px;
  fill: ${deep("var(--tone)")};
}

.motif path:not(.seam) {
  display: none;
}

${Object.entries(MOTIFS)
  .map(([name, kinds]) => `:is(${kinds}) .motif .m-${name} { display: inline; }`)
  .join("\n")}

.follow .motif,
.resub .motif {
  fill: var(--tone);
}

.seam {
  fill: none;
  stroke: var(--ss-border-colour);
  stroke-width: 4;
  stroke-dasharray: 13 9;
  stroke-linecap: round;
}

.title,
.main {
  white-space: nowrap;
}

.title {
  font: 800 calc(86px * var(--fit, 1)) / 98px var(--ss-x-name);
  color: ${ink("var(--tone)")};
}

.main {
  font-size: calc(34px * var(--fit, 1));
  font-weight: 700;
  line-height: 42px;
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.second {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 28px;
  line-height: 36px;
  color: var(--quiet);
  overflow-wrap: anywhere;
}

.second:empty,
.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* A Wishlist gift: what it is, on a patch sewn on beside the words. */
.wishlist-gift .middle {
  padding-left: 250px;
}

.wishlist-gift .wish {
  position: absolute;
  top: calc(50% - 94px);
  left: 36px;
  width: 188px;
  height: 188px;
  border: 7px solid ${deep("var(--tone)")};
  border-radius: 20px;
  color: ${deep("var(--tone)")};
  background: var(--cream);
  box-shadow: 0 4px 9px #00000059;
}

/* Its stitches, over the picture too. */
.wish::after {
  content: "";
  position: absolute;
  inset: 5px;
  border: 3px dashed #ffffffd9;
  border-radius: 10px;
}

/* The Catch-up: a patch for each number. */
.missed {
  display: flex;
  justify-content: center;
  gap: 12px;
  width: 100%;
  margin: 2px 0 6px;
}

.column {
  flex: 0 1 158px;
  min-width: 0;
  padding: 2px 8px 5px;
  border-radius: 8px;
  color: #fff;
  background: ${deep("var(--c, var(--rose))")};
  outline: 2px dashed #ffffffa6;
  outline-offset: -5px;
  text-shadow: none;
}

.column:nth-child(5n + 2) {
  --c: var(--denim);
}

.column:nth-child(5n + 3) {
  --c: var(--honey);
}

.column:nth-child(5n + 4) {
  --c: var(--sage);
}

.amount {
  display: block;
  font: 800 calc(54px * var(--fit, 1)) / 62px var(--ss-x-name);
  white-space: nowrap;
}

.what {
  display: block;
  font-size: 21px;
  font-weight: 700;
  line-height: 25px;
}

/* It is shaken out like a blanket, and folded away. */
.coming-in .card {
  animation: shake var(--alert-in) ease-out both;
}

.coming-in .motif {
  animation: beat calc(var(--alert-in) * 0.5) ease-out calc(var(--alert-in) * 0.5) both;
}

.going-out .card {
  animation: fold var(--alert-out) ease-in both;
}

@keyframes shake {
  0% {
    transform: scaleY(0);
  }

  45% {
    transform: scaleY(1) skewX(-3deg);
  }

  65% {
    transform: skewX(2deg);
  }

  82% {
    transform: skewX(-1deg);
  }
}

@keyframes beat {
  50% {
    transform: scale(1.18);
  }
}

@keyframes fold {
  45% {
    transform: scaleY(0.5);
  }

  100% {
    transform: scaleY(0) scaleX(0.6);
  }
}

/* A big one: its patches hop one after another, once. */
.big.on-show .quilt i {
  animation: hop 0.5s ease-out backwards;
}

${Array.from({ length: 10 }, (_, i) => `.big.on-show .quilt i:nth-child(10n + ${i + 1}) { animation-delay: ${i * 70}ms; }`).join("\n")}

@keyframes hop {
  40% {
    transform: scale(1.22) rotate(4deg);
  }
}
`,
};

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card">
  <div class="fab"><span class="button">${icon("horn")}</span></div>
  <div class="linen sewn"><span class="piece" each="piece">{words}</span></div>
</div>`,
  css: css`${BASE}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: start var(--ss-align);
  padding: 46px;
}

.at-bottom {
  align-content: end;
}

.card {
  display: flex;
  zoom: calc(max(0.6, var(--ss-size)) * 1.25);
  height: 40px;
}

.fab {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  margin-right: -4px;
  border-radius: min(9px, var(--ss-corners)) 0 0 min(9px, var(--ss-corners));
  background: var(--sage-dots);
  box-shadow: var(--ss-shadow);
}

/* An alert has rounder corners and wider stitches than fit a label. */
.linen {
  display: flex;
  align-items: center;
  min-width: 0;
  padding: 0 17px 0 14px;
  white-space: pre;
  border-radius: min(3px, var(--ss-corners)) min(9px, var(--ss-corners)) min(9px, var(--ss-corners)) min(3px, var(--ss-corners));
  outline-width: min(2px, var(--ss-border-width));
  outline-offset: -5px;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.piece.name {
  flex-shrink: 1000;
  font-weight: 800;
}

.piece.sound {
  flex: none;
  font-weight: 800;
  color: var(--strong);
}

.coming-in .card {
  animation: in 0.3s ease-out;
}

.going-out .card {
  animation: out 0.3s ease-in forwards;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

@keyframes out {
  to {
    opacity: 0;
    transform: scale(0.9);
  }
}
`,
};
