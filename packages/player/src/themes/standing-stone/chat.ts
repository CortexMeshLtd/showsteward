/** Chat, a slab for each line, and one message on a slab of its own. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { COMES, STONE, TEST } from "./parts.js";

/** Whose badge it is, until Twitch's picture of it is in. */
const BADGES = css`
span.ss-badge {
  padding: 0.1em 0.45em;
  font-size: 0.7em;
  font-weight: 700;
  border-radius: 0;
  text-shadow: none;
  background: #15181a;
  color: #e6e8e0;
}

span.ss-host {
  background: var(--ember);
  color: #1b1208;
}

span.ss-mod {
  background: #24552f;
  color: #dcffe3;
}

span.ss-vip {
  background: #6d2553;
  color: #ffe1f3;
}

span.ss-sub {
  background: #3f3483;
  color: #e7e1ff;
}

/* "/me" */
.action .say {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="all">
  <div class="line stone" each="message"><span class="from">{source}</span><b class="name">{name}</b> <span class="say">{message}</span></div>
</div>`,
  css: css`${STONE}${BADGES}
.all {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: 5px;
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
  max-width: 100%;
  padding: 4px 20px 5px 16px;
  overflow-wrap: anywhere;
  text-shadow: 0 -1px 0 var(--carve);
  animation: come 0.3s ease-out backwards;
}

/* Smoother than the other slabs, as there is more to read. */
.line::before {
  background: linear-gradient(172deg, #ffffff2e, transparent 30%), var(--ss-card);
}

.line:nth-child(even) {
  clip-path: var(--chip-too);
}

.leaving {
  translate: 0 8px;
  transition: translate 0.7s ease-in;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}

[data-newest="top"] .line {
  animation-name: come-down;
}

@keyframes come-down {
  from {
    opacity: 0;
    transform: translateY(-24px);
  }
}

.name {
  color: color-mix(in srgb, var(--name-colour) 68%, #fff);
}

/* A line from another channel in Twitch's shared chat says whose. */
.from {
  margin-right: 8px;
  padding: 1px 9px 2px 6px;
  font-size: 17px;
  color: var(--soft);
  text-shadow: none;
  background: var(--groove);
}

.from:empty {
  display: none;
}

.ss-channel {
  margin-right: 5px;
  border-radius: 0;
}
`,
};

/** Its sizes are all in em, as its words may be made smaller to fit its box (.tight). */
export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="all stone">
  <div class="who">${filled("speech")}<b class="name">{name}</b><span class="test">{test}</span></div>
  <div class="say">{message}</div>
</div>`,
  css: css`${STONE}${BADGES}${TEST}${COMES}
html {
  --name-colour: var(--ember);
}

body {
  align-items: flex-end;
}

.all {
  max-width: min(100%, 24em);
  max-height: 100%;
  padding: 0.5em 1.1em 0.65em 0.9em;
  overflow: hidden;
  font-size: calc(26px * var(--ss-size));
  zoom: 1;
}

.who {
  display: flex;
  align-items: center;
  gap: 0.4em;
  font-size: 0.89em;
  line-height: 1.35;
  white-space: nowrap;
}

.who .ic {
  width: 0.95em;
  height: 0.95em;
}

.name {
  display: flex;
  align-items: center;
  gap: 0.35em;
  color: color-mix(in srgb, var(--name-colour) 68%, #fff);
}

.name .ss-badge {
  margin-right: 0;
}

.test {
  font-size: 0.65em;
  line-height: 1.4;
}

.say {
  margin-top: 0.1em;
  overflow-wrap: anywhere;
}

.long .say {
  font-size: 0.85em;
}

/* There is no room for it: less round the words, and the words at the sizes they fit at. */
.tight .all {
  max-width: 100%;
  padding: 8px 22px 9px 18px;
}

.tight .who {
  height: 1.4em;
  font-size: calc(var(--name-px) * 1px);
  line-height: 1.4;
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

.tight .say {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  margin-top: 2px;
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
}

.tight .ss-emote {
  height: 1.2em;
  vertical-align: top;
}
`,
};
