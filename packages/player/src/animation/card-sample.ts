/**
 * A made-up alert on the Studio's preview (decision 72, S-O67): an alerts stage's `cardSample`, which only the preview's page
 * is ever sent. It is drawn as an alert on stream is, by the same animation player and the same closed frame, but it can be
 * stopped at any moment, and a look that changes is drawn at the moment the one before it had got to.
 *
 * The animation and the look each keep their own time from where they are put, as they do on stream. It has no sound, and
 * comes in by the animation itself whichever side the layout has alerts enter from.
 */
import {
  ALERT_STAGE,
  alertCardNow,
  cardSampleSchema,
  EXIT_MARKER,
  ownWayIn,
  parseAnimationPlay,
  type AnimationDocument,
  type CardSample,
} from "@showsteward/protocol";
import type { CardAsk, CardNow, CardRun, CardStage, CardTimes } from "../looks/alert-cards.js";
import { cardGroup, cardSays, cardScale, cardSize, cardTimes } from "./card-look.js";
import type { AnimationLibrary } from "./library.js";
import type { AnimationPlayback, PlayAnimationOptions } from "./player.js";

/** From the Core; anything else is no made-up alert. */
export function parseCardSample(raw: unknown): CardSample | null {
  if (raw === undefined) return null;
  const sample = cardSampleSchema.safeParse(raw).data;
  return sample && parseAnimationPlay(sample.play).ok ? sample : null;
}

const documentOf = ({ play }: CardSample, library: AnimationLibrary): AnimationDocument | undefined => play.document ?? library.get(play.animation);
const nowOf = ({ play, alert, values, variation }: CardSample, doc: AnimationDocument): CardNow =>
  cardSays(doc, { alert, values, variation }, play.text, play.variables);

/** The other alerts the look is tried as. Each is as long as it would be, and comes in as the one on show does. */
const triesOf = ({ tries, look }: CardSample, { inMs, outMs }: CardTimes): CardAsk["tries"] =>
  tries?.flatMap(({ alert, values, title, main, second, lengthMs }) =>
    alert === null
      ? []
      : [
          {
            kind: alert,
            now: alertCardNow({ alert, values }, { title, main, second, variation: null }),
            times: { lengthMs, stays: false, ...ownWayIn(look?.ownWay ?? { inMs, outMs }, lengthMs) },
          },
        ],
  );

export interface CardBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** Where a look's card rests on a stage of ALERT_STAGE, which the Studio's close-up is of. Null for an animation with no card. */
export function cardBox(doc: Pick<AnimationDocument, "layers" | "stage">): CardBox | null {
  const group = cardGroup(doc);
  if (!group) return null;
  const { width, height } = cardSize(cardScale(doc, group));
  const fit = Math.min(ALERT_STAGE.width / doc.stage.width, ALERT_STAGE.height / doc.stage.height);
  const across = (ALERT_STAGE.width - doc.stage.width * fit) / 2;
  const down = (ALERT_STAGE.height - doc.stage.height * fit) / 2;
  return {
    x: across + (group.x - group.anchor[0] * width) * fit,
    y: down + (group.y - group.anchor[1] * height) * fit,
    width: width * fit,
    height: height * fit,
  };
}

/** What the look is told of a made-up alert, when its moments are, and where its card is: for the Studio's Values tab, time line and close-up. */
export function cardSampleNow(raw: unknown, library: AnimationLibrary): (CardNow & CardTimes & { readonly box: CardBox | null }) | null {
  const sample = parseCardSample(raw);
  const doc = sample && documentOf(sample, library);
  return doc ? { ...nowOf(sample, doc), ...cardTimes(doc, sample.play.durationMs, false, "animation", sample.look?.ownWay), box: cardBox(doc) } : null;
}

/**
 * Plays an alert of `lengthMs` on from `at` ms into it, waiting at the exit marker as it does on stream. What it returns
 * lets go of the wait, for whatever moves the animation next.
 */
export function playOn(
  playback: Pick<AnimationPlayback, "play" | "seek" | "holdAt">,
  doc: Pick<AnimationDocument, "durationMs" | "markers">,
  lengthMs: number,
  at: number,
  later: (run: () => void, ms: number) => () => void,
): () => void {
  const exit = doc.markers.find((m) => m.name === EXIT_MARKER)?.t;
  const leaves = exit === undefined || lengthMs === doc.durationMs ? 0 : Math.max(0, lengthMs - (doc.durationMs - exit));
  if (exit === undefined || at >= leaves) {
    playback.play();
    return () => undefined;
  }
  const letGo = playback.holdAt(exit);
  const stopWait = later(() => {
    letGo();
    playback.seek(exit);
    playback.play();
  }, leaves - at);
  if (at < exit) playback.play();
  return () => {
    letGo();
    stopWait();
  };
}

/** Where the animation is, `at` ms into an alert of `lengthMs`: it waits at its exit marker, or goes there early (fitLength). */
export function animationTime(doc: Pick<AnimationDocument, "durationMs" | "markers">, lengthMs: number, at: number): number {
  const exit = doc.markers.find((m) => m.name === EXIT_MARKER)?.t;
  if (exit === undefined || lengthMs === doc.durationMs) return Math.min(at, doc.durationMs);
  const leaves = Math.max(0, lengthMs - (doc.durationMs - exit));
  return at < leaves ? Math.min(at, exit) : Math.min(doc.durationMs, exit + at - leaves);
}

export interface CardSampleDeps {
  readonly cards: CardStage | null;
  readonly library: () => AnimationLibrary;
  /** Plays the document on the stage, paused, as the stage draws every alert. */
  readonly draw: (sample: CardSample, doc: AnimationDocument, look: PlayAnimationOptions["look"]) => AnimationPlayback;
  readonly steady: () => number;
  readonly later: (run: () => void, ms: number) => () => void;
}

export interface CardSampleStage {
  /** `style`: what else it is drawn with, in words that differ when it does. */
  set(sample: CardSample | null, style: string): void;
  /** Its look has become ready, or couldn't. */
  heard(): void;
  remove(): void;
}

interface Drawn {
  readonly key: string;
  readonly sample: CardSample;
  readonly doc: AnimationDocument;
  readonly times: CardTimes;
  readonly playback: AnimationPlayback;
  /** Null: the theme's card is there. */
  readonly look: CardRun | null;
  /** Its look was taken off it: when that is ready again, the alert is drawn again. */
  lost: boolean;
  stop: () => void;
}

export function mountCardSample({ cards, library, draw, steady, later }: CardSampleDeps): CardSampleStage {
  let wanted: { readonly sample: CardSample; readonly key: string } | null = null;
  let drawn: Drawn | null = null;
  let plays = 0;
  /** Where the time line is: `at` when it was put there, and whether it has gone on since. */
  let line = { turn: -1, at: 0, playing: false, since: 0 };
  const now = (lengthMs: number): number => Math.min(lengthMs, line.at + (line.playing ? steady() - line.since : 0));

  const clear = (it: Drawn | null): void => {
    it?.stop();
    it?.playback.stop();
    it?.look?.end();
  };

  /** Puts what is drawn where the time line is, and on from there or not. */
  function go(it: Drawn): void {
    const { playback, doc, look } = it;
    const { lengthMs } = it.times;
    it.stop();
    const at = now(lengthMs);
    const playing = line.playing && at < lengthMs;
    line = { ...line, at, since: steady() };
    playback.pause();
    playback.seek(animationTime(doc, lengthMs, at));
    playback.seekCard(at, !playing);
    look?.seek(at, !playing);
    if (!playing) return;
    const stop = playOn(playback, doc, lengthMs, at, later);
    it.stop = () => {
      stop();
      it.stop = () => undefined;
    };
  }

  function redraw(): void {
    if (!wanted) return;
    const { sample, key } = wanted;
    const doc = documentOf(sample, library());
    if (!doc) return;
    const state = sample.look && cards && cardGroup(doc) ? cards.state(sample.look) : "no";
    if (state === "waiting") return;
    const own = state === "ready";
    const drawing = `${key} ${own}`;
    if (drawn?.key === drawing && !drawn.lost) return;
    const before = drawn;
    let lost = false;
    // The frame it has may be the one that is wanted.
    before?.look?.end();
    const times = cardTimes(doc, sample.play.durationMs, false, "animation", own ? sample.look?.ownWay : undefined);
    const look =
      own && sample.look
        ? (cards?.take({
            play: `sample-${++plays}`,
            look: sample.look,
            now: nowOf(sample, doc),
            times,
            kind: sample.alert ?? "",
            tries: triesOf(sample, times),
            more: false,
            takeOver(atOnce) {
              playback.uncover(atOnce);
              if (drawn?.look === look) drawn.lost = true;
              else lost = true;
            },
          }) ?? null)
        : null;
    const playback: AnimationPlayback = draw(sample, doc, look ? { place: look.place, still: sample.look?.ownWay !== undefined } : undefined);
    const it: Drawn = { key: drawing, sample, doc, times, playback, look, lost, stop: () => undefined };
    drawn = it;
    const start = (): void => {
      clear(before);
      if (drawn !== it) return;
      look?.begin(now(times.lengthMs));
      go(it);
    };
    if (playback.loading()) void playback.ready.then(start);
    else start();
  }

  return {
    set(sample, style) {
      if (!sample) {
        clear(drawn);
        wanted = drawn = null;
        return;
      }
      const { at, playing, turn, tries: _tries, ...what } = sample;
      wanted = { sample, key: JSON.stringify([what, style]) };
      const moved = turn !== line.turn;
      if (moved) line = { turn, at, playing, since: steady() };
      const was = drawn;
      redraw();
      if (moved && drawn && drawn === was) go(drawn);
    },
    heard: redraw,
    remove() {
      clear(drawn);
      wanted = drawn = null;
    },
  };
}
