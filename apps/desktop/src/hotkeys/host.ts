/**
 * Global hotkeys in the window process (roadmap 11.2; S-20). Electron-free apart from the
 * registrar it is given, so it is tested with a recording one that never touches the system.
 *
 * - Follows the Core's `hotkeys.state`: registers every set of keys (and the media keys, when
 *   "Use the media buttons" is on), then reports which the system let it have (`hotkeys.report`).
 * - A press runs the window actions itself (show or hide the dashboard, compact mode) and tells
 *   the Core (`hotkeys.press`) when any other action is on those keys; the Core runs those.
 * - Keys held down repeat, and the system tells us each repeat as a new press with nothing to say which
 *   it is: only a press counts, so a held Ctrl + Alt + P never pauses and resumes over and over
 *   (pressOnly). Stream volume up and down are the exception: held, they keep going.
 * - While a window asks for keys (`capturing`), every hotkey is let go, so the window hears them.
 * - "Try again" (`attempt` goes up) and a Core that has not heard from this process (`host.running`
 *   false, after a Core restart) register and report again.
 */
import { MEDIA_KEYS, isWindowAction, type HotkeysState } from "@showsteward/protocol";

/** What registers keys with the system: Electron's globalShortcut, or a recording one for tests. */
export interface Registrar {
  /** False for the recording one: it holds nothing, so the process never stays open for it. */
  readonly real: boolean;
  /** False where the system can't have global hotkeys (Linux on Wayland). */
  available(): boolean;
  /** True when the system gave us the keys. */
  register(keys: string, onPress: () => void): boolean;
  unregisterAll(): void;
}

export interface HotkeyCore {
  request(method: "hotkeys.report", params: { pid: number; available: boolean; results: { keys: string; ok: boolean }[] }): Promise<unknown>;
  request(method: "hotkeys.press", params: { keys: string }): Promise<unknown>;
  subscribe(topic: "hotkeys.state", listener: (state: HotkeysState) => void): () => void;
}

export type WindowHotkeyAction = "windows.dashboard" | "windows.compact";

export interface HotkeyHostDeps {
  registrar: Registrar;
  core: HotkeyCore;
  pid: number;
  windowAction: (action: WindowHotkeyAction) => void;
  /** Told when the process starts or stops holding hotkeys that need it to stay running. */
  onHolding?: (holding: boolean) => void;
  log?: (message: string, error?: unknown) => void;
  /** Tests pass their own clock and timer. */
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export interface HotkeyHost {
  /** Real hotkeys are registered: the process should stay running with no window open. */
  holding(): boolean;
  /** Resolves once the first state has been handled. */
  ready(): Promise<void>;
  stop(): void;
}

/** Held down, these keep going: each repeat is one more step. */
const REPEATING: ReadonlySet<string> = new Set([
  "music.volume-up",
  "music.volume-down",
  "mixer.louder",
  "mixer.quieter",
  "mixer.ears-louder",
  "mixer.ears-quieter",
]);

/** The longest a keyboard waits before it starts repeating (Windows: 250 ms to 1 second), and a little over. */
const REPEAT_STARTS_MS = 1_100;
const REPEAT_STARTS_MIN_MS = 200;
/** Repeats follow each other faster than this. */
const REPEAT_GAP_MS = 120;
/** While keys are repeating, a gap up to this is the same hold (a busy PC delivers repeats late). */
const REPEAT_STALL_MS = 250;

/**
 * Tells presses from a held key's repeats by their timing, which is all the system gives. The first
 * press runs at once. One that comes when a held key would start repeating waits a moment (120 ms): if
 * more follow straight away it was a hold and none of them run, otherwise it was a second press.
 */
export function pressOnly(
  now: () => number,
  setTimer: (fn: () => void, ms: number) => () => void,
): { press(keys: string, run: () => void): void; stop(): void } {
  const seen = new Map<string, { last: number; repeating: boolean; waiting: (() => void) | null }>();
  return {
    press(keys, run) {
      const at = now();
      const key = seen.get(keys);
      const gap = key ? at - key.last : Infinity;
      if (!key || gap > REPEAT_STARTS_MS) {
        seen.set(keys, { last: at, repeating: false, waiting: null });
        run();
        return;
      }
      key.last = at;
      if (key.waiting) {
        key.waiting();
        key.waiting = null;
        key.repeating = true;
        return;
      }
      if (key.repeating && gap < REPEAT_STALL_MS) return;
      key.repeating = false;
      // Too soon for a held key to have started repeating: a quick second press.
      if (gap < REPEAT_STARTS_MIN_MS) {
        run();
        return;
      }
      key.waiting = setTimer(() => {
        key.waiting = null;
        run();
      }, REPEAT_GAP_MS);
    },
    stop() {
      for (const key of seen.values()) key.waiting?.();
      seen.clear();
    },
  };
}

const MEDIA = [MEDIA_KEYS.playPause, MEDIA_KEYS.next, MEDIA_KEYS.previous];

/** The keys to hold for a state: every row's keys once, and the media keys if on; none while capturing. */
export function wantedKeys(state: HotkeysState): string[] {
  if (state.capturing) return [];
  const keys = new Set<string>();
  for (const row of state.rows) if (row.keys) keys.add(row.keys);
  if (state.mediaKeys) for (const key of MEDIA) keys.add(key);
  return [...keys];
}

export function startHotkeyHost(deps: HotkeyHostDeps): HotkeyHost {
  const log = deps.log ?? (() => undefined);
  let latest: HotkeysState | null = null;
  let registeredKey = "";
  let results: { keys: string; ok: boolean }[] = [];
  let holding = false;
  let stopped = false;
  let markReady: () => void = () => undefined;
  const readyPromise = new Promise<void>((resolve) => (markReady = resolve));

  const presses = pressOnly(
    deps.now ?? (() => performance.now()),
    deps.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      }),
  );

  function pressed(keys: string): void {
    const actions = latest?.rows.filter((row) => row.keys === keys).map((row) => row.action) ?? [];
    if (actions.length > 0 && actions.every((action) => REPEATING.has(action))) run(keys);
    else presses.press(keys, () => run(keys));
  }

  function run(keys: string): void {
    const state = latest;
    if (!state || state.capturing) return;
    let forCore = state.mediaKeys && MEDIA.includes(keys as (typeof MEDIA)[number]);
    for (const row of state.rows) {
      if (row.keys !== keys) continue;
      if (isWindowAction(row.action)) deps.windowAction(row.action as WindowHotkeyAction);
      else forCore = true;
    }
    if (forCore) void deps.core.request("hotkeys.press", { keys }).catch((err: unknown) => log("A hotkey could not reach ShowSteward", err));
  }

  function setHolding(next: boolean): void {
    if (next === holding) return;
    holding = next;
    deps.onHolding?.(next);
  }

  function apply(state: HotkeysState): void {
    latest = state;
    if (stopped) return;
    const wanted = wantedKeys(state);
    const key = `${state.attempt}|${state.capturing}|${wanted.join("\n")}`;
    const changed = key !== registeredKey;
    if (changed) {
      registeredKey = key;
      deps.registrar.unregisterAll();
      const available = deps.registrar.available();
      results = available
        ? wanted.map((keys) => {
            let ok = false;
            try {
              ok = deps.registrar.register(keys, () => pressed(keys));
            } catch (err) {
              log(`Hotkey ${keys} could not be registered`, err);
            }
            return { keys, ok };
          })
        : [];
      setHolding(deps.registrar.real && results.some((r) => r.ok));
    }
    // While capturing, the rows keep their last status; otherwise the Core hears what happened.
    if (!state.capturing && (changed || !state.host.running)) {
      void deps.core
        .request("hotkeys.report", { pid: deps.pid, available: deps.registrar.available(), results })
        .catch((err: unknown) => log("Hotkeys could not be reported", err));
    }
    markReady();
  }

  const unsubscribe = deps.core.subscribe("hotkeys.state", apply);

  return {
    holding: () => holding,
    ready: () => readyPromise,
    stop() {
      stopped = true;
      presses.stop();
      unsubscribe();
      deps.registrar.unregisterAll();
      setHolding(false);
    },
  };
}

/** Electron's global shortcuts. */
export function electronRegistrar(globalShortcut: { register(accelerator: string, callback: () => void): boolean; unregisterAll(): void }): Registrar {
  const wayland = process.platform === "linux" && (process.env.XDG_SESSION_TYPE === "wayland" || Boolean(process.env.WAYLAND_DISPLAY));
  return {
    real: true,
    available: () => !wayland,
    register: (keys, onPress) => globalShortcut.register(keys, onPress),
    unregisterAll: () => globalShortcut.unregisterAll(),
  };
}

/** For tests: records what would be registered and never touches the system's keys. */
export interface RecordingRegistrar extends Registrar {
  /** The keys held now. */
  registered(): string[];
  /** Acts as if the keys were pressed; false when nothing holds them. */
  press(keys: string): boolean;
  /** Acts as if another program held these keys (from the next registration). */
  refuse(keys: readonly string[]): void;
}

export function recordingRegistrar(): RecordingRegistrar {
  const held = new Map<string, () => void>();
  let refused = new Set<string>();
  return {
    real: false,
    available: () => true,
    register(keys, onPress) {
      if (refused.has(keys) || held.has(keys)) return false;
      held.set(keys, onPress);
      return true;
    },
    unregisterAll: () => held.clear(),
    registered: () => [...held.keys()],
    press(keys) {
      const run = held.get(keys);
      run?.();
      return Boolean(run);
    },
    refuse(keys) {
      refused = new Set(keys);
    },
  };
}
