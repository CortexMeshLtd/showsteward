/**
 * What everything in Stained glass is made of: panes in five colours, the black lead they are held in, bars of ten panes
 * that the sun has reached so far, and a round window. The lead is the theme's border, so its width and colour are.
 */
import { css, html } from "../theme-html.js";

/** The panes round a window, each reaching out from its middle, with lead between them. */
const ROUND = ["--red", "--sun", "--blue", "--green", "--purple", "--sky", "--rust"];
const slices = (step: number, lead: number): string =>
  ROUND.map((colour, i) => `var(--lead) ${i * step}deg ${i * step + lead}deg, var(${colour}) ${i * step + lead}deg ${(i + 1) * step}deg`).join(", ");
/** The same in a row, each `long`. */
export const row = (long: number, lead: number, unit = "px"): string =>
  ROUND.map(
    (colour, i) => `var(${colour}) ${i * long}${unit} ${(i + 1) * long - lead}${unit}, var(--lead) ${(i + 1) * long - lead}${unit} ${(i + 1) * long}${unit}`,
  ).join(", ");

export const GLASS = css`
* {
  box-sizing: border-box;
  margin: 0;
}

b,
i,
h5 {
  font-weight: inherit;
  font-style: normal;
}

html {
  --lead: var(--ss-border-colour);
  --w: var(--ss-border-width);
  /* Words on the lightest glass. */
  --ink: color-mix(in srgb, var(--ss-border-colour) 25%, #0b0716);
  /* Dark enough for white words on it, whatever is picked, and light enough for dark ones. */
  --red: oklch(from var(--ss-x-first) min(l, 0.5) c h);
  --green: oklch(from var(--ss-x-second) min(l, 0.5) c h);
  --purple: oklch(from var(--ss-x-third) min(l, 0.5) c h);
  --blue: var(--ss-fill-top);
  --sky: hsl(from var(--ss-fill-top) calc(h - 14) calc(s * 0.95) calc(l * 0.98));
  --rust: hsl(from var(--red) calc(h + 22) calc(s * 0.95) calc(l * 1.05));
  --sun: oklch(from var(--ss-accent) max(l, 0.74) c h);
  --ray: hsl(from var(--sun) calc(h + 5) s calc(l + (100 - l) * 0.49));
  --dusk: hsl(from var(--sun) calc(h - 5) s calc(l * 0.8));
  --night: color-mix(in srgb, var(--purple) 22%, #0d121a);
  --light: radial-gradient(ellipse at 30% 0%, #ffffff40, transparent 60%), linear-gradient(120deg, transparent, #0000004d);
  --round: repeating-conic-gradient(${slices(60 / 7, 1)});
  --along: repeating-linear-gradient(90deg, ${row(38, 4)});
}

body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
}

/* Room round it for a shadow, once it has one. */
@container not style(--ss-shadow: none) {
  body {
    padding: 34px;
  }
}

.all {
  min-width: 0;
  max-width: 100%;
  font: 700 21px / 1.25 var(--ss-font);
  color: var(--ss-card-text);
  zoom: var(--ss-size);
}

.frame {
  overflow: hidden;
  border: var(--w) solid var(--lead);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.red {
  background: var(--light), var(--red);
}

.green {
  background: var(--light), var(--green);
}

.purple {
  background: var(--light), var(--purple);
}

.blue {
  background: var(--light), var(--blue);
}

.night {
  background: var(--night);
}

.sun {
  color: var(--ink);
  background:
    radial-gradient(ellipse at 30% 0%, #ffffff40, transparent 60%),
    linear-gradient(120deg, var(--sun), var(--dusk));
}

/* The theme's background, which may be a picture you can see through: a layer of its own, so the words stay solid. */
.glass {
  position: relative;
  isolation: isolate;
}

.glass::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--light), var(--ss-card);
  opacity: var(--ss-card-opacity);
}

@container style(--ss-card: none) {
  .glass {
    text-shadow:
      0 0 3px #000,
      0 2px 5px #000;
  }

  .glass::before {
    content: none;
  }
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  flex: none;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ic {
  flex: none;
  width: 20px;
  height: 20px;
  fill: currentColor;
}

.ray {
  color: var(--ray);
}
`;

/** Ten panes: the sun reaches as far as it has got. */
export const BAR_HTML = html`<div class="bar"><div class="fill"></div><div class="leads"></div></div>`;
export const BAR = css`
.bar {
  position: relative;
  height: 22px;
  background:
    linear-gradient(#ffffff12, #0000001f),
    color-mix(in srgb, var(--purple) 30%, #182125);
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
  transition: width 0.8s;
}

.leads {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(90deg, transparent 0 calc(10% - var(--w)), var(--lead) calc(10% - var(--w)) 10%);
}
`;

/** A window comes as the light does, pane after pane, and goes with it. */
export const COMES = css`
.coming .all {
  animation: up 0.4s ease-out backwards;
}

.coming .pane {
  animation: dawn 0.5s ease-out backwards;
}

.coming .pane:nth-child(3n) {
  animation-delay: 0.1s;
}

.coming .pane:nth-child(3n + 1) {
  animation-delay: 0.2s;
}

.going .all {
  animation: down 0.4s ease-in forwards;
}

@keyframes up {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
}

@keyframes down {
  to {
    opacity: 0;
    transform: scale(0.96);
  }
}

@keyframes dawn {
  from {
    opacity: 0.25;
  }
}
`;

/** The word "Test", on a sample. */
export const TEST = css`
span.test {
  flex: none;
  padding: 0 8px;
  font-size: 17px;
  line-height: 21px;
  color: var(--ink);
  white-space: nowrap;
  background: var(--ray);
}

span.test:empty {
  display: none;
}
`;

/** A small round window, for a number in its middle. As large as what it is in. */
export const ROSE = html`<svg class="rose" viewBox="0 0 88 88"><circle class="r-red" cx="44" cy="44" r="42"></circle><path class="r-blue" d="M44 2A42 42 0 0 1 86 44H44zM44 86A42 42 0 0 1 2 44H44z"></path><path class="r-lead" d="M44 2V86M2 44H86"></path><circle class="r-sun" cx="44" cy="44" r="31"></circle><path d="M20 33a27 27 0 0 1 48 0" fill="#fff" fill-opacity=".3"></path><g class="r-lead" fill="none"><circle cx="44" cy="44" r="31"></circle><circle cx="44" cy="44" r="41"></circle></g></svg>`;
export const ROSE_CSS = css`
.rose {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.r-red {
  fill: hsl(from var(--red) h s calc(l * 0.7));
}

.r-blue {
  fill: var(--blue);
}

.r-sun {
  fill: var(--sun);
}

.r-lead {
  stroke: var(--lead);
  stroke-width: 4px;
}
`;
