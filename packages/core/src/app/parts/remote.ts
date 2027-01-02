/**
 * Remote control (roadmap 11): global hotkeys, deck buttons and the Remote API.
 */
import path from "node:path";
import {
  type AppMethodHandlers,
  DEFAULT_GAME_LAYOUT_TARGET,
  DEFAULT_LAYOUT_GROUP_NAME,
  overlayParts,
  panicIsSetOff,
  remoteAction,
  type RemoteTargetKind,
  type StreamEvent,
} from "@showsteward/protocol";
import { commandTrigger, type createEngine, type createRuleStore } from "../../engine/index.js";
import { createDeck, deckArea } from "../../deck/index.js";
import { createHotkeys } from "../../hotkeys/index.js";
import { createRemoteApi } from "../../remote-api/index.js";
import { type AnimationLookups, type createOverlay, everyLayout, findAnimation, overlayLayoutArea, widgetShowProblem } from "../../overlay/index.js";
import {
  type CallCore,
  collectDeckRecent,
  collectRemoteChoices,
  collectRemoteState,
  createObsFilters,
  createRemoteRunner,
} from "../../remote-actions/index.js";
import type { createActivity } from "../../activity/index.js";
import type { createAnimationLibrary } from "../../animations/index.js";
import type { createCatchUp } from "../../catch-up/index.js";
import type { createCounters } from "../../counters/index.js";
import type { createGames } from "../../points/index.js";
import type { createGiveaways } from "../../giveaways/index.js";
import type { Mixer } from "../../mixer/index.js";
import type { Obs } from "../../obs/index.js";
import type { createPanic } from "../../panic/index.js";
import { systemSchedule } from "../../ports/index.js";
import type { createShows } from "../../shows/index.js";
import type { createStreamStats } from "../../stream-stats/index.js";
import type { createWarnings } from "../../warnings/index.js";
import type { createWheels } from "../../wheels/index.js";
import { stateTopic } from "../state-topics.js";
import type { assembleMusic } from "./music.js";
import type { createWindowLauncher } from "../shell.js";
import type { Shared } from "./shared.js";

export interface RemoteNeeds {
  /** True while the Core starts or runs. */
  serving: () => boolean;
  windowLauncher: ReturnType<typeof createWindowLauncher>;
  rules: ReturnType<typeof createRuleStore>;
  ruleRunName: (rule: NonNullable<ReturnType<ReturnType<typeof createRuleStore>["get"]>>) => string;
  activity: ReturnType<typeof createActivity>;
  counters: ReturnType<typeof createCounters>;
  animationLibrary: ReturnType<typeof createAnimationLibrary>;
  animationLookups: AnimationLookups;
  catchUp: ReturnType<typeof createCatchUp>;
  overlayLayout: ReturnType<typeof createOverlay>;
  streamStats: ReturnType<typeof createStreamStats>;
  engine: ReturnType<typeof createEngine>;
  callCore: CallCore;
  panic: ReturnType<typeof createPanic>;
  shows: ReturnType<typeof createShows>;
  warnings: ReturnType<typeof createWarnings>;
  wheels: ReturnType<typeof createWheels>;
  games: ReturnType<typeof createGames>;
  giveaways: ReturnType<typeof createGiveaways>;
  music: Pick<ReturnType<typeof assembleMusic>, "music" | "musicPlayback">;
  /** The mixer (decision 81); null in a copy without one. */
  mixer: Pick<Mixer, "state" | "update" | "subscribe"> | null;
  /** Null in a copy without OBS. */
  obs: Obs | null;
  rehearsing: () => boolean;
}

/** Decision 81: says when a sound of the mixer's is renamed, added or taken out, for the hotkey rows' words. Not at every turn of a dial. */
function followSounds(mixer: Pick<Mixer, "state" | "subscribe">, changed: () => void): () => void {
  const names = (state: ReturnType<Mixer["state"]>): string => JSON.stringify(state.channels.map((c) => [c.id, c.name]));
  let was = names(mixer.state());
  return mixer.subscribe((state) => {
    const is = names(state);
    if (is === was) return;
    was = is;
    changed();
  });
}

/** One list of things that can be asked from outside a rule, and the three ways to ask: a hotkey, a deck, the Remote API. */
export function assembleRemote({ deps, settings, secrets, clock, logger, diagnostics, bus, actions, steps, cleanups, publish }: Shared, needs: RemoteNeeds) {
  const { windowLauncher, rules, ruleRunName, activity, counters, animationLibrary, animationLookups, catchUp, overlayLayout } = needs;
  const { streamStats, engine, callCore, panic, shows, warnings, wheels, games, giveaways } = needs;
  const { music, musicPlayback } = needs.music;
  const { mixer } = needs;
  const obsFilters = needs.obs && createObsFilters({ obs: needs.obs, schedule: systemSchedule, logger, onChange: () => remoteApi.stateMayHaveChanged() });
  let lastRaid: StreamEvent | null = null;
  /** A widget of any layout, also one of a group that isn't in use now (decision 77): it is there again when its game is picked. */
  const widgetName = (id: string): string | undefined => overlayParts(everyLayout(overlayLayout.saved())).parts.find((p) => p.id === id)?.label;
  const remoteRunner = createRemoteRunner({
    call: callCore,
    rule: (id) => {
      const rule = rules.get(id);
      return rule ? { id: rule.id, name: ruleRunName(rule), enabled: rule.enabled } : null;
    },
    fire: (ruleId, from, app) => {
      const fired = engine.fire(ruleId, { from, ...(app ? { app } : {}) });
      return fired.ok ? { ok: true } : { ok: false, error: fired.error };
    },
    rehearsing: needs.rehearsing,
    catchUp: { hold: () => catchUp.hold(), release: () => catchUp.release("queues-setting") },
    // The runner converts the player's 0 to 1 volumes to the action list's percent. Playlists include Plex's.
    music: {
      state: () => {
        const { nowPlaying, playingFrom, settings: levels } = music.state();
        return { nowPlaying, playingFrom, settings: levels, playlists: musicPlayback.playlistNames() };
      },
      isPlaying: () => music.isPlaying(),
      play: () => music.play(),
      pause: () => music.pause(),
      next: () => music.next(),
      previous: () => music.previous(),
      excludeCurrent: () => musicPlayback.excludeCurrent(),
      setVolumeFraction: (output, fraction) => music.setVolumeFraction(output, fraction),
      duck: (reason, options) => music.duck(reason, options),
      restore: (reason) => music.restore(reason),
      playPlaylist: (id) => musicPlayback.playPlaylist(id),
    },
    panic,
    shows,
    warnings: {
      show: () => {
        windowLauncher.open();
        const { count, first } = warnings.remote();
        return count === 0 ? "All good" : count === 1 ? first!.short : `${count} problems`;
      },
      quiet: () => warnings.quiet(),
    },
    // Decision record 48: the rule step's overlay methods and check, with names as the rule editor gives them.
    overlay: {
      problem: (widget, layout) => widgetShowProblem(overlayLayout, { widget, layout }),
      turnWidget: (id, layout, to, forMs) => overlayLayout.turnWidget(id, layout, to, forMs),
      turnWhole: (to, forMs) => overlayLayout.turnWhole(to, forMs),
      hiddenBy: () => overlayLayout.hiddenBy(),
      widgetName: (id) => widgetName(id) ?? null,
    },
    registry: actions,
    lastRaid: () => lastRaid,
    // The same snooze as D-14's, so the top bar's next ad moves with it.
    snoozeAd: async () => {
      const done = await streamStats.snooze();
      const parts = ["Ad snoozed"];
      if (done.nextAdAt !== null) {
        const minutes = Math.max(0, Math.round((done.nextAdAt - clock.now().getTime()) / 60_000));
        parts.push(`next ad in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`);
      }
      parts.push(`${done.snoozeCount} ${done.snoozeCount === 1 ? "snooze" : "snoozes"} left`);
      return parts.join(", ");
    },
    // Decision 68: Run, Close entries, Draw, Accept, Draw again, Pick someone in chat now, and Start a Coins raffle.
    giveaways,
    raffle: (params, by) => games.raffle(params, by),
    mixer,
    report: ({ action, ok, text, from, app }) =>
      activity.noteRemote({
        ok,
        text,
        label: remoteAction(action)?.label ?? action,
        how: app ? `from the ${app}` : from === "hotkey" ? "by a hotkey" : from === "deck" ? "from a deck button" : "from a remote control",
      }),
    clock,
    logger,
  });
  /** What the things are called that a hotkey or a deck's button points at. */
  const names = {
    command: (id: string) => {
      const rule = rules.get(id);
      return rule ? commandTrigger(rule)?.name : undefined;
    },
    rule: (id: string) => rules.get(id)?.name,
    animation: (id: string) => findAnimation(id, animationLookups)?.entry.name,
    counter: (id: string) => {
      const counter = counters.get(id);
      return counter ? { name: counter.name, step: counter.step } : undefined;
    },
    playlist: (id: string) => musicPlayback.playlistNames().find((p) => p.id === id)?.name,
    wheel: (id: string) => wheels.state().wheels.find((entry) => entry.wheel.id === id)?.wheel.name,
    giveaway: (id: string) => giveaways.state().saved.find((g) => g.id === id)?.name,
    gameLayout: (id: string) => (id === DEFAULT_GAME_LAYOUT_TARGET ? DEFAULT_LAYOUT_GROUP_NAME : overlayLayout.saved().games?.find((g) => g.id === id)?.name),
    mixerChannel: (id: string) => mixer?.state().channels.find((c) => c.id === id)?.name,
    widget: widgetName,
  };
  const hotkeys = createHotkeys({
    settings,
    run: (call) => remoteRunner.run(call, "hotkey"),
    refused: (label, reason) => activity.noteRemote({ ok: false, label, text: reason, how: "by a hotkey" }),
    names,
    logger,
    onChange: (state) => {
      if (needs.serving()) publish("hotkeys.state", state);
    },
  });
  const anyFreePort = deps.overlayPort === 0 ? 0 : undefined;
  /** What hotkeys and deck buttons can point at (S-20 "Add a hotkey", the deck editor). */
  const remoteChoices = () =>
    collectRemoteChoices({
      call: callCore,
      commands: () => rules.list("command").map((r) => ({ id: r.id, name: (commandTrigger(r)?.name ?? r.name).slice(0, 60) })),
      rules: () =>
        rules
          .list()
          .filter((r) => r.kind === "custom" || r.kind === "timer")
          .map((r) => ({ id: r.id, name: r.name.slice(0, 200) })),
      playlists: () => musicPlayback.playlistNames(),
      layouts: () => overlayLayout.saved().layouts,
      mixer: () => mixer?.state() ?? null,
    });
  const remotePorts: { port?: number; lanPort?: number; lanBind?: string } = {};
  const remotePort = deps.remote?.port ?? anyFreePort;
  const remoteLanPort = deps.remote?.lanPort ?? anyFreePort;
  const remoteLanBind = deps.remote?.lanBind ?? (anyFreePort === 0 ? "127.0.0.1" : undefined);
  if (remotePort !== undefined) remotePorts.port = remotePort;
  if (remoteLanPort !== undefined) remotePorts.lanPort = remoteLanPort;
  if (remoteLanBind !== undefined) remotePorts.lanBind = remoteLanBind;
  // The web deck's layouts (roadmap 11.5, S-22).
  // A scene, a microphone and a filter are pointed at by their names, and a poll and a prediction are written on the button itself.
  const nameOf: Partial<Record<RemoteTargetKind, (id: string) => string | undefined>> = {
    ...names,
    counter: (id) => names.counter(id)?.name,
    "game-layout": names.gameLayout,
    "mixer-channel": names.mixerChannel,
  };
  const deck = createDeck({ settings, nameOf: (kind, id) => nameOf[kind]?.(id) });
  /** Something has another name: the hotkey rows and the decks' buttons say the new one. */
  const renamed = (): void => {
    hotkeys.refresh();
    followNames();
  };
  const followNames = (): void => void deck.namesChanged().catch((err: unknown) => logger.warn("a deck button could not follow a new name", { error: err }));
  const remoteState = () =>
    collectRemoteState({
      call: callCore,
      music: () => {
        const { nowPlaying: now, settings: levels, playlist } = music.state();
        // A deck shows the track's label, which stays the same while "Send music to stream" is off.
        return { nowPlaying: { ...now, onStream: musicPlayback.state().track?.label === "stream" }, settings: levels, playlist };
      },
      lowered: () => remoteRunner.lowered(),
      show: () => shows.remote(),
      warnings: () => warnings.remote(),
      overlay: () => ({ hiddenBy: overlayLayout.hiddenBy(), ...overlayLayout.shownNow() }),
      mixer: () => mixer?.state() ?? null,
      filters: () => obsFilters?.list() ?? [],
      clock,
    });
  const remoteApi = createRemoteApi({
    settings,
    secrets,
    dataRoot: deps.dataRoot,
    clock,
    logger,
    connectionDir: deps.remote?.connectionDir ?? null,
    run: (call, from, app, client) => remoteRunner.run(call, from, app, client),
    clientGone: (client) => remoteRunner.clientGone(client),
    panic: (what) => {
      if (what.do === "press") return panicIsSetOff(panic.press("deck")) ? "Panic is on" : "ShowSteward is closing";
      if (what.do === "undo") return panic.undo("deck").phase === "off" ? "Panic isn't on" : "Panic undone";
      return panic.setDropHeld(what.on).dropHeld ? "Everything held is dropped at Undo" : "What is held plays after Undo";
    },
    state: () => remoteState(),
    choices: remoteChoices,
    deck: () => deck.get(),
    recent: () => collectDeckRecent(callCore),
    deckPageDir: deps.deckPageDir ? path.resolve(deps.deckPageDir) : null,
    pairingCheck: deps.pairingCheckForTests,
    ...remotePorts,
    onChange: (state) => {
      if (needs.serving()) publish("remote.state", state);
    },
  });
  let apiStarted = false;
  diagnostics.registerHealth("remote controls", () => remoteApi.health());
  /** The topics whose changes the Remote API's state feed shows. */
  const FEED_TOPICS: ReadonlySet<string> = new Set([
    "queues.state",
    "alertAudio.state",
    "obs.state",
    "chat.settings",
    "shield.state",
    "panic.state",
    "shows.state",
    "polls.state",
    "readAloud.state",
    "counters.state",
    "stream.live",
    "streamStats.state",
    "warnings.state",
  ]);
  /** The topics that say when a playlist, a wheel or a giveaway has another name. */
  const NAME_TOPICS: ReadonlySet<string> = new Set(["music.playlists", "wheels.state", "giveaways.state"]);
  /** The topics whose changes K-03's chat and events strip shows. */
  const RECENT_TOPICS: ReadonlySet<string> = new Set(["chat.log", "activity.log"]);

  return {
    remoteRunner,
    remoteChoices,
    remoteState,
    hotkeys,
    deck,
    /** A topic was published: the ones a deck shows reach it. */
    heard(topic: string): void {
      if (FEED_TOPICS.has(topic)) remoteApi.stateMayHaveChanged();
      if (RECENT_TOPICS.has(topic)) remoteApi.recentChanged();
      if (NAME_TOPICS.has(topic) && needs.serving()) renamed();
    },
    handlers: {
      ...hotkeys.handlers,
      ...remoteApi.handlers,
      "remote.choices": () => remoteChoices(),
      ...deck.handlers,
      "deck.live": () => remoteState(),
      "remote.run": (call) => remoteRunner.run(call, "api"),
    } satisfies Partial<AppMethodHandlers>,
    topics: [
      stateTopic("hotkeys.state", () => hotkeys.state(), null),
      stateTopic("remote.state", () => remoteApi.state(), null),
      stateTopic("deck.state", () => deck.get(), null),
    ],
    async start(): Promise<void> {
      // Remote control: the last raid (for "Shout out the last raider"), names in hotkey rows, and the feed.
      cleanups.push(
        bus.subscribe((event, meta) => {
          // A rehearsal's pretend raider is nobody to shout out later (D-47).
          if (event.type === "twitch.raid" && !meta.test && !meta.rehearsal) lastRaid = event;
        }),
      );
      await steps.start("Hotkeys", () => hotkeys.start());
      cleanups.push(
        rules.subscribe(renamed),
        counters.subscribe(renamed),
        animationLibrary.subscribe(renamed),
        // A widget renamed or removed: its hotkey row says so.
        settings.subscribe(overlayLayoutArea, renamed),
      );
      cleanups.push(music.subscribe(() => remoteApi.stateMayHaveChanged()));
      if (obsFilters) cleanups.push(obsFilters.start());
      if (mixer)
        cleanups.push(
          mixer.subscribe(() => remoteApi.stateMayHaveChanged()),
          followSounds(mixer, renamed),
        );
      // Decision record 48: a widget or the whole overlay shown or hidden lights its deck keys.
      cleanups.push(overlayLayout.subscribe(() => remoteApi.stateMayHaveChanged()));
      // S-22: a saved layout reaches the editor's other windows and every paired deck straight away.
      cleanups.push(
        settings.subscribe(deckArea, (value) => {
          publish("deck.state", value);
          remoteApi.deckChanged();
          followNames();
        }),
      );
      followNames();
      apiStarted = await steps.start("Remote controls", () => remoteApi.start());
    },
    /** For the steps of closing, in turn. */
    stopHotkeys: () => hotkeys.stop(),
    stopApi: async () => void (apiStarted && (await remoteApi.stop())),
    apiStarted: () => apiStarted,
  };
}
