/**
 * The player: feed client, layout, widget host, frame loop and audio graph wired together.
 * Browser-free (everything comes in as ports), so the whole page logic runs in unit tests;
 * mountPlayer in mount.ts supplies the browser ports.
 *
 * Previews and the layout editor run the same player without a feed and call applyState and
 * emit directly.
 */
import {
  ANIMATION_FEED_EVENTS,
  DEMO_ID,
  layoutNumberOf,
  LOOK_LIMITS,
  LOOK_PREVIEW_OVERLAY,
  ok,
  OVERLAY_MAX_INBOUND_BYTES,
  OVERLAY_WIDGET_EVENTS as WIDGET_EVENTS,
  type PlayerAudioState,
  type PlayerTheme,
  type Result,
  type StreamEvent,
} from "@showsteward/protocol";
import { builtInLibrary } from "./animation-packs/index.js";
import { animationStage } from "./animation/stage-widget.js";
import type { AudioGraph } from "./audio/audio-graph.js";
import { createEventBus } from "./events/event-bus.js";
import { createFeedClient, type FeedClient, type FeedClientDeps, type StatusFields } from "./feed/feed-client.js";
import { createFrameLoop } from "./frames/frame-loop.js";
import { resolveView, type Size } from "./layout/layout.js";
import { createAlertCards } from "./looks/alert-cards.js";
import type { Draw } from "./looks/drawings.js";
import { createLooks, type LookFrames } from "./looks/looks.js";
import type { FrameSource, OpenSocket, TimerHandle, Timers, Visibility } from "./ports.js";
import { parsePlayerState, type PlayerState } from "./state/player-state.js";
import { createChatHistory } from "./widgets/chat-history.js";
import { createWidgetHost, type Surface } from "./widgets/host.js";
import { chat } from "./widgets/chat.js";
import { chatHighlight } from "./widgets/chat-highlight.js";
import { nowPlaying } from "./widgets/now-playing.js";
import { nextStream } from "./widgets/next-stream.js";
import { endCredits } from "./widgets/end-credits.js";
import { wheel } from "./widgets/wheel.js";
import { heistCard } from "./widgets/heist-card.js";
import { giveawayCard } from "./widgets/giveaway-card.js";
import { leaderboard } from "./widgets/leaderboard.js";
import { counter } from "./widgets/counter.js";
import { countdown } from "./widgets/countdown.js";
import { goal } from "./widgets/goal.js";
import { image } from "./widgets/image.js";
import { latestDonation, latestFollower } from "./widgets/latest.js";
import { emoteWall } from "./widgets/emote-wall.js";
import { eventList } from "./widgets/event-list.js";
import { streamTops } from "./widgets/stream-tops.js";
import { poll, prediction } from "./widgets/poll.js";
import { hypeTrain } from "./widgets/hype-train.js";
import { sounds } from "./widgets/sounds.js";
import { createWidgetRegistry, type WidgetRegistry } from "./widgets/registry.js";
import { textLabel } from "./widgets/text-label.js";

/** Shows the view's region scaled to the page (the DOM version is in browser.ts). */
export interface Stage {
  show(region: Size): void;
  /** S-O01: the overlay theme's accent and font for everything on the stage; null puts the theme's own back. */
  theme?(theme: PlayerTheme | null): void;
  /** The panic button's "Hide the overlay": nothing on the stage is seen, and the widgets stay as they are. */
  hide?(hidden: boolean): void;
}

export interface PlayerFeedOptions {
  readonly url: string;
  readonly overlay: string;
  readonly openSocket: OpenSocket;
  readonly onVersionMismatch?: (serverVersion: number) => void;
  /** The page build the Core serves, on each connect (feed-client.ts onPageBuild). */
  readonly onPageBuild?: (build: string | null) => void;
  /** Where the page's sound goes (feed-client.ts onMixer). */
  readonly onMixer?: FeedClientDeps["onMixer"];
  /** Timing overrides, mainly for tests. */
  readonly tuning?: Pick<FeedClientDeps, "backoff" | "helloTimeoutMs" | "stateWaitMs" | "keepaliveMs" | "statusGapMs">;
}

export interface PlayerDeps {
  readonly timers: Timers;
  readonly frames: FrameSource;
  readonly surface: Surface;
  readonly stage: Stage;
  /** Widget types; default: the built-in ones (defaultRegistry). */
  readonly registry?: WidgetRegistry;
  readonly visibility?: Visibility;
  /** Tells each time the page's scene comes on stream. Left out for a preview, which is never on stream. */
  readonly comesOnAir?: (onComes: () => void) => () => void;
  readonly audio?: AudioGraph | null;
  /** Null for a preview that is fed directly. */
  readonly feed?: PlayerFeedOptions | null;
  /** The old view to show (from before layouts), null for the layout showing now. */
  readonly view?: string | null;
  /** Draws widgets and alerts in the theme's HTML (decision 91); the browser's by default in mount.ts. Left out: nothing is drawn. */
  readonly draw?: Draw;
  /** Decision 72: draws widgets' own looks. Only for a page of the overlay server's, which serves them; elsewhere the built-in ones show. */
  readonly looks?: LookFrames | null;
  /** Problems found before start (e.g. a bad address parameter), shown in the first status report. */
  readonly problems?: readonly string[];
}

export interface Player {
  readonly registry: WidgetRegistry;
  readonly audio: AudioGraph | null;
  /** Show a state (as the feed would). Ignored, with the reason, if it is not a valid state. */
  applyState(state: unknown): Result<PlayerState>;
  /** Pass a feed event to the widgets (as the feed would). */
  emit(event: StreamEvent): void;
  status(): StatusFields;
  /** Ids of the widgets on show. */
  widgets(): string[];
  /** Something is on show or waiting to be (an alert, an animation): not a moment to reload. */
  busy(): boolean;
  dispose(): void;
}

/**
 * What leaves or moves fades out for this long, then what comes or moved fades in, when a layout's own address (decision
 * 61) goes to another layout: another game has been picked (decision 77), and OBS changes no scene. The old single
 * address changes at once, as it does so with the scene, where OBS's own transition runs.
 */
export const LAYOUT_FADE_MS = 250;

/** As many of a demo's lines as a chat box may still show. */
const DEMO_LINES_MOST = 200;
const MAX_ERRORS = 20;
/** Letters may take more than a byte each. */
const STATUS_LONGEST = OVERLAY_MAX_INBOUND_BYTES / 2;
/** How long one problem counts. One that is still going on is reported again and stays. */
export const ERROR_KEPT_MS = 5 * 60_000;

const NO_AUDIO: PlayerAudioState = { master: 1, buses: {}, ducks: [] };

/** The built-in widget types. */
export function defaultRegistry(): WidgetRegistry {
  const registry = createWidgetRegistry();
  registry.register(textLabel);
  registry.register(chat);
  registry.register(counter);
  // O-07's widgets.
  registry.register(image);
  registry.register(countdown);
  registry.register(goal);
  registry.register(latestFollower);
  registry.register(latestDonation);
  // O-11: the chat highlight card.
  registry.register(chatHighlight);
  // Decision record 38: the event list (O-10), Top of the stream (O-13) and the emote wall (O-12).
  registry.register(eventList);
  registry.register(streamTops);
  // Decision record 40: shown only while one runs on Twitch (O-17 to O-19).
  registry.register(poll);
  registry.register(prediction);
  registry.register(hypeTrain);
  // O-31 (decision record 66): a sound's video while it plays.
  registry.register(sounds);
  // O-32 (decision 68): the giveaway card while a giveaway runs.
  registry.register(giveawayCard);
  // O-04: what is playing (milestone M9).
  registry.register(nowPlaying);
  // O-24: the next stream on the Twitch schedule (decision record 56).
  registry.register(nextStream);
  // O-26: end credits (decision record 58).
  registry.register(endCredits);
  // O-25: a wheel of the streamer's own choices while it spins (decision record 58).
  registry.register(wheel);
  // O-28/O-29 (decision record 60): the heist card while a heist runs, and the leaderboard.
  registry.register(heistCard);
  registry.register(leaderboard);
  registry.register(emoteWall);
  registry.register(animationStage({ library: builtInLibrary }));
  return registry;
}

export function createPlayer(deps: PlayerDeps): Player {
  const registry = deps.registry ?? defaultRegistry();
  const audio = deps.audio ?? null;
  const view = deps.view ?? null;
  /** Recent problems, oldest first. `state`: about the state itself, so it lasts until one applies cleanly. */
  let errors: { message: string; at: number; state: boolean }[] = [];
  const events = createEventBus();
  const chatHistory = createChatHistory(() => deps.timers.now());
  /** The chat lines a layout's demo made up (Core layout-demo.ts), which it takes away itself, unless it stops half-way. */
  let demoLines: string[] = [];
  const emit = (event: StreamEvent) => {
    if (event.type === WIDGET_EVENTS.chatMessage) {
      const { id } = event.payload as { id?: unknown };
      if (typeof id === "string" && id.startsWith(DEMO_ID)) demoLines = [...demoLines, id].slice(-DEMO_LINES_MOST);
    }
    events.emit(event);
    chatHistory.note(event);
  };
  const fadeMs = layoutNumberOf(deps.feed?.overlay ?? "") === null ? 0 : LAYOUT_FADE_MS;
  /** The layout on show (decision record 47); undefined before the first, and where layouts have no id. */
  let showing: string | undefined;
  const frames = createFrameLoop(deps.frames);
  let feed: FeedClient | null = null;
  let current: PlayerState | null = null;

  const addError = (message: string, state: boolean) => {
    const at = deps.timers.now();
    const last = errors[errors.length - 1];
    if (last?.message === message) {
      last.at = at;
      return;
    }
    errors = [...errors, { message, at, state }].slice(-MAX_ERRORS);
    feed?.reportStatus();
  };
  const report = (message: string) => addError(message, false);
  const dropStateErrors = () => {
    const left = errors.filter((e) => !e.state);
    if (left.length === errors.length) return;
    errors = left;
    feed?.reportStatus();
  };

  let wasHidden = false;
  /** While a look draws an alert the Core hears from this page often, so it notices when one makes the page stand still. */
  let beat: TimerHandle | null = null;
  const stopBeat = (): void => {
    if (beat !== null) deps.timers.clear(beat);
    beat = null;
  };
  /** The first at once, as the look may be about to do it. */
  const startBeat = (): void => {
    feed?.reportStatus(true);
    const wait = (): void => {
      beat = deps.timers.set(() => {
        beat = null;
        feed?.reportStatus(true);
        wait();
      }, LOOK_LIMITS.answer.beatMs);
    };
    wait();
  };
  const cards = deps.looks
    ? createAlertCards({
        timers: deps.timers,
        frames: deps.looks,
        changed() {
          if (cards?.playing() === (beat !== null)) return feed?.reportStatus();
          if (beat === null) return startBeat();
          stopBeat();
          feed?.reportStatus();
        },
        hidden: () => wasHidden,
        watch: deps.feed?.overlay !== LOOK_PREVIEW_OVERLAY,
      })
    : null;
  const looks = deps.looks
    ? createLooks({
        timers: deps.timers,
        frames: deps.looks,
        changed: () => feed?.reportStatus(),
        hidden: () => wasHidden,
        busy: () => cards?.playing() ?? false,
        watch: deps.feed?.overlay !== LOOK_PREVIEW_OVERLAY,
      })
    : null;
  const host = createWidgetHost({
    registry,
    surface: deps.surface,
    services: { timers: deps.timers, frames, events, audio, recentChat: () => chatHistory.lines(), cards },
    report,
    onRecovered: () => feed?.reportStatus(),
    ...(deps.draw ? { draw: deps.draw } : {}),
    ...(looks ? { cover: (...args) => looks.cover(...args) } : {}),
  });

  const render = (state: PlayerState) => {
    const resolved = resolveView(state, view);
    if (!resolved.ok) {
      addError(resolved.error, true);
      deps.stage.show(state.layout.canvas);
      host.clear();
      return;
    }
    deps.stage.show(resolved.value.region);
    deps.stage.theme?.(state.theme ?? null);
    looks?.theme(state.theme ?? null);
    host.theme(state.theme ?? null);
    const was = showing;
    showing = view === null ? state.layout.id : undefined;
    // Another layout: what moves, comes or leaves may fade. Any other change is drawn at once.
    if (was !== undefined && showing !== undefined && was !== showing && state.hidden !== true) host.change(resolved.value.widgets, fadeMs);
    else host.apply(resolved.value.widgets);
  };

  const applyState = (raw: unknown): Result<PlayerState> => {
    const parsed = parsePlayerState(raw);
    if (!parsed.ok) {
      addError(`A state was ignored: ${parsed.error}`, true);
      return parsed;
    }
    current = parsed.value;
    dropStateErrors();
    const hidden = current.hidden === true;
    // Before anything in this state is drawn, and after it when it is shown again.
    if (hidden) deps.stage.hide?.(true);
    render(current);
    if (!hidden) deps.stage.hide?.(false);
    // A hidden overlay is silent too. A state with no volumes of its own puts the full one back.
    const { audio: volumes } = current;
    if (hidden) audio?.applyState({ ...(volumes ?? NO_AUDIO), master: 0 });
    else audio?.applyState(volumes ?? (wasHidden ? NO_AUDIO : undefined));
    wasHidden = hidden;
    return ok(current);
  };

  const clear = () => {
    current = null;
    showing = undefined;
    host.clear();
    audio?.applyState(undefined);
  };

  const status = (): StatusFields => {
    // Old ones drop out here: the feed asks for a status every half minute, which tells the Core.
    const now = deps.timers.now();
    errors = errors.filter((e) => e.state || now - e.at < ERROR_KEPT_MS);
    // The page's own address does not change, so a problem with it lasts as long as the page, and a widget that is
    // missing is a problem for as long as it is.
    const messages = [...new Set([...(deps.problems ?? []), ...host.problems(), ...errors.map((e) => e.message)])];
    const own = looks?.reports();
    const alertLooks = cards?.reports();
    const said: StatusFields = {
      fps: frames.fps(),
      visible: deps.visibility?.visible() ?? true,
      errors: messages.slice(0, MAX_ERRORS),
      ...(own ? { looks: own } : {}),
      ...(alertLooks ? { alertLooks } : {}),
    };
    // The Core drops a page that sends more than it takes. How the looks are says more than the last of a long list.
    while (said.errors.length > 0 && JSON.stringify(said).length > STATUS_LONGEST) said.errors.pop();
    // Nor more of the alerts' than fit: those with nothing wrong are last.
    while (said.alertLooks && said.alertLooks.looks.length > 0 && JSON.stringify(said).length > STATUS_LONGEST)
      said.alertLooks = { ...said.alertLooks, looks: said.alertLooks.looks.slice(0, -1) };
    return said;
  };

  const stopWatchingVisibility = deps.visibility?.subscribe(() => feed?.reportStatus());
  const stopWatchingAir = deps.comesOnAir?.(() => host.comesOnAir());

  if (deps.feed) {
    const options = deps.feed;
    feed = createFeedClient({
      ...options.tuning,
      url: options.url,
      overlay: options.overlay,
      openSocket: options.openSocket,
      timers: deps.timers,
      onState: (state) => void applyState(state),
      onEvent: emit,
      onNoState: clear,
      // Nothing the old run held can be hidden by the new one, so it leaves.
      onNewRun: () => {
        for (const id of demoLines.splice(0))
          emit({ id: `new-run-${id}`, type: WIDGET_EVENTS.chatDelete, timestamp: deps.timers.now(), source: "overlay", payload: { id } });
        events.emit({ id: "new-run", type: ANIMATION_FEED_EVENTS.held, timestamp: deps.timers.now(), source: "overlay", payload: { plays: [] } });
        host.retry();
        looks?.retry();
        cards?.retry();
      },
      onIgnored: report,
      ...(options.onVersionMismatch ? { onVersionMismatch: options.onVersionMismatch } : {}),
      ...(options.onPageBuild ? { onPageBuild: options.onPageBuild } : {}),
      ...(options.onMixer ? { onMixer: options.onMixer } : {}),
      status,
    });
    feed.start();
  }

  return {
    registry,
    audio,
    applyState,
    emit,
    status,
    widgets: () => host.mounted(),
    busy: () => host.busy(),
    dispose() {
      feed?.stop();
      stopWatchingVisibility?.();
      stopWatchingAir?.();
      host.dispose();
      looks?.dispose();
      cards?.dispose();
      stopBeat();
      events.clear();
      frames.dispose();
      audio?.dispose();
    },
  };
}
