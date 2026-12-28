/** A picture (O-07), on the card or alone, with words under it if it has any. It is made smaller until it fits its box. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { BOX, CARD, LABEL } from "./parts.js";

export const IMAGE: ClassicHtml = {
  html: html`<div class="card">
  <slot name="picture"></slot>
  <div class="label">{label}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}
/* The picture is as big as it has always been in its box: a card adds nothing to that but its own edge. */
body {
  padding: 46px;
}

.framed {
  padding: 59px;
}

.card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  max-height: 100%;
  padding: 8px;
  text-align: center;
}

::slotted(img) {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: 7px;
}

/* The picture gives way, never the words. */
.label {
  flex: none;
}

body:not(.framed) .card {
  padding: 0;
  background: none;
  border: 0;
  box-shadow: none;
}

body:not(.framed) .card::before {
  content: none;
}

body:not(.framed) ::slotted(img) {
  border-radius: 0;
}
`,
  clean: css`
.card {
  padding: 0;
  border-left: 0;
}
`,
};
