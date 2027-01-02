/**
 * The overlay module: owns what the OBS overlay page shows.
 *
 * - The layouts (each with its widgets) and the audio levels live in the `overlay-layout` settings
 *   area. The scene on air decides which layout shows (decision record 47; `setScene`), and the page
 *   gets that one. Every change, from here or from outside (a profile import), and every change of
 *   layout is published to the page with `publishState`, so the page always has the whole state.
 * - `cannotShow` is the one question for everything that plays on or shows on the overlay: can viewers
 *   see and hear it now, and if not why. An alert or a command's animation whose turn comes while they
 *   can't is not played: it is listed as not shown, and can be replayed.
 * - Chat: `chat.message` events from the bus become chat lines for the chat widget, and removals
 *   (when the bus has them) take lines off again. Only public chat, and only the fields the
 *   widget draws (decision record 24). Test events are not forwarded.
 * - Animations: the "overlay.animation" action (animation.ts), which plays library animations on
 *   the animation stages (alerts and effects lanes). Alerts use it.
 *
 * Pages (decision 61): each layout has its own address, `/overlay/<number>`, whose page asks for the
 * overlay name "layout-<number>" and is sent that layout only. The old single address asks for "overlay"
 * (the default name) and is sent the layout of the scene on air, as before the swap (S-O22). What widgets
 * show (chat, counters, goals) goes to every page. Alerts, effects, sounds and readings (`routeOf`) go only
 * to the layout of the scene on air, which OBS makes the one being moved to as a transition starts; before
 * the swap the old address gets them too. A play still running when that layout changes carries on in the
 * new one from where it was, or stops there when the new layout has no stage for it.
 *
 * Layout groups (decision 77): only the group in use is on stream. Every number of every group has its page; one that
 * no layout in use has is sent an empty layout, and its source is hidden in OBS (scene-layouts.ts). Picking a game holds what the pages
 * are sent (`hold`) until its layouts and its theme are both in place, so each page gets one message. A play goes on
 * where both groups' layouts share a page and the same Alerts widget.
 */
import { randomUUID } from "node:crypto";
import {
  alertWidgetSettingsOf,
  ANIMATION_FEED_EVENTS,
  isEffects,
  layoutOverlayName,
  READ_ALOUD_FEED_EVENTS,
  REPLAY_FEED_EVENTS,
  SOUND_FEED_EVENTS,
  SOUNDS_FEED_EVENTS,
  type AnimationLane,
  type ChatLinePayload,
  type PlayerState,
  type PlayerWidget,
  type StreamEvent,
  type WidgetType,
} from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { ActionDefinition, DeliveryMeta, EventBus } from "../engine/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { ANIMATION_LANES } from "@showsteward/protocol";
import { publishOrThrow, widgetEvent } from "./publish.js";
import {
  createAnimationAction,
  type FindCard,
  createAnimationHideAction,
  createHeldPlays,
  heldPlayEvents,
  type AnimationActionParams,
  type AnimationHideParams,
  type AnimationLookups,
  type HeldPlays,
} from "./animation.js";
import type { RunWords } from "../on-stream/index.js";
import type { RequestPlay } from "../scheduler/index.js";
import { changeProblem, onLeftOut, overlayLayoutArea, parseOverlaySettings, type OverlaySettings } from "./area.js";
import { CHAT_REMOVAL_EVENTS, clearedUserId, deletedMessageId, toChatLine } from "./chat.js";
import { OverlayError } from "./errors.js";
import { WIDGET_EVENTS } from "./feed-events.js";
import { everyLayout, groupInUse, groupOfLayout, inGroup, swapTo } from "./groups.js";
import { hasStage, layoutForScene, layoutOf, inStepWith, playerStateOf, replaceWidget, sharedId, withWidgets, type ObsSceneRef } from "./layouts.js";
import { numberOf } from "./numbers.js";
import { createSoundAction, type SoundActionParams } from "./sound.js";
import { createWidgetShow, widgetDraws, type ShowOutcome, type ShowTurn } from "./widget-show.js";

/** The overlay name the bundled page uses (player DEFAULT_OVERLAY). */
export const OVERLAY_NAME = "overlay";

export interface OverlayDeps {
  /** Must be open, with `overlayLayoutArea` registered. */
  settings: Settings;
  /** Chat comes from here. */
  bus: Pick<EventBus, "subscribe">;
  /** The overlay server's publishState. A returned `{ ok: false, error }` shows in health. */
  publishState: (overlay: string, state: PlayerState) => unknown;
  /** The overlay server's publishEvent. */
  publishEvent: (event: StreamEvent, overlay?: string) => unknown;
  clock: Clock;
  logger: Logger;
  /** For what a rule shows or hides for a while. Default: the real timer. */
  schedule?: Schedule;
  /** Lowers the music while an animation with sound plays (the music module's duck), and brings it back. */
  duck?: (key: string, playsWhenMuted?: boolean) => void;
  restore?: (key: string) => void;
  /** Where animations and sounds are looked up. Default: the protocol's built-ins. */
  lookups?: AnimationLookups;
  /** How long a sound file plays, ms, when known: for "sound.play" (a sound on its own). */
  soundLength?: (asset: string) => number | null | undefined;
  /** Waits for a turn in a scheduler lane (the scheduler's request). Without it plays start at once. */
  requestPlay?: RequestPlay;
  /** What a run's words look like on stream (O-23). Default: as they were written. */
  words?: RunWords;
  /** Decision 72: the look of the streamer's own an alert is drawn with. Default: the animation's own card. */
  card?: FindCard;
  /** Event and widget ids. Default: random UUIDs. */
  newId?: () => string;
  /** Default "overlay". */
  overlayName?: string;
}

/** A new widget. The id is made up when absent. */
export interface NewWidget {
  id?: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  layer?: number;
  visible?: boolean;
  props?: Record<string, unknown>;
}

/** Changes to a widget. `props`, when given, replaces its settings. */
export type WidgetChanges = Partial<Omit<PlayerWidget, "id" | "type">>;

/** The widgets a person or a rule asks to see now, and what they are called in a sentence. */
// The heist card and leaderboard (decision record 60) are here so the points engine can say a heist wasn't seen.
const WIDGET_WORDS = {
  "chat-highlight": "chat highlight",
  "now-playing": "now playing widget",
  "emote-wall": "emote wall",
  wheel: "wheel",
  "heist-card": "heist card",
  leaderboard: "leaderboard",
  // Decision 68 (O-32).
  "giveaway-card": "giveaway card",
} as const satisfies Partial<Record<WidgetType, string>>;
const isWidget = (what: OnOverlay): what is keyof typeof WIDGET_WORDS => Object.hasOwn(WIDGET_WORDS, what);

/** What can be asked about: an animation lane, sounds (readings too, which no layout can leave out), or a widget. */
export type OnOverlay = AnimationLane | "sounds" | keyof typeof WIDGET_WORDS;

/** A widget and the layout it is in. */
export interface FoundWidget {
  readonly layout: string;
  readonly widget: PlayerWidget;
}

export interface Overlay {
  /** Publishes the saved state, then follows settings changes and chat. */
  start(): void;
  stop(): void;
  /** The layout showing now, as the page is sent it. */
  state(): PlayerState;
  /** The overlay as saved: `layouts` are those of the layout group in use (decision 77). */
  saved(): OverlaySettings;
  /** The id of the layout showing now. */
  showing(): string;
  /** The scene on air and the scenes OBS has. The overlay follows it: its layout, or the default one. The last one stays when OBS closes. */
  setScene(scene: ObsSceneRef | null, scenes: readonly ObsSceneRef[]): void;
  /**
   * Decision 61, once each layout has its own source: the layout of the scene on air, as OBS has it (its
   * layout's source, or one through a nested scene), and the scene's name; `layout` null when it has no
   * overlay. Null: not known, so the scene's saved layout is used as before.
   */
  setOnAir(onAir: { layout: string | null; scene: string } | null): void;
  /** The layout alerts, effects and sounds play on now; null when the scene on air has no overlay. */
  onAirLayout(): string | null;
  /** The pages a feed event goes to: plays only to the layout on air (and the old address before the swap), anything else to every page. */
  routeOf(event: StreamEvent): string[];
  /**
   * Deleted layouts' numbers whose sources are still in OBS: their address shows the default layout until they are taken
   * out (S-O28). `blank`: the ones whose address shows nothing, as no layout on stream had them (decision 77).
   */
  setRetired(numbers: readonly number[], blank?: readonly number[]): void;
  /**
   * Decision 77, picking a game: until the function it gives back is called, viewers go on seeing the overlay as it is,
   * whatever is saved. Then every page gets what it is to show now, once. Held twice, it waits for both.
   */
  hold(): () => void;
  /** Sends every page its state again (what a widget shows has changed outside the overlay: a counter, the latest follower). */
  republish(): void;
  /** Why viewers can't see or hear this now ("Not shown: the Breaks layout has no alerts"); null when they can. */
  cannotShow(what: OnOverlay): string | null;
  /**
   * The same for something the streamer asks for now (a test, a replay), with what to do about it; null when it
   * can be seen. `waits`: it is held until the panic button's Undo, which shows the overlay again as well.
   */
  notOnStream(what: OnOverlay, waits?: boolean): string | null;
  /** Called after every change of any layout, and when another layout shows. */
  subscribe(listener: (state: PlayerState) => void): () => void;
  /**
   * Changes the saved layouts: `change` gets them as they are now. With a layout, it gets them with that layout's group
   * in use, and what it gives goes back where it came from (decision 77). Throws an OverlayError in plain words.
   */
  edit(change: (saved: OverlaySettings) => OverlaySettings, layout?: string): Promise<void>;
  /** The first widget that matches: in the layout showing, else the default one, else any other. */
  find(which: (widget: PlayerWidget) => boolean): FoundWidget | undefined;
  health(): HealthStatus;

  /** Without a layout these mean the one showing. What a widget shows (a countdown's end, a goal's amount) goes to every layout where it is the same one. */
  addWidget(widget: NewWidget, layout?: string): Promise<PlayerWidget>;
  updateWidget(id: string, changes: WidgetChanges, layout?: string): Promise<PlayerWidget>;
  removeWidget(id: string, layout?: string): Promise<void>;
  /** Changes every widget that matches, in every layout in use. */
  updateEvery(which: (widget: PlayerWidget) => boolean, change: (widget: PlayerWidget) => WidgetChanges): Promise<void>;
  /**
   * "Show or hide a widget" (decision record 48): in one layout, or in every one that has it. With `forMs`
   * it goes back by itself and is never saved. Throws an OverlayError when no layout has it.
   */
  turnWidget(id: string, layout: string | null, to: ShowTurn, forMs: number | null): Promise<ShowOutcome>;
  /** The same for everything on the overlay: nothing is seen or heard while it is hidden. Never saved, so a restart shows it. */
  turnWhole(to: ShowTurn, forMs: number | null): ShowOutcome;
  /** A rule has hidden the whole overlay. */
  hidden(): boolean;
  /** The numbers whose page shows a layout, by what is saved now: while a game is being picked, those of the new one. Any other page is empty. */
  drawn(): number[];
  /** The panic button's step hides everything too, until its Undo: what rules show or hide meanwhile is seen after it. */
  setPanicHidden(hidden: boolean): void;
  /** What hides the whole overlay now; null when nothing does. */
  hiddenBy(): "panic" | "rule" | null;
  /**
   * The layout open in the editor plays on its own page (decision 90), of a group that isn't in use too, whose page is
   * otherwise empty or another layout's. Null: every page is as usual again. Never saved.
   */
  setDemo(layout: string | null): void;
  /** The pages that layout is on now: its own, and the old single one when that shows it. */
  demoPages(): string[];
  /**
   * What each widget shows now, for the decks' keys (the Remote API's state feed): every layout, the one that
   * decides which way "switch" goes first, and for each widget the layouts it shows in and is hidden in.
   */
  shownNow(): { order: string[]; widgets: { id: string; on: string[]; off: string[] }[] };
  /** A bus volume ("alerts", "music", ...) or "master", from 0 to 1. */
  setVolume(bus: string, level: number): Promise<void>;
  /** D-35: a line from another channel in Twitch's shared chat, for the chat box (while one is in the layout). Never throws. */
  showOtherChannelLine(line: ChatLinePayload): void;
  /** D-35: takes these lines off the chat box ("Show other channels" turned off). Never throws. */
  removeChatLines(ids: readonly string[]): void;
  /** Empties the overlay's chat box: another channel signed in. */
  clearChat(): void;

  /** The "overlay.animation" engine action; register it with the engine's action registry. */
  readonly animationAction: ActionDefinition<AnimationActionParams>;
  /** The "overlay.animation.hide" engine action (held animations leave); register it too. */
  readonly animationHideAction: ActionDefinition<AnimationHideParams>;
  /** The held plays both actions share (S-A02 Lower third), for `animations.hide` and held Studio tests. */
  readonly heldPlays: HeldPlays;
  /** The events that tell a page that has just connected what stays on screen now; none for another overlay. */
  stillOnScreen(overlay: string): StreamEvent[];
  /** The "sound.play" engine action: a sound on its own, in the Sounds lane. Register it too. */
  readonly soundAction: ActionDefinition<SoundActionParams>;
}

const WIDGET_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** The id an empty page's layout has (decision 77), so the page fades to and from it as it does between two layouts. */
export const NO_LAYOUT = "none";

export function createOverlay(deps: OverlayDeps): Overlay {
  const { settings } = deps;
  const log = deps.logger.child("overlay");
  const name = deps.overlayName ?? OVERLAY_NAME;
  const newId = deps.newId ?? randomUUID;
  const now = () => deps.clock.now().getTime();
  const listeners = new Set<(state: PlayerState) => void>();
  const held = createHeldPlays();
  const stops: (() => void)[] = [];
  let started = false;
  let publishProblem: string | null = null;

  /** The last scene OBS said was on air, and the scenes it had. */
  let scene: ObsSceneRef | null = null;
  let scenes: readonly ObsSceneRef[] = [];
  /** Decision 61: what OBS says the scene on air shows (SceneLayouts); null while not known. */
  type OnAir = { layout: string | null; scene: string } | null;
  let onAir: OnAir = null;
  let retired: readonly number[] = [];
  let blank: readonly number[] = [];
  /** While a game is being picked: what viewers see, which stays until its layouts and theme are both in place. */
  let frozen: { saved: OverlaySettings; onAir: OnAir; scene: ObsSceneRef | null; scenes: readonly ObsSceneRef[] } | null = null;
  let holds = 0;
  /** The layout plays last went to, for carrying them on when it changes. */
  let playsOn: string | null = null;
  /** The lanes the layout last sent to the page had a stage for; null before the first. */
  let sentLanes: readonly AnimationLane[] | null = null;
  /** The widget each lane played on where plays last went, by lane: a play goes on by itself only in the same one. */
  let playedIn: Partial<Record<string, string>> = {};

  const saved = (): OverlaySettings => settings.get(overlayLayoutArea);
  /** The overlay viewers see: what is saved, but for the moment it takes to pick a game (`hold`). */
  const shown = (): OverlaySettings => frozen?.saved ?? saved();
  /** The layout of the scene on air; null when it has no overlay (decision 61). One that has gone counts as the default. */
  const onAirLayout = (): string | null => {
    const state = shown();
    const now = frozen ?? { onAir, scene, scenes };
    const id = state.perLayout && now.onAir ? now.onAir.layout : layoutForScene(state, now.scene, now.scenes);
    if (id === null) return null;
    return state.layouts.some((l) => l.id === id) ? id : state.defaultLayout;
  };
  /** What the old single address shows: the layout on air, or the default one when the scene on air has none. */
  const showing = (): string => onAirLayout() ?? shown().defaultLayout;
  /** What rules have shown or hidden for now, on top of what is saved. */
  const shows = createWidgetShow({
    saved: shown,
    /** The layout showing first, then the default one: what "the other way" goes by. */
    order: () => [showing(), shown().defaultLayout],
    edit: (change) => edit(change),
    changed: () => {
      if (started) publishAll();
    },
    schedule: deps.schedule ?? systemSchedule,
  });
  let panicHidden = false;
  let demoLayout: string | null = null;
  const hiddenBy = (): "panic" | "rule" | null => (panicHidden ? "panic" : shows.hidden() ? "rule" : null);
  /** What a page showing this layout is sent; null: an empty one. */
  const stateFor = (layout: string | null): PlayerState => {
    if (layout === null) {
      const { canvas, audio } = shown();
      return { layout: { id: NO_LAYOUT, canvas, widgets: [] }, ...(audio ? { audio } : {}), ...(hiddenBy() ? { hidden: true } : {}) };
    }
    const saved = shown();
    const state = playerStateOf(swapTo(saved, groupOfLayout(saved, layout) ?? groupInUse(saved)), layout);
    const widgets = shows.widgetsOf(state.layout.id ?? "", state.layout.widgets);
    return { ...state, layout: { ...state.layout, widgets }, ...(hiddenBy() ? { hidden: true } : {}) };
  };
  const current = (): PlayerState => stateFor(showing());
  /**
   * Every page there is, with the layout each shows: each layout in use on its own; a number only other groups have,
   * nothing (null); and the deleted ones still in OBS, the default layout or nothing.
   */
  const layoutPages = (state = shown()): { number: number; name: string; layout: string | null }[] => {
    const pages = new Map<number, string | null>(state.layouts.map((l) => [numberOf(l), l.id]));
    for (const l of everyLayout(state)) if (!pages.has(numberOf(l))) pages.set(numberOf(l), null);
    for (const n of retired) if (!pages.has(n)) pages.set(n, blank.includes(n) ? null : state.defaultLayout);
    const demo = everyLayout(state).find((l) => l.id === demoLayout);
    if (demo) pages.set(numberOf(demo), demo.id);
    return [...pages].map(([number, layout]) => ({ number, name: layoutOverlayName(number), layout }));
  };
  /** The page name of a layout's own address, in any group. */
  const pageOf = (layout: string): string | null => {
    const found = everyLayout(shown()).find((l) => l.id === layout);
    return found ? layoutOverlayName(numberOf(found)) : null;
  };
  /** Every layout's page gets its own state; the old address's is `publish`'s. */
  const publishLayouts = (): void => {
    if (frozen) return;
    for (const page of layoutPages()) deps.publishState(page.name, stateFor(page.layout));
  };

  const publish = (state: PlayerState) => {
    const lanes = ANIMATION_LANES.filter((lane) => state.hidden !== true && hasStage(state.layout.widgets, lane));
    const back = sentLanes !== null && lanes.some((lane) => !sentLanes?.includes(lane));
    sentLanes = lanes;
    const result = deps.publishState(name, state);
    const failed = typeof result === "object" && result !== null && (result as { ok?: unknown }).ok === false;
    const error = failed ? (result as { error?: unknown }).error : undefined;
    publishProblem = failed ? (typeof error === "string" ? error : "unknown reason") : null;
    if (failed) log.warn("Overlay state not sent", { why: publishProblem });
    // A held animation whose stage was missing in the layout before comes back with this one.
    if (back && held.onScreen().length > 0) {
      for (const e of heldPlayEvents(held, { newId, now })) deps.publishEvent(e, name);
    }
    for (const listener of [...listeners]) {
      try {
        listener(state);
      } catch (err) {
        log.error("An overlay state listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  /** The old address's page and every layout's own. */
  const publishAll = (): void => {
    if (frozen) return;
    publish(current());
    publishLayouts();
  };

  const sendEvent = (event: StreamEvent) => publishOrThrow((e) => deps.publishEvent(e, name), event);
  const event = (type: string, payload: unknown) => widgetEvent(type, payload, { newId, now });

  // ---- Which page plays what (decision 61) ----

  /** Plays: what only the layout on air is sent. Their stops, hides and new words go everywhere, so they reach a play wherever it is. */
  const PLAYS: ReadonlySet<string> = new Set([
    ANIMATION_FEED_EVENTS.play,
    ANIMATION_FEED_EVENTS.resume,
    SOUND_FEED_EVENTS.play,
    // Decision record 66: a sound from Sounds, with its small alert and video.
    SOUNDS_FEED_EVENTS.play,
    READ_ALOUD_FEED_EVENTS.play,
    REPLAY_FEED_EVENTS.play,
  ]);
  /** What ends each kind of play now, by its id. */
  const STOPS: Readonly<Record<string, string>> = {
    [ANIMATION_FEED_EVENTS.play]: ANIMATION_FEED_EVENTS.stop,
    [SOUND_FEED_EVENTS.play]: SOUND_FEED_EVENTS.stop,
    [SOUNDS_FEED_EVENTS.play]: SOUNDS_FEED_EVENTS.stop,
    [READ_ALOUD_FEED_EVENTS.play]: READ_ALOUD_FEED_EVENTS.stop,
  };
  const ENDS: ReadonlySet<string> = new Set([
    ANIMATION_FEED_EVENTS.stop,
    ANIMATION_FEED_EVENTS.hide,
    SOUND_FEED_EVENTS.stop,
    SOUNDS_FEED_EVENTS.stop,
    READ_ALOUD_FEED_EVENTS.stop,
    REPLAY_FEED_EVENTS.stop,
  ]);
  /** Longest a play whose length isn't said is carried on for. */
  const UNSAID_LENGTH_MS = 15_000;
  /** Plays that may still be running, by id, with when they were sent and when they end. */
  const live = new Map<string, { event: StreamEvent; sentAt: number; endsAt: number }>();
  const payloadOf = (e: StreamEvent): Record<string, unknown> =>
    typeof e.payload === "object" && e.payload !== null ? (e.payload as Record<string, unknown>) : {};
  const lengthOf = (e: StreamEvent): number => {
    const p = payloadOf(e);
    const doc = typeof p.document === "object" && p.document !== null ? (p.document as { durationMs?: unknown }) : null;
    const said = [p.durationMs, doc?.durationMs].find((v): v is number => typeof v === "number" && v > 0);
    return said ?? UNSAID_LENGTH_MS;
  };
  function note(e: StreamEvent): void {
    const id = payloadOf(e).id;
    if (typeof id !== "string") return;
    if (ENDS.has(e.type)) live.delete(id);
    else if (STOPS[e.type] !== undefined) live.set(id, { event: e, sentAt: now(), endsAt: now() + lengthOf(e) });
    for (const [key, play] of live) if (play.endsAt <= now()) live.delete(key);
  }
  function routeOf(e: StreamEvent): string[] {
    const pages = layoutPages().map((p) => p.name);
    if (!PLAYS.has(e.type)) {
      note(e);
      return [name, ...pages];
    }
    const layout = onAirLayout();
    const page = layout === null ? null : pageOf(layout);
    if (STOPS[e.type] !== undefined && layout !== null) {
      note(e);
      playsOn = layout;
      playedIn = stagesOf(layout);
    }
    return [...(shown().perLayout ? [] : [name]), ...(page ? [page] : [])];
  }
  /** The widget that draws each lane in a layout in use. */
  function stagesOf(layout: string | null): Partial<Record<string, string>> {
    if (layout === null) return {};
    const widgets = shows.widgetsOf(layout, layoutOf(shown(), layout).widgets);
    return Object.fromEntries(ANIMATION_LANES.flatMap((lane) => widgets.filter((w) => hasStage([w], lane)).map((w) => [lane, w.id])));
  }

  /**
   * The layout on air changed: what is still playing on the old one stops there and carries on in the new
   * one from where it was. An animation stops for good when the new layout has no stage for its lane.
   * What stays on screen (held plays) is shown there at its marker. Where both layouts share a page (decision 77), what
   * plays in a widget both have simply goes on.
   */
  function carryOn(): void {
    if (frozen) return;
    const from = playsOn;
    const to = onAirLayout();
    if (from === to) return;
    playsOn = to;
    const before = playedIn;
    playedIn = stagesOf(to);
    const fromPage = from === null ? null : pageOf(from);
    const toPage = to === null ? null : pageOf(to);
    const widgets = to === null ? [] : shows.widgetsOf(to, layoutOf(shown(), to).widgets);
    const samePage = fromPage !== null && fromPage === toPage;
    const goesOn = (type: string, lane: string): boolean =>
      samePage && hiddenBy() === null && (type !== ANIMATION_FEED_EVENTS.play || (before[lane] !== undefined && before[lane] === playedIn[lane]));
    for (const [id, play] of [...live]) {
      if (play.endsAt <= now()) {
        live.delete(id);
        continue;
      }
      const p = payloadOf(play.event);
      const lane = p.lane === "effects" ? "effects" : "alerts";
      if (goesOn(play.event.type, lane)) continue;
      if (fromPage) deps.publishEvent(event(STOPS[play.event.type]!, { id }), fromPage);
      const fits = play.event.type !== ANIMATION_FEED_EVENTS.play || hasStage(widgets, lane);
      if (!toPage || !fits || hiddenBy() !== null) {
        live.delete(id);
        continue;
      }
      const startAtMs = Math.max(0, Math.round(now() - play.sentAt));
      deps.publishEvent({ ...play.event, id: newId(), timestamp: now(), payload: { ...p, startAtMs } }, toPage);
    }
    if (held.onScreen().length === 0 || ANIMATION_LANES.every((lane) => goesOn(ANIMATION_FEED_EVENTS.play, lane))) return;
    if (toPage) for (const e of heldPlayEvents(held, { newId, now })) deps.publishEvent(e, toPage);
    if (fromPage && !samePage) deps.publishEvent(event(ANIMATION_FEED_EVENTS.held, { plays: [] }), fromPage);
  }

  /** Changes what is saved now, checks the whole of it and saves it; the settings subscription publishes it. */
  async function edit(change: (now: OverlaySettings) => OverlaySettings, layout?: string): Promise<void> {
    await settings.update(overlayLayoutArea, (now) => {
      const group = layout === undefined ? null : groupOfLayout(now, layout);
      const next = group === null ? change(now) : inGroup(now, group, change);
      const problem = changeProblem(next);
      if (problem !== null) throw new OverlayError("invalid", `That change would make the overlay invalid: ${problem}`);
      return parseOverlaySettings(next);
    });
  }

  const widgetIn = (state: OverlaySettings, layout: string, id: string): PlayerWidget => {
    const found = everyLayout(state).find((l) => l.id === layout) ?? layoutOf(state, layout);
    const widget = found.widgets.find((w) => w.id === id);
    if (!widget) throw new OverlayError("unknown-widget", `There is no widget called "${id}" on the overlay.`);
    return widget;
  };

  const changed = (widget: PlayerWidget, changes: WidgetChanges): PlayerWidget => ({
    ...widget,
    ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)),
    id: widget.id,
  });

  async function change(id: string, changes: WidgetChanges, layout = showing()): Promise<PlayerWidget> {
    await edit((now) => replaceWidget(now, layout, changed(widgetIn(now, layout, id), changes)), layout);
    return widgetIn(saved(), layout, id);
  }

  // ---- Chat ----

  // The chat widget, and the emote wall (O-12), which takes its emotes from chat. In any layout: the page keeps the
  // last lines, so a chat box that comes with a change of scene has them.
  const hasChat = () =>
    [...saved().layouts, ...(saved().oldViews?.views ?? [])].some((l) => l.widgets.some((w) => w.type === "chat" || w.type === "emote-wall"));

  const onChat = (e: StreamEvent, meta: DeliveryMeta) => {
    if (meta.test || !hasChat()) return;
    let out: StreamEvent | null = null;
    if (e.type === "chat.message") {
      const line = toChatLine(e.payload);
      if (line) out = event(WIDGET_EVENTS.chatMessage, line);
    } else if (e.type === CHAT_REMOVAL_EVENTS.messageDeleted) {
      const id = deletedMessageId(e.payload);
      if (id) out = event(WIDGET_EVENTS.chatDelete, { id });
    } else if (e.type === CHAT_REMOVAL_EVENTS.userCleared) {
      const userId = clearedUserId(e.payload);
      if (userId) out = event(WIDGET_EVENTS.chatClearUser, { userId });
    } else if (e.type === CHAT_REMOVAL_EVENTS.cleared) {
      out = event(WIDGET_EVENTS.chatClear, {});
    }
    if (out) sendEvent(out);
  };

  /** Sends a chat box event without throwing: shared chat must not stop because the page is away. */
  const sendQuietly = (type: string, payload: unknown): void => {
    try {
      sendEvent(event(type, payload));
    } catch (err) {
      log.warn("a chat line could not be sent to the overlay", { error: err instanceof Error ? err.message : String(err) });
    }
  };

  // ---- What viewers can see and hear ----

  type Unseen = { by: "overlay" } | { by: "scene"; scene: string } | { by: "layout"; layout: string; has: boolean };
  /** Why this can't be seen or heard now: the whole overlay is hidden, the scene on air has no overlay, or its layout lacks it or hides it. Null when it can. */
  const unseen = (what: OnOverlay, hidden: boolean): Unseen | null => {
    if (hidden) return { by: "overlay" };
    const on = onAirLayout();
    if (on === null) return { by: "scene", scene: onAir?.scene ?? "The scene on air" };
    if (what === "sounds") return null;
    const layout = layoutOf(shown(), on);
    const widgets = shows.widgetsOf(layout.id, layout.widgets);
    const places = isWidget(what) ? widgets.filter((w) => w.type === what) : [];
    if (isWidget(what) ? places.some((w) => w.visible) : hasStage(widgets, what)) return null;
    return { by: "layout", layout: layout.name, has: places.length > 0 };
  };
  const cannotShow = (what: OnOverlay): string | null => {
    const why = unseen(what, hiddenBy() !== null);
    if (!why) return null;
    if (why.by === "overlay") return what === "sounds" ? "Not played: the overlay was hidden" : "Not shown: the overlay was hidden";
    if (why.by === "scene") return `${what === "sounds" ? "Not played" : "Not shown"}: "${why.scene}" has no overlay`;
    if (isWidget(what)) return `Not shown: the ${why.layout} layout ${why.has ? "hides" : "doesn't have"} the ${WIDGET_WORDS[what]}`;
    return `Not shown: the ${why.layout} layout ${what === "alerts" ? "has no alerts" : "hides effects from commands and rewards"}`;
  };
  const notOnStream = (what: OnOverlay, waits = false): string | null => {
    if (panicHidden && !waits)
      return "The panic button has hidden the overlay, so nothing on it can be seen or heard. Press Undo on the panic bar, then try again.";
    const why = unseen(what, shows.hidden());
    if (!why) return null;
    if (why.by === "overlay") return "The overlay is hidden, so nothing on it can be seen or heard. Show it again in Overlay layouts, then try again.";
    if (why.by === "scene")
      return `"${why.scene}" is on stream now and has no overlay, so nothing on it can be seen or heard. Give it a layout in Overlay layouts, or change scene in OBS, then try again.`;
    const now = `The ${why.layout} layout is on stream now and`;
    if (isWidget(what))
      return why.has
        ? `${now} hides the ${WIDGET_WORDS[what]}. Show it in Overlay layouts, then try again.`
        : `${now} doesn't have the ${WIDGET_WORDS[what]}. Add it in Overlay layouts, then try again.`;
    return what === "alerts"
      ? `${now} has no alerts. Change scene in OBS, or add Alerts to that layout, then try again.`
      : `${now} hides effects from commands and rewards. Change scene in OBS, or show effects in that layout, then try again.`;
  };

  // ---- Alerts ----

  /** S-O03: "How long they show" on the Alerts widget of the layout on air; null for the animation's own length. */
  const alertLength = (): number | null => {
    const on = onAirLayout();
    if (on === null) return null;
    const layout = layoutOf(shown(), on);
    const stage = shows.widgetsOf(layout.id, layout.widgets).find((w) => w.type === "animation-stage" && w.visible && !isEffects(w));
    return stage ? alertWidgetSettingsOf(stage.props).durationMs : null;
  };
  const animationAction = createAnimationAction({
    held,
    cannotShow,
    alertLength,
    ...(deps.words ? { words: deps.words } : {}),
    publish: (e) => deps.publishEvent(e, name),
    newId,
    now,
    ...(deps.duck ? { duck: deps.duck } : {}),
    ...(deps.restore ? { restore: deps.restore } : {}),
    ...deps.lookups,
    ...(deps.requestPlay ? { requestPlay: deps.requestPlay } : {}),
    ...(deps.card ? { card: deps.card } : {}),
    warn: (message, fields) => log.warn(message, fields),
  });
  const animationHideAction = createAnimationHideAction({ held, ...deps.lookups });
  const soundAction = createSoundAction({
    publish: (e) => deps.publishEvent(e, name),
    cannotShow: () => cannotShow("sounds"),
    newId,
    now,
    ...(deps.duck ? { duck: (key: string) => deps.duck?.(key, false) } : {}),
    ...(deps.restore ? { restore: deps.restore } : {}),
    ...(deps.lookups?.sounds ? { sounds: deps.lookups.sounds } : {}),
    ...(deps.lookups?.soundFiles ? { soundFiles: deps.lookups.soundFiles } : {}),
    ...(deps.soundLength ? { soundLength: deps.soundLength } : {}),
    ...(deps.requestPlay ? { requestPlay: deps.requestPlay } : {}),
    warn: (message, fields) => log.warn(message, fields),
  });

  /** The widgets left out so far. A file is read again and again (a profile stands by), and each is said once. */
  const saidGone = new Set<string>();
  const hearLeftOut = () =>
    onLeftOut((left) => {
      if ("what" in left) {
        if (saidGone.has(`${left.what} ${left.id}`)) return;
        saidGone.add(`${left.what} ${left.id}`);
        return log.warn("A layout group or game could not be read, so it was left out", { ...left });
      }
      const { setting, ...widget } = left;
      if (setting !== null) return log.warn("A widget's setting could not be used, so it was left out and the default stands", { ...widget, setting });
      if (saidGone.has(widget.widget)) return;
      saidGone.add(widget.widget);
      log.info("An old Text alerts widget was left out: ShowSteward has one Alerts widget now", widget);
    });
  // From now, not from start(): the saved overlay is read before that.
  let stopHearing = hearLeftOut();

  return {
    start() {
      if (started) return;
      started = true;
      stopHearing();
      stopHearing = hearLeftOut();
      stops.push(settings.subscribe(overlayLayoutArea, () => publishAll()));
      stops.push(
        deps.bus.subscribe(onChat, {
          types: ["chat.message", CHAT_REMOVAL_EVENTS.messageDeleted, CHAT_REMOVAL_EVENTS.userCleared, CHAT_REMOVAL_EVENTS.cleared],
        }),
      );
      playsOn = onAirLayout();
      playedIn = stagesOf(playsOn);
      publishAll();
    },

    stop() {
      for (const stop of stops.splice(0)) stop();
      stopHearing();
      started = false;
      shows.stop();
    },

    state: current,
    saved,
    hold() {
      frozen ??= { saved: saved(), onAir, scene, scenes };
      holds++;
      let released = false;
      return () => {
        if (released) return;
        released = true;
        if (--holds > 0) return;
        frozen = null;
        if (!started) return;
        publishAll();
        carryOn();
      };
    },
    showing,
    cannotShow,
    notOnStream,
    edit,

    setScene(next, all) {
      const was = showing();
      scene = next;
      scenes = all;
      if (!started) return;
      if (showing() !== was) publish(current());
      carryOn();
    },

    setOnAir(next) {
      if (JSON.stringify(next) === JSON.stringify(onAir)) return;
      const was = showing();
      onAir = next;
      if (!started) return;
      if (showing() !== was) publish(current());
      carryOn();
    },

    onAirLayout,
    routeOf,

    republish() {
      if (!started || frozen) return;
      deps.publishState(name, current());
      publishLayouts();
    },

    setRetired(numbers, showNothing = []) {
      if (JSON.stringify([numbers, showNothing]) === JSON.stringify([retired, blank])) return;
      retired = [...numbers];
      blank = [...showNothing];
      if (started) publishLayouts();
    },

    find(which) {
      const { layouts, defaultLayout } = saved();
      const now = showing();
      const rank = (id: string): number => (id === now ? 0 : id === defaultLayout ? 1 : 2);
      for (const layout of [...layouts].sort((a, b) => rank(a.id) - rank(b.id))) {
        const widget = layout.widgets.find(which);
        if (widget) return { layout: layout.id, widget };
      }
      return undefined;
    },

    stillOnScreen: (overlay) => {
      // What stays on screen is on the layout on air; another layout's page is told none stays (decision 61).
      const on = onAirLayout();
      if ((overlay === name && !shown().perLayout) || (on !== null && overlay === pageOf(on))) return heldPlayEvents(held, { newId, now });
      return layoutPages().some((p) => p.name === overlay) ? [event(ANIMATION_FEED_EVENTS.held, { plays: [] })] : [];
    },

    showOtherChannelLine(line) {
      if (started && hasChat()) sendQuietly(WIDGET_EVENTS.chatMessage, line);
    },

    removeChatLines(ids) {
      if (!started || !hasChat()) return;
      for (const id of ids) sendQuietly(WIDGET_EVENTS.chatDelete, { id });
    },

    clearChat() {
      if (started && hasChat()) sendQuietly(WIDGET_EVENTS.chatClear, {});
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    health() {
      if (!started) return { state: "degraded", reason: "The overlay has not started yet." };
      if (publishProblem) return { state: "degraded", reason: `The overlay's layout could not be sent to OBS: ${publishProblem}` };
      const count = current().layout.widgets.length;
      return { state: "ok", reason: `${count} widget${count === 1 ? "" : "s"} on the overlay` };
    },

    async addWidget(input, layout = showing()) {
      const id =
        input.id ??
        sharedId(saved(), layout, input.type, input.props?.lane) ??
        `w-${newId()
          .replace(/[^A-Za-z0-9]/g, "")
          .slice(0, 12)}`;
      if (!WIDGET_ID.test(id)) throw new OverlayError("invalid", "A widget name may hold only letters, digits, '-' and '_'.");
      const widget: PlayerWidget = {
        id,
        type: input.type,
        x: input.x,
        y: input.y,
        width: input.width,
        height: input.height,
        layer: input.layer ?? 0,
        visible: input.visible ?? true,
        props: input.props ?? {},
      };
      await edit(
        (now) =>
          withWidgets(now, layout, (widgets) => {
            if (widgets.some((w) => w.id === id)) throw new OverlayError("duplicate-widget", `There is already a widget called "${id}".`);
            return [...widgets, inStepWith(now, widget)];
          }),
        layout,
      );
      return widgetIn(saved(), layout, id);
    },

    updateWidget: change,

    async removeWidget(id, layout = showing()) {
      await edit((now) => {
        widgetIn(now, layout, id);
        return withWidgets(now, layout, (widgets) => widgets.filter((w) => w.id !== id));
      }, layout);
    },

    turnWidget: shows.turnWidget,
    turnWhole: shows.turnWhole,
    hidden: shows.hidden,
    hiddenBy,
    setDemo(layout) {
      demoLayout = layout;
      if (started) publishAll();
    },
    demoPages() {
      if (demoLayout === null) return [];
      const page = pageOf(demoLayout);
      return [...(page ? [page] : []), ...(!shown().perLayout && showing() === demoLayout ? [name] : [])];
    },
    shownNow() {
      const state = shown();
      const first = [showing(), state.defaultLayout];
      const rank = (id: string): number => (first.includes(id) ? first.indexOf(id) : first.length);
      const layouts = [...state.layouts].sort((a, b) => rank(a.id) - rank(b.id));
      const widgets = new Map<string, { id: string; on: string[]; off: string[] }>();
      for (const layout of layouts)
        for (const w of shows.widgetsOf(layout.id, layout.widgets)) {
          const entry = widgets.get(w.id) ?? { id: w.id, on: [], off: [] };
          widgets.set(w.id, entry);
          (widgetDraws(w) ? entry.on : entry.off).push(layout.id);
        }
      return { order: layouts.map((l) => l.id), widgets: [...widgets.values()] };
    },
    drawn: () => layoutPages(saved()).flatMap(({ number, layout }) => (layout === null ? [] : [number])),
    setPanicHidden(hidden) {
      if (panicHidden === hidden) return;
      panicHidden = hidden;
      if (started) publishAll();
    },

    async updateEvery(which, changes) {
      const turned: string[] = [];
      await edit((now) => {
        let next = now;
        for (const layout of now.layouts) {
          for (const widget of layout.widgets.filter(which)) {
            const to = changes(widget);
            if (to.visible !== undefined || to.props?.on !== undefined) turned.push(widget.id);
            next = replaceWidget(next, layout.id, changed(widget, to));
          }
        }
        return next;
      });
      // Shown or hidden for good: what a rule had done for a while is over.
      shows.settle(turned);
    },

    setVolume: (bus, level) =>
      edit((now) => {
        const audio = now.audio ?? { master: 1, buses: {}, ducks: [] };
        return { ...now, audio: bus === "master" ? { ...audio, master: level } : { ...audio, buses: { ...audio.buses, [bus]: level } } };
      }),

    animationAction,
    animationHideAction,
    soundAction,
    heldPlays: held,
  };
}
