/** "tin_can_tom played #airhorn" (O-30): a line in a corner. A long name ends in "…" before the sound's name is cut. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { ICON, icon } from "./icons.js";
import { ACROSS, BIG_CARD } from "./parts.js";

export const SOUND_ALERT: ClassicHtml = {
  html: html`<div class="card">${icon("volume")}<div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${BIG_CARD}${ICON}
.card {
  --sound: var(--ss-accent);
  display: flex;
  align-items: center;
  gap: 17px;
  padding: 15px 35px 15px 25px;
  font-size: calc(36px * var(--ss-size));
  font-weight: 600;
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}

.icon {
  width: calc(42px * var(--ss-size));
  height: calc(42px * var(--ss-size));
  color: var(--ss-accent);
}

.line {
  display: flex;
  min-width: 0;
  white-space: pre;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.piece.name {
  flex-shrink: 1000;
  font-weight: 800;
}

.piece.sound {
  flex: none;
  font-weight: 800;
  color: var(--sound);
}
`,
  clean: css`
.card {
  --sound: var(--ss-card-text);
  padding: 15px 35px 15px 25px;
}

.piece.sound {
  text-decoration: underline;
  text-decoration-thickness: 4px;
  text-underline-offset: 8px;
}
`,
  neon: css`
.card {
  --sound: var(--ss-x-number);
  transform: skewX(-7deg);
}

.piece.sound {
  text-shadow: 0 0 19px var(--sound);
}
`,
  cosy: css`
.icon {
  color: ${ACROSS};
}
`,
};
