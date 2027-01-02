/**
 * The demo in OBS (decision 90): the layout open in the layout editor plays there with made-up alerts, chat and cards,
 * without sound, and OBS goes to a scene that has it.
 *
 * - Only while the editor is open (somebody follows `layoutDemo.state`), its switch is on, and nothing is being streamed or
 *   recorded. OBS says a stream is starting before it has started, and the demo ends at that. Not knowing counts as live.
 * - The layout is the real one, saved change by saved change. What is made up is put over it as its page is sent it (`fill`),
 *   and its plays go to that page alone, past the alert queue. So nothing is saved, counted, listed or said in chat.
 * - Another game picked with the editor still open ends the demo of a layout that game doesn't have: OBS shows the one picked.
 * - OBS changes scene once for each layout opened, and not when the scene on air has it already. Leaving the editor goes back
 *   to the scene from before, unless the streamer has changed scene since. A demo ended by a stream, a recording, the panic
 *   button or a rehearsal leaves the scene alone: what is on air is theirs to say.
 * - No rule hears of those scene changes (`quiet`): "when the scene is Starting soon, say so in chat" must not.
 */
import {
  ANIMATION_FEED_EVENTS,
  DEMO_ID,
  sampleChatLine,
  withoutAnimationSound,
  withoutSoundTags,
  withWidgetSamples,
  type AnimationPlayPayload,
  type LayoutDemoState,
  type LayoutDemoWait,
  type LookStep,
  type MadeUpAt,
  type OverlayScene,
  type PlayerState,
  type StreamEvent,
} from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";
import type { Obs } from "../obs/index.js";
import type { PretendObs } from "../obs-actions/index.js";
import {
  everyLayout,
  groupInUse,
  groupOfLayout,
  groupRef,
  hasStage,
  OVERLAY_WIDGET_EVENTS as WIDGET_EVENTS,
  widgetEvent,
  type FindCard,
  type Overlay,
  type SceneLayouts,
} from "../overlay/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { alertLengthOn, sampleAlerts } from "./sample-alerts.js";

export interface LayoutDemoDeps {
  /** The editor's switch, as saved. */
  on: () => boolean;
  overlay: Pick<Overlay, "saved" | "setDemo" | "demoPages" | "hiddenBy" | "republish">;
  scenes: Pick<SceneLayouts, "state" | "redrawn">;
  obs: Pick<Obs, "state" | "onEvent" | "switchScene"> | null;
  /** Told of each scene the demo asks OBS for (obs-actions/events.ts). */
  quiet: Pick<PretendObs, "expect">;
  /** The channel is live on Twitch, from this PC or another. */
  live: () => boolean;
  panic: () => boolean;
  rehearsal: () => boolean;
  alerts: Pick<Alerts, "list" | "sampleCard">;
  /** The look of the streamer's own an alert is drawn with, and whether the animation has a card for one. */
  card: FindCard;
  hasCard: (animation: string) => boolean;
  /** The now-playing card's settings (S-M11). */
  nowPlaying: () => MadeUpAt["card"];
  /** Sends an event to one overlay page. */
  publish: (event: StreamEvent, page: string) => unknown;
  clock: Clock;
  schedule: Schedule;
  newId: () => string;
  logger: Logger;
}

export interface LayoutDemo {
  state: () => LayoutDemoState;
  subscribe: (listener: (state: LayoutDemoState) => void) => () => void;
  /** The editor opened this layout. */
  show: (layout: string) => void;
  /** Somebody follows the demo's state, or nobody does any more. */
  follow: (followed: boolean) => void;
  /** Something it goes by may have changed: OBS, the switch, the layouts, the stream, the panic button, a rehearsal. */
  look: () => void;
  /** The state a page is sent, with what is made up over it when it is the layout playing. */
  fill: (state: PlayerState) => PlayerState;
  /** A real alert or a test is about to play: the demo's own gives way. */
  makeWay: (event: StreamEvent) => void;
  /** Ends it, and puts OBS's scene back. */
  stop: () => Promise<void>;
}

/** The editor may be left for a moment only: its page is drawn again, or a widget's settings are opened and closed. */
export const DEMO_LEAVE_MS = 1_500;
/** The first alert, once the scene has had time to change. */
export const DEMO_FIRST_MS = 1_500;
/** Between the end of one alert and the next. */
const GAP_MS = 2_500;
/** Without alerts, the cards go on by themselves this often. */
const TURN_MS = 8_000;
const CHAT_MS = 3_000;
/** After so many turns the cards start again: their numbers only go up. */
const TURNS = 20;
/** More than the page keeps. */
const CHAT_KEPT = 200;
const EFFECT = "hype-burst";

const CHAT_AT_FIRST = 3;

export function createLayoutDemo(deps: LayoutDemoDeps): LayoutDemo {
  const { overlay, obs } = deps;
  const log = deps.logger.child("layout-demo");
  const listeners = new Set<(state: LayoutDemoState) => void>();
  const now = () => deps.clock.now().getTime();
  const event = (type: string, payload: unknown): StreamEvent => widgetEvent(type, payload, { newId: deps.newId, now });

  let followed = false;
  let asked: string | null = null;
  /** The layout group in use when it was. */
  let askedWith: string | null = null;
  let playing: string | null = null;
  let stopped = false;
  let stopLeaving = (): void => undefined;

  /** What OBS has said of its outputs since the last reading, which comes a few seconds later. */
  const outputs = { stream: false, record: false };
  const stopEvents = obs?.onEvent((type, data) => {
    const which = type === "StreamStateChanged" ? "stream" : type === "RecordStateChanged" ? "record" : null;
    if (which === null) return;
    outputs[which] = data.outputState !== "OBS_WEBSOCKET_OUTPUT_STOPPED";
    look();
  });

  // ---- What plays ----

  let began = 0;
  let steps: readonly LookStep[] = [];
  let pressed: readonly number[] = [];
  let turns = 0;
  let nextAlert = 0;
  let stopTurn = (): void => undefined;
  let stopChat = (): void => undefined;
  let chatNext = 0;
  let said: string[] = [];
  /** The demo's own plays on the page now, and until when. */
  let plays: { id: string; lane: "alerts" | "effects"; until: number }[] = [];

  const send = (e: StreamEvent): void => {
    for (const page of overlay.demoPages()) deps.publish(e, page);
  };
  const layoutOf = (id: string) => everyLayout(overlay.saved()).find((l) => l.id === id);

  function say(): void {
    const id = `${DEMO_ID}${deps.newId()}`.slice(0, 64);
    send(event(WIDGET_EVENTS.chatMessage, sampleChatLine(chatNext++, id)));
    said = [...said, id].slice(-CHAT_KEPT);
  }
  function chatOn(): void {
    stopChat = deps.schedule(() => {
      say();
      chatOn();
    }, CHAT_MS);
  }

  const play = (payload: AnimationPlayPayload, lengthMs: number): void => {
    send(event(ANIMATION_FEED_EVENTS.play, payload));
    plays = [...plays.filter((p) => p.until > now()), { id: payload.id, lane: payload.lane, until: now() + lengthMs }];
  };

  /** The streamer's next alert that is switched on, with made-up words. How long it plays; null when there is none to play. */
  function playAlert(): number | null {
    const widgets = layoutOf(playing!)?.widgets ?? [];
    if (!hasStage(widgets, "alerts")) return null;
    const length = alertLengthOn(widgets);
    const rows = sampleAlerts(deps.alerts);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[nextAlert++ % rows.length]!;
      try {
        const made = deps.alerts.sampleCard({ kind: row.kind, id: row.id }, length);
        const id = `demo-${deps.newId()}`.slice(0, 64);
        const card = deps.card({
          id,
          ctx: { rule: { id: row.id, kind: "alert" }, event: { type: "demo", payload: {} }, test: true } as unknown as Parameters<FindCard>[0]["ctx"],
          hasCard: deps.hasCard(made.play.animation),
          variables: made.play.variables,
        });
        const { document } = made.play;
        const look = card?.look?.tags === undefined ? card?.look : { ...card.look, tags: withoutSoundTags(card.look.tags) };
        play(
          {
            ...made.play,
            id,
            document: document && withoutAnimationSound(document),
            sound: null,
            test: false,
            ...(card ? { card: { ...card, ...(look ? { look } : {}), values: made.values } } : {}),
          },
          made.play.durationMs ?? TURN_MS,
        );
        return made.play.durationMs ?? TURN_MS;
      } catch (err) {
        // One changed in the rule editor, or whose animation has gone: the next one plays.
        log.debug("an alert can't be shown in the demo", { alert: row.id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return null;
  }

  /** A command's effect, for the layouts that show them. */
  function playEffect(): void {
    if (!hasStage(layoutOf(playing!)?.widgets ?? [], "effects")) return;
    const id = `demo-${deps.newId()}`.slice(0, 64);
    const tag = { kind: "command", name: "tin_can_tom", what: "!hype" } as const;
    play(
      {
        ...{
          id,
          animation: EFFECT,
          document: null,
          first: false,
          together: false,
          silent: true,
          lane: "effects",
          variables: { user: tag.name },
          countdownTo: null,
        },
        ...{ text: {}, durationMs: null, sound: null, test: false, tag, startAtMs: 0 },
      },
      TURN_MS,
    );
  }

  function turn(): void {
    if (steps.length >= TURNS) {
      steps = [];
      pressed = [];
      began = now();
    } else {
      steps = [...steps, { n: steps.length + 1, id: "more" }];
      pressed = [...pressed, now()];
    }
    turns++;
    overlay.republish();
    const lengthMs = playAlert();
    if (turns % 3 === 2) playEffect();
    turnIn(lengthMs === null ? TURN_MS : lengthMs + GAP_MS);
  }
  function turnIn(ms: number): void {
    stopTurn();
    stopTurn = deps.schedule(turn, ms);
  }

  function begin(layout: string): void {
    playing = layout;
    arranged = false;
    began = now();
    steps = [];
    pressed = [];
    turns = 0;
    chatNext = 0;
    overlay.setDemo(layout);
    void deps.scenes.redrawn();
    for (let i = 0; i < CHAT_AT_FIRST; i++) say();
    chatOn();
    turnIn(DEMO_FIRST_MS);
  }

  /** Off the page again, with nothing of it left there. */
  function finish(): void {
    stopTurn();
    stopChat();
    for (const { id } of plays.filter((p) => p.until > now())) send(event(ANIMATION_FEED_EVENTS.stop, { id }));
    // Only its own lines: what real people said meanwhile stays.
    for (const id of said) send(event(WIDGET_EVENTS.chatDelete, { id }));
    plays = [];
    said = [];
    playing = null;
    overlay.setDemo(null);
    void deps.scenes.redrawn();
  }

  function fill(state: PlayerState): PlayerState {
    if (playing === null || state.layout.id !== playing || state.hidden) return state;
    // What viewers did goes on turn by turn; the streamer's own words and times stay as they are, and so does a real name there is.
    return withWidgetSamples(
      state,
      { steps, since: pressed.at(-1) ?? began, began, pressed, now: now(), card: deps.nowPlaying(), still: false },
      { keep: true },
    );
  }

  // ---- OBS's scene ----

  /** This layout's scene has been seen to, or was on air already. */
  let arranged = false;
  /** The scene there was before the demo's first change. */
  let from: string | null = null;
  /** The scene it asked for last, and whether OBS has got there. */
  let to: string | null = null;
  let arrived = false;
  /** A change OBS hasn't made yet: until then the scene on air says nothing of where it will be. */
  let moving: { from: string | null; to: string } | null = null;
  let changes: Promise<void> = Promise.resolve();

  /** Where the layout can be seen: the scenes given it first, then those it was put in by hand or shows in through another. */
  const scenesOf = (layout: string): OverlayScene[] => {
    const group = groupOfLayout(overlay.saved(), layout);
    if (group === null) return [];
    const there = deps.scenes.state(groupRef(group)).scenes.filter((s) => s.inObs && s.uuid !== null);
    const given = there.filter((s) => s.layout === layout && (s.holds.length === 0 || s.holds.includes(layout)));
    return [...given, ...there.filter((s) => !given.includes(s) && (s.holds.includes(layout) || s.through?.layout === layout))];
  };

  function change(uuid: string): void {
    const cancel = deps.quiet.expect("obs.scene.changed", (e) => e.sceneUuid === uuid);
    const current = obs?.state().currentScene?.uuid ?? null;
    moving = uuid === current ? null : { from: current, to: uuid };
    changes = changes
      .then(() => obs?.switchScene({ sceneUuid: uuid }))
      .catch((err: unknown) => {
        cancel();
        if (moving?.to === uuid) moving = null;
        if (to === uuid) forgetScenes();
        log.warn("the scene could not be changed for the demo", { error: err instanceof Error ? err.message : String(err) });
      });
  }
  function forgetScenes(): void {
    from = null;
    to = null;
    arrived = false;
  }
  /** The streamer has gone somewhere else since: that is where they want to be. */
  function noteScene(current: string | null): void {
    if (moving !== null && current !== moving.from) moving = null;
    if (to === null || current === null) return;
    if (current === to) arrived = true;
    else if (arrived) forgetScenes();
  }
  function goBack(): void {
    if (from !== null && to !== null && from !== to) change(from);
    forgetScenes();
  }
  /** The name of the scene on air when the layout is in it. */
  let seenIn: string | null = null;
  let scenes = 0;
  function arrange(layout: string): void {
    const current = obs?.state().currentScene ?? null;
    const there = scenesOf(layout);
    scenes = there.length;
    seenIn = there.find((s) => s.uuid === current?.uuid)?.name ?? null;
    if (arranged || moving !== null || current === null || there.length === 0) return;
    arranged = true;
    if (seenIn !== null) return;
    from ??= current.uuid;
    to = there[0]!.uuid!;
    arrived = false;
    change(to);
  }

  // ---- Whether it plays ----

  function waitsFor(): Exclude<LayoutDemoWait, "no-scene"> | null {
    const at = obs?.state();
    if (at?.status !== "connected") {
      outputs.stream = false;
      outputs.record = false;
      return "obs-closed";
    }
    if (outputs.stream || at.readings?.streaming || deps.live()) return "live";
    if (outputs.record || at.readings?.recording) return "recording";
    if (at.readings === null) return "unknown";
    if (deps.panic()) return "panic";
    if (deps.rehearsal()) return "rehearsal";
    return overlay.hiddenBy() === null ? null : "hidden";
  }

  function gamePicked(): void {
    const saved = overlay.saved();
    const inUse = groupInUse(saved);
    if (asked === null || inUse === askedWith) return;
    askedWith = inUse;
    if (groupOfLayout(saved, asked) !== inUse) asked = null;
  }

  let why: LayoutDemoWait | null = null;
  let looking = false;
  let again = false;
  function look(): void {
    // What it does here is itself a change to some of what it goes by.
    if (looking) return void (again = true);
    looking = true;
    try {
      do {
        again = false;
        gamePicked();
        const wanted = !stopped && followed && deps.on() && asked !== null && layoutOf(asked) ? asked : null;
        const wait = wanted === null ? null : waitsFor();
        const next = wait === null ? wanted : null;
        noteScene(obs?.state().currentScene?.uuid ?? null);
        if (next !== playing) {
          if (playing !== null) finish();
          if (next !== null) begin(next);
          else if (wait === null) goBack();
          else forgetScenes();
        }
        if (playing === null) {
          seenIn = null;
          why = wait;
        } else {
          arrange(playing);
          why = scenes === 0 ? "no-scene" : null;
        }
      } while (again);
    } finally {
      looking = false;
    }
    tell();
  }

  const state = (): LayoutDemoState => ({ on: deps.on(), playing, scene: seenIn, why });
  let told = "";
  function tell(): void {
    const next = state();
    const text = JSON.stringify(next);
    if (text === told) return;
    told = text;
    for (const listener of [...listeners]) listener(next);
  }

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    show(layout) {
      asked = layout;
      askedWith = groupInUse(overlay.saved());
      look();
    },
    follow(is) {
      stopLeaving();
      stopLeaving = () => undefined;
      if (is) {
        followed = true;
        return look();
      }
      stopLeaving = deps.schedule(() => {
        followed = false;
        asked = null;
        look();
      }, DEMO_LEAVE_MS);
    },
    look,
    fill,
    makeWay(e) {
      if (playing === null || e.type !== ANIMATION_FEED_EVENTS.play) return;
      const { lane, durationMs } = e.payload as Partial<AnimationPlayPayload>;
      for (const p of plays.filter((p) => p.lane === lane && p.until > now())) send(event(ANIMATION_FEED_EVENTS.stop, { id: p.id }));
      plays = plays.filter((p) => p.lane !== lane);
      if (lane === "alerts") turnIn((durationMs ?? TURN_MS) + GAP_MS);
    },
    async stop() {
      stopLeaving();
      stopEvents?.();
      stopped = true;
      look();
      await changes;
    },
  };
}
