/** Heritage stripes: seventies rally paint, three stripes on cream, round numbers and a small coupé. */
import type { ThemeKinds } from "../theme-html.js";
import { ALERT } from "./alert.js";
import { CHAT, CHAT_HIGHLIGHT } from "./chat.js";
import { END_CREDITS } from "./end-credits.js";
import { HYPE_TRAIN } from "./hype-train.js";
import { EVENT_LIST, LEADERBOARD, STREAM_TOPS } from "./lists.js";
import { GIVEAWAY_CARD, HEIST_CARD } from "./names.js";
import { NOW_PLAYING } from "./now-playing.js";
import { NAME_TAG, REPLAY, SOUND_ALERT, SOUNDS } from "./over-stream.js";
import { POLL, PREDICTION } from "./polls.js";
import { COUNTDOWN, COUNTER, GOAL, IMAGE, LATEST_DONATION, LATEST_FOLLOWER, NEXT_STREAM, TEXT_LABEL } from "./small.js";
import { EMOTE_COMBO, WHEEL } from "./wheel.js";

export const HERITAGE_STRIPES: ThemeKinds = {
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
  "event-list": EVENT_LIST,
  leaderboard: LEADERBOARD,
  "stream-tops": STREAM_TOPS,
  "now-playing": NOW_PLAYING,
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
};
