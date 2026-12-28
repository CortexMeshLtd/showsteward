/** A goal: the tracking bar of a video player, and how far along the tape it has got. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CUT_OUT, PLACED, TAPE, TRACK } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="row"><b class="one">{name}</b><span class="num">{amount}<span class="of">/{target}</span><span class="raised"> raised</span></span></div>
  <div class="track"><div class="fill"></div><b class="done">{reached}</b></div>
</div>`,
  css: css`${TAPE}${PLACED}${TRACK}
.card {
  width: fit-content;
  min-width: min(320px, 100%);
  max-width: min(480px, 100%);
  padding: 0 11px 10px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 30px;
}

/* Reached: the words for it are cut out of a full bar. */
.done {
  display: none;
}

.reached .track:has(.done:not(:empty)) {
  height: 28px;
  background: var(--ss-accent);
}

.reached .track:has(.done:not(:empty)) .fill {
  display: none;
}

.reached .done:not(:empty) {
  display: block;
  overflow: hidden;
  line-height: 27px;
  text-align: center;
  text-overflow: ellipsis;
  text-transform: uppercase;
  white-space: nowrap;
${CUT_OUT}
  animation: blink 0.5s steps(2) 4;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}

/* A charity campaign may have no goal: what it has raised, and no bar. */
.raised,
.no-goal :is(.of, .track) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.no-goal .card {
  min-width: 0;
  padding-bottom: 0;
}
`,
};
