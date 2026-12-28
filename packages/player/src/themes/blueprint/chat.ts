/** Blueprint's chat, each name underlined in the viewer's colour, and one message on a sheet of its own. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, icon, pencil, TEST } from "./parts.js";

/** Names and badges. `--name-colour` is the accent where the viewers' own colours are off. */
const PEOPLE = css`
html {
  --name-colour: var(--ss-accent);
}

.name {
  color: ${pencil("var(--name-colour)")};
  text-decoration: underline 2px;
  text-underline-offset: 4px;
}

.action .say {
  font-style: italic;
}

/* A badge is a small box, drawn round its word. */
span.ss-badge {
  padding: 0 0.35em;
  color: var(--quiet);
  background: none;
  border: 1.5px solid currentColor;
  border-radius: 0;
  font-size: 0.68em;
  letter-spacing: 0.02em;
  text-decoration: none;
}

span:is(.ss-host, .ss-vip) {
  color: var(--warm);
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="line sheet" each="message"><span class="source">{source}</span><b class="name">{name}</b> <span class="say">{message}</span></div>`,
  css: css`${BASE}${PEOPLE}
body {
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: calc(4px * var(--ss-size));
  padding: 0;
}

@container style(--ss-align: center) {
  body {
    align-items: center;
  }
}

@container style(--ss-align: right) {
  body {
    align-items: flex-end;
  }
}

body[data-newest="top"] {
  justify-content: flex-start;
}

.line {
  flex: none;
  zoom: var(--ss-size);
  max-width: min(100%, 520px);
  padding: 6px 15px 7px 14px;
  overflow-wrap: anywhere;
  animation: draw 0.35s ease-out backwards;
}

.source {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-right: 8px;
  font-size: 18px;
  line-height: 22px;
  color: var(--quiet);
}

/* From another channel: "CosyCrafts:" */
.source::after {
  content: ":";
  margin-left: -4px;
}

.source:empty {
  display: none;
}

img.ss-channel {
  width: 18px;
  height: 18px;
}
`,
};

/** Its sizes are in em: a message with no room is measured in px (.tight), which a zoom would be in the way of. */
export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="who"><span class="cell">${icon("bubble")}</span><b class="name">{name}</b><span class="test">{test}</span></div>
  <div class="say">{message}</div>
</div>`,
  css: css`${BASE}${PEOPLE}${TEST}
body {
  align-items: flex-end;
}

.card {
  zoom: 1;
  max-width: min(100%, 19em);
  max-height: 100%;
  overflow: hidden;
  font-size: calc(34px * var(--ss-size));
}

.coming .card {
  animation: draw 0.4s ease-out backwards;
}

@container style(--ss-align: right) {
  .coming .card {
    animation-name: draw-left;
  }
}

.going .card {
  animation: roll 0.4s ease-in forwards;
}

@keyframes draw-left {
  from {
    clip-path: inset(0 0 0 100%);
  }

  to {
    clip-path: inset(0);
  }
}

.who {
  display: flex;
  align-items: center;
  gap: 0.5em;
  padding-right: 0.6em;
  font-size: 0.8em;
  line-height: 1.55;
  white-space: nowrap;
  border-bottom: var(--rule);
}

.cell {
  flex: none;
  align-self: stretch;
  display: grid;
  place-items: center;
  width: 1.7em;
  color: var(--warm);
  border-right: var(--rule);
}

.cell .ic {
  width: 1em;
  height: 1em;
}

.say {
  padding: 0.25em 0.55em 0.35em;
  overflow-wrap: anywhere;
}

.long .say {
  font-size: 0.82em;
}

/* There is no room for it: the words at the sizes they fit at. */
.tight .card {
  max-width: 100%;
  font-size: calc(var(--message-px) * 1px);
}

.tight .who {
  font-size: calc(var(--name-px) * 1px);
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
  padding-bottom: 0.3em;
  font-size: calc(var(--message-px) * 1px);
  line-height: 1.2;
}

.tight .ss-emote {
  height: 1.15em;
  vertical-align: top;
}
`,
};
