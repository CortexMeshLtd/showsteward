/** Chat, a strip of paint for each line with the three stripes at its start, and a chat highlight. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOX, CARD, COLOURS } from "./parts.js";

/** The name in the viewer's colour, made as deep as the paint needs (as `--deep` is), and a badge whose picture isn't in. */
const NAME = css`
.name {
  color: rgb(
    from color-mix(in lab, lab(from var(--name-colour) min(l, 36) a b), lab(from var(--ss-card-text) 100 0 0 / clamp(0, (l - 50) * 9, 1)))
      r g b / 1
  );
}

img.ss-badge {
  height: 1em;
  margin-right: 0.25em;
  vertical-align: -0.13em;
}

span.ss-badge {
  margin-right: 0.4em;
  padding: 0.05em 0.55em;
  border-radius: 0.6em 0;
  font: 500 0.68em/1.4 var(--ss-font);
  letter-spacing: 0.02em;
  vertical-align: 0.14em;
  color: var(--cream);
  background: var(--ink);
}

span.ss-host {
  color: var(--on-one);
  background: var(--one);
}

img.ss-emote {
  height: 1.2em;
  vertical-align: -0.28em;
}

.say {
  font-style: normal;
  font-weight: 500;
}

/* "/me" */
.action .say {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="chat">
  <div class="line" each="message"><span class="source">{source}</span> <b class="fu name">{name}</b> <span class="say">{message}</span></div>
</div>`,
  css: css`${COLOURS}${NAME}
.chat {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: flex-start;
  gap: 4px;
  height: 100%;
  padding: 3px 3px 5px;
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
  max-width: 100%;
  padding: 2px 18px 4px 21px;
  font: italic 600 21px/1.25 var(--ss-font);
  color: var(--ink);
  text-shadow: var(--ss-text-shadow);
  background: var(--edge), var(--ss-card);
  border: var(--ss-border);
  border-radius: 0 var(--ss-corners) var(--ss-corners) 0;
  box-shadow: var(--ss-shadow);
  overflow-wrap: break-word;
  animation: in 0.3s ease-out backwards;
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
    transform: translateX(-60px);
  }
}

.leaving {
  transform: translateX(-60px);
}

.name {
  font-size: 19px;
  line-height: 1.3;
}

/* Whose chat it came from, in Twitch's shared chat. */
.source {
  margin-right: 3px;
  padding: 0 9px 1px;
  border-radius: 9px 0;
  font-size: 18px;
  font-weight: 500;
  font-style: normal;
  color: var(--cream);
  background: var(--soft);
}

.source:empty {
  display: none;
}

.source > * {
  margin-right: 0.3em;
}
`,
};

export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card">
  <i class="st"></i>
  <div class="who"><b class="fu name">{name}</b><span class="test">{test}</span></div>
  <div class="message say">{message}</div>
</div>`,
  css: css`${BOX}${CARD}${NAME}
body {
  align-items: flex-end;
}

/* Its words are measured to fit, so they are made larger one by one, and not the card. */
.card {
  max-width: min(100%, 580px * max(1, var(--ss-size)));
  max-height: 100%;
  padding: 0.3em 1.3em 0.5em 2.4em;
  overflow: hidden;
  font-size: calc(27px * var(--ss-size));
  border-radius: 0 calc(var(--ss-corners) * 1.7) calc(var(--ss-corners) * 1.7) 0;
  zoom: 1;
}

.st {
  position: absolute;
  top: 0;
  bottom: 0;
  left: -0.7em;
  width: 2.3em;
  background: linear-gradient(90deg, var(--stripes));
  transform: skewX(-10deg);
}

/* Wiped in behind its stripes. */
.coming .card {
  animation: wipe 0.4s cubic-bezier(0.3, 0.8, 0.4, 1) both;
}

.coming .st {
  animation: tow 0.6s ease-out both;
}

.going .card {
  animation: off 0.4s ease-in both;
}

@keyframes wipe {
  from {
    clip-path: inset(-20px 100% -20px -20px);
  }

  to {
    clip-path: inset(-20px);
  }
}

@keyframes tow {
  from {
    transform: translateX(16em) skewX(-10deg);
  }
}

@keyframes off {
  from {
    clip-path: inset(-20px);
  }

  to {
    clip-path: inset(-20px -20px -20px 100%);
  }
}

.who {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.4em;
  font-size: 0.9em;
  line-height: 1.35;
}

.name {
  min-width: 0;
  padding-right: 0.15em;
  overflow: hidden;
  white-space: nowrap;
}

.test {
  font-size: 0.72em;
}

.message {
  position: relative;
  overflow-wrap: anywhere;
  line-height: 1.25;
}

.long .message {
  font-size: 0.85em;
}

.tight .card {
  padding-block: 0.15em 0.2em;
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
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
  line-height: 1.2;
}

.tight .ss-emote {
  height: 1.15em;
  vertical-align: top;
}
`,
};
