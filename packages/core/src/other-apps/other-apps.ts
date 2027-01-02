/**
 * "What another app is playing" (S-M10, O-04; milestone M9), and which programs those apps are, so the
 * mixer has their sound in its Music (decision 84). Windows keeps a list of
 * media sessions, the same one its own volume pop-up shows; the tray helper reads it (apps/tray-helper
 * src/media.rs) and this module decides whose sessions are read and what anyone sees of them.
 *
 * - Nothing is read unless the feature is on, a window is looking ("Add an app"), or another part
 *   watches its own sessions (MediaSessions). Titles are read only for apps followed or watched; an app
 *   that is only found is named, and nothing more.
 * - Only followed apps are ever shown, so a video in a browser never appears on stream.
 * - ShowSteward's own sessions and OBS's (ShowSteward Music plays there) are never offered or shown.
 * - Only Windows lists media sessions for ShowSteward. On a Mac (no public way to ask), on Linux (MPRIS is
 *   not built) or with no tray helper, it is not available and says why (`noMediaSessions`).
 */
import { otherAppSchema, otherAppsStateSchema, type OtherAppsState } from "@showsteward/protocol";
import type { Logger, Schedule } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import type { Tray, TrayMediaAction, TrayMediaRequest, TrayMediaSession } from "../tray/index.js";

/** The app id Windows gives ShowSteward's own sessions (the window process sets it, apps/desktop main.ts). */
export const SHOWSTEWARD_APP_ID = "com.showsteward.app";
/** How long other apps go on being named after "Add an app" asked. */
export const LOOK_MS = 30_000;
/** How long "Add an app" waits for the first answer. */
export const FIRST_LOOK_MS = 2_000;

const settingsSchema = otherAppsStateSchema.pick({ on: true, follow: true });
export type OtherAppsSettings = Pick<OtherAppsState, "on" | "follow">;
export const otherAppsArea = defineArea<OtherAppsSettings>({
  name: "other-apps",
  version: 1,
  defaults: { on: false, follow: [] },
  parse: (data) => settingsSchema.parse(data),
});

type FollowedApp = OtherAppsSettings["follow"][number];
/** With the program it is, once that is known. Another app's own words never put a whole list out. */
const withProgram = ({ id, name }: FollowedApp, exe: string | undefined): FollowedApp =>
  exe !== undefined && otherAppSchema.shape.exe.safeParse(exe).success ? { id, name, exe } : { id, name };

const never = (app: string): boolean => app === SHOWSTEWARD_APP_ID || /^obs(32|64)?(\.exe)?$|obsproject/i.test(app);

/**
 * Why this computer gives ShowSteward no media sessions at all, or null when it does (Windows, with the
 * tray helper). "mac": macOS has no public way to ask another app, or a page, what it plays. "linux":
 * Linux has one (MPRIS), and ShowSteward doesn't use it. "system": any other system. "helper": Windows,
 * with the tray helper not running.
 */
export type NoMediaSessions = "mac" | "linux" | "system" | "helper";

export function noMediaSessions(platform: NodeJS.Platform, hasTray: boolean): NoMediaSessions | null {
  if (platform === "darwin") return "mac";
  if (platform === "linux") return "linux";
  if (platform !== "win32") return "system";
  return hasTray ? null : "helper";
}

/** One media session of an app being watched. `id` is good until the session closes. */
export type MediaSession = TrayMediaSession;

/**
 * Media control for a part of ShowSteward that has a session of its own, such as the web player:
 * see what it is playing, and send it play, pause, next or previous.
 */
export interface MediaSessions {
  /**
   * Follows every session of the apps in `match` (Windows' names for them, such as SHOWSTEWARD_APP_ID):
   * the listener gets them all after each change, and an empty list when there are none or it can't be
   * told, and never before `watch` has returned. Stop it with the returned function: while nothing is watched, nothing is read.
   */
  watch(match: { readonly apps: readonly string[] }, listener: (sessions: readonly MediaSession[]) => void): () => void;
  /** Sends a key to one session being watched. false when it is not one, so nothing else can be controlled. */
  control(sessionId: string, action: TrayMediaAction): boolean;
  /** Why there will never be any sessions on this computer as it runs now; null when there may be. */
  unavailable(): NoMediaSessions | null;
}

export interface OtherAppsDeps {
  settings: Settings;
  /** The tray helper, which reads the sessions; null when there is none. */
  tray: Pick<Tray, "setMedia" | "mediaDo" | "onMedia" | "running" | "onRunning"> | null;
  platform: NodeJS.Platform;
  schedule: Schedule;
  logger: Logger;
}

export interface OtherApps {
  /** Starts reading when the feature is on. Returns a function that stops it. */
  start(): () => void;
  state(): OtherAppsState;
  set(change: { on?: boolean | undefined; follow?: OtherAppsSettings["follow"] | undefined }): Promise<OtherAppsState>;
  /** "Add an app": also names the apps playing something now, for LOOK_MS. */
  look(): Promise<OtherAppsState>;
  subscribe(listener: (state: OtherAppsState) => void): () => void;
  /** The programs whose sound is music now: those followed, while this is on and it is known which they are. */
  programs(): { exe: string; name: string }[];
  readonly sessions: MediaSessions;
}

export function createOtherApps(deps: OtherAppsDeps): OtherApps {
  const log = deps.logger.child("other-apps");
  const listeners = new Set<(state: OtherAppsState) => void>();
  const watches = new Set<{ apps: readonly string[]; listener: (sessions: readonly MediaSession[]) => void; told: string }>();
  const waiting = new Set<() => void>();
  let sessions: readonly MediaSession[] = [];
  /** false once the helper says this computer does not offer it. */
  let offered = true;
  let endLook: (() => void) | null = null;
  let asked = "";
  let told = "";
  let stopped = false;

  const saved = (): OtherAppsSettings => deps.settings.get(otherAppsArea);

  const unavailable = (): NoMediaSessions | null => noMediaSessions(deps.platform, deps.tray?.running() === true);
  const WHY_NOT: Record<NoMediaSessions, string> = {
    mac: "This works on Windows only. macOS has no public way for ShowSteward to ask what another app is playing.",
    linux: "This works on Windows only. On Linux, ShowSteward doesn't ask other apps what they are playing.",
    system: "This works on Windows only.",
    helper: "ShowSteward's tray icon reads this, and it isn't running. Quit ShowSteward and open it again.",
  };

  function whyNot(): string | null {
    const none = unavailable();
    if (none) return WHY_NOT[none];
    if (!offered) return "Windows didn't say what is playing. Restart your computer and try again.";
    return null;
  }

  /** Asks the helper for what is needed now. `again` asks even when nothing changed, for a fresh answer. */
  function ask(again = false): void {
    // A helper that isn't running now is asked when it starts again: the tray keeps the last that was asked.
    if (!deps.tray || noMediaSessions(deps.platform, true)) return;
    const s = saved();
    const looking = endLook !== null;
    const apps = new Set([...(s.on || looking ? s.follow.map((a) => a.id) : []), ...[...watches].flatMap((w) => w.apps)]);
    const request: TrayMediaRequest = !stopped && (looking || apps.size > 0) ? { apps: [...apps], nameOthers: looking } : null;
    const next = JSON.stringify(request);
    if (next === asked || (asked === "" && !request)) {
      if (!again) return;
    }
    asked = next;
    if (!request) sessions = [];
    deps.tray.setMedia(request);
  }

  function now(s: OtherAppsSettings): OtherAppsState["now"] {
    if (!s.on) return null;
    const followed = s.follow.flatMap((app) => sessions.filter((x) => x.app === app.id && x.title !== "" && !never(x.app)).map((x) => ({ app: app.name, x })));
    const found = followed.find(({ x }) => x.playing) ?? followed[0];
    return found ? { app: found.app, title: found.x.title, artist: found.x.artist, playing: found.x.playing } : null;
  }

  function state(): OtherAppsState {
    const s = saved();
    const why = whyNot();
    const found = new Map<string, OtherAppsState["found"][number]>();
    if (endLook) {
      for (const x of sessions) {
        if (x.playing && !never(x.app) && !s.follow.some((a) => a.id === x.app))
          found.set(x.app, withProgram({ id: x.app, name: x.name.slice(0, 100) }, x.exe));
      }
    }
    return { available: why === null, why, on: s.on, follow: s.follow, found: [...found.values()].slice(0, 50), now: why === null ? now(s) : null };
  }

  const programOf = (app: string): string | undefined => sessions.find((x) => x.app === app && x.exe !== undefined)?.exe;
  /** Which program a followed app is, kept for when it isn't playing: the mixer has it from its first sound. */
  function learn(): void {
    const { on, follow } = saved();
    const next = follow.map((app) => withProgram(app, programOf(app.id) ?? app.exe));
    if (!on || next.every((app, i) => app.exe === follow[i]!.exe)) return;
    void deps.settings.set(otherAppsArea, { on, follow: next }).catch((err: unknown) => log.warn("which program an app is was not saved", { error: err }));
  }

  function tell(): void {
    for (const watch of [...watches]) {
      const mine = sessions.filter((x) => watch.apps.includes(x.app));
      const key = JSON.stringify(mine);
      if (key === watch.told) continue;
      watch.told = key;
      attempt(() => watch.listener(mine));
    }
    const next = state();
    const key = JSON.stringify(next);
    if (key === told) return;
    told = key;
    for (const listener of [...listeners]) attempt(() => listener(next));
  }

  function attempt(run: () => void): void {
    try {
      run();
    } catch (err) {
      log.error("a listener failed", { error: err });
    }
  }

  deps.tray?.onMedia((next) => {
    if (stopped) return;
    offered = next !== null;
    // An answer already on its way when nobody asks any more.
    sessions = asked === "" || asked === "null" ? [] : (next ?? []);
    for (const done of [...waiting]) done();
    learn();
    tell();
  });
  deps.tray?.onRunning(() => {
    if (!stopped) tell();
  });

  return {
    start() {
      told = JSON.stringify(state());
      ask();
      const unsubscribe = deps.settings.subscribe(otherAppsArea, () => {
        ask();
        tell();
      });
      return () => {
        unsubscribe();
        stopped = true;
        endLook?.();
        endLook = null;
        ask();
      };
    },
    state,
    async set(change) {
      const before = saved();
      const follow = change.follow
        ?.filter((app, i, all) => !never(app.id) && all.findIndex((a) => a.id === app.id) === i)
        .map((app) => withProgram(app, programOf(app.id) ?? app.exe ?? before.follow.find((a) => a.id === app.id)?.exe));
      await deps.settings.set(otherAppsArea, { on: change.on ?? before.on, follow: follow ?? before.follow });
      return state();
    },
    async look() {
      if (whyNot() && offered) return state();
      endLook?.();
      endLook = deps.schedule(() => {
        endLook = null;
        ask();
        tell();
      }, LOOK_MS);
      await new Promise<void>((resolve) => {
        const done = (): void => {
          cancel();
          waiting.delete(done);
          resolve();
        };
        const cancel = deps.schedule(done, FIRST_LOOK_MS);
        waiting.add(done);
        ask(true);
      });
      return state();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    programs() {
      const { on, follow } = saved();
      return on ? follow.flatMap(({ exe, name }) => (exe ? [{ exe, name: name || exe }] : [])) : [];
    },
    sessions: {
      watch({ apps }, listener) {
        const watch = { apps: [...apps], listener, told: "[]" };
        watches.add(watch);
        ask();
        // Not before the caller has the function that stops it.
        queueMicrotask(tell);
        return () => {
          if (watches.delete(watch)) ask();
        };
      },
      control(sessionId, action) {
        const session = sessions.find((x) => x.id === sessionId);
        if (!session || ![...watches].some((w) => w.apps.includes(session.app))) return false;
        deps.tray?.mediaDo(action, sessionId);
        return true;
      },
      unavailable,
    },
  };
}
