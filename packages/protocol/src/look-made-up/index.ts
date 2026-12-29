/** Each kind's made-up data for the Studio's preview (../look-steps.ts). Goal, counter, latest and chat have theirs elsewhere. */
import type { LookMadeUp } from "../look-steps.js";
import type { LookType } from "../widget-look-rules.js";
import { CARDS_MADE_UP } from "./cards.js";
import { END_CREDITS_MADE_UP } from "./end-credits.js";
import { EVENT_LIST_MADE_UP } from "./event-list.js";
import { IMAGE_MADE_UP, NAME_TAG_MADE_UP, REPLAY_MADE_UP, SOUNDS_MADE_UP } from "./media.js";
import { NOW_PLAYING_MADE_UP } from "./now-playing.js";
import { SOUND_ALERT_MADE_UP } from "./sound-alert.js";
import { TEXT_MADE_UP } from "./text.js";
import { COUNTDOWN_MADE_UP, NEXT_STREAM_MADE_UP } from "./times.js";
import { LEADERBOARD_MADE_UP, STREAM_TOPS_MADE_UP } from "./tops.js";
import { EMOTE_WALL_MADE_UP, WHEEL_MADE_UP } from "./wheel.js";
export { isLookCardType, type LookCardType } from "./cards.js";
export { SAMPLE_COVER_KEY } from "./now-playing.js";
export type { NameTagMadeUp, ReplayMadeUp } from "./media.js";
export type { SoundAlertMadeUp } from "./sound-alert.js";

export const LOOK_MADE_UP: Readonly<Partial<Record<LookType, LookMadeUp>>> = {
  ...CARDS_MADE_UP,
  "event-list": EVENT_LIST_MADE_UP,
  leaderboard: LEADERBOARD_MADE_UP,
  "stream-tops": STREAM_TOPS_MADE_UP,
  "now-playing": NOW_PLAYING_MADE_UP,
  "next-stream": NEXT_STREAM_MADE_UP,
  countdown: COUNTDOWN_MADE_UP,
  "text-label": TEXT_MADE_UP,
  "end-credits": END_CREDITS_MADE_UP,
  image: IMAGE_MADE_UP,
  wheel: WHEEL_MADE_UP,
  "emote-wall": EMOTE_WALL_MADE_UP,
  sounds: SOUNDS_MADE_UP,
  "sound-alert": SOUND_ALERT_MADE_UP,
  "name-tag": NAME_TAG_MADE_UP,
  replay: REPLAY_MADE_UP,
};
