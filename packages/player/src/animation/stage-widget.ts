/**
 * The animation stage widget: plays library animations sent by the Core as
 * "overlay.animation.play" events. It follows the Core's lanes (S-18): in a lane set to "One at a
 * time" (the default) plays show one at a time, in the order they arrive (O-01: "Alerts queue and
 * play one at a time, so a burst of follows never overlaps"). A play marked `together` comes from a
 * lane set to "Together", where the Core already lets several play at once: it starts straight
 * away, on top of anything showing, and holds nothing up. Every play is a layer of its own, with
 * its own sound and timing, and is stopped, hidden and muted on its own.
 *
 * Props: `lane`, "alerts" (default) or "effects". A play event for the other lane is ignored, so a
 * layout can have one stage for alerts and one for effects. `nameTag` (default true) and `look`
 * (default "marquee"): O-05 and O-06's name tag. A play that names who started it ("tin_can_tom
 * used !hype", "Rookwood redeemed Hydrate!") shows a small tag in the bottom left corner, drawn by the
 * theme's HTML (kind "name-tag"), for as long as it plays; the animation keeps its own look. nameTag off: no tag.
 *
 * An alert from a built-in theme's set has its card drawn by that theme's HTML too (theme-card.ts), from what the
 * Core sends with the play (`card`) and in the page's own colours and fonts where the page is in that theme.
 *
 * "overlay.animation.stop" ends the play with that id now (or drops it from the queue). A play
 * that carries its document (the streamer's own animation, or an unsaved one sent as a test) plays
 * that; otherwise the animation is looked up in the library by id, and one that is not there is
 * skipped. A play marked `first` (S-A12's test) goes ahead of anything waiting, after the one
 * showing. When the latest state says alerts are muted (S-A09, D-20), sounds set to "Stay silent", and
 * the play's own sound, do not play; muting while one plays stops them at once, and unmuting brings
 * them in where they would be. While nothing plays the widget does no
 * work: the player asks for frames only while particles are on show.
 *
 * A play may give new words for some text layers (an alert's lines), a length (S-10 "Set a time")
 * and a sound. A different length uses the document's "exit" marker: shorter, the play jumps to it
 * early; longer, it holds there until it is time to go. Without the marker it plays its own length
 * (the Core stops a shorter one at its time). The sound plays from the start, on its own clock
 * beside the animation (playSound), through the page's audio graph; its file comes from the asset
 * store at /assets/<id>.
 *
 * An animation that stays until it is hidden (`untilHidden`, S-A02 Lower third), played for its own
 * length, plays to its "exit" marker and holds there until "overlay.animation.hide" for its id; then
 * it plays its way out from the marker (hidden before it got there, it jumps to the marker) and
 * ends as usual. Once it holds, it steps aside: it stays on screen while the lane plays what comes
 * next (a lower third never holds up the alerts behind it; the Core frees the lane then too). A
 * hide or a stop still reaches it there. A hide for a waiting play drops it. What is held is state,
 * not only an event: as the page connects, the Core says which plays stay on screen
 * ("overlay.animation.held") and sends each ("overlay.animation.resume"). One held here that is not
 * named leaves, and one that is not here is shown at its marker. After ANIMATION_HOLD_MAX_MS a held
 * play leaves by itself, whether or not there is a Core to say so. A play given a length is timed as above. A `together` play that holds simply holds: it never held the lane up.
 *
 * S-O03 (the Alerts widget): `entrance` "left", "right" or "top" brings each play on the alerts lane in
 * from that side of the stage's box, over ALERT_ENTRANCE_MS, on top of the animation's own entrance
 * (player.css `.ss-anim[data-enter]`); "animation" (default) leaves it to the animation. It starts when
 * the play really starts playing; a play carried on from another layout, or shown again at its marker
 * as a page connects, is already on screen and does not come in again. `durationMs`, the layout's
 * "How long they show", is checked here but read by the Core, which sends each play's length
 * (alertLengthMs), so the page and the Core's timing of the lane never disagree.
 *
 * A play with `countdownTo` counts its {ad_left} down to that moment by the page's clock, on a timer
 * once a second (decision record 49). One that stays until it is hidden leaves then, at zero.
 *
 * "overlay.sound.play" (a rule's "Play a sound on its own", S-17) plays one sound with nothing on
 * screen, on the stage whose lane is the sound's bus, so it plays once on a page and on that
 * bus's volume. Sounds do not wait for the lane's animations (the Core's Sounds lane spaces them)
 * and stay silent while alert sounds are muted. "overlay.sound.stop" ends one now.
 *
 * `plays`: "all" (default), or on a page that changes layout with the scene (layout.ts) "animations"
 * for a layout's own stages and "sounds" for the two unseen ones that play the sounds on their own and
 * the readings in every layout.
 *
 * The effects stage also plays an instant replay ("overlay.replay.play", O-14: replay.ts), full
 * screen, with the alerts stage kept in front of it while it shows. The first alerts stage on the
 * page plays Read aloud's readings ("overlay.read_aloud.play", decision record 40: read-aloud.ts).
 * The same stage plays a sound from Sounds ("overlay.sounds.play", decision record 66:
 * sounds/sounds-player.ts), and an alerts stage that shows animations (the Alerts element) shows its
 * small alert in the corner the play names (O-30, sounds/alert-spot.ts).
 */
import {
  ALERT_ENTRANCE_MS,
  ANIMATION_FEED_EVENTS,
  ANIMATION_FORMAT,
  ANIMATION_HOLD_MAX_MS,
  ANIMATION_LANES,
  ANIMATION_VERSION,
  COUNTDOWN_VARIABLE,
  EXIT_MARKER,
  fail,
  ok,
  parseAnimationHeld,
  parseAnimationHide,
  parseAnimationPlay,
  parseAnimationStop,
  parseAlertWidgetSettings,
  parseAnimationWords,
  parseSoundPlay,
  parseSoundStop,
  secondsLeft,
  LOOK_LIMITS,
  lookFrameSchema,
  SOUND_FEED_EVENTS,
  soundLayerSchema,
  type AlertEntrance,
  type AnimationDocument,
  type AnimationLane,
  type AnimationPlayCard,
  type AnimationPlayPayload,
  type AnimationPlayTag,
  type CardSample,
  type LookFrame,
  type Result,
  type SoundPlayPayload,
} from "@showsteward/protocol";
import type { CardRun } from "../looks/alert-cards.js";
import type { Timers } from "../ports.js";
import type { Drawing } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import { parseLook, plainTheme, type OverlayLook } from "../widgets/look.js";
import type { RawProps, WidgetContext, WidgetDefinition } from "../widgets/types.js";
import { cardGroup, cardSays, cardTimes } from "./card-look.js";
import { animationTime, mountCardSample, parseCardSample } from "./card-sample.js";
import type { AnimationLibrary } from "./library.js";
import { playAnimation, type AnimationPlayback } from "./player.js";
import { pageAssets, type Animate, type AssetResolver } from "./render.js";
import type { DrawCard } from "./theme-card.js";
import { mountReadAloudStage } from "./read-aloud.js";
import { mountReplayStage } from "./replay.js";
import { mountSoundAlerts } from "../sounds/alert-spot.js";
import { parseSoundAlertSample, type SoundAlertShown } from "../sounds/small-alert.js";
import { mountSoundsPlayer } from "../sounds/sounds-player.js";

/** Plays waiting, or playing together, beyond this are dropped (the Core queues and limits them itself; this is a guard). */
export const ANIMATION_MAX_WAITING = 50;

export interface AnimationStageProps {
  readonly lane: AnimationLane;
  /** O-05 and O-06: show who started a play, when the play says. */
  readonly nameTag: boolean;
  /** The theme's, where the page's state names none. */
  readonly look: OverlayLook;
  /** What it plays: animations and replays, sounds on their own and readings, or all of it. */
  readonly plays: "all" | "animations" | "sounds";
  /** The Studio's previews only (S-O29): a made-up small alert that stands while no real one shows. */
  readonly soundSample: SoundAlertShown | null;
  /** The previews' too: the stage is no bigger than the small alert's own box, which fills it. */
  readonly soundAlone: boolean;
  /** Decision 72: the theme's own HTML for the small alert, to be ready before a sound plays. */
  readonly soundLook: LookFrame | null;
  /** The same, for a look for alerts (S-O67): a made-up alert that stands at a moment of itself (card-sample.ts). */
  readonly cardSample: CardSample | null;
  /** S-O03 "Where they enter from", for an alerts stage (see the top of this file). */
  readonly entrance: AlertEntrance;
  /** Decision 72: the streamer's own looks the alerts have, to be ready before one plays. */
  readonly cardLooks: readonly LookFrame[];
}

export interface AnimationStageOptions {
  /** Where animations are looked up by id; called when a play arrives. */
  readonly library: () => AnimationLibrary;
  readonly animate?: Animate;
  readonly assetUrl?: AssetResolver;
  /** For tests, where nothing of the page's can be drawn. */
  readonly drawCard?: DrawCard;
}

export function parseAnimationStageProps(raw: RawProps): Result<AnimationStageProps> {
  const lane = raw.lane ?? "alerts";
  if (typeof lane !== "string" || !(ANIMATION_LANES as readonly string[]).includes(lane)) return fail(`lane must be ${ANIMATION_LANES.join(" or ")}`);
  const nameTag = raw.nameTag ?? true;
  if (typeof nameTag !== "boolean") return fail("nameTag must be true or false");
  const look = parseLook(raw);
  if (!look.ok) return look;
  const plays = raw.plays ?? "all";
  if (plays !== "all" && plays !== "animations" && plays !== "sounds") return fail("plays must be all, animations or sounds");
  // S-O03: how long alerts show (read by the Core) and where they enter from.
  const alerts = parseAlertWidgetSettings(raw);
  if (!alerts.ok) return alerts;
  return ok({
    plays,
    lane: lane as AnimationLane,
    nameTag,
    look: look.value,
    soundSample: parseSoundAlertSample(raw.soundSample),
    soundAlone: raw.soundAlone === true,
    soundLook: lane === "alerts" && plays !== "sounds" ? (parseLookFrames(raw.soundLook === undefined ? undefined : [raw.soundLook])[0] ?? null) : null,
    cardSample: lane === "alerts" ? parseCardSample(raw.cardSample) : null,
    entrance: alerts.value.entrance,
    // None on the page's unseen stages, nor for the effects: neither shows a card.
    cardLooks: lane === "alerts" && plays !== "sounds" ? parseLookFrames(raw.cardLooks) : [],
  });
}

const lookFrames = lookFrameSchema.array().max(LOOK_LIMITS.alerts.ready);
/** From the Core; anything else is no looks, and the alerts have the theme's cards. */
const parseLookFrames = (raw: unknown): readonly LookFrame[] => (raw === undefined ? [] : (lookFrames.safeParse(raw).data ?? []));

/** Nothing in it is heard. */
const soundless = (doc: AnimationDocument): AnimationDocument => ({
  ...doc,
  layers: doc.layers.flatMap((l) => (l.type === "sound" ? [] : l.type === "group" ? { ...l, children: l.children.filter((c) => c.type !== "sound") } : l)),
});

const TAG_VERBS: Readonly<Record<AnimationPlayTag["kind"], string>> = { command: "used", reward: "redeemed" };

/** O-05 and O-06's name tag: "tin_can_tom used !hype", "Rookwood redeemed Hydrate!". */
export const nameTagNow = ({ kind, name, what }: AnimationPlayTag): LookNow => ({
  texts: { name, verb: TAG_VERBS[kind], what },
  vars: {},
  classes: [kind],
  newness: null,
  size: null,
  align: "left",
  part: "tags",
});

/** WidgetContext timers as the player's Timers port; ending the widget cancels them. */
function contextTimers(ctx: WidgetContext): Timers {
  return {
    now: () => ctx.now(),
    steady: () => ctx.steady(),
    set: (run, ms) => ctx.later(run, ms),
    clear: (handle) => (handle as () => void)(),
  };
}

function mountStage(ctx: WidgetContext, props: AnimationStageProps, options: AnimationStageOptions) {
  let lane = props.lane;
  let tagProps = props;
  ctx.element.classList.add("ss-anim-stage");
  ctx.element.dataset.lane = lane;
  // O-14: only the effects stage plays a replay.
  const assetUrl = options.assetUrl ?? pageAssets;
  const replay = mountReplayStage(ctx, {
    assetUrl: (asset) => assetUrl(asset) ?? `/assets/${encodeURIComponent(asset)}`,
    takes: () => lane === "effects" && tagProps.plays !== "sounds",
  });
  /** Decision record 40: the first alerts stage on the page (or the unseen one) plays readings and sounds, so each plays once. */
  const takesSounds = (): boolean =>
    lane === "alerts" &&
    tagProps.plays !== "animations" &&
    (tagProps.plays === "sounds" || (ctx.element.parentElement?.querySelector('.ss-anim-stage[data-lane="alerts"]') ?? ctx.element) === ctx.element);
  const readAloud = mountReadAloudStage(ctx, {
    assetUrl: (asset) => assetUrl(asset) ?? `/assets/${encodeURIComponent(asset)}`,
    takes: takesSounds,
  });
  // Decision record 66: a sound from Sounds (O-30, O-31).
  const soundsPlayer = mountSoundsPlayer(ctx, {
    assetUrl: (asset) => assetUrl(asset) ?? `/assets/${encodeURIComponent(asset)}`,
    takes: takesSounds,
  });
  /** O-30: the small alert on show here, if any, and the previews' made-up one while no real one shows. */
  ctx.element.classList.toggle("ss-sound-alone", props.soundAlone);
  const soundAlerts = mountSoundAlerts(ctx, props);
  ctx.sounds.addAlertSpot({
    // The Alerts element: an alerts stage that shows animations, not the page's unseen one.
    takes: () => lane === "alerts" && tagProps.plays !== "sounds",
    show: (play) => soundAlerts.show(play),
  });
  /** Decision 72: the looks of the streamer's own, on a page that can draw them. */
  const cards = ctx.cards?.stage(ctx.element, "alert") ?? null;
  const getReady = ({ cardLooks, cardSample, look }: AnimationStageProps): void =>
    cards?.ready(cardSample?.look ? [cardSample.look, ...cardLooks] : cardLooks, look, () => sampleCard.heard());
  /** What starts later is drawn on top: a play, then its look, which is another element of the stage. */
  let layers = 0;

  /** The theme the page is in. */
  const theme = () => ctx.playerTheme?.() ?? plainTheme(tagProps.look);

  /** The name tag on show, and the play it belongs to: the latest play that has one. */
  let tag: { play: string; element: HTMLElement; drawing: Drawing | null } | null = null;
  const showTag = (play: AnimationPlayPayload) => {
    if (!play.tag || !tagProps.nameTag) return;
    if (tag?.play !== play.id) {
      if (tag) dropTag(tag.play);
      const element = ctx.element.ownerDocument.createElement("div");
      element.className = "ss-anim-tag";
      ctx.element.append(element);
      tag = { play: play.id, element, drawing: ctx.draw?.(element, "name-tag") ?? null };
    }
    tag.drawing?.say(nameTagNow(play.tag));
  };
  const dropTag = (playId: string) => {
    if (tag?.play !== playId) return;
    tag.drawing?.remove();
    tag.element.remove();
    tag = null;
  };
  const timers = contextTimers(ctx);
  const sampleCard = mountCardSample({
    cards,
    library: options.library,
    steady: () => ctx.steady(),
    later: (run, ms) => ctx.later(run, ms),
    draw({ play, alert, values, variation }, doc, look) {
      const playback = playAnimation(ctx.element, soundless(doc), {
        timers,
        frames: (onFrame) => ctx.frames(onFrame),
        audio: null,
        muted: true,
        autoplay: false,
        report: (message) => ctx.report(message),
        ...(options.animate ? { animate: options.animate } : {}),
        ...(options.assetUrl ? { assetUrl: options.assetUrl } : {}),
        ...(look ? { look } : {}),
        card: { theme: theme(), card: { alert, values, variation }, lengthMs: play.durationMs, draw: options.drawCard },
        variables: play.variables,
        text: play.text,
      });
      playback.element.dataset.sample = "true";
      for (const element of [playback.element, ...(look ? [look.place.root] : [])]) element.style.setProperty("z-index", String(++layers));
      return playback;
    },
  });
  const setSample = ({ cardSample }: AnimationStageProps): void => sampleCard.set(cardSample, JSON.stringify(theme()));
  getReady(props);
  setSample(props);
  const waiting: AnimationPlayPayload[] = [];
  interface Showing {
    play: AnimationPlayPayload;
    playback: AnimationPlayback;
    sound: AnimationPlayback | null;
    /** Its own look, for as long as it is drawn by one. */
    look: CardRun | null;
    cancels: (() => void)[];
    /** It stays until it is hidden. */
    holds: boolean;
    /** A held play: lets it leave. Null until it starts playing, and for a play that does not hold. */
    leave: (() => void) | null;
    /** A hide came for it (perhaps before it started playing). */
    hidden: boolean;
    /** It holds at its exit marker (or is on its way out from there): it no longer keeps the page busy. */
    held: boolean;
  }
  /** The play that holds the lane (one at a time). */
  let showing: Showing | null = null;
  /**
   * Plays on show that do not hold the lane, by play id: those of a lane set to "Together", and held
   * plays that have stepped aside, holding at their exit marker (or on their way out).
   */
  const apart = new Map<string, Showing>();
  const onShow = (current: Showing): boolean => showing === current || apart.get(current.play.id) === current;

  const release = (current: Showing | null) => {
    if (!current) return;
    dropTag(current.play.id);
    current.playback.stop();
    current.look?.end();
    current.sound?.stop();
    for (const cancel of current.cancels.splice(0)) cancel();
  };

  /** A held play leaves: now, or as soon as it starts playing. */
  const hide = (current: Showing) => {
    if (!current.hidden) current.look?.leave();
    current.hidden = true;
    current.leave?.();
  };

  /** Whether a play stays until it is hidden, and where it waits. */
  const holdPoint = (play: AnimationPlayPayload, doc: AnimationDocument): number | null =>
    doc.untilHidden && play.durationMs === null ? (doc.markers.find((m) => m.name === EXIT_MARKER)?.t ?? null) : null;
  /** {ad_left} now. */
  const countdownWords = (play: AnimationPlayPayload): Record<string, string> =>
    play.countdownTo === null ? {} : { [COUNTDOWN_VARIABLE]: String(secondsLeft(play.countdownTo, ctx.now())) };
  /** What the look is told of the alert, in the words the theme's card has. */
  const cardNow = (play: AnimationPlayPayload & { readonly card: AnimationPlayCard }, doc: AnimationDocument) =>
    cardSays(doc, play.card, play.text, { ...play.variables, ...countdownWords(play) });
  const documentOf = (play: AnimationPlayPayload) => play.document ?? options.library().get(play.animation);

  const end = () => {
    const current = showing;
    showing = null;
    release(current);
    startNext();
  };

  /** Ends one play on show, whether it holds the lane or not. */
  const finish = (current: Showing) => {
    if (showing === current) return end();
    if (apart.get(current.play.id) !== current) return;
    apart.delete(current.play.id);
    release(current);
  };

  /**
   * Starts a play: holding the lane, on top of whatever is showing ("together"), or already held
   * at its exit marker ("resume": it was on screen before this page connected).
   */
  function start(play: AnimationPlayPayload, doc: AnimationDocument, how: "lane" | "together" | "resume"): void {
    const common = {
      timers,
      frames: (onFrame: Parameters<WidgetContext["frames"]>[0]) => ctx.frames(onFrame),
      audio: ctx.audio,
      muted: ctx.audio?.alertsMuted() ?? false,
      report: (message: string) => ctx.report(message),
      ...(options.animate ? { animate: options.animate } : {}),
      ...(options.assetUrl ? { assetUrl: options.assetUrl } : {}),
    };
    const exit = holdPoint(play, doc);
    const { card } = play;
    const ownLook = card?.look;
    const look =
      card && ownLook && cards && cardGroup(doc)
        ? cards.take({
            play: play.id,
            look: ownLook,
            now: cardNow({ ...play, card }, doc),
            times: cardTimes(doc, play.durationMs, exit !== null, how === "resume" ? "animation" : tagProps.entrance, ownLook.ownWay),
            kind: card.alert ?? "",
            more: play.together || exit !== null,
            takeOver: (atOnce) => playback.uncover(atOnce),
          })
        : null;
    // Each play is a layer of its own on the stage; one that starts later is drawn on top.
    const playback: AnimationPlayback = playAnimation(ctx.element, doc, {
      ...common,
      ...(look ? { look: { place: look.place, still: ownLook?.ownWay !== undefined } } : {}),
      card: { theme: theme(), card, lengthMs: play.durationMs, draw: options.drawCard },
      videoBus: play.lane,
      autoplay: how !== "resume",
      variables: { ...play.variables, ...countdownWords(play) },
      text: play.text,
      onFinish: () => {
        const self = showing?.play === play ? showing : apart.get(play.id);
        if (self?.play === play) finish(self);
      },
    });
    playback.element.dataset.play = play.id;
    if (cards) for (const element of [playback.element, ...(look ? [look.place.root] : [])]) element.style.setProperty("z-index", String(++layers));
    if (play.test) playback.element.dataset.test = "true";
    // Above the animation: appended after it.
    showTag(play);
    if (how === "together") playback.element.dataset.together = "true";
    // The play's own sound runs on its own clock, so jumping to the exit marker or holding there
    // (fitLength) never cuts it short or starts it again. It needs no place on the page.
    const soundDoc = how === "resume" ? null : playSound(doc, play);
    const sound = soundDoc ? playAnimation(ctx.element.ownerDocument.createElement("div"), soundDoc, common) : null;
    // Decision 61: it was playing on another layout's page when the scene changed, and carries on here from where it was.
    const gone = how === "resume" ? 0 : (play.startAtMs ?? 0);
    if (gone > 0) {
      playback.seek(exit === null ? animationTime(doc, play.durationMs ?? doc.durationMs, gone) : Math.min(gone, exit));
      sound?.seek(gone);
    }
    const current: Showing = { play, playback, sound, look, cancels: [], holds: exit !== null, leave: null, hidden: false, held: false };
    if (how === "lane") showing = current;
    else apart.set(play.id, current);
    const later = (run: () => void, ms: number) => ctx.later(run, ms);
    const { countdownTo } = play;
    if (countdownTo !== null) {
      let cancel = (): void => undefined;
      const tick = (): void => {
        playback.setVariables(countdownWords(play));
        const left = countdownTo - ctx.now();
        // The next change is at the next whole second left.
        if (left > 0) cancel = later(tick, left % 1000 || 1000);
      };
      tick();
      current.cancels.push(() => cancel());
    }
    const holding = () => {
      current.held = true;
      // Should the Core never say: nothing stays for longer than this, nor past the end of its countdown.
      const most = countdownTo === null ? ANIMATION_HOLD_MAX_MS : Math.min(ANIMATION_HOLD_MAX_MS, Math.max(0, countdownTo - ctx.now()));
      current.cancels.push(later(() => hide(current), most));
      if (showing !== current) return;
      // One that holds the lane steps aside, and the lane plays on.
      showing = null;
      apart.set(play.id, current);
      startNext();
    };
    // Timed from when it really starts playing (after any font files have loaded).
    const fit = () => {
      if (!onShow(current)) return;
      // S-O03: it comes in from the side the Alerts widget says, unless it is already on screen.
      if (how !== "resume" && (play.startAtMs ?? 0) <= 0) {
        enterFrom(playback.element, lane, tagProps.entrance);
        if (look && ownLook?.ownWay === undefined) enterFrom(look.place.root, lane, tagProps.entrance);
      }
      look?.begin(how === "resume" ? (exit ?? 0) : (play.startAtMs ?? 0));
      if (current.hidden) look?.leave();
      if (exit !== null && how === "resume") {
        playback.hold(exit);
        holding();
        current.leave = () => playback.play();
        if (current.hidden) current.leave();
      } else if (exit !== null) {
        const hold = holdAtExit(playback, exit, holding);
        current.cancels.push(hold.cancel);
        current.leave = hold.leave;
        if (current.hidden) hold.leave();
      } else current.cancels.push(fitLength(playback, doc, play.durationMs, later, gone));
    };
    if (playback.loading()) void playback.ready.then(fit);
    else fit();
  }

  /** The scene changed as it was ending: there is nothing of it left to play here. */
  const isOver = (play: AnimationPlayPayload, doc: AnimationDocument): boolean =>
    holdPoint(play, doc) === null && (play.startAtMs ?? 0) >= (play.durationMs ?? doc.durationMs);

  function startNext() {
    while (!showing) {
      const next = waiting.shift();
      if (!next) return;
      const doc = documentOf(next);
      if (doc && !isOver(next, doc)) start(next, doc, "lane");
    }
  }

  ctx.on(ANIMATION_FEED_EVENTS.play, (event) => {
    const parsed = parseAnimationPlay(event.payload);
    if (!parsed.ok || parsed.value.lane !== lane || tagProps.plays === "sounds") return;
    const play = parsed.value;
    if (showing?.play.id === play.id || apart.has(play.id) || waiting.some((w) => w.id === play.id)) return;
    if (play.together) {
      // S-18 "Together": the Core already lets it play beside the others, so it starts now.
      if (apart.size >= ANIMATION_MAX_WAITING) return;
      const doc = documentOf(play);
      if (doc && !isOver(play, doc)) start(play, doc, "together");
      return;
    }
    if (waiting.length >= ANIMATION_MAX_WAITING) return;
    if (play.first) waiting.unshift(play);
    else waiting.push(play);
    startNext();
  });

  // What stays on screen now, as the page connects: one held here that is not named has been hidden since.
  ctx.on(ANIMATION_FEED_EVENTS.held, (event) => {
    const ids = parseAnimationHeld(event.payload);
    if (!ids.ok) return;
    const gone = (play: AnimationPlayPayload) => !ids.value.includes(play.id);
    for (let i = waiting.length - 1; i >= 0; i--) {
      const play = waiting[i]!;
      const doc = documentOf(play);
      if (gone(play) && doc && holdPoint(play, doc) !== null) waiting.splice(i, 1);
    }
    for (const current of [showing, ...apart.values()]) if (current?.holds && gone(current.play)) hide(current);
  });

  // One of them, which this page may not have: it was on screen before the page loaded.
  ctx.on(ANIMATION_FEED_EVENTS.resume, (event) => {
    const parsed = parseAnimationPlay(event.payload);
    if (!parsed.ok || parsed.value.lane !== lane || tagProps.plays === "sounds") return;
    const play = parsed.value;
    if (showing?.play.id === play.id || apart.has(play.id) || waiting.some((w) => w.id === play.id) || apart.size >= ANIMATION_MAX_WAITING) return;
    const doc = documentOf(play);
    if (doc && holdPoint(play, doc) !== null) start(play, doc, "resume");
  });

  /** Sounds on their own now playing, by id. */
  const sounds = new Map<string, AnimationPlayback>();

  ctx.on(SOUND_FEED_EVENTS.play, (event) => {
    const parsed = parseSoundPlay(event.payload);
    if (!parsed.ok || parsed.value.bus !== lane || tagProps.plays === "animations" || sounds.has(parsed.value.id)) return;
    const play = parsed.value;
    const playback = playAnimation(ctx.element.ownerDocument.createElement("div"), soundOnly(play), {
      timers,
      frames: (onFrame) => ctx.frames(onFrame),
      audio: ctx.audio,
      muted: ctx.audio?.alertsMuted() ?? false,
      report: (message) => ctx.report(message),
      ...(options.assetUrl ? { assetUrl: options.assetUrl } : {}),
      onFinish: () => {
        if (sounds.get(play.id) === playback) sounds.delete(play.id);
      },
    });
    // Decision 61: carried on from another layout's page when the scene changed.
    if ((play.startAtMs ?? 0) > 0) playback.seek(play.startAtMs ?? 0);
    sounds.set(play.id, playback);
  });

  ctx.on(SOUND_FEED_EVENTS.stop, (event) => {
    const id = parseSoundStop(event.payload);
    if (!id.ok) return;
    sounds.get(id.value)?.stop();
    sounds.delete(id.value);
  });

  // D-20: muting or unmuting alert sounds reaches every play on show, and sounds playing, at once.
  const stopMuteWatch =
    ctx.audio?.onAlertsMuted((muted) => {
      for (const sound of sounds.values()) sound.setMuted(muted);
      for (const current of [showing, ...apart.values()]) {
        current?.playback.setMuted(muted);
        current?.sound?.setMuted(muted);
      }
    }) ?? (() => {});

  ctx.on(ANIMATION_FEED_EVENTS.stop, (event) => {
    const id = parseAnimationStop(event.payload);
    if (!id.ok) return;
    const current = showing?.play.id === id.value ? showing : apart.get(id.value);
    if (current) return finish(current);
    const index = waiting.findIndex((w) => w.id === id.value);
    if (index >= 0) waiting.splice(index, 1);
  });

  // "Cover swear words" switched (O-23): a play here has new words, shown where they stand.
  ctx.on(ANIMATION_FEED_EVENTS.words, (event) => {
    const words = parseAnimationWords(event.payload);
    if (!words.ok) return;
    const { id, values, ...now } = words.value;
    const current = showing?.play.id === id ? showing : apart.get(id);
    const play = current?.play ?? waiting.find((w) => w.id === id);
    if (!play) return;
    Object.assign(play, now);
    if (play.card && values) play.card = { ...play.card, values };
    if (!current) return;
    current.playback.setVariables({ ...play.variables, ...countdownWords(play) }, play.card);
    const doc = documentOf(play);
    if (play.card && doc) current.look?.say(cardNow({ ...play, card: play.card }, doc));
    if (tag?.play === id) {
      if (play.tag) showTag(play);
      else dropTag(id);
    }
  });

  ctx.on(ANIMATION_FEED_EVENTS.hide, (event) => {
    const id = parseAnimationHide(event.payload);
    if (!id.ok) return;
    const held = showing?.play.id === id.value ? showing : apart.get(id.value);
    if (held) return hide(held);
    const index = waiting.findIndex((w) => w.id === id.value);
    if (index >= 0) waiting.splice(index, 1);
  });

  return {
    update(next: AnimationStageProps) {
      lane = next.lane;
      ctx.element.dataset.lane = lane;
      tagProps = next;
      getReady(next);
      setSample(next);
      if (!next.nameTag && tag) dropTag(tag.play);
      ctx.element.classList.toggle("ss-sound-alone", next.soundAlone);
      soundAlerts.set(next);
    },
    themed: () => setSample(tagProps),
    busy: () =>
      showing !== null ||
      waiting.length > 0 ||
      sounds.size > 0 ||
      replay.busy() ||
      readAloud.busy() ||
      soundsPlayer.busy() ||
      [...apart.values()].some((other) => !other.held),
    unmount() {
      replay.unmount();
      readAloud.unmount();
      soundsPlayer.unmount();
      stopMuteWatch();
      for (const sound of sounds.values()) sound.stop();
      sounds.clear();
      waiting.length = 0;
      const current = showing;
      showing = null;
      release(current);
      for (const other of apart.values()) release(other);
      apart.clear();
      sampleCard.remove();
      soundAlerts.remove();
      cards?.remove();
    },
  };
}

/**
 * The play's sound (an alert's S-10 "Sound") as a document of its own: one sound layer from the
 * start, as long as the play stays on screen, through the page's audio graph on the play's lane's
 * bus (or, when it replaces the animation's own sound, the bus and "when muted" of the layer it
 * replaced; the Core has already taken that layer out). Its file is the asset store's
 * (/assets/<id>). The Core lowers the music for it, so the layer does not duck by itself.
 */
export function playSound(doc: AnimationDocument, play: AnimationPlayPayload): AnimationDocument | null {
  if (!play.sound) return null;
  const layer = soundLayerSchema.parse({
    type: "sound",
    id: "play-sound",
    name: "Alert sound",
    asset: play.sound.asset,
    volume: play.sound.volume,
    duck: "off",
    // A sound that replaces the animation's own counts as the layer it replaced (S-A09).
    bus: play.sound.bus ?? play.lane,
    whenMuted: play.sound.whenMuted ?? "silent",
  });
  return { ...doc, name: `${doc.name} (sound)`, durationMs: Math.max(doc.durationMs, play.durationMs ?? 0), markers: [], layers: [layer] };
}

/**
 * A sound on its own as a document: one sound layer for `durationMs`, on the sound's bus, silent
 * while alert sounds are muted. The Core lowers the music for it, so the layer does not duck.
 */
export function soundOnly(play: SoundPlayPayload): AnimationDocument {
  const layer = soundLayerSchema.parse({
    type: "sound",
    id: "sound",
    name: "Sound",
    asset: play.asset,
    volume: play.volume,
    duck: "off",
    bus: play.bus,
    whenMuted: "silent",
  });
  return {
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "sound-only",
    name: "Sound",
    group: "mine",
    stage: { width: 16, height: 16 },
    durationMs: play.durationMs,
    reduceFlashing: true,
    untilHidden: false,
    markers: [],
    samples: {},
    layers: [layer],
  };
}

/**
 * Plays the document for `durationMs` instead of its own length, using its exit marker: shorter,
 * it jumps to the marker early; longer, it holds at the marker. Call it when the play starts
 * playing. Returns a function that cancels it.
 *
 * `gone`: how much of that time is over already, for a play that carries on from another page; it has been put where it is
 * by then (animationTime).
 */
export function fitLength(
  playback: AnimationPlayback,
  doc: AnimationDocument,
  durationMs: number | null,
  later: (run: () => void, ms: number) => () => void,
  gone = 0,
): () => void {
  const own = doc.durationMs;
  const exit = doc.markers.find((m) => m.name === EXIT_MARKER)?.t;
  if (durationMs === null || durationMs === own || exit === undefined) return () => undefined;
  // On its way out already.
  if (gone > 0 && gone >= durationMs - (own - exit)) return () => undefined;
  if (durationMs < own) {
    const at = Math.max(0, durationMs - (own - exit) - gone);
    return at < exit
      ? later(() => {
          if (playback.time() < exit) playback.seek(exit);
        }, at)
      : () => undefined;
  }
  let playOn = (): void => undefined;
  const stop = playback.holdAt(exit, (late) => {
    // However late it got there, it leaves on time.
    playOn = later(() => playback.play(), Math.max(0, durationMs - own - late - Math.max(0, gone - exit)));
  });
  return () => {
    stop();
    playOn();
  };
}

/**
 * Holds a play at its "exit" marker until `leave` (an "overlay.animation.hide"), then plays its way
 * out from there; asked to leave before it got there, it jumps to the marker. Call it when the play
 * starts playing. `onHold` is called once it holds at the marker.
 */
export function holdAtExit(playback: AnimationPlayback, exit: number, onHold?: () => void): { cancel: () => void; leave: () => void } {
  let state: "before" | "holding" | "leaving" = "before";
  const cancel = playback.holdAt(exit, () => {
    state = "holding";
    onHold?.();
  });
  return {
    cancel,
    leave() {
      if (state === "leaving") return;
      const was = state;
      state = "leaving";
      if (was === "before") {
        cancel();
        if (playback.time() < exit) playback.seek(exit);
      }
      playback.play();
    },
  };
}

/**
 * S-O03 "Where they enter from": a play on the alerts lane comes in from that side of the stage's box
 * (player.css runs it from `data-enter`, for `--ss-anim-enter-ms`). Nothing for the animation's own
 * entrance, nor on the effects lane.
 */
export function enterFrom(element: HTMLElement, lane: AnimationLane, entrance: AlertEntrance): void {
  if (lane !== "alerts" || entrance === "animation") return;
  element.style.setProperty("--ss-anim-enter-ms", `${ALERT_ENTRANCE_MS}ms`);
  element.dataset.enter = entrance;
}

/** The "animation-stage" widget type, playing animations from `options.library`. */
export function animationStage(options: AnimationStageOptions): WidgetDefinition<AnimationStageProps> {
  return {
    type: "animation-stage",
    props: parseAnimationStageProps,
    mount: (ctx, props) => mountStage(ctx, props, options),
  };
}
