/**
 * The card of every alert: a hollow in the brambles, with the name in it and eyes that look out. The brambles part to let the
 * name through, then close over it (alertWay). What each kind has beside that is what grows or lives there: blossom for who
 * is new, bunches of berries for a gift or money, fireflies for a cheer or a win, a lot more eyes for a raid.
 */
import { FILLED } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { eyes, fruit, path, stem, WOOD } from "./parts.js";

/** What grows from one side; the other has the same, turned round. */
const SIDE = [
  stem(
    [
      [-10, 372],
      [70, 250],
      [-30, 160],
      [96, -14],
    ],
    26,
    3,
  ),
  stem(
    [
      [30, 262],
      [110, 250],
      [120, 330],
      [270, 342],
    ],
    16,
    9,
  ),
  stem(
    [
      [34, 130],
      [110, 110],
      [130, 30],
      [300, 22],
    ],
    16,
    13,
  ),
  stem(
    [
      [-6, 60],
      [50, 80],
      [70, 180],
      [132, 206],
    ],
    13,
    21,
  ),
]
  .map((d) => path(d))
  .join("");
const mirrored = (drawn: string): string => html`<g transform="translate(960 0) scale(-1 1)">${drawn}</g>`;

/** Berries on stalks, under the tip of the stem at the side. */
const BUNCH = html`<g class="bunch"><path class="stalk" d="M138 212q-16 10-14 28M138 212q4 14 2 46M138 212q18 8 18 26"></path>${fruit(122, 244, 10)}${fruit(157, 241, 10)}${fruit(140, 261, 11)}</g>`;
const flower = (x: number, y: number, r: number): string =>
  html`<g class="flower">${[0, 72, 144, 216, 288]
    .map(
      (turn) => html`<ellipse class="petal" cx="${x}" cy="${y - r * 0.62}" rx="${r * 0.42}" ry="${r * 0.52}" transform="rotate(${turn} ${x} ${y})"></ellipse>`,
    )
    .join("")}<circle class="heart" cx="${x}" cy="${y}" r="${r * 0.27}"></circle></g>`;

export const ALERT: ThemeHtml = {
  html: html`<div class="den">
  <div class="shade"></div>
  <div class="cave"></div>
  <div class="inside">
    <svg class="dwellers" viewBox="0 0 960 360">
      ${eyes(228, 86, 13)}${eyes(732, 306, 10)}
      <g class="crowd">${eyes(182, 296, 11)}${eyes(330, 314, 8)}${eyes(452, 322, 10)}${eyes(590, 316, 8)}${eyes(714, 74, 12)}${eyes(812, 316, 9)}${eyes(384, 34, 8)}${eyes(560, 36, 9)}</g>
    </svg>
    <div class="flies">${"<i></i>".repeat(10)}</div>
    <svg class="thorns" viewBox="0 0 960 360">
      <g class="more">${path(
        stem(
          [
            [330, 356],
            [430, 304],
            [540, 362],
            [650, 326],
          ],
          13,
          31,
        ),
      )}${path(
        stem(
          [
            [640, 2],
            [560, 46],
            [450, -8],
            [350, 34],
          ],
          12,
          17,
        ),
      )}</g>
      <g class="l">${SIDE}</g><g class="r">${mirrored(SIDE)}</g>
    </svg>
    <svg class="berries" viewBox="0 0 960 360">
      ${fruit(276, 336, 13)}${fruit(302, 344, 10)}${fruit(306, 26, 12)}${fruit(138, 212, 12)}${fruit(684, 336, 13)}${fruit(654, 26, 12)}${fruit(630, 20, 9)}${fruit(822, 212, 12)}
      <g class="more">${fruit(650, 326, 10)}${fruit(350, 34, 10)}${fruit(480, 334, 9)}${fruit(500, 18, 9)}${fruit(214, 330, 9)}${fruit(752, 332, 9)}</g>
      ${BUNCH}${mirrored(BUNCH)}
      <g class="blossom">${flower(276, 334, 27)}${flower(306, 28, 24)}${flower(130, 210, 21)}${flower(684, 334, 27)}${flower(654, 28, 24)}${flower(830, 210, 21)}${flower(166, 62, 16)}${flower(794, 62, 16)}</g>
    </svg>
    <div class="main" data-fit dir="auto">{main}</div>
    <div class="missed"><div class="column" each="missed"><b class="amount jo" data-fit>{amount}</b><span class="what">{what}</span></div></div>
    ${wish(html`<svg viewBox="0 0 24 24"><path fill-rule="evenodd" d="${FILLED.gift}"></path></svg>`)}
    <div class="title jo"><div class="words" data-fit dir="auto">{title}</div></div>
    <div class="second"><div class="message" dir="auto">{second}</div></div>
  </div>
</div>`,
  css: css`${WOOD}${WISH}
html,
body {
  overflow: visible;
}

.den {
  --stem: oklch(from var(--ss-accent) 0.44 calc(c * 0.6) calc(h - 12));
  position: relative;
  width: 960px;
  height: 360px;
  text-align: center;
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
  zoom: min(var(--ss-size), max(1, var(--room, 960) / 960));
}

.shade,
.cave,
.inside,
.inside > * {
  position: absolute;
  inset: 0;
}

.inside {
  overflow: hidden;
}

/* The card's own edge and shadow, for whoever gives it one. */
.shade {
  inset: 16px 22px;
  border: var(--ss-border);
  border-radius: calc(var(--ss-corners) * 1.5);
  box-shadow: var(--ss-shadow);
}

.cave {
  background: radial-gradient(ellipse 62% 62% at 50% 42%, var(--ss-x-glow), color-mix(in srgb, var(--ss-x-glow) 22%, transparent) 55%, #00000066), var(--ss-card);
  clip-path: path("M40 12Q240 -8 480 10T930 14Q972 120 946 214T926 346Q700 366 470 350T34 350Q-10 240 14 150T40 12z");
  opacity: var(--ss-card-opacity);
}

.stem {
  stroke-width: 2.5;
}

.crowd,
.flies,
.more,
.bunch,
.blossom {
  display: none;
}

.main,
.title,
.second {
  white-space: nowrap;
}

.main {
  inset: 48px 262px auto;
  height: 44px;
  font: 700 calc(32px * var(--fit, 1)) / 44px var(--ss-x-label);
  color: var(--pale);
}

.title {
  inset: 84px 150px auto;
  height: 160px;
  font-size: 136px;
  line-height: 160px;
}

.long-name .title {
  font-size: 84px;
}

.words {
  font-size: calc(1em * var(--fit, 1));
  letter-spacing: 0.02em;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* One line, or two. */
.second {
  inset: 232px 150px auto;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 68px;
}

.message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font: 700 28px/32px var(--ss-font);
  overflow-wrap: anywhere;
  white-space: normal;
}

/* With no message, the two lines are in the middle. */
body:not(.has-message) .main {
  top: 74px;
}

body:not(.has-message) .title {
  top: 116px;
}

/* A gift, or money: bunches of berries under the stems. */
:is(.gift, .forward, .chat-gift, .wishlist-gift, .donation, .membership, .order, .commission) .bunch {
  display: block;
}

.stalk {
  fill: none;
  stroke: var(--stem);
  stroke-width: 3.5;
}

:is(.donation, .membership, .order, .commission) .title {
  color: color-mix(in srgb, var(--pale) 60%, var(--ss-card-text));
}

/* A Wishlist gift: what it is lies in the hollow, and the words beside it. */
.wishlist-gift .wish {
  inset: 96px auto auto 166px;
  width: 168px;
  height: 168px;
  border: 3px solid var(--stem);
  border-radius: 12px 40px;
  color: var(--pale);
  background: #00000066;
  box-shadow: 0 0 26px var(--ss-x-glow);
}

.wishlist-gift :is(.main, .title, .second) {
  right: 164px;
  left: 358px;
  text-align: left;
}

.wishlist-gift .main {
  right: 262px;
}

.wishlist-gift .second {
  justify-content: start;
}

/* Somebody new, or who has been here for a while: the brambles are in blossom. */
:is(.follow, .mod, .streak) .blossom {
  display: block;
}

.petal {
  fill: color-mix(in srgb, var(--ss-card-text) 88%, var(--ss-accent));
  stroke: #0a060a40;
}

.heart {
  fill: var(--ss-x-second);
}

/* A raid, or a hype train: the whole wood is looking. */
:is(.raid, .hype) .crowd {
  display: block;
}

/* A cheer, or something won: fireflies. */
:is(.cheer, .badge, .power-up, .reward, .twitch-reward, .jackpot, .heist) .flies {
  display: block;
}

.flies i {
  position: absolute;
  top: var(--y);
  left: var(--x);
  width: 34px;
  height: 34px;
  border-radius: 50%;
  background: radial-gradient(circle, #fff 0 6%, var(--ss-x-second) 12% 17%, color-mix(in srgb, var(--ss-x-second) 34%, transparent) 22%, transparent 68%);
}

.flies i:nth-child(1) { --x: 170px; --y: 262px; }
.flies i:nth-child(2) { --x: 226px; --y: 54px; }
.flies i:nth-child(3) { --x: 366px; --y: 300px; }
.flies i:nth-child(4) { --x: 352px; --y: 18px; }
.flies i:nth-child(5) { --x: 520px; --y: 314px; }
.flies i:nth-child(6) { --x: 556px; --y: 10px; }
.flies i:nth-child(7) { --x: 690px; --y: 60px; }
.flies i:nth-child(8) { --x: 772px; --y: 268px; }
.flies i:nth-child(9) { --x: 110px; --y: 160px; }
.flies i:nth-child(10) { --x: 812px; --y: 150px; }

.on-show .flies i {
  animation: drift 3.4s ease-in-out infinite alternate;
}

.on-show .flies i:nth-child(even) {
  animation-duration: 2.6s;
  animation-direction: alternate-reverse;
}

.on-show .flies i:nth-child(3n) {
  animation-delay: -1.3s;
}

@keyframes drift {
  0% {
    opacity: 0.4;
    transform: translate(-14px, 9px);
  }

  40% {
    opacity: 1;
  }

  100% {
    opacity: 0.6;
    transform: translate(16px, -13px);
  }
}

/* The biggest have thorns along the top and the bottom too, and the hollow burns. */
.big .more {
  display: block;
}

.big .cave::after {
  content: "";
  position: absolute;
  inset: 0;
  background: radial-gradient(ellipse 55% 60% at 50% 45%, oklch(from var(--ss-accent) 0.42 calc(c * 0.8) h), transparent);
}

.big.on-show .cave::after {
  animation: burn 1.4s ease-in-out infinite alternate;
}

@keyframes burn {
  from {
    opacity: 0.55;
  }
}

/* The Catch-up counts what was missed, where the name would be. */
.missed {
  inset: 100px 132px auto;
  display: flex;
  justify-content: center;
  gap: 10px;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  flex: 1;
  min-width: 0;
  max-width: 180px;
}

.amount {
  display: block;
  font-size: calc(100px * var(--fit, 1));
  line-height: 94px;
  white-space: nowrap;
}

.what {
  display: block;
  font: 700 22px/26px var(--ss-x-label);
  color: var(--pale);
  white-space: nowrap;
}

.on-show .eyes {
  animation: blink 2.8s steps(1) infinite;
}

.on-show .crowd .eyes:nth-child(odd) {
  animation-delay: -1.1s;
}

.on-show .crowd .eyes:nth-child(3n) {
  animation-delay: -1.9s;
}

@keyframes blink {
  0%,
  88%,
  96% {
    opacity: 1;
  }

  92% {
    opacity: 0;
  }
}

/* The brambles part to let the name through, then close over it. */
.coming-in .l {
  animation: grow-left var(--alert-in) cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.coming-in .r {
  animation: grow-right var(--alert-in) cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.coming-in :is(.main, .wish, .title, .second, .missed, .berries, .dwellers, .flies, .thorns .more) {
  animation: seen var(--alert-in) ease-out both;
}

.coming-in .den {
  animation: dark calc(var(--alert-in) * 0.4) ease-out both;
}

.coming-in .flower {
  transform-box: fill-box;
  transform-origin: center;
  animation: open calc(var(--alert-in) * 0.6) ease-out calc(var(--alert-in) * 0.4) both;
}

.going-out .l {
  animation: close-left var(--alert-out) ease-in both;
}

.going-out .r {
  animation: close-right var(--alert-out) ease-in both;
}

.going-out .den {
  animation: dark var(--alert-out) ease-in reverse both;
}

@keyframes grow-left {
  from {
    transform: translate(-300px, 40px) rotate(-14deg);
  }
}

@keyframes grow-right {
  from {
    transform: translate(300px, 40px) rotate(14deg);
  }
}

@keyframes close-left {
  to {
    transform: translateX(190px);
  }
}

@keyframes close-right {
  to {
    transform: translateX(-190px);
  }
}

@keyframes seen {
  0%,
  45% {
    opacity: 0;
  }
}

@keyframes dark {
  from {
    opacity: 0;
  }
}

@keyframes open {
  from {
    transform: scale(0) rotate(-120deg);
  }
}
`,
};
