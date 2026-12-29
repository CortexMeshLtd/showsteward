/**
 * What a widget's own look is told (decision 72), from the same settings and live values the built-in one is drawn from,
 * so both always say the same thing. The names are LOOK_KINDS' (packages/protocol/src/widget-look-rules.ts).
 */
import { endCreditsSeconds, isLookType, type LookType, type Result } from "@showsteward/protocol";
import { chatNow, parseChatProps } from "../widgets/chat.js";
import { parseCounterProps } from "../widgets/counter.js";
import { formatGoalAmount, parseGoalProps } from "../widgets/goal.js";
import { latestDonation, latestFollower } from "../widgets/latest.js";
import { parseCountdownProps } from "../widgets/countdown.js";
import { parseEndCreditsProps } from "../widgets/end-credits.js";
import { parseEmoteWallProps, sampleWallNow } from "../widgets/emote-wall.js";
import { parseEventListProps } from "../widgets/event-list.js";
import { imageNow, parseImageProps } from "../widgets/image.js";
import { parseLeaderboardProps } from "../widgets/leaderboard.js";
import { parseNextStreamProps } from "../widgets/next-stream.js";
import { parseNowPlayingProps } from "../widgets/now-playing.js";
import { parseSoundsProps, soundsNow } from "../widgets/sounds.js";
import { parseStreamTopsProps } from "../widgets/stream-tops.js";
import { parseTextLabelProps } from "../widgets/text-label.js";
import { parseWheelProps, wheelStands } from "../widgets/wheel.js";
import { nameTagNow, parseNameTagSample } from "../animation/name-tags.js";
import { parseReplaySample, replaySampleNow } from "../animation/replay.js";
import { parseSoundAlertSample, soundAlertNow } from "../sounds/small-alert.js";
import type { RawProps } from "../widgets/types.js";
import { CARDS_NOW } from "./kinds/cards.js";
import { endCreditsNow } from "./kinds/end-credits.js";
import { eventListNow } from "./kinds/event-list.js";
import { nowPlayingNow } from "./kinds/now-playing.js";
import { textNow } from "./kinds/text.js";
import { countdownNow, nextStreamNow } from "./kinds/times.js";
import { leaderboardNow, streamTopsNow } from "./kinds/tops.js";
import type { LookNow } from "./look-now.js";
export type { LookNow } from "./look-now.js";

const goal = (raw: RawProps): LookNow | null => {
  const props = parseGoalProps(raw);
  if (!props.ok) return null;
  const { label, current, target, currency, unit, reachedLabel, hidden, noTarget, align } = props.value;
  if (hidden) return null;
  const share = noTarget ? 0 : Math.min(1, current / target);
  const withUnit = (value: number) => `${formatGoalAmount(value, currency)}${unit ? ` ${unit}` : ""}`;
  return {
    texts: {
      name: label,
      amount: formatGoalAmount(current, currency),
      target: noTarget ? "" : withUnit(target),
      left: noTarget ? "" : withUnit(Math.max(0, target - current)),
      reached: share >= 1 ? reachedLabel : "",
    },
    vars: { "--percent": Math.round(share * 1000) / 10 },
    classes: share >= 1 ? ["reached"] : noTarget ? ["no-goal"] : [],
    newness: null,
    size: null,
    align,
    // Its setting is for its words. Until it is set, the card is at the side of the stream its box is on.
    ...(raw.align ? {} : { bySide: true as const }),
    // A charity campaign with no goal set has nothing to fill, and "£412 of" is no way to say so.
    ...(noTarget ? { onlyTheme: true as const } : {}),
  };
};

const counter = (raw: RawProps): LookNow | null => {
  const props = parseCounterProps(raw);
  if (!props.ok || props.value.value === null) return null;
  const { label, value, fontSize, textAlign, align, valign } = props.value;
  return {
    texts: { name: label, amount: value.toLocaleString("en-GB") },
    vars: {},
    classes: [...(align === "center" ? [] : [`at-${align}`]), ...(valign === "middle" ? [] : [`at-${valign}`])],
    newness: String(value),
    size: fontSize === 96 ? null : fontSize / 96,
    align: textAlign,
  };
};

const latest =
  (widget: typeof latestFollower) =>
  (raw: RawProps): LookNow | null => {
    const props = widget.props!(raw);
    if (!props.ok || props.value.name === null) return null;
    const { label, name, amount, align } = props.value;
    return { texts: { label, name, amount: amount ?? "" }, vars: {}, classes: [], newness: `${name}\n${amount ?? ""}`, size: null, align };
  };

/** For a kind with a file of its own: read as the widget reads it, then told as it would draw it. */
const from =
  <P>(parse: (raw: RawProps) => Result<P>, say: (props: P, now: number) => LookNow | null) =>
  (raw: RawProps, now: number): LookNow | null => {
    const props = parse(raw);
    return props.ok ? say(props.value, now) : null;
  };

const VALUES: Readonly<Record<LookType, (raw: RawProps, now: number) => LookNow | null>> = {
  goal,
  counter,
  "latest-follower": latest(latestFollower),
  "latest-donation": latest(latestDonation),
  chat: from(parseChatProps, chatNow),
  ...CARDS_NOW,
  "event-list": from(parseEventListProps, (p) => eventListNow(p)),
  leaderboard: from(parseLeaderboardProps, (p, now) => leaderboardNow(p, p.board, now)),
  "stream-tops": from(parseStreamTopsProps, (p) => streamTopsNow(p)),
  // On stream these two tell their own look, as only they know where they are and how far they have got.
  "now-playing": from(parseNowPlayingProps, ({ playing, textSize, at }, now) =>
    playing && (playing.until === null || playing.until > now) ? nowPlayingNow(playing, textSize, at ?? { side: "right", edge: "bottom" }) : null,
  ),
  "end-credits": from(parseEndCreditsProps, (p, now) =>
    endCreditsNow(p, now, { run: 0, rolled: p.from >= endCreditsSeconds(p.credits, p) ? null : 0, still: false }),
  ),
  "next-stream": from(parseNextStreamProps, nextStreamNow),
  countdown: from(parseCountdownProps, countdownNow),
  "text-label": from(parseTextLabelProps, textNow),
  // An alert has no settings to be drawn from: protocol's alertCardNow.
  alert: () => null,
  // Only the Studio's preview has it in its settings: on stream it comes with the sound (sounds/alert-spot.ts).
  "sound-alert": (raw) => {
    const sample = parseSoundAlertSample(raw.soundSample);
    return sample && soundAlertNow(sample);
  },
  // On stream each of these tells its own look too, as only it knows what is on show; here it is as the previews have it.
  image: from(parseImageProps, (p) => imageNow(p)),
  wheel: from(parseWheelProps, wheelStands),
  "emote-wall": from(parseEmoteWallProps, sampleWallNow),
  sounds: from(parseSoundsProps, (p) => soundsNow(p)),
  "name-tag": (raw) => {
    const sample = parseNameTagSample(raw.tagSample);
    return sample && nameTagNow(sample);
  },
  replay: (raw) => {
    const sample = parseReplaySample(raw.replaySample);
    return sample && replaySampleNow(sample);
  },
};

/** Null: there is nothing to say now, so the built-in look shows, which then draws nothing or knows what to say instead. */
export const lookNow = (type: string, raw: RawProps, now = Date.now()): LookNow | null => (isLookType(type) ? VALUES[type](raw, now) : null);
