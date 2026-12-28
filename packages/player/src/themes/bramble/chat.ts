/** Chat, each line in a hollow of its own; and one message held on the screen under a bough. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOUGH, COMES, eyes, sprig, TEST, WOOD } from "./parts.js";

const NAMED = css`
/* Whose badge it is, until Twitch's picture of it is in. */
span.ss-badge {
  padding: 0 7px 1px;
  border-radius: 3px 9px;
  font: 700 0.6em/1.35 var(--ss-x-label);
  letter-spacing: 0;
  color: #fff;
  background: var(--stem);
}

.name {
  color: color-mix(in srgb, var(--name-colour) 62%, var(--ss-card-text));
}

/* "/me" */
.action .message {
  font-style: italic;
}
`;

export const CHAT: ThemeHtml = {
  html: html`<div class="line hole" each="message"><span class="source">{source}</span><b class="name jo">{name}</b> <span class="message">{message}</span></div>`,
  css: css`${WOOD}
body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: flex-end;
  gap: 4px;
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
  --glow-at: 0% 0%;
  --glow-by: 100%;
  --glow-to: 50%;
  --round: 0.89;
  flex: none;
  max-width: 100%;
  padding: 1px 16px 5px 14px;
  overflow-wrap: anywhere;
  text-align: var(--ss-align);
  zoom: var(--ss-size);
  animation: in 0.5s ease-out backwards;
}

/* Every other leaf is the other way round. */
.line:nth-child(even)::before {
  border-radius: calc(var(--ss-corners) * var(--round)) min(3px, var(--ss-corners)) calc(var(--ss-corners) * var(--round)) min(3px, var(--ss-corners));
}

@container style(--ss-align: right) {
  .line {
    --glow-at: 100% 0%;
  }
}

@keyframes in {
  from {
    opacity: 0;
  }
}

.name {
  font-size: 27px;
  line-height: 1;
}
${NAMED}
/* A line from another channel in Twitch's shared chat says whose. */
.source {
  margin-right: 7px;
  padding: 0 8px 1px;
  border-radius: 3px 9px;
  font: 700 17px/1.3 var(--ss-x-label);
  color: color-mix(in srgb, var(--ss-x-second) 80%, var(--ss-card-text));
  background: color-mix(in srgb, var(--ss-x-glow) 80%, var(--ss-fill-bottom));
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
  html: html`<div class="card hole">
  ${BOUGH}${sprig("look", 60, 30, eyes(30, 14, 10))}
  <div class="who"><span class="name jo">{name}</span><span class="test">{test}</span></div>
  <div class="message">{message}</div>
</div>`,
  css: css`${WOOD}${COMES}${TEST}
body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: 24px 0 0 10px;
}

.card {
  --glow-at: 30% 0%;
  --glow-by: 100%;
  --round: 1.5;
  min-width: min(330px, 100%);
  max-width: 100%;
  max-height: 100%;
  padding: 20px 28px 18px 26px;
}

.bough {
  top: -24px;
  left: -10px;
}

.look {
  top: 12px;
  right: 24px;
  animation: blink 4s steps(1) infinite;
}

@keyframes blink {
  0%,
  90%,
  96% {
    opacity: 1;
  }

  93% {
    opacity: 0;
  }
}

.who {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-right: 74px;
  font-size: calc(36px * var(--ss-size));
  line-height: 1.15;
  white-space: nowrap;
}
${NAMED}
.message {
  font-size: calc(31px * var(--ss-size));
  line-height: 1.22;
  overflow-wrap: anywhere;
}

.long .message {
  font-size: calc(26px * var(--ss-size));
}

/* There is no room for it: the words at the sizes they fit at. */
.tight .card {
  padding: 14px 18px 8px;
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
