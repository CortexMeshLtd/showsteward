/**
 * The built-in looks as HTML and CSS, for "A copy of the built-in look" (S-O32), and "Almost empty". They draw what the
 * player's own widgets do in the theme's colours and the easy settings (packages/player/src/widgets, page/player.css); a
 * copy stays as it was made, so later changes to those never change a look.
 */
import type { AlertLookSet, LookContent, LookType } from "@showsteward/protocol";
import { ALERT_CARDS, ALERT_WORDS } from "./alert-cards.js";
import { CARD_LOOKS } from "./built-in-looks/cards.js";
import { END_CREDITS } from "./built-in-looks/end-credits.js";
import { EVENT_LIST } from "./built-in-looks/event-list.js";
import { NOW_PLAYING } from "./built-in-looks/now-playing.js";
import { BOX, card, label, pop } from "./built-in-looks/parts.js";
import { SOUND_ALERT } from "./built-in-looks/sound-alert.js";
import { TEXT } from "./built-in-looks/text.js";
import { COUNTDOWN, NEXT_STREAM } from "./built-in-looks/times.js";
import { LEADERBOARD, STREAM_TOPS } from "./built-in-looks/tops.js";

const latest = (second: string): { html: string; css: string } => ({
  html: `<div class="card">
  <div class="label">{label}</div>
  <div>${second}</div>
</div>`,
  css: `${BOX}

${card("\n  text-align: var(--ss-align);")}

${label(23)}

.new .card {
  animation: pop 0.9s ease-out;
}

${pop(1.06)}
`,
});

/** The kinds with a file of their own. */
const OF_THEIR_OWN = {
  "event-list": EVENT_LIST,
  leaderboard: LEADERBOARD,
  "stream-tops": STREAM_TOPS,
  "now-playing": NOW_PLAYING,
  "next-stream": NEXT_STREAM,
  countdown: COUNTDOWN,
  "text-label": TEXT,
  "end-credits": END_CREDITS,
  "sound-alert": SOUND_ALERT,
};

export const BUILT_IN_LOOKS: Readonly<Record<LookType, { readonly html: string; readonly css: string }>> = {
  alert: ALERT_CARDS.marquee,
  ...CARD_LOOKS,
  goal: {
    html: `<div class="card">
  <div class="row">
    <span class="name">{name}</span>
    <span class="amount">{amount} of {target}</span>
  </div>
  <div class="bar">
    <div class="fill"></div>
  </div>
</div>`,
    css: `${BOX}

${card("\n  width: 100%;")}

.row {
  display: flex;
  justify-content: space-between;
  gap: 19px;
}

.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.bar {
  height: 21px;
  margin-top: 12px;
  border-radius: 19px;
  overflow: hidden;
  background: #80808059;
}

.fill {
  height: 100%;
  width: calc(var(--percent) * 1%);
  border-radius: 19px;
  background: var(--ss-accent);
  transition: width 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
}
`,
  },
  counter: {
    html: `<div class="card">
  <div class="label">{name}</div>
  <div class="number">{amount}</div>
</div>`,
    css: `${BOX.replace("justify-content: var(--ss-align)", "justify-content: center").replace("padding: 46px", "padding: 24px")}

${card("\n  text-align: var(--ss-align);").replace("padding: 17px 31px", "padding: 19px 54px 25px")}

${label(27)}

.number {
  font-size: calc(96px * var(--ss-size));
  font-weight: 800;
  line-height: 1.05;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.new .number {
  animation: pop 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}

${pop(1.18)}
`,
  },
  "latest-follower": latest("{name}"),
  "latest-donation": latest("{name} · {amount}"),
  chat: {
    html: `<div class="chat">
  <div class="line" each="message">
    <span class="name">{name}</span>
    {message}
  </div>
</div>`,
    css: `.chat {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  gap: 13px;
  overflow: hidden;
  font: calc(32px * var(--ss-size)) / 1.35 var(--ss-font);
  color: var(--ss-card-text);
  text-align: var(--ss-align);
}

/* With "Newest at the top" the lines start from there. */
[data-newest="top"] .chat {
  justify-content: flex-start;
}

.line {
  flex: none;
  box-sizing: border-box;
  padding: 12px 23px;
  background: var(--ss-card);
  border-left: 9px solid var(--ss-accent);
  border-radius: 8px;
  overflow-wrap: anywhere;
  animation: come 220ms ease-out backwards;
}

.name {
  font-size: 0.9em;
  font-weight: 800;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--name-colour);
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-28px);
  }
}
`,
  },
  ...OF_THEIR_OWN,
};

const EMPTY_HTML: Readonly<Record<LookType, string>> = {
  goal: "<p>{name}</p>\n<p>{amount} of {target}</p>",
  counter: "<p>{name}</p>\n<p>{amount}</p>",
  "latest-follower": "<p>{name}</p>",
  "latest-donation": "<p>{name}</p>\n<p>{amount}</p>",
  chat: '<p each="message">{name}: {message}</p>',
  poll: CARD_LOOKS.poll.empty,
  prediction: CARD_LOOKS.prediction.empty,
  "hype-train": CARD_LOOKS["hype-train"].empty,
  "chat-highlight": CARD_LOOKS["chat-highlight"].empty,
  "giveaway-card": CARD_LOOKS["giveaway-card"].empty,
  "heist-card": CARD_LOOKS["heist-card"].empty,
  "event-list": EVENT_LIST.empty,
  leaderboard: LEADERBOARD.empty,
  "stream-tops": STREAM_TOPS.empty,
  "now-playing": NOW_PLAYING.empty,
  "next-stream": NEXT_STREAM.empty,
  countdown: COUNTDOWN.empty,
  "text-label": TEXT.empty,
  "end-credits": END_CREDITS.empty,
  "sound-alert": SOUND_ALERT.empty,
  alert: ALERT_WORDS.html,
};
const EMPTY_CSS = "p {\n  margin: 0;\n  color: #fff;\n  font: 32px serif;\n}\n";

/** `set`: for alerts, whose card. */
export const builtInLook = (type: LookType, set: AlertLookSet = "marquee"): LookContent => ({
  ...(type === "alert" ? ALERT_CARDS[set] : BUILT_IN_LOOKS[type]),
  files: [],
});
export const emptyLook = (type: LookType): LookContent => ({ html: EMPTY_HTML[type], css: type === "alert" ? ALERT_WORDS.css : EMPTY_CSS, files: [] });
