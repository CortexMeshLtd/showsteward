/** The chat box: a card for each line, the newest at the bottom or the top. A bubble of paper in Cosy, bare words in Clean. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";

export const ROLE_BADGES = css`
/* Whose badge it is, until Twitch's picture of it is in. */
.ss-badge {
  font-style: normal;
}

span.ss-host {
  background: var(--ss-main);
  color: #1a0a12;
}

span.ss-mod {
  background: #1f6f43;
  color: #d8ffe8;
}

span.ss-vip {
  background: #8a2c6b;
  color: #ffe1f3;
}

span.ss-sub {
  background: #4b3a9a;
  color: #e7e1ff;
}
`;

export const CHAT: ClassicHtml = {
  html: html`<div class="line" each="message"><span class="source">{source}</span><span class="name">{name}</span> <span class="message">{message}</span></div>`,
  css: css`
body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 4px;
  box-sizing: border-box;
  font: 400 calc(32px * var(--ss-size)) / 1.25 var(--ss-font);
  color: var(--ss-card-text);
  text-align: var(--ss-align);
  text-shadow: var(--ss-text-shadow);
}

body[data-newest="top"] {
  justify-content: flex-start;
}

/* A line is as wide as its words, at the side the chat is set to. */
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

.line {
  position: relative;
  flex: none;
  box-sizing: border-box;
  max-width: min(100%, 27em);
  padding: 3px 11px 4px;
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  overflow-wrap: anywhere;
  animation: come 220ms ease-out backwards;
  transition: transform 600ms ease;
}

/* A picture you can see through is a layer of its own, so the words over it stay solid. */
@container not style(--ss-card-opacity: 1) {
  .line {
    isolation: isolate;
    background: none;
  }

  .line::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--ss-card);
    opacity: var(--ss-card-opacity);
  }
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-28px);
  }
}

.leaving {
  transform: translateX(-11px);
}

.name {
  font-weight: 800;
  color: var(--name-colour);
}

/* "/me" */
.action .message {
  font-style: italic;
}

${ROLE_BADGES}
img.ss-badge {
  margin-right: 0.35em;
}

/* A line from another channel in Twitch's shared chat says whose. */
.source {
  display: inline-flex;
  align-items: center;
  gap: 0.3em;
  margin-right: 0.4em;
  padding: 0.05em 0.45em 0.05em 0.1em;
  border-radius: 1em;
  font-size: 0.72em;
  font-weight: 700;
  vertical-align: 0.15em;
  background: #312c3a;
  color: #e7e1f0;
}

.source:empty {
  display: none;
}

span.ss-badge {
  font-size: 0.72em;
  vertical-align: 0.1em;
}

.ss-channel {
  border-radius: 50%;
}
`,
  /** A thick edge down the left, and the names in capitals. */
  marquee: css`
.line {
  border-left: max(5px, var(--ss-border-width)) solid var(--ss-main);
}

html {
  --name-colour: color-mix(in srgb, var(--ss-main) 70%, #fff);
}

.name {
  font-size: 0.9em;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

/* As big as they are beside words that aren't drawn smaller. */
span.ss-badge {
  font-size: 0.8em;
}

img.ss-badge {
  height: 1.167em;
  margin-right: 0.389em;
  vertical-align: -0.167em;
}
`,
  clean: css`
.line {
  padding: 0;
}
`,
  /** Darkest where the line starts, over a bright edge. */
  neon: css`
body {
  font-style: italic;
  font-weight: 700;
}

.line {
  isolation: isolate;
  background: none;
  border-bottom: max(2px, var(--ss-border-width)) solid var(--ss-main);
}

.line::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--ss-card);
  opacity: var(--ss-card-opacity);
  mask: linear-gradient(90deg, #000, #0000003c);
}

.name {
  text-shadow: 0 0 9px currentColor;
  text-transform: uppercase;
}

.ss-badge {
  text-shadow: none;
}
`,
  /** Paper speech bubbles, with room under the last for its edge. */
  cosy: css`
body {
  gap: 7px;
  padding-bottom: 4px;
}

.line {
  border-radius: var(--ss-corners) var(--ss-corners) var(--ss-corners) min(4px, var(--ss-corners));
}
`,
};
