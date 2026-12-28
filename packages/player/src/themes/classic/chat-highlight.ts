/** One chat message on a card, in from the side it is nearer. It is drawn smaller where there is no room for it (.tight). */
import { css, html } from "../theme-html.js";
import { ROLE_BADGES } from "./chat.js";
import type { ClassicHtml } from "./classic-html.js";
import { TEST_TAG } from "./live-card.js";
import { CARD } from "./parts.js";

export const CHAT_HIGHLIGHT: ClassicHtml = {
  html: html`<div class="card">
  <div class="who"><span class="bubble"></span><span class="name">{name}</span><span class="test">{test}</span></div>
  <div class="message">{message}</div>
</div>`,
  css: css`${CARD}${ROLE_BADGES}${TEST_TAG}
html {
  --name-colour: var(--ss-main);
}

body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-side);
  box-sizing: border-box;
}

.card {
  --from: -96px;
  max-height: 100%;
  overflow: hidden;
  padding: 8px 18px 10px;
  font-size: calc(44px * var(--ss-size));
  font-weight: 600;
}

@container style(--ss-align: right) {
  .card {
    --from: 96px;
  }
}

.coming .card {
  animation: come 400ms ease-out backwards;
}

.going .card {
  animation: go 400ms ease-in forwards;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(var(--from));
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(46px);
  }
}

.who,
.name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.who {
  font-size: 0.77em;
  font-weight: 800;
  line-height: normal;
  white-space: nowrap;
}

.name {
  color: var(--name-colour);
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.ss-badge {
  margin-right: 0;
  vertical-align: baseline;
}

img.ss-badge {
  height: 1.21em;
}

.test {
  font-size: 0.6em;
}

/* The small speech bubble before the name. */
.bubble {
  flex: none;
  position: relative;
  box-sizing: border-box;
  width: 0.78em;
  height: 0.62em;
  border: 0.12em solid var(--ss-accent);
  border-radius: 0.18em;
}

.bubble::after {
  content: "";
  position: absolute;
  left: 0.1em;
  bottom: -0.3em;
  border: 0.16em solid transparent;
  border-top-color: var(--ss-accent);
  border-left-color: var(--ss-accent);
}

.message {
  margin-top: 2px;
  line-height: 1.25;
}

/* "/me" */
.action .message {
  font-style: italic;
}

.long .message {
  font-size: 0.77em;
}

/* There is no room for it: less round the words, and the words at the sizes they fit at. */
.tight .card {
  padding: 6px 14px 7px;
}

.tight .who {
  height: 1.4em;
  font-size: calc(var(--name-px) * 1px);
  line-height: 1.4;
}

.tight .test {
  flex: none;
}

.tight .name {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tight .ss-badge {
  margin-right: 8px;
  vertical-align: middle;
}

.tight .message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  overflow: hidden;
  margin-top: 1px;
  font-size: calc(var(--message-px) * 1px);
  line-height: 1.25;
}

/* As tall as its line and no taller. */
.tight .ss-emote {
  height: 1.2em;
  vertical-align: top;
}
`,
  marquee: css`
html {
  --name-colour: color-mix(in srgb, var(--ss-main) 70%, #fff);
}
`,
  clean: css`
.card,
.tight .card {
  padding: 1px 0 2px 13px;
}

.name {
  letter-spacing: normal;
  text-transform: none;
}
`,
  neon: css`
.name {
  text-shadow: 0 0 9px var(--ss-main);
}

.ss-badge {
  text-shadow: none;
}

.tight .card {
  padding: 6px 13px 7px;
}
`,
  /** Stitched paper, with room under it for its edge. */
  cosy: css`
body {
  padding-bottom: 5px;
}

.card {
  border-radius: var(--ss-corners) var(--ss-corners) var(--ss-corners) min(5px, var(--ss-corners));
  padding: 11px 20px 13px;
  outline: 2px dashed var(--ss-border-colour);
  outline-offset: -7px;
}

.name {
  letter-spacing: normal;
  text-transform: none;
}

.tight .card {
  padding: 10px 17px;
  outline-offset: -6px;
}
`,
};
