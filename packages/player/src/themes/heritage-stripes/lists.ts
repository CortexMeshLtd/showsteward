/** The lists: cream words on dark paint, with the three stripes down the side of it. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { ICONS, iconCss } from "./icons.js";
import { BOX, CARD } from "./parts.js";

/** The card with its colours the other way round, and `lit`: the class of a row that something has just happened to. */
const dark = (lit: string): string => css`${BOX}${CARD}
body {
  align-items: flex-start;
}

.card {
  --round: min(20px, var(--ss-corners));
  padding: 6px 20px 7px 24px;
  overflow: hidden;
  color: var(--cream);
  background: var(--edge), var(--ink);
  border-radius: 0 var(--round) var(--round) 0;
}

@container not style(--ss-card-opacity: 1) {
  .card {
    background: none;
  }

  .card::before {
    background: var(--edge), var(--ink);
  }
}

.ev {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 28px;
  isolation: isolate;
}

.amount {
  margin-left: auto;
  padding-left: 8px;
  font-weight: 500;
  color: var(--pale);
}

/* It is painted in the accent, as far as its amount. */
${lit}::before {
  content: "";
  position: absolute;
  inset: 1px -20px 1px -12px;
  z-index: -1;
  background: linear-gradient(90deg, color-mix(in srgb, lab(from var(--one) min(l, 34) a b) 88%, var(--ink)), transparent 92%);
}

.title {
  overflow: hidden;
  font-size: 18px;
  line-height: 27px;
  color: var(--three);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.title:empty {
  display: none;
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card">
  <div class="ev" each="event">${ICONS}<b class="one">{name}</b><span class="num amount">{amount}</span></div>
</div>`,
  css: css`${dark(".lit")}${iconCss("17px")}
[data-newest="bottom"] {
  align-items: flex-end;
}

.card {
  max-width: min(460px, 100%);
}

.icon {
  color: var(--three);
}

.new {
  animation: in 0.5s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.leaving {
  opacity: 0;
  transform: translateX(60px);
  transition:
    opacity 0.4s ease-in,
    transform 0.4s ease-in;
}

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(-80px);
  }
}
`,
};

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="title">{label}</div>
  <div class="ev" each="viewer"><b class="fu door">{place}</b><b class="one">{name}</b><span class="num amount">{amount}</span></div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${dark(".up")}
.card {
  width: min(350px, 100%);
}

.ev {
  line-height: 33px;
}

/* A door number. */
.door {
  flex: none;
  min-width: 27px;
  height: 27px;
  padding: 0 6px;
  border-radius: 14px;
  font-size: 18px;
  line-height: 26px;
  text-align: center;
  color: var(--ink);
  text-shadow: none;
  background: var(--cream);
}

.first .door {
  background: var(--three);
}

.first .one {
  font-family: var(--ss-x-big);
  font-style: normal;
  font-weight: 700;
  font-synthesis-weight: none;
}

/* Up a place. */
.up .amount::before {
  content: "";
  display: inline-block;
  width: 15px;
  height: 12px;
  margin-right: 8px;
  background: var(--three);
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  animation: climb 0.6s ease-in-out infinite alternate;
}

@keyframes climb {
  from {
    transform: translateY(4px);
  }

  to {
    transform: translateY(-3px);
  }
}

.nobody:empty {
  display: none;
}
`,
};

export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card">
  <div class="title">{label}</div>
  <div class="ev" each="row"><i class="door">${ICONS}</i><div class="words"><div class="kind">{kind}</div><b class="one fu name">{name}</b></div><span class="fu num amount">{amount}</span></div>
</div>`,
  css: css`${dark(".lead")}${iconCss("22px")}
.card {
  width: min(390px, 100%);
}

.ev {
  padding: 4px 0;
}

.door {
  flex: none;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border-radius: 50%;
  color: var(--ink);
  background: var(--cream);
}

.words {
  min-width: 0;
}

.kind {
  font-size: 18px;
  font-style: normal;
  font-weight: 500;
  line-height: 21px;
  color: var(--pale);
}

.name {
  display: block;
  margin-bottom: -4px;
  line-height: 29px;
}

.amount {
  font-size: 23px;
  font-weight: 700;
  font-synthesis-weight: none;
  color: var(--three);
}

/* Nobody yet: the door has no number on it. */
.empty .door {
  color: var(--cream);
  background: none;
  box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--cream) 55%, var(--ink));
}

.empty .name {
  font: italic 500 21px/29px var(--ss-font);
  color: color-mix(in srgb, var(--cream) 80%, var(--ink));
}

:is(.lead, .ahead) .amount {
  animation: bump 0.6s ease-in-out 5 alternate;
}

.new .name {
  animation: in 0.5s ease-out;
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(-60px);
  }
}
`,
};
