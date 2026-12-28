/**
 * Marquee, Clean, Neon and Cosy: one HTML for each widget, drawn from the theme's settings (../../../../protocol/src/overlay-themes.ts),
 * with each theme's own touches beside it. What a theme does to every card is in card-touches.ts.
 */
import type { ThemeKind, ThemeKinds } from "../theme-html.js";
import { ALERT } from "./alert.js";
import { BIG_CARD_TOUCHES, CARD_TOUCHES } from "./card-touches.js";
import type { ClassicHtml, ClassicTheme } from "./classic-html.js";
import { CHAT } from "./chat.js";
import { CHAT_HIGHLIGHT } from "./chat-highlight.js";
import { COUNTER } from "./counter.js";
import { EMOTE_COMBO } from "./emote-combo.js";
import { END_CREDITS } from "./end-credits.js";
import { EVENT_LIST } from "./event-list.js";
import { GIVEAWAY_CARD } from "./giveaway-card.js";
import { GOAL } from "./goal.js";
import { HEIST_CARD } from "./heist-card.js";
import { HYPE_TRAIN } from "./hype-train.js";
import { IMAGE } from "./image.js";
import { LATEST_DONATION, LATEST_FOLLOWER } from "./latest.js";
import { NAME_TAG } from "./name-tag.js";
import { NOW_PLAYING } from "./now-playing.js";
import { BIG_CARD, CARD } from "./parts.js";
import { POLL, PREDICTION } from "./polls.js";
import { REPLAY } from "./replay.js";
import { SOUND_ALERT } from "./sound-alert.js";
import { SOUNDS } from "./sounds.js";
import { TEXT_LABEL } from "./text-label.js";
import { COUNTDOWN, NEXT_STREAM } from "./times.js";
import { LEADERBOARD, STREAM_TOPS } from "./tops.js";
import { WHEEL } from "./wheel.js";

const KINDS = {
  goal: GOAL,
  counter: COUNTER,
  "latest-follower": LATEST_FOLLOWER,
  "latest-donation": LATEST_DONATION,
  chat: CHAT,
  poll: POLL,
  prediction: PREDICTION,
  "hype-train": HYPE_TRAIN,
  "chat-highlight": CHAT_HIGHLIGHT,
  "giveaway-card": GIVEAWAY_CARD,
  "heist-card": HEIST_CARD,
  "now-playing": NOW_PLAYING,
  "event-list": EVENT_LIST,
  leaderboard: LEADERBOARD,
  "stream-tops": STREAM_TOPS,
  "next-stream": NEXT_STREAM,
  countdown: COUNTDOWN,
  "text-label": TEXT_LABEL,
  "end-credits": END_CREDITS,
  image: IMAGE,
  wheel: WHEEL,
  "emote-combo": EMOTE_COMBO,
  alert: ALERT,
  "sound-alert": SOUND_ALERT,
  sounds: SOUNDS,
  "name-tag": NAME_TAG,
  replay: REPLAY,
} satisfies Record<ThemeKind, ClassicHtml>;

export function classic(theme: ClassicTheme): ThemeKinds {
  const made = (Object.entries(KINDS) as [ThemeKind, ClassicHtml][]).map(([kind, { html, css, copied, ...own }]) => {
    const parts = [css, css.includes(BIG_CARD) ? BIG_CARD_TOUCHES[theme] : css.includes(CARD) ? CARD_TOUCHES[theme] : "", own[theme] ?? ""];
    return [kind, { html, css: parts.filter(Boolean).join("\n"), ...(copied ? { copied } : {}) }];
  });
  return Object.fromEntries(made) as ThemeKinds;
}
