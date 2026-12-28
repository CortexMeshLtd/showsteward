/** The event list, the leaderboard and Top of the stream: one hollow with a line for each. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BERRY, EVENT_SIGN, EVENT_SIGN_CSS, HELD, WOOD } from "./parts.js";

const LIST = css`${WOOD}${HELD}
.card {
  --glow-at: 0% 0%;
  --glow-by: 100%;
  --glow-to: 55%;
  --round: 1.22;
  padding: 6px 18px 8px 15px;
}

.title {
  overflow: hidden;
  line-height: 25px;
  text-overflow: ellipsis;
}

.row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 -9px;
  padding: 0 9px;
  line-height: 29px;
}

.num {
  margin-left: auto;
  padding-left: 8px;
  color: var(--quiet);
}

/* What has just happened, on a red leaf. */
.lit,
.up,
.lead {
  border-radius: 3px 12px;
  color: #fff;
  background: linear-gradient(90deg, oklch(from var(--ss-accent) 0.44 calc(c * 0.8) calc(h - 5)), oklch(from var(--ss-accent) 0.3 calc(c * 0.55) calc(h - 8)));
}

:is(.lit, .up, .lead) :is(.num, .sign, .lb, .place) {
  color: inherit;
  fill: currentColor;
}

@keyframes seen {
  from {
    opacity: 0;
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="title lb">{label}</div>
  <div class="row" each="event">${EVENT_SIGN}<b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${LIST}${EVENT_SIGN_CSS}
.new {
  animation: seen 0.5s ease-out;
}

.leaving {
  opacity: 0;
  transition: opacity 0.4s ease-in;
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="title lb">{label}</div>
  <div class="row" each="viewer"><b class="place jo">{place}</b><b class="one">{name}</b><i class="up-mark"></i><span class="num">{amount}</span></div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${LIST}
.card {
  min-width: min(300px, 100%);
}

.row {
  line-height: 31px;
}

.place {
  flex: none;
  min-width: 26px;
  border-radius: 50%;
  font-size: 25px;
  letter-spacing: 0;
  text-align: center;
  color: var(--pale);
}

/* The first has a berry for a number. */
.first:not(.up) .place {
  height: 26px;
  line-height: 25px;
  color: #fff;
  background: radial-gradient(circle at 35% 30%, oklch(from var(--fruit) calc(l + 0.1) c h), oklch(from var(--fruit) calc(l - 0.1) c h) 80%);
}

.nobody {
  line-height: 31px;
}

.nobody:empty {
  display: none;
}

/* Somebody has moved up: a shoot that grows. */
.up-mark {
  display: none;
  flex: none;
  width: 14px;
  height: 14px;
  background: currentColor;
  clip-path: polygon(50% 0, 100% 62%, 62% 50%, 62% 100%, 38% 100%, 38% 50%, 0 62%);
  animation: rise 0.9s ease-out infinite;
}

.up .up-mark {
  display: block;
}

@keyframes rise {
  from {
    transform: translateY(6px);
  }

  60% {
    transform: none;
  }
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="title lb">{label}</div>
  <div class="row" each="row"><i class="berry"></i><span class="lb">{kind}</span><b class="one jo">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${LIST}${BERRY}
.row {
  line-height: 32px;
}

.berry {
  width: 12px;
  height: 12px;
}

/* Where there is no room, the small words give way before the name does. */
.row .lb {
  flex: 0 1000 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.row .one {
  font-size: 27px;
}

.num {
  color: var(--pale);
}

/* Nobody has it: a berry that is still to ripen. */
.empty {
  --fruit: #75706a;
}

.empty .one {
  opacity: 0.75;
}

.lead {
  animation: seen 0.5s ease-out;
}

/* The same one, by more. */
.ahead .num {
  animation: more 0.8s ease-out;
}

@keyframes more {
  40% {
    transform: scale(1.25);
  }
}
`,
};
