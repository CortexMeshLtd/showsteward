/** Standing stone: chipped slabs of grey rock with chalked letters, moss and embers. What they are cut from is in parts.ts. */
import type { ThemeKinds } from "../theme-html.js";
import { ALERT } from "./alert.js";
import { EMOTE_COMBO, WHEEL } from "./bursts.js";
import { CHAT, CHAT_HIGHLIGHT } from "./chat.js";
import { COUNTER, GOAL, LATEST_DONATION, LATEST_FOLLOWER } from "./figures.js";
import { EVENT_LIST, LEADERBOARD, STREAM_TOPS } from "./lists.js";
import { HYPE_TRAIN, POLL, PREDICTION } from "./live.js";
import { GIVEAWAY_CARD, HEIST_CARD } from "./names.js";
import { NOW_PLAYING } from "./now-playing.js";
import { NAME_TAG, REPLAY, SOUND_ALERT, SOUNDS } from "./over-stream.js";
import { COUNTDOWN, END_CREDITS, IMAGE, NEXT_STREAM, TEXT_LABEL } from "./screens.js";

export const STANDING_STONE: ThemeKinds = {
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
};
