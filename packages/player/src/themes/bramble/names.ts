/** The giveaway and the heist: large words with a time, a stem that dries as it runs down, and a berry for everybody in it. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOUGH, COMES, eyes, fruit, HELD, path, sprig, stem, TEST, VINE, VINE_CSS, WOOD } from "./parts.js";

const NAMES = css`${WOOD}${HELD}${COMES}${VINE_CSS}
.card {
  position: relative;
  width: 440px;
  padding: 20px 0 0 8px;
}

.bough {
  top: 0;
  left: 0;
}

.hole {
  --round: 1.44;
  padding: 14px 20px 13px 22px;
}

.title {
  overflow: hidden;
  line-height: 24px;
  text-overflow: ellipsis;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.heading {
  min-width: 0;
  font-size: 38px;
  line-height: 38px;
}

.time {
  flex: none;
  font-size: 44px;
  line-height: 44px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--pale);
}

.time:empty {
  display: none;
}

.last-call .time {
  animation: beat 1s ease-in-out infinite;
}

@keyframes beat {
  50% {
    transform: scale(1.12);
  }
}

.vine {
  margin: 4px 0 2px;
}

.rows {
  margin-top: 4px;
}

.rows:not(:has(.one)) {
  display: none;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 -10px;
  padding: 0 10px;
  border-radius: 3px 12px;
  line-height: 29px;
}

.row > .berry {
  width: 12px;
  height: 12px;
}

.amount {
  flex: none;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--quiet);
}

.newest {
  background: var(--bed);
}

.row.new {
  animation: seen 0.5s ease-out;
}

.row.new > .berry {
  animation: ripen 0.6s cubic-bezier(0.3, 1.7, 0.5, 1) 0.1s backwards;
}

@keyframes seen {
  from {
    opacity: 0;
  }
}

@keyframes ripen {
  from {
    transform: scale(0);
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  margin-top: 4px;
  font-size: 19px;
  line-height: 24px;
  color: var(--quiet);
}

.foot > :empty {
  display: none;
}
`;

const NOOK = sprig(
  "nook",
  150,
  130,
  path(
    stem(
      [
        [150, 122],
        [70, 128],
        [130, 60],
        [16, 48],
      ],
      13,
      21,
    ),
  ) +
    path(
      stem(
        [
          [144, 128],
          [130, 80],
          [142, 40],
          [96, 6],
        ],
        11,
        9,
      ),
    ) +
    fruit(18, 48, 9) +
    fruit(98, 8, 9) +
    fruit(104, 74, 7),
);

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card">${BOUGH}<div class="hole">
  ${NOOK}
  <div class="top"><div class="title lb">{label}</div><span class="test">{test}</span></div>
  <div class="head"><div class="heading jo">{heading}</div><div class="time jo">{time}</div><div class="time in jo">{count} in</div></div>
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  ${VINE}
  <div class="draw"><div class="near jo">{before}</div><div class="pick jo">{name}</div><div class="near jo">{after}</div>${sprig("left", 40, 20, eyes(20, 10, 7))}${sprig("right", 40, 20, eyes(20, 10, 7))}</div>
  <div class="winner jo">{name}</div>
  <div class="wins">wins {prize}</div>
  <div class="rows"><div class="row" each="entry"><i class="berry"></i><b class="one">{name}</b><span class="amount">{ago}</span></div></div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim">{time}</span>
  </div>
</div></div>`,
  css: css`${NAMES}${TEST}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.nook,
.vine,
.draw,
.winner,
.wins,
.won .head,
.won:not(.timed, .accepted) .foot,
.foot > * {
  display: none;
}

.timed.open .vine,
:is(.closed, .drawing) .in,
.drawing .draw,
.won :is(.winner, .wins, .nook) {
  display: block;
}

:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status,
:is(.last-call, .closed, .drawing) .prize,
.won.timed .claim {
  display: block;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* A prize takes two lines at most, however long. */
.heading,
:is(.last-call, .closed, .drawing) .prize {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.open.longer .heading {
  font-size: 32px;
  line-height: 32px;
}

.in {
  font-size: 34px;
}

.how {
  margin-top: 2px;
  font-size: 23px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

/* What is typed in chat is on a berry-red leaf. */
.code {
  padding: 0 10px 2px;
  border-radius: 3px 11px;
  color: #fff;
  background: oklch(from var(--ss-accent) 0.44 calc(c * 0.87) h);
}

.reward {
  color: var(--pale);
}

/* The names go by in the hollow, and what lives in it watches them. */
.draw {
  position: relative;
  margin: 4px 0 2px;
  text-align: center;
}

.near,
.pick {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.near {
  min-height: 30px;
  font-size: 26px;
  line-height: 30px;
  opacity: 0.6;
}

.pick {
  margin: 0 -8px;
  padding: 0 44px;
  border-radius: 4px 20px;
  font-size: 48px;
  line-height: 56px;
  background: var(--bed);
}

.long .pick {
  font-size: 40px;
}

.longer .pick {
  font-size: 33px;
}

.new .pick {
  animation: step 0.18s ease-out;
}

@keyframes step {
  from {
    transform: translateY(-0.3em);
  }
}

.left,
.right {
  top: 48px;
}

.left {
  left: -2px;
}

.right {
  right: -2px;
}

.landed .pick {
  color: #fff;
  background: linear-gradient(90deg, oklch(from var(--ss-accent) 0.3 calc(c * 0.55) calc(h - 8)), oklch(from var(--ss-accent) 0.44 calc(c * 0.8) calc(h - 5)));
}

/* A name in a wide font makes the card wider, before it goes over two lines. */
.won .card {
  width: fit-content;
  min-width: min(440px, 100%);
}

/* The winner is deep in the hollow, with the thorns round it. */
.won .hole {
  --glow-at: 40% 45%;
  --glow-by: 100%;
  padding: 26px 26px 24px;
}

/* Behind the words, where they come as far as it. */
.nook {
  z-index: -1;
  right: -9px;
  bottom: -9px;
}

.won.new .nook {
  animation: grow-back 1s ease-out;
}

.won.new .bough {
  animation: grow 1s ease-out;
}

@keyframes grow-back {
  from {
    clip-path: inset(100% -20px -20px 100%);
  }

  to {
    clip-path: inset(-20px);
  }
}

.winner {
  font-size: 78px;
  line-height: 80px;
  overflow-wrap: anywhere;
}

.long .winner {
  font-size: 62px;
  line-height: 66px;
}

.longer .winner {
  font-size: 46px;
  line-height: 52px;
}

.new .winner {
  animation: out 0.9s ease-out backwards;
}

@keyframes out {
  from {
    opacity: 0;
    transform: scale(0.8);
  }
}

.wins {
  max-width: 290px;
  font-size: 23px;
  line-height: 27px;
  overflow-wrap: anywhere;
}

.longer-prize .wins {
  font-size: 20px;
  line-height: 24px;
}

.won .foot {
  justify-content: flex-start;
  max-width: 290px;
  margin-top: 6px;
  font-size: 21px;
  color: var(--pale);
}

.foot > * {
  min-width: 0;
}

.who,
.last-call .entered,
:is(.closed, .drawing) .status {
  margin-left: auto;
}

/* The names spin on the Wheel, and the card steps aside: a small one at the side of its box. */
.on-wheel {
  justify-content: flex-end;
}

.on-wheel .card {
  width: 370px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card">${BOUGH}<div class="hole">
  <div class="title lb">{label}</div>
  <div class="head"><div class="heading jo">{heading}</div><div class="time jo">{time}</div><div class="time took jo">{amount}</div></div>
  ${VINE}
  <div class="rows">
    <div class="row" each="person"><i class="berry"></i><b class="one">{name}</b><span class="amount">{amount}</span></div>
    <div class="row more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div></div>`,
  css: css`${NAMES}
.took {
  font-size: 34px;
}

.ended .head {
  flex-wrap: wrap;
}

.ended :is(.vine, .foot),
.more:empty {
  display: none;
}

.more {
  color: var(--quiet);
}

/* Those who got away, and those the thorns caught. */
.won .amount {
  color: var(--pale);
}

.lost > * {
  opacity: 0.72;
}

.lost .one {
  text-decoration: line-through;
}

.lost > .berry {
  border-radius: 0;
  background: color-mix(in srgb, var(--ss-card-text) 70%, var(--stem));
  clip-path: polygon(50% 0, 61% 38%, 100% 50%, 61% 62%, 50% 100%, 39% 62%, 0 50%, 39% 38%);
}
`,
};
