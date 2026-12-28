/** Patchwork's chat, with a strip of each viewer's colour, and one message made bigger. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, deep, ink, TEST } from "./parts.js";

/** Names and badges. `--name-colour` is the accent where the viewers' own colours are off. */
const PEOPLE = css`
html {
  --name-colour: var(--rose);
}

.name {
  font-weight: 800;
  color: ${ink("var(--name-colour)")};
}

.action .say {
  font-style: italic;
}

span.ss-badge {
  color: #fff;
  background: ${deep("var(--ss-border-colour)")};
  text-shadow: none;
}

span.ss-host {
  background: ${deep("var(--rose)")};
}

span.ss-mod {
  background: ${deep("var(--sage)")};
}

span.ss-vip {
  background: ${deep("var(--honey)")};
}

span.ss-sub {
  background: ${deep("var(--denim)")};
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="line linen sewn" each="message"><span class="source">{source}</span><b class="name">{name}</b> <span class="say">{message}</span></div>`,
  css: css`${BASE}${PEOPLE}
body {
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: calc(4px * var(--ss-size));
  padding: 0 3px 4px 0;
}

@container style(--ss-align: center) {
  body {
    align-items: center;
  }
}

@container style(--ss-align: right) {
  body {
    align-items: flex-end;
    padding: 0 0 4px 3px;
  }
}

body[data-newest="top"] {
  justify-content: flex-start;
}

.line {
  flex: none;
  zoom: var(--ss-size);
  max-width: min(100%, 520px);
  padding: 6px 15px 7px 26px;
  overflow-wrap: anywhere;
  animation: in 0.35s ease-out backwards;
}

/* Whose it is, in a strip of cloth. */
.line::after {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  width: 14px;
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  background: color-mix(in srgb, var(--name-colour) 80%, #7a3b45);
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

.source {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-right: 7px;
  padding: 0 8px 0 3px;
  border-radius: 4px;
  font-size: 15px;
  line-height: 21px;
  vertical-align: 2px;
  color: #fff;
  background: ${deep("var(--denim)")};
  text-shadow: none;
}

.source:empty {
  display: none;
}

img.ss-channel {
  width: 17px;
  height: 17px;
  border-radius: 50%;
}
`,
};

/** Its sizes are in em: a message with no room is measured in px (.tight), which a zoom would be in the way of. */
export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="spine"><span class="button">${icon("bubble")}</span></div>
  <div class="who"><b class="name">{name}</b><span class="test">{test}</span></div>
  <div class="say">{message}</div>
</div>`,
  css: css`${BASE}${PEOPLE}${TEST}
body {
  align-items: flex-end;
}

.card {
  --from: -60px;
  zoom: 1;
  max-width: min(100%, 21em);
  max-height: 100%;
  padding: 0.45em 0.95em 0.38em 2.35em;
  overflow: hidden;
  font-size: calc(31px * var(--ss-size));
  line-height: 1.25;
}

@container style(--ss-align: right) {
  .card {
    --from: 60px;
  }
}

.coming .card {
  animation: in 0.4s ease-out backwards;
}

.going .card {
  animation: out 0.4s ease-in forwards;
}

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(var(--from)) rotate(-2deg);
  }

  70% {
    transform: rotate(0.6deg);
  }
}

@keyframes out {
  to {
    opacity: 0;
    transform: translateY(40px) rotate(2deg);
  }
}

.spine {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  display: grid;
  place-items: center;
  width: 1.75em;
  background: var(--rose-check);
  border-right: var(--stitch);
}

.button {
  width: 1.3em;
  height: 1.3em;
}

.button .ic {
  width: 0.8em;
  height: 0.8em;
}

.who {
  display: flex;
  align-items: center;
  gap: 0.4em;
  font-size: 0.78em;
  white-space: nowrap;
}

/* Its letters are taller than its lines: with no room for them under the last one, it would count as cut off. */
.say {
  padding-bottom: 0.22em;
  overflow-wrap: anywhere;
}

.long .say {
  font-size: 0.8em;
}

img.ss-badge {
  height: 1.1em;
}

/* There is no room for it: the words at the sizes they fit at. */
.tight .card {
  max-width: 100%;
  padding: 0.4em 0.9em 0.3em 2.3em;
  font-size: calc(var(--message-px) * 1px);
}

.tight .who {
  height: 1.3em;
  font-size: calc(var(--name-px) * 1px);
  line-height: 1.3;
}

.tight .name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tight .say {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
  line-height: 1.2;
}

.tight .ss-emote {
  height: 1.2em;
  vertical-align: top;
}
`,
};
