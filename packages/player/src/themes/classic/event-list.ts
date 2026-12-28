/** The event list (O-10): a small drawing, who it was and what they did. */
import { EVENT_LIST_ICONS } from "../../widgets/event-list.js";
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { BOX, CARD, LABEL, WIDE } from "./parts.js";
import { ICON_GLOW, ROW_TOUCHES, rowIcon, rowIconCss, ROWS } from "./rows.js";

const touches = ROW_TOUCHES(".lit");

export const EVENT_LIST: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="events">
  <div class="row" each="event">
    ${rowIcon(EVENT_LIST_ICONS)}
    <span class="name">{name}</span>
    <span class="amount">{amount}</span>
  </div>
  </div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}${ROWS(".lit")}${WIDE("calc(520px * var(--ss-size))")}
/* The same size whatever size the events are. */
.label {
  font-size: 16px;
}

.events {
  margin-top: 2px;
}

.row {
  display: flex;
  gap: 9px;
  font-size: calc(28px * var(--ss-size));
  font-weight: 600;
}
${rowIconCss(EVENT_LIST_ICONS, "1.1em")}
.name {
  min-width: 0;
  font-weight: 800;
}

.amount {
  margin-left: auto;
  padding-left: 6px;
  opacity: 0.88;
}

/* A new one slides in from the end of the list it comes in at. */
.new {
  animation: come 0.5s ease-out;
}

[data-newest="bottom"] .new {
  animation-name: come-below;
}

/* The oldest fades out where it is. */
.leaving {
  opacity: 0;
  transform: translateY(10px);
  transition:
    opacity 0.4s ease-out,
    transform 0.4s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(-23px);
  }
}

@keyframes come-below {
  from {
    opacity: 0;
    transform: translateY(23px);
  }
}
`,
  marquee: css`${touches.marquee}
.amount {
  opacity: 1;
}
`,
  clean: touches.clean,
  neon: css`${touches.neon}${ICON_GLOW}
.amount {
  opacity: 1;
}
`,
  cosy: touches.cosy,
};
