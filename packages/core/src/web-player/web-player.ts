/**
 * The web player (S-M17, decision record 50): which sites it offers, whose turn it is to make music,
 * and where its sound goes. The panel itself is the window process's (apps/desktop, web-player/): it
 * says what it has open and whether that makes sound, every few seconds, and nothing of the page.
 *
 * Whose turn it is:
 * - The site makes sound: it has the sound, and ShowSteward's own queue waits (TurnTaking.takeOver).
 * - It pauses: it keeps its turn, so the play button carries on with it. Its turn ends when it is
 *   closed, and nothing starts by itself then (decision 104). When it can't be told whether it is paused
 *   or done, its turn ends after a while of silence, and the queue carries on.
 * - It is told to pause (the streamer played something from ShowSteward): its sound is held back at
 *   once, whatever the site does, until it has gone quiet. So two things never play at once, even when
 *   the site can't be paused from here.
 *
 * Play, pause, skip, the title and the artist come from the computer's own media controls, where there
 * are any; the page is never touched. Only Windows lets ShowSteward use them (other-apps). Nothing else
 * reaches a page's standard media buttons without running script in it: Electron has no API for them,
 * and media keys sent to the panel as key presses reach neither the page nor its buttons (measured with
 * Electron 45, `78c/media-keys-press-nothing`). The page's title is often the site's name, not the track, so it is never
 * taken for one. Elsewhere the page says so (`noControls`), and Pause still holds the sound back.
 */
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import {
  MUSIC_LIMITS,
  webPlayerAddress,
  type AppContract,
  type MethodParams,
  type MusicLabel,
  type MusicOutcome,
  type WebPlayerReport,
  type WebPlayerSite,
  type WebPlayerState,
  type WebSoundLinks,
  type WebSoundOutput,
  type WebSoundServerMessage,
} from "@showsteward/protocol";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import { useThenSay, type Settings } from "../settings/index.js";
import { WEB_PRESETS, webPlayerArea, type WebPlayerSettings } from "./area.js";
import { createSoundLinks, type SoundReceiver } from "./sound-link.js";
import type { NoMediaSessions } from "../other-apps/index.js";
import type { SiteLabels, TurnTaking, WebControl, WebMediaSession, WebMediaSessions, WebSource } from "./types.js";

/** The window process reports every 5 seconds; silence means it has gone, and its sound with it. */
export const REPORT_WITHIN_MS = 15_000;
/** How long a silent site keeps its turn when it can't be told whether it is paused: longer than the gap between two songs. */
export const SILENCE_MS = 10_000;

/** Why play, pause, skip and the title stay on the site's page: said after "Play, pause and skip, and the track title." */
const NO_CONTROLS: Record<NoMediaSessions | "now", string> = {
  mac: "On a Mac, ShowSteward has no way to reach them, so use the site's own buttons",
  linux: "On Linux, ShowSteward doesn't reach them yet, so use the site's own buttons",
  system: "On this computer, ShowSteward has no way to reach them, so use the site's own buttons",
  helper: "ShowSteward's tray icon reaches them, and it isn't running. Quit ShowSteward and open it again",
  now: "ShowSteward can't reach them just now",
};
/** The same, for a skip that could not be sent: "ShowSteward can't reach <site>'s own buttons <when>." */
const CANNOT_REACH: Record<NoMediaSessions | "now", string> = {
  mac: "on a Mac",
  linux: "on Linux",
  system: "on this computer",
  helper: "while the tray icon isn't running",
  now: "just now",
};

export interface WebPlayerDeps {
  settings: Settings;
  labels: SiteLabels;
  player: TurnTaking;
  /** The system's media controls (other-apps); null in tests that have none. */
  media: WebMediaSessions | null;
  /** The system's names for the window process, whose session the panel's is. */
  mediaApps: readonly string[];
  /** S-M01 "Send music to stream". */
  sendToStream(): boolean;
  logger: Logger;
  schedule?: Schedule;
  /** Tests only: the one address that need not be a public https site (webPlayerTestOrigin). */
  testOrigin?: string | null;
  ownAddresses?: () => readonly string[];
}

export interface WebPlayer {
  start(): () => void;
  state(): WebPlayerState;
  subscribe(listener: (state: WebPlayerState) => void): () => void;
  setOn(on: boolean): Promise<WebPlayerState>;
  addSite(site: MethodParams<AppContract, "webPlayer.addSite">): Promise<MusicOutcome>;
  removeSite(id: string): Promise<void>;
  report(report: WebPlayerReport): void;
  /** "Send music to stream" changed. */
  refresh(): void;
  readonly sound: {
    /** A music page: it is sent the web player's sound whenever its output may have it. */
    join(output: WebSoundOutput, send: (message: WebSoundServerMessage) => void, id?: string): SoundReceiver;
    offer(id: string, key: string, sdp: string | null): void;
    links(): WebSoundLinks;
    onLinks(listener: (links: WebSoundLinks) => void): () => void;
  };
}

type OpenReport = { id: string; audible: boolean; problem: string | null; session: "panel" | "unsure" | "other" };
/** Titles of a site's pages that are remembered: Windows can still have the one before. */
const PAGE_TITLES = 10;

const sourceId = (site: string): string => `web/${site}`;
const textOrNull = (text: string | undefined): string | null => text?.trim().slice(0, 300) || null;

export function createWebPlayer(deps: WebPlayerDeps): WebPlayer {
  const log = deps.logger.child("web-player");
  const schedule = deps.schedule ?? systemSchedule;
  const listeners = new Set<(state: WebPlayerState) => void>();
  const linkListeners = new Set<(links: WebSoundLinks) => void>();

  let open: OpenReport | null = null;
  /** What the open site's page has called itself, the last one last. */
  let pageTitles: { site: string; titles: string[] } | null = null;
  /** A problem with nothing open, such as a page that was refused. */
  let problem: string | null = null;
  let sessions: readonly WebMediaSession[] = [];
  let stopWatching: (() => void) | null = null;
  /** Nothing but the panel played while the session said "playing", so it is the panel's until another page plays. */
  let proven = false;
  /** It has been told to pause: no sound of it goes anywhere until it has been quiet. */
  let held = false;
  let turn = false;
  /** Its session last said it is paused, and it has not sounded since. */
  let paused = false;
  let cancelExpiry: (() => void) | null = null;
  let cancelSilence: (() => void) | null = null;
  let told = "";
  let started = false;

  const saved = (): WebPlayerSettings => deps.settings.get(webPlayerArea);

  const labelOf = (id: string, first: MusicLabel): MusicLabel => deps.labels.storedSource(sourceId(id))?.label ?? first;

  function sites(): WebPlayerSite[] {
    const { sites: own, withdrawn } = saved();
    return [
      ...WEB_PRESETS.map((p) => ({ ...p, preset: true, withdrawn: withdrawn.find((w) => w.id === p.id)?.why ?? null, label: labelOf(p.id, "stream") })),
      ...own.map((s) => ({ id: s.id, name: s.name, url: s.url, preset: false, withdrawn: null, label: labelOf(s.id, s.label), hint: "" })),
    ];
  }

  const current = (): WebPlayerSite | null => (open && sites().find((s) => s.id === open!.id && s.withdrawn === null)) || null;
  const sounding = (): boolean => open?.audible === true && !held;

  const onlySession = (): WebMediaSession | null => {
    const [only, another] = sessions.filter((s) => deps.mediaApps.includes(s.app));
    return only && !another ? only : null;
  };
  /**
   * The panel's own session, or null when it can't be told for certain. ShowSteward's pages share one
   * name, and one session that changes hands (apps/desktop, web-player/session-holder.ts), so a guess
   * could stop the Listen player or a sound being tried in the Studio.
   */
  function session(): WebMediaSession | null {
    const only = onlySession();
    if (!only || !open) return null;
    return open.session === "panel" || (open.session === "unsure" && proven) ? only : null;
  }

  /** What it plays. A site that doesn't say has its page's own title there instead, and no artist (Chromium's MediaSessionImpl): that is no song. */
  function song(now: WebMediaSession | null): { title: string | null; artist: string | null } {
    const [title, artist] = [textOrNull(now?.title), textOrNull(now?.artist)];
    const pages = pageTitles !== null && pageTitles.site === open?.id ? pageTitles.titles : [];
    return title !== null && artist === null && pages.includes(title) ? { title: null, artist: null } : { title, artist };
  }

  const links = createSoundLinks({
    allowed: (output) => {
      const site = current();
      if (!site || held) return false;
      return output === "listen" || (site.label === "stream" && deps.sendToStream());
    },
    ownAddresses: deps.ownAddresses ?? (() => Object.values(networkInterfaces()).flatMap((list) => (list ?? []).map((a) => a.address))),
    onChange: () => {
      for (const listener of linkListeners) listener(links.state());
      tell();
    },
    schedule,
    logger: log,
  });

  const source: WebSource = {
    id: "web",
    state: () => {
      const site = current();
      const now = session();
      return {
        playing: sounding(),
        ...song(now),
        name: site?.name ?? "Web player",
        label: site?.label ?? "listen-only",
      };
    },
    control,
  };

  /** null: done, or sent. Play and pause always do something here (the sound is let through or held back); a skip that can't be sent says why. */
  function control(action: WebControl): string | null {
    const play = action === "play" || (action === "toggle" && !sounding());
    const pause = action === "pause" || action === "stop" || (action === "toggle" && !play);
    if (play) held = false;
    if (pause && open?.audible) held = true;
    const now = session(); // none that is surely its own: nothing is sent
    const key = play ? "play" : pause ? "pause" : action === "next" ? "next" : "previous";
    if (now && deps.media && !deps.media.control(now.id, key)) log.info("The web player's site could not be told", { action: key });
    changed();
    if (now || play || pause) return null;
    const when = CANNOT_REACH[(deps.media ? deps.media.unavailable() : "system") ?? "now"];
    const name = current()?.name ?? "the site";
    return `ShowSteward can't reach ${name}'s own buttons ${when}. ${key === "next" ? "Skip the track" : "Go back a track"} on its page.`;
  }

  /** Why the controls don't reach the site; null when they do, or may once it plays. */
  function noControls(now: WebMediaSession | null): string | null {
    const none = deps.media ? deps.media.unavailable() : "system";
    if (none) return NO_CONTROLS[none];
    // Until it plays there is no session to send a key to.
    return now === null && open?.audible === true ? NO_CONTROLS.now : null;
  }

  function state(): WebPlayerState {
    const site = current();
    const now = site ? session() : null;
    const why = noControls(now);
    const stillPlaying =
      held && open?.audible === true && !now
        ? `${site?.name ?? "The site"} is still playing on its own page, and its sound is held back. Pause it there.`
        : null;
    return {
      on: saved().on,
      sites: sites(),
      ...(["unreadable", "too-new"].includes(deps.settings.status(webPlayerArea).state) ? { sitesUnread: true as const } : {}),
      open: site?.id ?? null,
      playing: sounding(),
      ...song(now),
      controls: why === null,
      noControls: why,
      sound: {
        stream: !site || site.label === "stream" ? (!deps.sendToStream() ? "switch" : links.connected("stream") ? "reaching" : "no-source") : "label",
        listen: links.connected("listen"),
      },
      problem: stillPlaying ?? open?.problem ?? problem,
    };
  }

  function tell(): void {
    if (!started) return;
    const now = state();
    const text = JSON.stringify(now);
    if (text === told) return;
    told = text;
    for (const listener of listeners) listener(now);
    if (turn) deps.player.outsideChanged();
  }

  const taking = (run: () => void): void => {
    try {
      run();
    } catch (error) {
      // Music that did not start has no queue to wait for.
      log.warn("The music player could not be told about the web player", { error });
    }
  };

  function giveBack(): void {
    cancelSilence?.();
    cancelSilence = null;
    if (!turn) return;
    turn = false;
    const quiet = paused;
    paused = false;
    taking(() => deps.player.giveBack({ quiet }));
  }

  /** Everything that follows from what is open and whether it sounds. */
  function changed(): void {
    const site = current();
    if (!site) {
      open = null;
      held = false;
      sessions = [];
    }
    if (open && !open.audible) held = false;
    if (!open || open.session === "other") proven = false;
    else if (open.session === "unsure" && open.audible && onlySession()?.playing) proven = true;
    // Where there will be no sessions, nothing is watched, and no key or title is ever taken.
    if (site && !stopWatching && deps.media && !deps.media.unavailable()) {
      stopWatching = deps.media.watch({ apps: deps.mediaApps }, (list) => {
        sessions = list;
        changed();
      });
    } else if (!site && stopWatching) {
      const stop = stopWatching;
      stopWatching = null;
      stop();
    }
    if (sounding()) {
      cancelSilence?.();
      cancelSilence = null;
      turn = true;
      paused = false;
      taking(() => deps.player.takeOver(source));
    } else if (!site) giveBack();
    else if (turn && !open?.audible) {
      // While its session is there it keeps its turn. One that says it isn't playing is paused, and stays so whatever
      // becomes of the session; one that says it plays is between two songs, buffering or turned down on its own page.
      const now = session();
      if (now) paused = !now.playing;
      if (now || paused) {
        cancelSilence?.();
        cancelSilence = null;
      } else cancelSilence ??= schedule(giveBack, SILENCE_MS);
    }
    links.refresh();
    tell();
  }

  const save = (change: (now: WebPlayerSettings) => WebPlayerSettings): Promise<unknown> => deps.settings.update(webPlayerArea, change);

  function close(why: string | null): void {
    cancelExpiry?.();
    cancelExpiry = null;
    open = null;
    problem = why;
    changed();
  }

  const registered = new Set<string>();
  /** The music library lists the sites there are. They can come and go with a set-up file or a backup too. */
  function registerSites(): void {
    const now = sites();
    for (const id of registered) {
      if (now.some((site) => site.id === id)) continue;
      registered.delete(id);
      deps.labels.removeSource(sourceId(id));
    }
    for (const site of now) {
      registered.add(site.id);
      deps.labels.registerSource({ id: sourceId(site.id), provider: "web", name: site.name, label: site.label });
    }
  }
  function keepLabels(): void {
    if (saved().sites.every((s) => s.label === labelOf(s.id, s.label))) return;
    save((now) => ({ ...now, sites: now.sites.map((s) => ({ ...s, label: labelOf(s.id, s.label) })) })).catch((error: unknown) =>
      log.warn("The label of a site was not saved", { error }),
    );
  }

  return {
    start() {
      started = true;
      registerSites();
      keepLabels();
      const stops = [
        deps.labels.onSources(() => {
          keepLabels();
          changed();
        }),
        deps.settings.subscribe(webPlayerArea, () => {
          registerSites();
          if (saved().on) changed();
          else close(null);
        }),
      ];
      changed();
      return () => {
        started = false;
        for (const stop of stops) stop();
        stopWatching?.();
        stopWatching = null;
        cancelExpiry?.();
        cancelSilence?.();
        links.stop();
      };
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async setOn(on) {
      return useThenSay(
        save((now) => ({ ...now, on })),
        () => {
          if (!on) close(null);
          return state();
        },
      );
    },

    async addSite({ name, url, label }) {
      const address = webPlayerAddress(url, { testOrigin: deps.testOrigin });
      if (!address.ok) return { ok: false, message: address.why };
      const { sites: own } = saved();
      const same = sites().find((s) => new URL(s.url).href === address.url);
      if (same) return { ok: false, message: `${same.name} already has that address.` };
      if (own.length + WEB_PRESETS.length >= MUSIC_LIMITS.sites)
        return { ok: false, message: `The web player holds up to ${MUSIC_LIMITS.sites} sites. Remove one you don't use first.` };
      if (address.url.length > 500) return { ok: false, message: "That address is too long. Use the site's front page." };
      const site = { id: `site-${randomBytes(6).toString("hex")}`, name, url: address.url, label };
      deps.labels.registerSource({ id: sourceId(site.id), provider: "web", name, label });
      await save((now) => ({ ...now, sites: [...now.sites, site] }));
      changed();
      return { ok: true, message: null };
    },

    async removeSite(id) {
      if (!saved().sites.some((s) => s.id === id)) return;
      await save((now) => ({ ...now, sites: now.sites.filter((s) => s.id !== id) }));
      changed();
    },

    report(report) {
      const { withdrawn } = report;
      if (withdrawn && JSON.stringify(withdrawn) !== JSON.stringify(saved().withdrawn))
        save((now) => ({ ...now, withdrawn })).catch((error: unknown) => log.warn("The list of withdrawn sites was not saved", { error }));
      if (!saved().on) return close(null);
      const site = sites().find((s) => s.id === report.open && s.withdrawn === null);
      cancelExpiry?.();
      cancelExpiry = site ? schedule(() => close(null), REPORT_WITHIN_MS) : null;
      open = site ? { id: site.id, audible: report.audible, problem: report.problem, session: report.session ?? "other" } : null;
      problem = site ? null : report.problem;
      if (site?.id !== pageTitles?.site) pageTitles = site ? { site: site.id, titles: [] } : null;
      const title = report.pageTitle?.trim();
      if (pageTitles && title && pageTitles.titles.at(-1) !== title) pageTitles.titles = [...pageTitles.titles, title].slice(-PAGE_TITLES);
      changed();
    },

    refresh: changed,

    sound: {
      join: (output, send, id) => links.join(output, send, id),
      offer: (id, key, sdp) => links.offer(id, key, sdp),
      links: () => links.state(),
      onLinks(listener) {
        linkListeners.add(listener);
        return () => void linkListeners.delete(listener);
      },
    },
  };
}
