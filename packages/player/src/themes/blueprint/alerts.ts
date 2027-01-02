/** Blueprint's alert: a drawing that is made while the name is written beside it. And the small block for a sound somebody played. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { BASE, icon } from "./parts.js";

/** What is drawn, in the left part of the sheet (y 60 to 300), and the alerts it is for. The house is for all the others. */
const DRAWINGS: Readonly<Record<string, { readonly for: string; readonly lines: readonly string[]; readonly fine: readonly string[] }>> = {
  house: {
    for: "",
    lines: [
      "M70 296H330M92 296V176H308V296",
      "M74 182L200 84 326 182",
      "M256 128V88H284V150",
      "M178 296V222H222V296M186 260H188",
      "M112 208H156V250H112zM134 208V250M112 229H156M244 208H288V250H244zM266 208V250M244 229H288",
      "M200 132a14 14 0 1 0 .1 0M186 146H214M200 132V160",
    ],
    fine: ["M64 296q4-20 14-2M322 296q10-26 18 0M336 296q8-16 14 0"],
  },
  present: {
    for: ".gift, .forward, .chat-gift, .wishlist-gift, .order",
    lines: [
      "M70 296H330M104 296V182H296V296",
      "M92 146H308V182H92z",
      "M182 146V296M218 146V296",
      "M200 146C176 146 138 138 138 112 138 84 184 82 200 146zM200 146C224 146 262 138 262 112 262 84 216 82 200 146z",
    ],
    fine: ["M126 206V270M274 206V270", "M156 116q8-14 24 12M244 116q-8-14-24 12"],
  },
  gem: {
    for: ".cheer, .badge, .power-up",
    lines: ["M144 100H256L306 164 200 290 94 164z", "M94 164H306", "M144 100L160 164 200 290 240 164 256 100", "M160 164L200 100 240 164"],
    fine: ["M72 108V132M60 120H84M322 96V116M312 106H332M318 232V260M304 246H332"],
  },
  tents: {
    for: ".raid",
    lines: [
      "M62 296H338M104 296L200 120 296 296",
      "M200 120V296M176 296L200 206 224 296",
      "M200 120V72H244L232 85 244 98H200",
      "M70 296L118 214 140 230M330 296L282 214 260 230",
    ],
    fine: ["M104 296L88 284M296 296L312 284M150 212L160 218M250 212L240 218"],
  },
  engine: {
    for: ".hype",
    lines: [
      "M62 296H338M86 240H314V212H86z",
      "M230 212V118H306V212M218 118H318M246 136H290V172H246z",
      "M230 142H112V212M112 142q-20 35 0 70M130 142V104H122V92H158V104H150V142",
      "M182 142q0-22 18-22t18 22",
      "M136 240a28 28 0 1 0 .1 0M136 262a6 6 0 1 0 .1 0M206 240a28 28 0 1 0 .1 0M206 262a6 6 0 1 0 .1 0M280 240a28 28 0 1 0 .1 0M280 262a6 6 0 1 0 .1 0",
    ],
    fine: ["M140 80q-10-16 6-20t18-8M160 76q14-10 24-4t26-8"],
  },
  jar: {
    for: ".donation, .membership, .commission, .jackpot, .heist",
    lines: [
      "M70 296H330M138 120q-28 12-28 44V276q0 20 20 20H270q20 0 20-20V164q0-32-28-44",
      "M130 96H270V120H130z",
      "M162 296a26 26 0 1 1 .1 0M238 296a26 26 0 1 1 .1 0M200 254a26 26 0 1 1 .1 0",
    ],
    fine: ["M162 256V284M238 256V284M200 214V242", "M196 82a16 16 0 1 1 .1 0"],
  },
  cup: {
    for: ".reward, .twitch-reward, .mod, .streak",
    lines: [
      "M136 92H264V156q0 56-64 62-64-6-64-62z",
      "M136 108H100q0 60 48 66M264 108H300q0 60-48 66",
      "M190 218V256H210V218M160 256H240V276H160zM140 276H260V296H140z",
      "M70 296H330",
    ],
    fine: ["M200 118l9 19 21 3-15 14 4 21-19-10-19 10 4-21-15-14 21-3z"],
  },
  clock: {
    for: ".catch-up",
    lines: ["M200 88a100 100 0 1 0 .1 0", "M200 104a84 84 0 1 0 .1 0", "M200 188V126M200 188L240 212", "M200 180a8 8 0 1 0 .1 0"],
    fine: ["M200 112V122M200 254V264M124 188H134M266 188H276M146 134L153 141M254 134L247 141M146 242L153 235M254 242L247 235"],
  },
};
const line = (d: string, more = ""): string => html`<path pathLength="1" ${more} d="${d}"></path>`;
const others = Object.values(DRAWINGS)
  .map((d) => d.for)
  .filter(Boolean)
  .join(", ");

export const ALERT: ThemeHtml = {
  html: html`<div class="card sheet">
  <svg class="plan" viewBox="0 0 960 360">
    <path class="fine" d="M16 16H944V344H16z"></path>
${Object.entries(DRAWINGS)
  .map(([name, { lines, fine }]) => `    <g class="ink ${name}">${lines.map((d) => line(d)).join("")}${fine.map((d) => line(d, 'class="fine"')).join("")}</g>`)
  .join("\n")}
    <g class="ink">
      ${line("M92 318H308M92 310V326M308 310V326M100 313L92 318 100 323M300 313L308 318 300 323", 'class="size"')}
      ${line("M48 84V296M40 84H56M40 296H56M43 92L48 84 53 92M43 288L48 296 53 288", 'class="size"')}
      ${line("M366 16V344M366 88H944", 'class="fine"')}${line("M366 262H944", 'class="fine floor"')}
    </g>
  </svg>
  ${wish("")}
  <div class="cell first"><div class="main" data-fit dir="auto">{main}</div></div>
  <div class="cell middle">
    <div class="missed"><div class="column" each="missed"><b class="amount" data-fit>{amount}</b><span class="what" data-fit>{what}</span></div></div>
    <div class="title" data-fit dir="auto">{title}</div>
  </div>
  <div class="cell last"><div class="second" dir="auto">{second}</div></div>
</div>`,
  css: css`${BASE}${WISH}
html,
body {
  overflow: visible;
}

body {
  display: grid;
  place-items: center;
  place-content: center;
  padding: 0;
  -webkit-text-stroke: 0;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

.card {
  zoom: min(var(--ss-size), calc(var(--room, 1920) / 960));
  width: 960px;
  max-width: none;
  height: 360px;
}

.plan {
  position: absolute;
  inset: 0;
  fill: none;
  stroke: var(--line);
  stroke-width: calc(var(--w) * 1.25);
  stroke-linecap: round;
  stroke-linejoin: round;
}

.plan .fine {
  stroke-width: var(--w);
}

.plan .size {
  stroke: var(--warm);
}

/* One drawing for each sort of alert. */
.ink:is(${Object.keys(DRAWINGS)
    .map((name) => `.${name}`)
    .join(", ")}) {
  display: none;
}

${Object.entries(DRAWINGS)
  .map(([name, { for: kinds }]) => `${kinds ? `:is(${kinds})` : `body:not(:is(${others}))`} .ink.${name} { display: inline; }`)
  .join("\n")}

/* The clock is as wide as it is high, so its size is written closer. */
.cell {
  position: absolute;
  left: 392px;
  right: 34px;
  display: flex;
  align-items: center;
}

.first {
  top: 17px;
  height: 72px;
}

.middle {
  top: 89px;
  height: 173px;
}

.last {
  top: 262px;
  height: 78px;
}

.cell > * {
  min-width: 0;
  max-width: 100%;
}

.main,
.title,
.amount,
.what {
  white-space: nowrap;
}

.main {
  font-size: calc(37px * var(--fit, 1));
  line-height: 46px;
  color: var(--warm);
}

.title {
  font-size: calc(92px * var(--fit, 1));
  line-height: 144px;
  letter-spacing: -0.01em;
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.second {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 29px;
  line-height: 35px;
  overflow-wrap: anywhere;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

/* With nothing written, the name has that part of the sheet too. */
.card:has(.second:empty) .floor {
  display: none;
}

.card:has(.second:empty) .middle {
  height: 251px;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* A Wishlist gift: its picture is pinned where the present is drawn, as wide and high as the sizes beside it say. */
.wishlist-gift .wish:has(img) {
  position: absolute;
  top: 84px;
  left: 92px;
  width: 216px;
  height: 212px;
  border: var(--rule);
  border-radius: 10px;
}

.wishlist-gift .card:has(.wish img) .present {
  display: none;
}

/* The Catch-up: a cell for each number. */
.missed {
  display: flex;
  flex: 1;
  height: 100%;
  margin: 0 -26px;
}

.column {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0 8px;
  text-align: center;
}

.column + .column {
  border-left: var(--rule);
}

.amount {
  display: block;
  font-size: calc(68px * var(--fit, 1));
  line-height: 74px;
}

.what {
  display: block;
  font-size: calc(25px * var(--fit, 1));
  line-height: 30px;
  color: var(--warm);
}

/* It is drawn, line by line, while the name is written. */
.ink path {
  stroke-dasharray: 1;
}

.coming-in .card {
  animation: lay calc(var(--alert-in) * 0.35) ease-out both;
}

.coming-in .ink path {
  animation: pen calc(var(--alert-in) * 0.7) ease-in-out calc(var(--alert-in) * 0.3) both;
}

.coming-in :is(.cell > *, .wish) {
  animation: write calc(var(--alert-in) * 0.7) ease-out calc(var(--alert-in) * 0.3) both;
}

.going-out .card {
  animation: roll var(--alert-out) ease-in both;
}

@keyframes lay {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes pen {
  from {
    stroke-dashoffset: 1;
  }

  to {
    stroke-dashoffset: 0;
  }
}

@keyframes write {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0 -5% 0 0);
  }
}

/* A big one is gone over again in the second pencil. */
.big.on-show .ink path:not(.size) {
  animation: again 1.6s ease-in-out;
}

@keyframes again {
  0% {
    stroke: var(--warm);
    stroke-dashoffset: 1;
  }

  60%,
  75% {
    stroke: var(--warm);
    stroke-dashoffset: 0;
  }
}
`,
};

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card sheet"><span class="cell">${icon("volume")}</span><div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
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
  zoom: calc(max(0.65, var(--ss-size)) * 1.25);
  line-height: 30px;
}

.cell {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  color: var(--warm);
  border-right: var(--rule);
}

.line {
  display: flex;
  min-width: 0;
  padding: 0 13px 0 11px;
  white-space: pre;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.piece.name {
  flex-shrink: 1000;
}

.piece.sound {
  flex: none;
  color: var(--warm);
}

.coming-in .card {
  animation: draw 0.3s ease-out;
}

.going-out .card {
  animation: roll 0.3s ease-in forwards;
}
`,
};
