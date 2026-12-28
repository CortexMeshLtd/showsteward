/**
 * Night tape: what a camcorder of the nineties writes on its picture. White letters on bars of black, their colours slipped
 * to the sides; numbers in yellow, a red record light, and ticks for a bar. What is big has the blue screen. parts.ts has
 * what all of it is made of; the settings are in protocol's themes/night-tape.ts.
 */
import type { ThemeKinds } from "../theme-html.js";
import { ALERT } from "./alert.js";
import { EMOTE_COMBO, END_CREDITS, IMAGE, WHEEL } from "./big.js";
import { CHAT, CHAT_HIGHLIGHT } from "./chat.js";
import { COUNTER } from "./counter.js";
import { GOAL } from "./goal.js";
import { HYPE_TRAIN } from "./hype-train.js";
import { LATEST_DONATION, LATEST_FOLLOWER } from "./latest.js";
import { EVENT_LIST, LEADERBOARD, STREAM_TOPS } from "./lists.js";
import { GIVEAWAY_CARD, HEIST_CARD } from "./names.js";
import { NOW_PLAYING } from "./now-playing.js";
import { POLL, PREDICTION } from "./polls.js";
import { NAME_TAG, REPLAY, SOUND_ALERT, SOUNDS } from "./small.js";
import { COUNTDOWN, NEXT_STREAM, TEXT_LABEL } from "./words.js";

export const NIGHT_TAPE: ThemeKinds = {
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
  alert: ALERT,
  "sound-alert": SOUND_ALERT,
  image: IMAGE,
  sounds: SOUNDS,
  wheel: WHEEL,
  "name-tag": NAME_TAG,
  replay: REPLAY,
  "emote-combo": EMOTE_COMBO,
};
