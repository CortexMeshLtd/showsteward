/**
 * A scene for ad breaks (S-48; decision record 58): while ads play, OBS switches to the scene the streamer
 * chose, and back to the one they were on when the ads end. Viewers without ads see that scene, not the game
 * carrying on without the rest.
 *
 * - Off to start. It switches only from the scenes listed under "Only when you are on"; with none listed, from any
 *   scene but the waiting and ending ones (`adLeavesAlone`), so the Starting and Ending scenes are left alone.
 * - It never switches OBS while the panic button is on, at the start of the ads or at their end (WARN4-2). Panic
 *   going on during the ads makes it forget the scene to go back to, so nothing goes back after.
 * - A scene changed during the ads, by the streamer, the running order or the panic button, is left alone:
 *   it doesn't switch back. A running order that moves to another part meanwhile wins the same way.
 * - The scene to go back to is kept (warnings-now) until it has gone back, so a restart during the ads, OBS away as
 *   they end, or OBS refusing the switch back still goes back: at start-up, when OBS is connected again, or on
 *   "Go back now". Until then the dashboard says it is still on the ads' scene, and why.
 * - The dashboard has a line while it is switched ("Ads are playing"), and one when it couldn't switch.
 */
import { adLeavesAlone, type AdSwitch, type WarningsSettings, type WarningsState } from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import type { PretendObs } from "../obs-actions/index.js";
import type { Logger, Schedule } from "../ports/index.js";

const NOT_SWITCHED = "The scene didn't change for the ads";
const PANIC_ON = "Panic is on, so the scene stays as it is.";

export interface AdSceneDeps {
  settings: () => WarningsSettings["ads"];
  obs: Pick<Obs, "state" | "subscribe" | "switchScene"> | null;
  adBreak: { playing(): { endsAt: number; pretend?: boolean } | null; onChange(listener: () => void): () => void };
  /** Told of the scene changes a rehearsal's pretend ad break makes (D-47). */
  pretend?: Pick<PretendObs, "expect">;
  /** The panic button: while it is on, OBS's scene is left alone. */
  panic: { on(): boolean; subscribe(listener: () => void): () => void };
  /** S-42's waiting scenes (or those found in OBS): never switched away from when "Only when you are on" is empty. */
  waitingScenes: () => readonly string[];
  /** The running order's part on now; null when none runs. */
  part: () => string | null;
  /** The switch kept over a restart, and keeping it. */
  kept: () => AdSwitch | null;
  keep: (next: AdSwitch | null) => void;
  onChange: () => void;
  now: () => number;
  schedule: Schedule;
  logger: Logger;
}

export interface AdScene {
  /** Follows the ad breaks, OBS and the panic button. Returns a function that stops it. */
  start(): () => void;
  state(): WarningsState["ads"];
  /** "Go back now". Null when it went back; else why not. */
  back(): Promise<string | null>;
}

interface Switched extends AdSwitch {
  /** Until the switch is done, OBS's scene is still the old one: that is no change by the streamer. */
  switching: boolean;
  /** Panic went on while OBS was switching: forgotten, nothing goes back. */
  dropped: boolean;
}

const kept = (s: AdSwitch): AdSwitch => ({ scene: s.scene, back: s.back, part: s.part, endsAt: s.endsAt });

export function createAdScene(deps: AdSceneDeps): AdScene {
  /** Switched for the ads playing now. */
  let switched: Switched | null = null;
  /** The ads are over: still to go back. */
  let owed: AdSwitch | null = null;
  /** Why it hasn't gone back, while `owed`. */
  let stuck: string | null = null;
  let trying = false;
  /** A switch kept over a restart whose ads may still be playing: going back waits for their end. */
  let waitUntilEnd: (() => void) | null = null;
  let problem: WarningsState["ads"]["problem"] = null;
  /** This break has been looked at, so it is switched for once. */
  let seen = false;
  let wasConnected = false;
  /** The break last switched for was a rehearsal's. */
  let pretendBreak = false;

  /** Switches OBS, saying first when it is for a pretend break. */
  async function switchTo(obs: Pick<Obs, "switchScene">, scene: string): Promise<void> {
    const notAfterAll = pretendBreak ? deps.pretend?.expect("obs.scene.changed", (event) => event.scene === scene) : undefined;
    try {
      await obs.switchScene({ sceneName: scene });
    } catch (err) {
      notAfterAll?.();
      throw err;
    }
  }

  const connected = (): boolean => deps.obs?.state().status === "connected";
  const onAir = (): string | null => {
    const obs = deps.obs?.state();
    return obs?.status === "connected" ? (obs.currentScene?.name ?? null) : null;
  };

  function say(next: WarningsState["ads"]["problem"]): void {
    problem = next;
    deps.onChange();
  }

  function keep(next: AdSwitch | null): void {
    try {
      deps.keep(next);
    } catch (err) {
      deps.logger.warn("couldn't keep the scene to go back to after the ads", { error: err });
    }
  }

  /** Nothing more to go back to. */
  function forget(why: string | null): void {
    if (why) deps.logger.info("won't switch back after the ads", { why });
    owed = null;
    stuck = null;
    waitUntilEnd?.();
    waitUntilEnd = null;
    keep(null);
    deps.onChange();
  }

  /** With none listed, any scene but the waiting and ending ones. */
  function mayLeave(from: string, wanted: WarningsSettings["ads"]): boolean {
    if (wanted.onlyFrom.length > 0) return wanted.onlyFrom.includes(from);
    return !adLeavesAlone(from, deps.waitingScenes());
  }

  async function begin(playing: { endsAt: number; pretend?: boolean }): Promise<void> {
    pretendBreak = playing.pretend === true;
    // Still on the last break's scene, not yet back: this break carries on with it.
    if (owed && onAir() === owed.scene) {
      switched = { ...owed, endsAt: playing.endsAt, switching: false, dropped: false };
      owed = null;
      stuck = null;
      keep(kept(switched));
      deps.onChange();
      return;
    }
    const wanted = deps.settings();
    if (!wanted.switchScene || wanted.scene === null) return;
    if (deps.panic.on()) return deps.logger.info("panic is on: the scene stays as it is for the ads");
    const obs = deps.obs?.state();
    if (!deps.obs || obs?.status !== "connected") return say({ title: NOT_SWITCHED, text: "OBS isn't connected." });
    const from = onAir();
    if (from === null || from === wanted.scene) return;
    if (!mayLeave(from, wanted)) return;
    if (!obs.scenes.some((s) => s.name === wanted.scene)) return say({ title: NOT_SWITCHED, text: `There is no "${wanted.scene}" in OBS now.` });
    const mine: Switched = { scene: wanted.scene, back: from, part: deps.part(), endsAt: playing.endsAt, switching: true, dropped: false };
    switched = mine;
    deps.onChange();
    try {
      await switchTo(deps.obs, wanted.scene);
    } catch (err) {
      if (switched === mine) switched = null;
      return say({ title: NOT_SWITCHED, text: err instanceof Error ? err.message : "OBS didn't switch scene." });
    }
    mine.switching = false;
    if (mine.dropped) return;
    keep(kept(mine));
    // The ads ended while OBS was switching: back now.
    if (switched !== mine) {
      owed = kept(mine);
      return void settle();
    }
    deps.logger.info("switched scene for the ads", { scene: mine.scene });
    deps.onChange();
  }

  /** One try at switching back. Null when it is back (or somebody else changed the scene); else why not. */
  async function goBack(was: AdSwitch): Promise<string | null> {
    if (deps.panic.on()) return PANIC_ON;
    if (!deps.obs || !connected()) return "OBS isn't connected.";
    if (onAir() !== was.scene) return null;
    if (!deps.obs.state().scenes.some((s) => s.name === was.back)) return `There is no "${was.back}" in OBS now.`;
    try {
      await switchTo(deps.obs, was.back);
      return null;
    } catch (err) {
      deps.logger.warn("couldn't switch back after the ads", { error: err });
      return err instanceof Error ? err.message : "OBS didn't switch scene.";
    }
  }

  /** After the ads: goes back if nothing else changed the scene, or says why it can't yet. */
  async function settle(): Promise<void> {
    const o = owed;
    if (!o || trying || waitUntilEnd) return;
    if (deps.panic.on()) return forget("panic is on");
    // Before the running order is asked: at start-up OBS connects after the show has been taken up again.
    if (!connected()) {
      stuck = `OBS isn't connected. ShowSteward switches back to "${o.back}" when it is.`;
      return deps.onChange();
    }
    if (o.part !== deps.part()) return forget("the running order moved on");
    if (onAir() !== o.scene) return forget(null);
    trying = true;
    const why = await goBack(o);
    trying = false;
    if (owed !== o) return;
    if (why === null) return forget(null);
    notBack(o, why);
  }

  function notBack(o: AdSwitch, why: string): void {
    deps.logger.warn("still on the ads' scene", { scene: o.scene, back: o.back, why });
    stuck = why === PANIC_ON ? why : `ShowSteward couldn't switch back to "${o.back}". ${why}`;
    deps.onChange();
  }

  function follow(): void {
    const playing = deps.adBreak.playing();
    const isConnected = connected();
    const reconnected = isConnected && !wasConnected;
    wasConnected = isConnected;
    if (playing && !seen) {
      seen = true;
      void begin(playing);
      return;
    }
    if (!playing && seen) {
      seen = false;
      const was = switched;
      switched = null;
      problem = null;
      if (was && !was.switching) {
        owed = kept(was);
        void settle();
      }
      deps.onChange();
      return;
    }
    if (switched && !switched.switching) {
      // The break grew longer: kept with its new end.
      if (playing && playing.endsAt !== switched.endsAt) {
        switched.endsAt = playing.endsAt;
        keep(kept(switched));
      }
      // Changed by somebody else during the ads: left alone. OBS away is not a change.
      if (isConnected && onAir() !== switched.scene) {
        switched = null;
        keep(null);
        deps.onChange();
      }
      return;
    }
    if (owed && isConnected && !trying && onAir() !== owed.scene) return forget(null);
    if (owed && reconnected) void settle();
  }

  function onPanic(): void {
    if (!deps.panic.on()) return;
    if (switched) {
      switched.dropped = true;
      switched = null;
      deps.logger.info("panic is on: no switching back after the ads");
      keep(null);
      deps.onChange();
    }
    if (owed) forget("panic is on");
  }

  return {
    start() {
      const before = deps.kept();
      if (before) {
        if (deps.adBreak.playing()) {
          switched = { ...before, switching: false, dropped: false };
          seen = true;
        } else {
          owed = before;
          const wait = before.endsAt - deps.now();
          if (wait > 0)
            waitUntilEnd = deps.schedule(() => {
              waitUntilEnd = null;
              void settle();
            }, wait);
        }
      }
      wasConnected = connected();
      const stops = [deps.adBreak.onChange(follow), deps.panic.subscribe(onPanic), ...(deps.obs ? [deps.obs.subscribe(follow)] : [])];
      follow();
      onPanic();
      void settle();
      return () => {
        stops.forEach((stop) => stop());
        waitUntilEnd?.();
        waitUntilEnd = null;
      };
    },
    state() {
      const playing = deps.adBreak.playing();
      return {
        playing: switched && !switched.switching && playing ? { endsAt: playing.endsAt, scene: switched.scene, back: switched.back } : null,
        problem: playing ? problem : null,
        stuck: owed && stuck !== null ? { title: `Still on "${owed.scene}" after the ads`, text: stuck } : null,
      };
    },
    async back() {
      if (switched && !switched.switching) {
        const was = kept(switched);
        switched = null;
        keep(null);
        deps.onChange();
        return goBack(was);
      }
      const o = owed;
      if (!o || trying) return "The ads have ended.";
      waitUntilEnd?.();
      waitUntilEnd = null;
      trying = true;
      const why = await goBack(o);
      trying = false;
      if (owed !== o) return why;
      if (why === null) forget(null);
      else notBack(o, why);
      return why;
    },
  };
}
