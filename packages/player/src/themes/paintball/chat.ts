/** The chat, a pill for every line with a drop of paint at its corner; and one message held up on a big one. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, inkOn, PILL, WORDS } from "./parts.js";

/** Names in any colour, light enough to be read on the dark pill. */
const NAMES = css`
.name {
  font-family: var(--ss-x-big);
  color: oklch(from color-mix(in srgb, var(--name-colour) 75%, #fff) max(l, 0.74) c h);
}

html {
  --name-colour: var(--ss-accent);
}

/* Whose badge it is, until Twitch's picture of it is in. */
span.ss-badge {
  margin-right: 6px;
  color: ${inkOn("var(--second)")};
  background: var(--second);
  border-radius: 9px;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="chat">
  <div class="line pill" each="message"><i class="drop"></i><span class="source">{source}</span><b class="name">{name}</b> <span class="say">{message}</span></div>
</div>`,
  css: css`${box()}${PILL}${WORDS}${NAMES}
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
  padding: 2px 2px 2px 7px;
  font: 800 21px/1.25 var(--ss-font);
  color: var(--ss-card-text);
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
  --thick: 0.92;
  flex: none;
  max-width: 100%;
  padding: 4px 15px 5px 19px;
  overflow-wrap: anywhere;
  filter: drop-shadow(var(--ss-shadow));
  animation: come 0.25s ease-out backwards;
  transition: transform 0.6s ease;
}

.leaving {
  transform: translateX(-11px);
}

@keyframes come {
  from {
    opacity: 0;
    transform: scale(0.7);
    transform-origin: 0 50%;
  }
}

.name {
  display: inline-block;
  max-width: 100%;
}

.drop {
  position: absolute;
  top: 8px;
  left: -7px;
  width: 18px;
  height: 18px;
  background: var(--paint);
  border-radius: 50% 50% 50% 8%;
}

.line:nth-child(3n + 2) .drop {
  background: var(--second);
}

.line:nth-child(3n) .drop {
  background: var(--third);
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
  margin-right: 8px;
  padding: 1px 9px;
  font-size: 16px;
  color: var(--quiet);
  background: var(--glass);
  border-radius: 10px;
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
  <div class="pill say">
    <div class="who"><i class="mark hd"><svg viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS.heart}"></path></svg>“</i><span class="name">{name}</span><span class="test">{test}</span></div>
    <div class="message">{message}</div>
  </div>
</div>`,
  css: css`${box("var(--ss-side)", "flex-end")}${PILL}${WORDS}${NAMES}
body {
  padding: 0 0 3px;
}

/* Its sizes are measured to make long words fit, so they are written out and not zoomed. */
.card {
  zoom: normal;
  max-height: 100%;
  font-size: calc(30px * var(--k));
  transform-origin: 20% 100%;
}

.coming .card {
  animation: splat 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) backwards;
}

.going .card {
  animation: run 0.4s ease-in forwards;
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}

@keyframes run {
  to {
    opacity: 0;
    transform: translateY(40px) scaleY(1.3);
  }
}

/* It is what somebody said: a quotation mark on a splash. */
.mark {
  position: relative;
  flex: none;
  width: 1.3em;
  height: 1.3em;
  font-size: 1.1em;
  line-height: 1.75;
  text-align: center;
  color: ${inkOn("var(--paint)")};
}

.mark svg {
  position: absolute;
  inset: -0.35em;
  z-index: -1;
  width: 2em;
  height: 2em;
  fill: var(--paint);
}

.say {
  --r: calc(var(--ss-corners) * 1.4);
  max-width: 640px;
  padding: 0.4em 1em 0.55em;
}

.who {
  display: flex;
  align-items: center;
  gap: 0.5em;
  font-size: 0.92em;
}

.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The font's letters are taller than most, and must not count as more than their line. */
.message {
  line-height: 1.4;
  text-wrap: pretty;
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
  padding: 6px 22px 10px;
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
