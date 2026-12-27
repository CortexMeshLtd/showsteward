/**
 * The Hype train bar (O-19, decision record 40): shown only while a Twitch hype train runs, with
 * its level, how far to the next level, and the time left. Settings in S-O18.
 *
 * The Core puts the train into the `train` prop (packages/protocol/src/polls.ts) from Twitch's own
 * numbers and takes it away when the train ends (the end alert, O-20, then plays). Here:
 *   - "Hype Train", a small label for a shared train or a special kind (Golden Kappa: a gold bar),
 *     and "3:42 left", counting down to Twitch's end time;
 *   - "Level 3", and the bar filled with the progress towards the next level;
 *   - the line under the bar ("Under the bar"): "62% of the way to level 4" and the top cheerer
 *     and top gifter; for a shared train who it is shared with; for a Golden Kappa train what
 *     viewers can win. Names are never cut short (lessons 70, 71): when the line doesn't fit, the
 *     tops go under the progress, and the top gifter under the top cheerer, each whole;
 *   - for 3 seconds after a new level (`levelUpAt`) the level number pulses in the accent colour
 *     and the line says "Level 4 reached".
 * Every string goes in as text.
 */
import {
  hypeTrainKindLabel,
  hypeTrainOnStreamSchema,
  parseHypeTrainWidgetSettings,
  type HypeTrainOnStream,
  type HypeTrainWidgetSettings,
  type Result,
} from "@showsteward/protocol";
import { clockWords, el, mountLiveCard, testTag, untilNextSecond, type LiveCardView } from "./live-card.js";
import { parseLook, type OverlayLook } from "./look.js";
import { classesOf, secondsOf, type CardNow } from "./on-show.js";
import type { RawProps, WidgetDefinition } from "./types.js";

export interface HypeTrainProps extends HypeTrainWidgetSettings {
  readonly look: OverlayLook;
  readonly train: HypeTrainOnStream | null;
}

/** How long a new level shows on the bar. */
export const HYPE_LEVEL_UP_MS = 3_000;

export function parseHypeTrainProps(raw: RawProps): Result<HypeTrainProps> {
  const look = parseLook(raw);
  if (!look.ok) return look;
  const { train: rawTrain, ...rest } = raw;
  const settings = parseHypeTrainWidgetSettings(rest);
  if (!settings.ok) return settings;
  let train: HypeTrainOnStream | null = null;
  if (rawTrain !== undefined && rawTrain !== null) {
    const parsed = hypeTrainOnStreamSchema.safeParse(rawTrain);
    if (!parsed.success) return { ok: false, error: "train must be a hype train as the Core sends it" };
    train = parsed.data;
  }
  return { ok: true, value: { ...settings.value, look: look.value, train } };
}

/** "Kettle_Kat", "Kettle_Kat and Rookwood_live", "a, b and c". */
function names(list: readonly string[]): string {
  if (list.length <= 1) return list.join("");
  return `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`;
}

/** How far through the level, a whole percentage from 0 to 100. */
export function hypePercent(train: Pick<HypeTrainOnStream, "progress" | "goal">): number {
  if (train.goal <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((train.progress / train.goal) * 100)));
}

const isUp = (train: HypeTrainOnStream, now: number): boolean => train.levelUpAt !== null && now >= train.levelUpAt && now - train.levelUpAt < HYPE_LEVEL_UP_MS;

/**
 * The line under the bar, left and right: null for no line. `pieces` are the right part's pieces, each kept whole when
 * the line has to wrap ("Top bits tin_can_tom", "top subs alexplays"); joined with " · " they are `right`. `tops`: whether
 * those are the top cheerer and top gifter.
 */
export function hypeLine(p: HypeTrainProps, now: number): { left: string; right: string; pieces: string[]; tops?: true } | null {
  const t = p.train!;
  if (p.under === "nothing") return null;
  const pct = hypePercent(t);
  const next = t.level + 1;
  const far = `${pct}% of the way to level ${next}`;
  const one = (left: string, right: string) => ({ left, right, pieces: right ? [right] : [] });
  if (p.under === "progress") return one(isUp(t, now) ? `Level ${t.level} reached` : far, "");
  const short = `${pct}% to level ${next}`;
  const pieces = [t.topBits ? `Top bits ${t.topBits}` : "", t.topSubs ? `${t.topBits ? "top" : "Top"} subs ${t.topSubs}` : ""].filter(Boolean);
  const tops = { right: pieces.join(" · "), pieces, tops: true as const };
  if (isUp(t, now)) return { left: `Level ${t.level} reached`, ...tops };
  if (p.sayShared && t.sharedWith.length > 0) return one(`With ${names(t.sharedWith)}`, short);
  if (p.labelSpecial && t.kind === "golden_kappa") return one("Viewers can win the Golden Kappa emote", short);
  return { left: far, ...tops };
}

const hypeView: LiveCardView<HypeTrainProps> = {
  className: "ss-hype",
  key: (p) => (p.train ? `${p.train.id}\n${p.train.test ? "t" : ""}` : null),
  nextTick(p, now) {
    const t = p.train;
    if (!t) return null;
    const waits: number[] = [];
    if (p.showTimeLeft && t.endsAt !== null) {
      const tick = untilNextSecond(t.endsAt, now);
      if (tick !== null) waits.push(tick);
    }
    if (isUp(t, now)) waits.push(t.levelUpAt! + HYPE_LEVEL_UP_MS - now);
    return waits.length ? Math.max(1, Math.min(...waits)) : null;
  },
  build(doc, p, now) {
    const t = p.train!;
    const card = el(doc, "div", "ss-card ss-live__card ss-hype__card");
    const gold = p.labelSpecial && t.kind === "golden_kappa";
    card.classList.toggle("is-gold", gold);
    card.classList.toggle("is-up", isUp(t, now));
    const top = el(doc, "div", "ss-hype__top");
    top.append(el(doc, "span", "ss-card__label ss-live__label ss-hype__lab", "Hype Train"));
    if (p.sayShared && t.sharedWith.length > 0) top.append(el(doc, "span", "ss-hype__kind", "Shared"));
    const special = p.labelSpecial ? hypeTrainKindLabel(t.kind) : null;
    if (special) top.append(el(doc, "span", "ss-hype__kind", special));
    if (t.test) top.append(testTag(doc));
    if (p.showTimeLeft && t.endsAt !== null) top.append(el(doc, "span", "ss-hype__left", `${clockWords(t.endsAt - now)} left`));
    const level = el(doc, "div", "ss-hype__top ss-hype__level");
    level.append(el(doc, "span", "ss-hype__lv", `Level ${t.level}`));
    const bar = el(doc, "div", "ss-live__bar ss-hype__bar");
    const fill = el(doc, "i", "ss-live__fill");
    fill.style.setProperty("--ss-live-p", `${hypePercent(t)}%`);
    bar.append(fill);
    card.append(top, level, bar);
    const line = hypeLine(p, now);
    if (line) {
      const sub = el(doc, "div", "ss-hype__sub");
      sub.append(el(doc, "span", "ss-hype__sub-left", line.left));
      if (line.right) {
        // Each piece stays whole; the line wraps between them, never inside a name (lessons 70, 71).
        const right = el(doc, "span", "ss-hype__sub-right");
        line.pieces.forEach((piece, i) => {
          if (i > 0) right.append(doc.createTextNode(" "));
          right.append(el(doc, "span", "ss-hype__piece", i < line.pieces.length - 1 ? `${piece} ·` : piece));
        });
        sub.append(right);
      }
      card.append(sub);
    }
    return card;
  },
  look(p, now) {
    const t = p.train!;
    const line = hypeLine(p, now);
    const left = p.showTimeLeft && t.endsAt !== null ? t.endsAt - now : null;
    const percent = hypePercent(t);
    return {
      texts: {
        level: String(t.level),
        next: String(t.level + 1),
        time: left === null ? "" : clockWords(left),
        kind: (p.labelSpecial && hypeTrainKindLabel(t.kind)) || "",
        line: line?.left ?? "",
        more: line?.right ?? "",
        bits: (line?.tops && t.topBits) || "",
        subs: (line?.tops && t.topSubs) || "",
        test: t.test ? "Test" : "",
      },
      vars: { "--percent": percent, "--seconds": left === null ? 0 : secondsOf(left) },
      classes: classesOf({
        "level-up": isUp(t, now),
        shared: p.sayShared && t.sharedWith.length > 0,
        golden: p.labelSpecial && t.kind === "golden_kappa",
      }),
      newness: `${t.level} ${percent}`,
      size: p.textSize === 100 ? null : p.textSize / 100,
      align: "left",
    };
  },
};

export const hypeTrainNow = (props: HypeTrainProps, now: number): CardNow => hypeView.look(props, now);

export const hypeTrain: WidgetDefinition<HypeTrainProps> = {
  type: "hype-train",
  props: parseHypeTrainProps,
  mount: (ctx, props) => mountLiveCard(ctx, props, hypeView),
};
