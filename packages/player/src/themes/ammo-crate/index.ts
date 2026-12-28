/** Ammo crate: sprayed letters on painted steel plates, with black tabs and belts of rounds. */
import type { ThemeKinds } from "../theme-html.js";
import { ALERT, SOUND_ALERT } from "./alert.js";
import { GIVEAWAY_CARD, HEIST_CARD, HYPE_TRAIN, POLL, PREDICTION } from "./cards.js";
import { CHAT, CHAT_HIGHLIGHT } from "./chat.js";
import { GOAL } from "./goal.js";
import { EVENT_LIST, LEADERBOARD, STREAM_TOPS } from "./lists.js";
import { NOW_PLAYING } from "./now-playing.js";
import { NAME_TAG, REPLAY, SOUNDS } from "./over.js";
import { COUNTDOWN, COUNTER, IMAGE, LATEST_DONATION, LATEST_FOLLOWER, NEXT_STREAM, TEXT_LABEL } from "./small.js";
import { EMOTE_COMBO, END_CREDITS, WHEEL } from "./stage.js";

export const AMMO_CRATE: ThemeKinds = {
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
