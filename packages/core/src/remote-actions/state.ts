/**
 * The Remote API's state feed (protocol RemoteState): what decks and plugins light their buttons
 * from, put together from the same Core methods the dashboard reads. A part that can't be read
 * (OBS off, Twitch not signed in) is null or empty, never an error.
 */
import {
  DEFAULT_GAME_LAYOUT_TARGET,
  DEFAULT_LAYOUT_GROUP_NAME,
  mixerChannelIcon,
  OVERLAY_LAYOUT_LIMITS,
  overlayParts,
  REMOTE_LIMITS,
  REMOTE_OVERLAY_WIDGETS,
  REMOTE_PANIC_OFF,
  remotePanic,
  type DeckRecent,
  type GiveawayNow,
  type MixerState,
  type PlayerWidget,
  type RemoteChoices,
  type RemoteFilter,
  type RemoteState,
} from "@showsteward/protocol";
import type { Clock } from "../ports/index.js";
import { volumePercent, type CallCore } from "./runner.js";

export interface RemoteStateDeps {
  call: CallCore;
  music: () => {
    nowPlaying: { status: string; track: { metadata: { title: string; artist: string } } | null; positionSec: number; durationSec: number; onStream: boolean };
    settings: { streamVolume: number; listenVolume: number };
    playlist: { id: string } | null;
  };
  lowered: () => boolean;
  show: () => RemoteState["show"];
  /** The warnings button (D-45). */
  warnings: () => RemoteState["warnings"];
  /** What the overlay shows (decision record 48); null while it is not known. */
  overlay: () => { hiddenBy: "panic" | "rule" | null; order: string[]; widgets: { id: string; on: string[]; off: string[] }[] } | null;
  /** The mixer (decision 81); null where there is none. */
  mixer: () => MixerState | null;
  /** OBS's filters, and whether each is on; empty until they have been read. */
  filters: () => RemoteFilter[];
  clock: Clock;
}

const quiet = async <T>(read: () => Promise<T>): Promise<T | null> => {
  try {
    return await read();
  } catch {
    return null;
  }
};

/**
 * A name a button could hold. OBS allows longer ones, but a button with one could not be saved or pressed,
 * and cut short it would name something that isn't there: it is left out everywhere instead.
 */
const usableName = (name: string): boolean => name.length > 0 && name.length <= REMOTE_LIMITS.target;

export async function collectRemoteState(deps: RemoteStateDeps): Promise<RemoteState> {
  const { call } = deps;
  const [live, stats, queues, audio, obs, chat, shield, polls, reading, counters, panic, giveaways] = await Promise.all([
    quiet(() => call("stream.getLive", {})),
    quiet(() => call("streamStats.get", {})),
    quiet(() => call("queues.getState", {})),
    quiet(() => call("alertAudio.get", {})),
    quiet(() => call("obs.getState", {})),
    quiet(() => call("chat.getSettings", {})),
    quiet(() => call("shield.get", {})),
    quiet(() => call("polls.get", {})),
    quiet(() => call("readAloud.get", {})),
    quiet(() => call("counters.list", {})),
    quiet(() => call("panic.get", {})),
    quiet(() => call("giveaways.get", {})),
  ]);
  const alerts = queues?.lanes.find((l) => l.id === "alerts");
  const music = deps.music();
  const modes = chat?.modes ?? null;
  return {
    at: deps.clock.now().getTime(),
    stream: {
      live: live?.live ?? null,
      startedAt: live?.startedAt ?? null,
      viewers: stats?.viewers ?? null,
      nextAdAt: stats?.ads?.nextAdAt ?? null,
    },
    alerts: {
      paused: alerts?.paused ?? false,
      held: alerts?.held ?? false,
      heldCount: alerts ? alerts.heldCounts.total + alerts.heldCounts.test : 0,
      soundsMuted: audio?.muted ?? false,
    },
    music: {
      playing: music.nowPlaying.status === "playing",
      title: music.nowPlaying.track?.metadata.title.slice(0, 300) ?? null,
      artist: music.nowPlaying.track?.metadata.artist.slice(0, 300) ?? null,
      // The player keeps 0 to 1; the feed says 0 to 100, as the sliders do.
      streamVolume: volumePercent(music.settings.streamVolume),
      listenVolume: volumePercent(music.settings.listenVolume),
      lowered: deps.lowered(),
      positionSec: Math.max(0, music.nowPlaying.positionSec || 0),
      durationSec: Math.max(0, music.nowPlaying.durationSec || 0),
      onStream: music.nowPlaying.onStream,
      playlist: music.playlist?.id.slice(0, 64) ?? null,
    },
    obs:
      obs && obs.status === "connected"
        ? {
            scene: obs.currentScene && usableName(obs.currentScene.name) ? obs.currentScene.name : null,
            scenes: obs.scenes
              .map((s) => s.name)
              .filter(usableName)
              .slice(0, 200),
            mics: obs.mics
              .filter((m) => usableName(m.name))
              .slice(0, 32)
              .map((m) => ({ name: m.name, muted: m.muted })),
            recording: obs.readings?.recording ?? false,
            filters: deps.filters(),
          }
        : null,
    chat: modes
      ? {
          slowSeconds: modes.slowSeconds,
          followersOnly: modes.followersMinutes !== null,
          subsOnly: modes.subscribersOnly,
          emotesOnly: modes.emotesOnly,
          unique: modes.uniqueChat,
        }
      : null,
    shield: shield?.active ?? null,
    panic: panic ? remotePanic(panic) : REMOTE_PANIC_OFF,
    show: deps.show(),
    poll: polls?.poll ? { running: polls.poll.status === "running", question: polls.poll.question.slice(0, 200) } : null,
    prediction: polls?.prediction ? { status: polls.prediction.status, question: polls.prediction.question.slice(0, 200) } : null,
    readingAloud: reading?.reading != null,
    readAloudPaused: reading?.paused === true,
    counters: (counters?.counters ?? []).map((c) => ({ id: c.id, name: c.name, value: c.value })),
    overlay: overlayPart(deps.overlay),
    warnings: deps.warnings(),
    giveaway: giveawayPart(giveaways?.now ?? null),
    mixer: mixerPart(deps.mixer),
  };
}

/** Decision 81: the mixer, or null where it can't run: then no deck has its sounds, and nothing of it can be pressed. */
function mixerOf(read: () => MixerState | null): MixerState | null {
  try {
    const state = read();
    return state?.supported ? state : null;
  } catch {
    return null;
  }
}

/** Each sound's name, icon, volume and mute, on the stream and in the headphones. No meters: they change too often for the feed. */
function mixerPart(read: () => MixerState | null): RemoteState["mixer"] {
  const state = mixerOf(read);
  return (
    state && {
      on: state.on,
      channels: state.channels.map((c) => ({
        id: c.id,
        name: c.name,
        icon: mixerChannelIcon(c),
        volume: c.volume,
        muted: c.muted,
        ears: { volume: c.ears.volume, muted: c.ears.muted },
      })),
    }
  );
}

/** Decision 68: the giveaway running now, for the Giveaways buttons; null when none runs. The claim countdown is the latest winner's. */
export function giveawayPart(now: GiveawayNow | null): RemoteState["giveaway"] {
  if (!now) return null;
  const latest = now.winners.findLast((w) => w.state !== "redrawn");
  return {
    giveaway: now.giveaway,
    phase: now.phase,
    count: now.count,
    endsAt: now.endsAt,
    claimUntil: latest && latest.state !== "accepted" ? latest.claimUntil : null,
  };
}

/** The overlay's part of the feed; null when it can't be read, never an error. A widget whose id is too long for a key is left out. */
function overlayPart(read: RemoteStateDeps["overlay"]): RemoteState["overlay"] {
  try {
    const shown = read();
    if (!shown) return null;
    return {
      hiddenBy: shown.hiddenBy,
      order: shown.order.slice(0, OVERLAY_LAYOUT_LIMITS.layouts),
      widgets: shown.widgets.filter((w) => w.id.length <= 64).slice(0, REMOTE_OVERLAY_WIDGETS),
    };
  } catch {
    return null;
  }
}

export interface RemoteChoicesDeps {
  call: CallCore;
  /** Commands with their names ("hype", without the "!"), and the other rules. */
  commands: () => { id: string; name: string }[];
  rules: () => { id: string; name: string }[];
  playlists: () => { id: string; name: string }[];
  /** The overlay's layouts and their widgets (decision record 48). */
  layouts: () => readonly { id: string; name: string; widgets: readonly PlayerWidget[] }[];
  /** The mixer (decision 81); null where there is none. */
  mixer: () => MixerState | null;
}

/** What hotkeys and buttons can point at, from the Core's own lists. */
export async function collectRemoteChoices(deps: RemoteChoicesDeps): Promise<RemoteChoices> {
  const [animations, obs, counters, wheels, giveaways, gameLayouts] = await Promise.all([
    quiet(() => deps.call("animations.list", {})),
    quiet(() => deps.call("obs.getState", {})),
    quiet(() => deps.call("counters.list", {})),
    quiet(() => deps.call("wheels.get", {})),
    quiet(() => deps.call("giveaways.get", {})),
    quiet(() => deps.call("gameLayouts.get", {})),
  ]);
  const games = (gameLayouts?.games ?? []).map((g) => ({ id: g.id, name: g.name }));
  return {
    commands: deps.commands().slice(0, 1000),
    rules: deps.rules().slice(0, 1000),
    animations: (animations?.animations ?? []).slice(0, 2000).map((a) => ({ id: a.id, name: a.name })),
    scenes:
      obs?.status === "connected"
        ? obs.scenes
            .map((s) => s.name)
            .filter(usableName)
            .slice(0, 200)
        : [],
    inputs:
      obs?.status === "connected"
        ? obs.mics
            .map((m) => m.name)
            .filter(usableName)
            .slice(0, 200)
        : [],
    counters: (counters?.counters ?? []).map((c) => ({ id: c.id, name: c.name, step: c.step, min: c.min })),
    playlists: deps.playlists().slice(0, 500),
    // S-44: only wheels that are switched on can be spun.
    wheels: (wheels?.wheels ?? []).filter((e) => e.wheel.on).map((e) => ({ id: e.wheel.id, name: e.wheel.name })),
    // Decision 68: the saved giveaways, for "Run a giveaway".
    giveaways: (giveaways?.saved ?? []).slice(0, 50).map((g) => ({ id: g.id, name: g.name.slice(0, 60) })),
    // Decision 77: Default, then the games; nothing to pick before there is a game.
    gameLayouts: games.length > 0 ? [{ id: DEFAULT_GAME_LAYOUT_TARGET, name: DEFAULT_LAYOUT_GROUP_NAME }, ...games] : [],
    // Decision 81: every sound, whether or not the mixer is on, so a deck can be set up before it is.
    mixerChannels: (mixerOf(deps.mixer)?.channels ?? []).map((c) => ({ id: c.id, name: c.name })),
    ...overlayChoices(deps.layouts),
  };
}

/** What "Show or hide a widget" can point at: each widget once, named as the rule editor names it. */
function overlayChoices(read: RemoteChoicesDeps["layouts"]): Pick<RemoteChoices, "layouts" | "widgets"> {
  try {
    const { layouts, parts } = overlayParts(read());
    return {
      layouts: layouts.slice(0, OVERLAY_LAYOUT_LIMITS.layouts).map((l) => ({ id: l.id, name: l.name.slice(0, OVERLAY_LAYOUT_LIMITS.name) })),
      widgets: parts
        .filter((w) => w.id.length <= 64)
        .slice(0, REMOTE_OVERLAY_WIDGETS)
        .map((w) => ({ id: w.id, name: w.label.slice(0, 200), layouts: [...w.layouts] })),
    };
  } catch {
    return { layouts: [], widgets: [] };
  }
}

/**
 * K-03's read-only strip: the newest chat lines (not held back by AutoMod, not removed, not
 * ShowSteward's own notices) and the newest activity, in plain words. Empty when not known.
 */
export async function collectDeckRecent(call: CallCore): Promise<DeckRecent> {
  const [log, activity] = await Promise.all([quiet(() => call("chat.getLog", {})), quiet(() => call("activity.get", {}))]);
  const chat = (log?.entries ?? [])
    .filter((e) => e.user && !e.deleted && !e.held && !e.notice && !e.caught && e.text)
    .slice(-40)
    .map((e) => ({
      key: e.key.slice(0, 80),
      name: e.user!.displayName.slice(0, 64),
      colour: e.display?.color ?? "",
      badge: e.user!.roles.includes("moderator") ? ("mod" as const) : e.user!.roles.includes("vip") ? ("vip" as const) : null,
      text: e.text.slice(0, 600),
      at: e.at,
    }));
  const events = (activity?.entries ?? []).slice(0, 30).map((e) => {
    const first = e.words[0];
    const who = first?.bold ? first.text : "";
    const text = (who ? e.words.slice(1) : e.words)
      .map((w) => w.text)
      .join("")
      .trim();
    return { id: e.id.slice(0, 80), icon: e.icon.slice(0, 20), who: who.slice(0, 100), text: text.slice(0, 400), at: e.at };
  });
  return { chat, events };
}
