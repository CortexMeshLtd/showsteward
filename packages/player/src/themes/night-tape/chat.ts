/** Chat, typed out a line at a time; and one message held on the screen, as when a tape is paused on it. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { NOISE, TAPE, TEST, TUBE } from "./parts.js";

const BADGES = css`
/* Whose badge it is, until Twitch's picture of it is in. */
span.ss-badge {
  padding: 0 5px;
  border-radius: 0;
  font-size: 0.76em;
  letter-spacing: 0;
  text-shadow: none;
  background: var(--ss-card-text);
  color: #101214;
}

.name {
  color: color-mix(in srgb, var(--name-colour) 72%, var(--ss-card-text));
}

/* "/me" */
.action .message {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="line bk" each="message"><span class="source">{source}</span><b class="name">{name}</b><i class="mark">&gt;</i> <span class="message">{message}</span></div>`,
  css: css`${TAPE}
body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 2px;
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
  max-width: 100%;
  padding: 0 11px 1px;
  overflow-wrap: anywhere;
  text-align: var(--ss-align);
  zoom: var(--ss-size);
  animation: type 0.3s steps(12) backwards;
}

@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.mark {
  color: color-mix(in srgb, var(--ss-card-text) 55%, transparent);
}

.action .mark {
  display: none;
}
${BADGES}
/* A line from another channel in Twitch's shared chat says whose. */
.source {
  margin-right: 8px;
  padding: 0 6px;
  font-size: 20px;
  text-shadow: none;
  background: var(--ss-x-screen);
}

.source:empty {
  display: none;
}

.ss-channel {
  margin-right: 5px;
}
`,
};

export const CHAT_HIGHLIGHT: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="noise"></div>
  <div class="who"><span class="name">{name}</span><span class="test">{test}</span></div>
  <div class="message">{message}</div>
</div>`,
  css: css`${TAPE}${TUBE}${NOISE}${TEST}
body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-side);
  box-sizing: border-box;
}

.card {
  max-width: 100%;
  max-height: 100%;
  overflow: hidden;
  padding: 26px 24px 16px;
}

.noise {
  position: absolute;
  top: 5px;
  right: 0;
  left: 0;
  height: 19px;
  opacity: 0.8;
}

.who {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: calc(30px * var(--ss-size));
  line-height: 1.2;
  white-space: nowrap;
}

.name::after {
  content: ">";
  color: color-mix(in srgb, var(--ss-card-text) 55%, transparent);
}
${BADGES}
.message {
  font-size: calc(38px * var(--ss-size));
  line-height: 1.12;
  overflow-wrap: anywhere;
}

.long .message {
  font-size: calc(30px * var(--ss-size));
}

/* There is no room for it: the words at the sizes they fit at. */
.tight .card {
  padding: 22px 16px 8px;
}

.tight .noise {
  top: 2px;
}

.tight .who {
  height: 1.25em;
  font-size: calc(var(--name-px) * 1px);
}

.tight .name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tight .message {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
  overflow: hidden;
  font-size: calc(var(--message-px) * 1px);
}

.tight .ss-emote {
  height: 1.1em;
  vertical-align: top;
}
`,
};
