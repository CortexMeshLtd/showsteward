/**
 * Global hotkeys (roadmap 11.2; S-20, S-28; protocol hotkeys.ts). The Core keeps the bindings and
 * runs their actions through the one action runner (../remote-actions); the window process
 * registers the keys with the system and reports back (`hotkeys.report`), then tells the Core
 * which keys were pressed (`hotkeys.press`). Window actions are run by the window process itself.
 *
 * - A row's status comes from the window process's last report: working, taken by another program,
 *   or waiting (nothing has registered it yet: no window process is running). Two rows on the same
 *   keys both run; the later one says "Same as ...".
 * - While a window is asking for keys ("press the keys you want"), `capturing` is on and the window
 *   process lets every hotkey go, so the window hears the keys. It switches itself off after a minute.
 * - Counters' hotkeys (S-28) are rows too, made for the counter's add, take away and reset.
 */
import { randomBytes } from "node:crypto";
import {
  HOTKEY_LIMITS,
  MEDIA_KEYS,
  REMOTE_ACTION_GROUPS,
  STARTING_HOTKEYS_SETTINGS,
  hotkeysSettingsSchema,
  isAddableHotkey,
  isStartingHotkey,
  isWindowAction,
  mixerActionLabel,
  parseHotkey,
  remoteAction,
  remoteActionsFor,
  remoteInputProblem,
  type HotkeyBinding,
  type HotkeyRow,
  type HotkeySetParams,
  type HotkeysReport,
  type HotkeysSettings,
  type HotkeysState,
  type HotkeyStatus,
  withStartingHotkeys,
  type RemoteActionCall,
  type RemoteActionId,
  type RemoteActionInput,
  type RemoteActionResult,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";

export const hotkeysArea = defineArea<HotkeysSettings>({
  name: "hotkeys",
  version: 1,
  defaults: STARTING_HOTKEYS_SETTINGS,
  parse: (data) => withStartingHotkeys(hotkeysSettingsSchema.parse(data)),
});

/** Names for what a row points at; undefined when it has gone. */
export interface HotkeyNames {
  command(id: string): string | undefined;
  rule(id: string): string | undefined;
  animation(id: string): string | undefined;
  counter(id: string): { name: string; step: number } | undefined;
  /** A playlist's name (music.playlist). */
  playlist?(id: string): string | undefined;
  /** A wheel's name (wheels.spin). */
  wheel?(id: string): string | undefined;
  /** A saved giveaway's name (giveaways.run). */
  giveaway?(id: string): string | undefined;
  /** A game's name, or Default's (overlay.game). */
  gameLayout?(id: string): string | undefined;
  /** One of the mixer's sounds (mixer.louder, mixer.quieter, mixer.mute). */
  mixerChannel?(id: string): string | undefined;
  /** A widget's name in the overlay's layouts (overlay.widget). */
  widget?(id: string): string | undefined;
}

export interface HotkeysDeps {
  settings: Settings;
  run: (call: RemoteActionCall, from: "hotkey") => Promise<RemoteActionResult>;
  /** A hotkey's action was refused, with the reason in plain words: the streamer has no other way to see it. */
  refused?: (label: string, reason: string) => void;
  names: HotkeyNames;
  logger: Logger;
  /** Whether a process is still running (the window process that reported). */
  isAlive?: (pid: number) => boolean;
  /** Tests pass their own timer. */
  schedule?: (run: () => void, ms: number) => () => void;
  /** Called after every change. */
  onChange?: (state: HotkeysState) => void;
}

export interface Hotkeys {
  state(): HotkeysState;
  /** Publishes the state (after a change elsewhere: a counter or command renamed or deleted). */
  refresh(): void;
  /** Follows the settings (once they are open). */
  start(): void;
  stop(): void;
  readonly handlers: {
    "hotkeys.get": () => HotkeysState;
    "hotkeys.set": (params: HotkeySetParams) => Promise<HotkeysState>;
    "hotkeys.add": (params: { action: RemoteActionId; input: RemoteActionInput }) => Promise<{ id: string; state: HotkeysState }>;
    "hotkeys.remove": (params: { id: string }) => Promise<HotkeysState>;
    "hotkeys.reset": () => Promise<HotkeysState>;
    "hotkeys.setMediaKeys": (params: { on: boolean }) => Promise<HotkeysState>;
    "hotkeys.capture": (params: { on: boolean }) => null;
    "hotkeys.retry": () => HotkeysState;
    "hotkeys.report": (report: HotkeysReport) => null;
    "hotkeys.press": (params: { keys: string }) => null;
  };
}

const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
};

const sameInput = (a: RemoteActionInput, b: RemoteActionInput): boolean =>
  (a.target ?? null) === (b.target ?? null) &&
  (a.source ?? null) === (b.source ?? null) &&
  (a.value ?? null) === (b.value ?? null) &&
  (a.layout ?? null) === (b.layout ?? null) &&
  (a.show ?? null) === (b.show ?? null);

const groupOrder = (action: string): number => REMOTE_ACTION_GROUPS.indexOf(remoteAction(action)?.group ?? "windows");

const HOTKEY_ACTIONS = new Set(remoteActionsFor("hotkey").map((a) => a.id));

/** "1,000" for counts. */
const amount = (n: number): string => n.toLocaleString("en-GB");

export function createHotkeys(deps: HotkeysDeps): Hotkeys {
  const log = deps.logger.child("hotkeys");
  const alive = deps.isAlive ?? processAlive;
  const schedule =
    deps.schedule ??
    ((run: () => void, ms: number) => {
      const t = setTimeout(run, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  let report: (HotkeysReport & { results: HotkeysReport["results"] }) | null = null;
  let capturing = false;
  let cancelCapture: (() => void) | null = null;
  let attempt = 0;

  const current = (): HotkeysSettings => deps.settings.get(hotkeysArea);
  const save = (next: HotkeysSettings): Promise<void> => deps.settings.set(hotkeysArea, next);

  /** What a row says, and whether what it points at has gone. */
  function describe(b: HotkeyBinding): { label: string; missing: boolean } {
    const info = remoteAction(b.action);
    const target = b.input.target ?? "";
    switch (b.action) {
      case "commands.run": {
        const name = deps.names.command(target);
        return name ? { label: `Run !${name}`, missing: false } : { label: "Run a command that was deleted", missing: true };
      }
      case "effects.play": {
        const name = deps.names.animation(target);
        return name ? { label: `Play "${name}"`, missing: false } : { label: "Play an effect that was deleted", missing: true };
      }
      case "rules.run": {
        const name = deps.names.rule(target);
        return name ? { label: `Run "${name}"`, missing: false } : { label: "Run a rule that was deleted", missing: true };
      }
      case "counters.add":
      case "counters.subtract":
      case "counters.reset": {
        const counter = deps.names.counter(target);
        if (!counter) return { label: "A counter that was deleted", missing: true };
        const by = amount(b.input.value ?? counter.step);
        const what = b.action === "counters.add" ? `add ${by}` : b.action === "counters.subtract" ? `take ${by} away` : "reset";
        return { label: `${counter.name}: ${what}`, missing: false };
      }
      case "obs.scene":
        return { label: `Switch to "${target}"`, missing: false };
      case "obs.mic":
        return { label: target ? `Mute or unmute "${target}"` : "Mute or unmute my mic", missing: false };
      case "music.playlist": {
        const name = deps.names.playlist?.(target);
        return name ? { label: `Play the playlist "${name}"`, missing: false } : { label: "Play a playlist that was deleted", missing: true };
      }
      case "wheels.spin": {
        const name = deps.names.wheel?.(target);
        return name ? { label: `Spin "${name}"`, missing: false } : { label: "Spin a wheel that was deleted", missing: true };
      }
      case "giveaways.run": {
        const name = deps.names.giveaway?.(target);
        return name ? { label: `Run the giveaway "${name}"`, missing: false } : { label: "Run a giveaway that was deleted", missing: true };
      }
      case "giveaways.raffle": {
        const pot = b.input.value;
        return { label: typeof pot === "number" ? `Start a Coins raffle for ${amount(pot)}` : "Start a Coins raffle", missing: false };
      }
      case "overlay.widget": {
        const name = deps.names.widget?.(target);
        return name ? { label: `Show or hide "${name}"`, missing: false } : { label: "Show or hide a widget no longer in your layouts", missing: true };
      }
      case "overlay.game": {
        const name = deps.names.gameLayout?.(target);
        return name ? { label: `Game layout: "${name}"`, missing: false } : { label: "Game layout: a game that was deleted", missing: true };
      }
      case "mixer.louder":
      case "mixer.quieter":
      case "mixer.mute":
      case "mixer.ears-louder":
      case "mixer.ears-quieter":
      case "mixer.ears-mute": {
        const name = deps.names.mixerChannel?.(target);
        return name ? { label: mixerActionLabel(b.action, name), missing: false } : { label: "A sound no longer in the mixer", missing: true };
      }
      default:
        return { label: info?.label ?? b.action, missing: false };
    }
  }

  function state(): HotkeysState {
    const settings = current();
    const running = report !== null && alive(report.pid);
    const available = report?.available ?? true;
    const results = new Map((running ? (report?.results ?? []) : []).map((r) => [r.keys, r.ok]));
    const owners = new Map<string, string>();
    const rows: HotkeyRow[] = [];
    for (const b of settings.bindings) {
      const { label, missing } = describe(b);
      let status: HotkeyStatus;
      let sameAs: string | null = null;
      if (b.keys === null) status = "not-set";
      else if (owners.has(b.keys)) {
        status = "same";
        sameAs = owners.get(b.keys)!;
      } else {
        owners.set(b.keys, label);
        if (running && !available) status = "unavailable";
        else if (!results.has(b.keys)) status = "waiting";
        else status = results.get(b.keys) ? "working" : "taken";
      }
      rows.push({ ...b, label: label.slice(0, 200), status, sameAs: sameAs?.slice(0, 200) ?? null, starting: isStartingHotkey(b.id), missing });
    }
    return { rows, mediaKeys: settings.mediaKeys, capturing, attempt, host: { running, available } };
  }

  const changed = (): void => deps.onChange?.(state());
  let unsubscribe: () => void = () => undefined;

  function checkKeys(keys: string | null): string | null {
    if (keys === null) return null;
    const parsed = parseHotkey(keys);
    if (!parsed.ok) throw new IpcMethodError("bad_request", parsed.reason);
    return parsed.keys;
  }

  const newId = (): string => `hk-${randomBytes(6).toString("hex")}`;

  async function upsert(action: RemoteActionId, input: RemoteActionInput, keys: string | null): Promise<string> {
    if (!HOTKEY_ACTIONS.has(action)) throw new IpcMethodError("bad_request", "That action can't have a hotkey.");
    const settings = current();
    const found = settings.bindings.find((b) => b.action === action && sameInput(b.input, input));
    if (found) {
      // Clearing a row that was added (a counter's): the row goes.
      if (keys === null && !isStartingHotkey(found.id)) await save({ ...settings, bindings: settings.bindings.filter((b) => b.id !== found.id) });
      else await save({ ...settings, bindings: settings.bindings.map((b) => (b.id === found.id ? { ...b, keys } : b)) });
      return found.id;
    }
    if (keys === null) return "";
    if (settings.bindings.length >= HOTKEY_LIMITS.maxBindings)
      throw new IpcMethodError("bad_request", `ShowSteward keeps up to ${HOTKEY_LIMITS.maxBindings} hotkeys.`);
    const id = newId();
    await save({ ...settings, bindings: [...settings.bindings, { id, action, input, keys }] });
    return id;
  }

  async function press(keys: string): Promise<void> {
    const settings = current();
    // A media button has no label: it may be meant for another player, so nothing is said when there is nothing for it to do.
    const calls: { call: RemoteActionCall; label: string | null }[] = [];
    if (settings.mediaKeys) {
      if (keys === MEDIA_KEYS.playPause) calls.push({ call: { action: "music.play-pause", input: {} }, label: null });
      if (keys === MEDIA_KEYS.next) calls.push({ call: { action: "music.next", input: {} }, label: null });
      if (keys === MEDIA_KEYS.previous) calls.push({ call: { action: "music.previous", input: {} }, label: null });
    }
    for (const b of settings.bindings)
      if (b.keys === keys && !isWindowAction(b.action)) calls.push({ call: { action: b.action, input: b.input }, label: describe(b).label });
    for (const { call, label } of calls) {
      const result = await deps.run(call, "hotkey");
      if (result.ok) continue;
      log.info("a hotkey's action did not run", { action: call.action, reason: result.reason.slice(0, 200) });
      if (label !== null) deps.refused?.(label, result.reason);
    }
  }

  return {
    state,
    refresh: changed,
    start() {
      unsubscribe();
      unsubscribe = deps.settings.subscribe(hotkeysArea, () => changed());
      // Windows may have been told already: whatever changed since then was not listened for.
      changed();
    },
    stop() {
      unsubscribe();
      cancelCapture?.();
    },
    handlers: {
      "hotkeys.get": () => state(),
      "hotkeys.set": async (params) => {
        const keys = checkKeys(params.keys);
        if ("id" in params) {
          const settings = current();
          if (!settings.bindings.some((b) => b.id === params.id)) throw new IpcMethodError("bad_request", "That hotkey has gone. Open Hotkeys again.");
          await save({ ...settings, bindings: settings.bindings.map((b) => (b.id === params.id ? { ...b, keys } : b)) });
        } else {
          await upsert(params.action, params.input, keys);
        }
        return state();
      },
      "hotkeys.add": async ({ action, input }) => {
        const info = remoteAction(action);
        if (!info || !isAddableHotkey(action)) throw new IpcMethodError("bad_request", "That action can't have a hotkey added here.");
        const problem = remoteInputProblem(info, input);
        if (problem) throw new IpcMethodError("bad_request", problem);
        const settings = current();
        const found = settings.bindings.find((b) => b.action === action && sameInput(b.input, input));
        if (found) return { id: found.id, state: state() };
        if (settings.bindings.length >= HOTKEY_LIMITS.maxBindings)
          throw new IpcMethodError("bad_request", `ShowSteward keeps up to ${HOTKEY_LIMITS.maxBindings} hotkeys.`);
        const id = newId();
        // Kept with the rest of its group, after the rows already there.
        const bindings = [...settings.bindings];
        let at = 0;
        bindings.forEach((b, i) => {
          if (groupOrder(b.action) <= groupOrder(action)) at = i + 1;
        });
        bindings.splice(at, 0, { id, action, input, keys: null });
        await save({ ...settings, bindings });
        return { id, state: state() };
      },
      "hotkeys.remove": async ({ id }) => {
        const settings = current();
        const bindings = isStartingHotkey(id)
          ? settings.bindings.map((b) => (b.id === id ? { ...b, keys: null } : b))
          : settings.bindings.filter((b) => b.id !== id);
        await save({ ...settings, bindings });
        return state();
      },
      "hotkeys.reset": async () => {
        await save(STARTING_HOTKEYS_SETTINGS);
        return state();
      },
      "hotkeys.setMediaKeys": async ({ on }) => {
        await save({ ...current(), mediaKeys: on });
        return state();
      },
      "hotkeys.capture": ({ on }) => {
        cancelCapture?.();
        cancelCapture = null;
        if (on !== capturing) {
          capturing = on;
          changed();
        }
        if (on)
          cancelCapture = schedule(() => {
            cancelCapture = null;
            capturing = false;
            changed();
          }, HOTKEY_LIMITS.captureMs);
        return null;
      },
      "hotkeys.retry": () => {
        attempt += 1;
        changed();
        return state();
      },
      "hotkeys.report": (next) => {
        report = next;
        const taken = next.results.filter((r) => !r.ok).map((r) => r.keys);
        if (taken.length > 0) log.info("some hotkeys could not be registered", { keys: taken });
        changed();
        return null;
      },
      "hotkeys.press": ({ keys }) => {
        void press(keys).catch((err: unknown) => log.warn("a hotkey failed", { error: err }));
        return null;
      },
    },
  };
}
