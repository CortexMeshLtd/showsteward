/**
 * The built-in look of the chat highlight, as HTML and CSS (packages/player/src/widgets/chat-highlight.ts). Its `.tight`
 * rules are the built-in card's own `.is-tight` ones, which the sizes are worked out for (chat-highlight-fit.ts there).
 */
import { cardCss } from "./card-parts.js";
import type { BuiltIn } from "./parts.js";

export const CHAT_HIGHLIGHT: BuiltIn = {
  html: `<div class="card">
  <div class="who">
    <div class="bubble"></div>
    <span class="name">{name}</span>
    <span class="test">{test}</span>
  </div>
  <div class="message">{message}</div>
</div>`,
  css: `${cardCss(44, "\n  width: fit-content;\n  max-width: 100%;\n  max-height: 100%;\n  overflow: hidden;")}

/* At the bottom of its spot, on the side nearer the edge of the stream. */
body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-align);
  padding: 0;
}

.who {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 0.77em;
  font-weight: 800;
}

.bubble {
  flex: none;
  box-sizing: border-box;
  width: 0.78em;
  height: 0.62em;
  border: 0.12em solid var(--ss-accent);
  border-radius: 0.18em 0.18em 0.18em 0;
}

.name {
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--name-colour);
}

.test {
  font-size: 0.6em;
}

.message {
  margin-top: 10px;
  line-height: 1.35;
}

.action .message {
  font-style: italic;
}

.long .message {
  font-size: 0.77em;
}

/* The box has no room for it: smaller, with less round it, and "…" where even that is too long. */
.tight .card {
  padding: 14px 24px 16px;
}

.tight .who {
  height: 1.4em;
  font-size: calc(var(--name-px) * 1px);
  line-height: 1.4;
  white-space: nowrap;
}

.tight .name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.tight .test {
  flex: none;
}

.tight .message {
  display: -webkit-box;
  overflow: hidden;
  margin-top: 4px;
  font-size: calc(var(--message-px) * 1px);
  line-height: 1.25;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: var(--message-lines);
}

.tight .message img {
  height: 1.2em;
  vertical-align: top;
}
`,
  empty: "<p>{name}</p>\n<p>{message}</p>",
};
