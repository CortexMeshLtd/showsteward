/** A goal: its name and how far it has got on a plate, over a belt of rounds that turn to brass. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BELT, box, PLATE, WORDS } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="card">
  <div class="plate head"><b class="one">{name}</b><span class="num st">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="belt"><div class="fill"></div><div class="stamp"><b class="one st">{reached}</b></div></div>
</div>`,
  css: css`${box()}${PLATE}${WORDS}${BELT}
.card {
  width: fit-content;
  min-width: min(100%, 352px);
}

.head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  line-height: 30px;
}

/* A charity campaign may have no goal: what it has raised, and no belt. */
.raised,
.no-goal :is(.of, .belt) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

/* Stamped over the full belt. */
.stamp {
  display: none;
  position: absolute;
  inset: 0;
  align-items: center;
  justify-content: center;
}

.reached .stamp {
  display: flex;
  animation: stamp 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
}

.stamp b {
  max-width: 90%;
  padding: 0 14px;
  font-size: 19px;
  line-height: 28px;
  text-transform: uppercase;
  color: var(--brass-light);
  background: var(--tab);
}

.stamp b:empty {
  display: none;
}

@keyframes stamp {
  0% {
    opacity: 0;
    transform: scale(1.8) rotate(-4deg);
  }

  50% {
    opacity: 1;
    transform: scale(0.94);
  }
}
`,
};
