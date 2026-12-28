/** Chat, a board for each line with the name on a plate in the viewer's colour, and a chat highlight. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX, COLOURS } from "./parts.js";

/** The name's plate, and the words on it for a badge whose picture isn't in. */
const NAME = css`
.name {
  color: var(--ink);
  background: var(--bevel), color-mix(in srgb, var(--name-colour) 72%, var(--plate));
}

img.ss-badge {
  height: 1em;
  margin-right: 0.25em;
  vertical-align: -0.13em;
}

span.ss-badge {
  margin-right: 0.45em;
  padding: 0.05em 0.4em 0.1em;
  border-radius: 0;
  font-size: 0.72em;
  letter-spacing: 0.03em;
  vertical-align: 0.1em;
  color: var(--plate);
  background: var(--ink);
}

span.ss-host {
  color: var(--on-accent);
  background: var(--ss-accent);
}

img.ss-emote {
  height: 1.2em;
  vertical-align: -0.28em;
}

/* "/me" */
.action .say {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="chat">
  <div class="line" each="message"><span class="pl source">{source}</span><b class="pl name">{name}</b><span class="say">{message}</span></div>
</div>`,
  css: css`${COLOURS}${NAME}
.chat {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: 3px;
  height: 100%;
  zoom: var(--ss-size);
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

.line {
  position: relative;
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 0 9px;
  max-width: 100%;
  padding: 4px 13px 5px 4px;
  font: 700 24px/1.15 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
  background: var(--lip), var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  overflow-wrap: break-word;
  animation: in 0.25s ease-out backwards;
  transition: transform 0.6s ease-in;
}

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

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(-40px);
  }
}

.leaving {
  transform: translateX(-40px);
}

.name,
.source {
  flex: none;
  max-width: 100%;
  padding: 0 9px 1px;
}

/* Beside the name while its longest word has room there, and under it otherwise. */
.say {
  flex: 1 1 min-content;
  min-width: 0;
  max-width: 100%;
  font-weight: 600;
}

/* Whose chat it came from, in Twitch's shared chat. */
.source {
  margin-right: -5px;
  color: var(--soft);
  background: var(--rail);
}

.source > * {
  margin-right: 0.3em;
}
`,
};

export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card">
  <div class="who"><b class="name"><span class="as">{name}</span></b><span class="pl ye test">{test}</span></div>
  <div class="message say">{message}</div>
</div>`,
  css: css`${BOX}${BOARD}${NAME}
body {
  align-items: flex-end;
}

/* Its words are measured to fit, so they are made larger one by one, and not the card. */
.card {
  --from: -96px;
  max-width: min(100%, 560px * max(1, var(--ss-size)));
  max-height: 100%;
  overflow: hidden;
  font-size: calc(30px * var(--ss-size));
  zoom: 1;
}

@container style(--ss-align: right) {
  .card {
    --from: 96px;
  }
}

.coming .card {
  animation: in 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.coming .who {
  animation: in 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) 0.12s both;
}

.going .card {
  animation: go 0.4s ease-in both;
}

@keyframes in {
  from {
    opacity: 0;
    transform: translateX(var(--from));
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(60px);
  }
}

.who {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 0.87em;
}

.name {
  min-width: 0;
  padding: 0.04em 0.45em 0.1em;
  overflow: hidden;
  border-radius: calc(var(--ss-corners) * 0.6);
  white-space: nowrap;
}

.test {
  font-size: 0.75em;
  line-height: 1.3;
}

.message {
  padding: 0.3em 0.4em 0.24em 0.3em;
  overflow-wrap: anywhere;
  line-height: 1.18;
}

.long .message {
  font-size: 0.84em;
}

.tight .who {
  font-size: calc(var(--name-px) * 1px);
}

.tight .name {
  text-overflow: ellipsis;
}

.tight .message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  padding: 0;
  margin: 0.2em 0.4em 0 0.3em;
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
}

.tight .ss-emote {
  height: 1.15em;
  vertical-align: top;
}
`,
};
