/** Patchwork's lists: linen with a spine of cloth, and a button on it for each row. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon, icons, iconsCss, type Icon } from "./icons.js";
import { BASE, deep, felt } from "./parts.js";

const SPINE = css`
body {
  align-items: flex-start;
}

.card {
  padding: 8px 16px 8px 48px;
}

.spine {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  width: 38px;
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  background: var(--denim-dots);
  border-right: var(--stitch);
}

.ev {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 28px;
}

.ev .button {
  position: absolute;
  left: -41px;
  width: 24px;
  height: 24px;
}

.ev .button .ic {
  width: 16px;
  height: 16px;
}

.ev .num {
  margin-left: auto;
  color: var(--quiet);
}

/* Something has just happened to this one: it is marked with tailor's chalk. */
.ev::before {
  content: "";
  position: absolute;
  inset: 1px -9px 1px -5px;
  z-index: -1;
  border-radius: 6px;
  background: color-mix(in srgb, var(--honey) 38%, transparent);
  opacity: 0;
  transition: opacity 0.4s;
}

:is(.lit, .up, .lead)::before {
  opacity: 1;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

@keyframes hop {
  40% {
    transform: translateY(-5px);
  }
}
`;

const EVENTS = { follow: "heart", sub: "star", gift: "gift", cheer: "bolt", raid: "arrow", donation: "coin" } as const satisfies Record<string, Icon>;
/** Under the button's own colour, which is the accent. */
const TONES = (honey: string, sage: string): string => css`
:is(${honey}) .button {
  background: ${felt("var(--honey)")};
}

:is(${sage}) .button {
  background: ${deep("var(--sage)")};
}
`;

export const EVENT_LIST: ThemeHtml = {
  html: html`<div class="card linen">
  <div class="spine"></div>
  <div class="ev" each="event"><span class="button">${icons(EVENTS)}</span><b class="one">{name}</b><span class="num">{amount}</span></div>
</div>`,
  css: css`${BASE}${SPINE}${iconsCss(EVENTS)}${TONES(".cheer, .donation", ".raid")}
.card {
  width: fit-content;
  max-width: min(100%, 380px);
}

.card:not(:has(.ev)) {
  display: none;
}

.new {
  animation: in 0.35s ease-out;
}

.leaving {
  opacity: 0;
  transform: scale(0.9);
  transition:
    opacity 0.4s ease-in,
    transform 0.4s ease-in;
}
`,
};

const HEAD = css`
.card {
  width: min(100%, 350px);
}

.label {
  margin-bottom: 2px;
  line-height: 24px;
}

/* A row of stitches between two. */
.ev + .ev {
  border-top: 2px dashed color-mix(in srgb, var(--ss-border-colour) 55%, transparent);
}
`;

export const LEADERBOARD: ThemeHtml = {
  html: html`<div class="card linen">
  <div class="spine"></div>
  <div class="label one">{label}</div>
  <div class="ev" each="viewer"><span class="button num">{place}</span><b class="one">{name}</b><span class="num amount">{amount}</span></div>
  <div class="nobody"><span class="button">${icon("crown")}</span>{nobody}</div>
</div>`,
  css: css`${BASE}${SPINE}${HEAD}
.ev {
  line-height: 32px;
}

.ev .button {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  line-height: 1;
  color: var(--ss-card-text);
  background: var(--cream);
}

/* The one at the top has the prize. */
.first .button {
  left: -43px;
  width: 28px;
  height: 28px;
  font-size: 18px;
  color: #fff;
  background: ${deep("var(--rose)")};
  outline: 2px dashed var(--cream);
  outline-offset: -4px;
}

.first b {
  font-weight: 800;
}

.first .amount {
  color: var(--strong);
}

.up .amount {
  animation: hop 0.6s ease-in-out 5;
}

.nobody {
  position: relative;
  color: var(--quiet);
}

.nobody .button {
  position: absolute;
  left: -42px;
}

body:not(.empty) .nobody {
  display: none;
}
`,
};

const TOPS = {
  "top-cheerer": "bolt",
  "top-gifter": "gift",
  "biggest-donation": "coin",
  "top-donor": "heart",
  "biggest-cheer": "star",
  "biggest-raid": "arrow",
} as const satisfies Record<string, Icon>;
export const STREAM_TOPS: ThemeHtml = {
  html: html`<div class="card linen">
  <div class="spine"></div>
  <div class="label one">{label}</div>
  <div class="ev" each="row"><span class="button">${icons(TOPS)}</span><div class="words"><div class="kind one">{kind}</div><b class="one">{name}</b></div><span class="num amount">{amount}</span></div>
</div>`,
  css: css`${BASE}${SPINE}${iconsCss(TOPS)}${TONES(".top-cheerer, .biggest-cheer, .biggest-donation", ".biggest-raid")}${HEAD}
.ev {
  padding: 4px 0 3px;
}

.words {
  min-width: 0;
}

.kind {
  font-size: 16px;
  line-height: 18px;
  color: var(--quiet);
}

.words b {
  display: block;
  font-weight: 800;
  line-height: 25px;
}

.empty b {
  font-weight: 600;
  color: var(--quiet);
}

.ev .amount {
  color: var(--strong);
}

:is(.lead, .ahead) .amount {
  animation: hop 0.6s ease-in-out 5;
}
`,
};
