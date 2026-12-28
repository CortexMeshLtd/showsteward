/** The chat, a tab with who it is beside a plate with what they say; and one message held up on a big plate. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, PLATE, WORDS } from "./parts.js";

/** Names in any colour, light enough to be read on a black tab. */
const NAMES = css`
.name {
  color: oklch(from color-mix(in srgb, var(--name-colour) 72%, #fff) max(l, 0.74) c h);
}

html {
  --name-colour: var(--ss-x-brass);
}

/* Whose badge it is, until Twitch's picture of it is in. */
span.ss-badge {
  margin-right: 6px;
  border-radius: 0;
  color: var(--ss-x-tab);
  background: var(--ss-x-brass);
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="chat">
  <div class="line" each="message"><b class="who"><span class="source">{source}</span><span class="name">{name}</span></b><span class="plate foot say">{message}</span></div>
</div>`,
  css: css`${box()}${PLATE}${WORDS}${NAMES}
body {
  padding: 0;
}

.chat {
  zoom: var(--k);
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 5px;
  overflow: hidden;
  padding-bottom: 2px;
  font: 700 21px/1.25 var(--ss-font);
}

[data-newest="top"] .chat {
  justify-content: flex-start;
}

@container style(--ss-align: center) {
  .chat {
    align-items: center;
  }
}

@container style(--ss-align: right) {
  .chat {
    align-items: flex-end;
  }
}

/* With no room beside a long name, what they say goes under it. */
.line {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  max-width: 100%;
  overflow-wrap: anywhere;
  filter: drop-shadow(var(--ss-shadow));
  animation: come 0.2s ease-out backwards;
  transition: transform 0.6s ease;
}

.leaving {
  transform: translateX(-11px);
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-20px);
  }
}

.who {
  max-width: 100%;
  padding: 4px 9px;
  background: var(--tab);
}

.say {
  flex: 1 1 170px;
  max-width: max-content;
  min-width: 0;
  padding: 4px 16px 4px 15px;
}

/* "/me" */
.action .say {
  font-style: italic;
}

.say .ss-emote {
  height: 1.2em;
}

/* A line from another channel in Twitch's shared chat says whose. */
.source {
  margin-right: 7px;
  padding-right: 7px;
  font-size: 17px;
  color: var(--on-tab);
  border-right: 2px solid var(--brass);
}

.source:empty {
  display: none;
}

.source img.ss-channel {
  margin-right: 5px;
}
`,
};

export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card">
  <div class="who"><span class="name">{name}</span><span class="test">{test}</span></div>
  <div class="plate say"><div class="message">{message}</div></div>
</div>`,
  css: css`${box("var(--ss-side)", "flex-end")}${PLATE}${WORDS}${NAMES}
html {
  --corner: min(var(--ss-corners) * 2, 40px);
}

body {
  padding: 0 0 3px;
}

/* Its sizes are measured to make long words fit, so they are written out and not zoomed. */
.card {
  --from: -60px;
  zoom: normal;
  max-height: 100%;
  font-size: calc(30px * var(--k));
  filter: drop-shadow(var(--ss-shadow));
}

@container style(--ss-align: right) {
  .card {
    --from: 60px;
  }
}

.coming .card {
  animation: come 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

.going .card {
  animation: go 0.4s ease-in forwards;
}

@keyframes come {
  0% {
    opacity: 0;
    transform: translateX(var(--from));
  }

  60% {
    opacity: 1;
    transform: translateX(5px);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(30px);
  }
}

.who {
  display: flex;
  align-items: center;
  gap: 0.5em;
  width: fit-content;
  max-width: 100%;
  padding: 0.2em 0.75em;
  font-size: 0.86em;
  background: var(--tab);
}

.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.say {
  max-width: 640px;
  padding: 0.5em 0.9em 0.6em 0.75em;
}

.say::before {
  border-left: 7px solid var(--ss-accent);
}

/* The font's letters are taller than most, and must not count as more than their line. */
.message {
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.action .message {
  font-style: italic;
}

.long .message {
  font-size: 0.85em;
}

/* There is no room for it: the words at the sizes they fit at. */
.tight .who {
  font-size: calc(var(--name-px) * 1px);
}

.tight .say {
  padding: 8px 20px 10px 18px;
}

.tight .message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
}

.tight .ss-emote {
  height: 1.2em;
  vertical-align: top;
}
`,
};
