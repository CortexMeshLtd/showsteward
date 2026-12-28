/** Who used a command or redeemed a reward (O-05, O-06), in the corner while its animation plays. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { ICON, icon } from "./icons.js";
import { BIG_CARD } from "./parts.js";

export const NAME_TAG: ClassicHtml = {
  html: html`<div class="card">${icon("command")}${icon("award")}<b class="name">{name}</b> {verb} {what}</div>`,
  css: css`${BIG_CARD}${ICON}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  box-sizing: border-box;
  padding: 46px;
}

.card {
  overflow: hidden;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}

.name {
  font-weight: 800;
}

.icon {
  display: none;
  width: calc(42px * var(--ss-size));
  height: calc(42px * var(--ss-size));
  margin-right: 10px;
  vertical-align: -8px;
}

.command .command,
.reward .award {
  display: inline;
}
`,
  neon: css`
.card {
  font-weight: 700;
}
`,
};
