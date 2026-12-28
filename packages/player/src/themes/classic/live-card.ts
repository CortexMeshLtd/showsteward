/** What the cards that come and go have in common: how they come in and go out, their bars, and the poll's, prediction's and hype train's card. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { CARD, LABEL, ROOM, WIDE } from "./parts.js";

/** In from above, and out the same way. */
export const COMES = css`
.coming .card {
  animation: come 400ms ease-out backwards;
}

.going .card {
  animation: go 400ms ease-in forwards;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(-46px);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(-46px);
  }
}
`;

/** The word "Test", on a sample. */
export const TEST_TAG = css`
.test {
  flex: none;
  padding: 0.05em 0.45em;
  border-radius: 0.3em;
  font-size: 0.85em;
  font-style: normal;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  background: #f6c64f;
  color: #2a1c00;
  text-shadow: none;
  white-space: nowrap;
}

.test:empty {
  display: none;
}
`;

/** The small marks. */
const mark = (kind: string, path: string, width = 2.2): string =>
  html`<svg class="mark ${kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"></path></svg>`;
export const CHECK = mark("check", "m5 12.5 4.5 4.5L19 7.5");
export const LOCK = mark("lock", "M7 11h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2zM8 11V8a4 4 0 0 1 8 0v3");
export const CROSS = mark("cross", "M6 6l12 12M18 6 6 18");
export const NOTE = mark("note", "M9 18V5l11-2v13M4 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 16a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0", 1.8);
export const DISC = mark("disc", "M3 12a9 9 0 1 0 18 0 9 9 0 1 0-18 0M9.5 12a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0", 1.8);

/** The poll's, the prediction's and the hype train's, with everything as large as the text size says. */
export const LIVE = css`${CARD}${LABEL}${COMES}${TEST_TAG}${WIDE("16.5em")}
body {
  box-sizing: border-box;
  padding: ${ROOM};
}

.card {
  padding: 0.25em 0.55em 0.35em;
  font-size: min(34.56px * var(--ss-size), var(--most, 100vh));
  font-weight: 600;
}

.label {
  font-size: 0.667em;
}

.bar {
  height: 0.28em;
  margin-top: 0.03em;
  border-radius: 0.28em;
  background: #80808059;
  overflow: hidden;
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  border-radius: inherit;
  background: var(--colour, var(--ss-main));
  transition: width 0.4s ease-out;
}
`;

/** Each theme's own of it. */
export const LIVE_OWN: Pick<ClassicHtml, "marquee" | "clean" | "neon" | "cosy"> = {
  clean: css`
.card {
  padding: 0.05em 0 0.1em 0.45em;
}

.bar {
  background: #ffffff40;
}
`,
  neon: css`
.card {
  font-weight: 700;
}
`,
  cosy: css`
.bar {
  background: var(--ss-x-track);
}
`,
};
