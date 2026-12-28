/** Blueprint: white pencil on blue paper, with title blocks, parts lists and dimension lines (docs/v2/mockups/genre-themes/cosy.js, "Cosy B"). */
import type { ThemeKinds } from "../theme-html.js";
import { ALERT, SOUND_ALERT } from "./alerts.js";
import { CHAT, CHAT_HIGHLIGHT } from "./chat.js";
import { NAME_TAG, REPLAY, SOUNDS } from "./clips.js";
import { END_CREDITS } from "./end-credits.js";
import { GIVEAWAY_CARD, HEIST_CARD } from "./games.js";
import { EVENT_LIST, LEADERBOARD, STREAM_TOPS } from "./lists.js";
import { NOW_PLAYING } from "./now-playing.js";
import { COUNTER, GOAL, LATEST_DONATION, LATEST_FOLLOWER } from "./small.js";
import { HYPE_TRAIN, POLL, PREDICTION } from "./votes.js";
import { EMOTE_COMBO, WHEEL } from "./wheel.js";
import { COUNTDOWN, IMAGE, NEXT_STREAM, TEXT_LABEL } from "./words.js";

export const BLUEPRINT: ThemeKinds = {
  goal: GOAL,
  counter: COUNTER,
  "latest-follower": LATEST_FOLLOWER,
  "latest-donation": LATEST_DONATION,
  chat: CHAT,
  "chat-highlight": CHAT_HIGHLIGHT,
  poll: POLL,
  prediction: PREDICTION,
  "hype-train": HYPE_TRAIN,
  "giveaway-card": GIVEAWAY_CARD,
  "heist-card": HEIST_CARD,
  "event-list": EVENT_LIST,
  leaderboard: LEADERBOARD,
  "stream-tops": STREAM_TOPS,
  "now-playing": NOW_PLAYING,
  "next-stream": NEXT_STREAM,
  countdown: COUNTDOWN,
  "text-label": TEXT_LABEL,
  image: IMAGE,
  "end-credits": END_CREDITS,
  wheel: WHEEL,
  "emote-combo": EMOTE_COMBO,
  alert: ALERT,
  "sound-alert": SOUND_ALERT,
  sounds: SOUNDS,
  "name-tag": NAME_TAG,
  replay: REPLAY,
};
