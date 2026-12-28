/** Chat, two panes for each line, and one message in a window of its own. The name's pane takes the viewer's own colour. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { COMES, GLASS, TEST } from "./parts.js";

/** `of`: what the viewer's colour is on, once there is one. Without, every name has the sun. */
const name = (of: string): string => css`
.name {
  color: var(--ink);
  background:
    radial-gradient(ellipse at 30% 0%, #ffffff40, transparent 60%),
    linear-gradient(120deg, var(--sun), var(--dusk));
}

${of}[style*="--name-colour"] .name {
  color: var(--ss-card-text);
  background:
    radial-gradient(ellipse at 30% 0%, #ffffff40, transparent 60%),
    color-mix(in srgb, var(--name-colour) 42%, #0b0716);
}
`;

const BADGES = css`

/* Whose badge it is, until Twitch's picture of it is in. */
span.ss-badge {
  margin-right: 0.35em;
  padding: 0.05em 0.45em 0.1em;
  font-size: 0.75em;
  letter-spacing: 0;
  border-radius: 0;
  background: var(--ink);
  color: #fff;
}

span.ss-host {
  background: var(--ray);
  color: var(--ink);
}

span.ss-mod {
  background: #0d5c3c;
}

span.ss-vip {
  background: #8b1a55;
}

span.ss-sub {
  background: #4b2f9c;
}

/* "/me" */
.action .say {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="all">
  <div class="line" each="message"><span class="from">{source}</span><b class="name">{name}</b><span class="say glass">{message}</span></div>
</div>`,
  css: css`${GLASS}${name(".line")}${BADGES}
body {
  padding: 0;
}

.all {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  width: 100%;
  height: 100%;
  overflow: hidden;
}

[data-newest="top"] .all {
  justify-content: flex-start;
}

@container style(--ss-align: center) {
  .all {
    align-items: center;
  }
}

@container style(--ss-align: right) {
  .all {
    align-items: flex-end;
  }
}

.line {
  flex: none;
  display: flex;
  max-width: 100%;
  margin-top: calc(var(--w) * -1);
  overflow: hidden;
  border: var(--w) solid var(--lead);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  animation: come 0.4s ease-out backwards;
}

.line:first-child {
  margin-top: 0;
}

.name,
.say,
.from {
  padding: 4px 11px;
}

.name {
  flex: none;
  max-width: 55%;
  border-right: var(--w) solid var(--lead);
  overflow-wrap: anywhere;
}

.say {
  padding: 4px 13px;
  overflow-wrap: anywhere;
}

/* Blue, purple and green in turn. It is the place that has a colour, so a full window stands still while the words go up it. */
body:not([data-newest="top"]) .line:nth-child(3n + 2) .say::before,
[data-newest="top"] .line:nth-last-child(3n + 2) .say::before {
  background: var(--light), var(--purple);
}

body:not([data-newest="top"]) .line:nth-child(3n) .say::before,
[data-newest="top"] .line:nth-last-child(3n) .say::before {
  background: var(--light), var(--green);
}

.leaving {
  opacity: 0;
  transition: opacity 0.7s ease-in;
}

/* A line from another channel in Twitch's shared chat says whose. */
.from {
  flex: none;
  font-size: 18px;
  color: var(--ink);
  background: linear-gradient(120deg, var(--ray), var(--sun));
  border-right: var(--w) solid var(--lead);
}

.from:empty {
  display: none;
}

.ss-channel {
  margin-right: 5px;
}

@keyframes come {
  from {
    opacity: 0;
  }
}
`,
};

/** Its sizes are all in em, as its words may be made smaller to fit its box (.tight). */
export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="who"><span class="pane sun icon">${filled("speech")}</span><b class="pane name">{name}</b><span class="test">{test}</span></div>
  <div class="pane say glass">{message}</div>
</div>`,
  css: css`${GLASS}${name("body")}${BADGES}${TEST}${COMES}
body {
  align-items: flex-end;
}

.all {
  max-width: min(100%, 24em);
  max-height: 100%;
  font-size: calc(26px * var(--ss-size));
  zoom: 1;
}

.who {
  display: flex;
  align-items: stretch;
  font-size: 0.92em;
  line-height: 1.55;
  white-space: nowrap;
  background: var(--night);
  border-bottom: var(--w) solid var(--lead);
}

.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 1.9em;
}

.icon .ic {
  width: 0.95em;
  height: 0.95em;
}

.name {
  flex: 1;
  padding: 0 0.6em;
  border-left: var(--w) solid var(--lead);
}

.who .test {
  align-self: center;
  margin: 0 0.6em;
  font-size: 0.65em;
  line-height: 1.4;
}

.say {
  padding: 0.3em 0.75em 0.45em;
  overflow-wrap: anywhere;
}

.long .say {
  font-size: 0.88em;
}

/* There is no room for it: less round the words, and the words at the sizes they fit at. */
.tight .all {
  max-width: 100%;
}

.tight .who {
  height: calc(1.45em + var(--w));
  font-size: calc(var(--name-px) * 1px);
  line-height: 1.45;
}

.tight .name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tight .ss-badge {
  vertical-align: middle;
}

.tight .say {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  padding: 4px 14px 6px;
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
}

.tight .ss-emote {
  height: 1.2em;
  vertical-align: top;
}
`,
};
