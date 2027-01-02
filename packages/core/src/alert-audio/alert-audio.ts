/**
 * Alert audio (dashboard D-20, a deck button, a rule): mute alert sounds, and the "Alert sounds"
 * and "Effect sounds" volumes that S-A09's "Counts as" chooses between.
 *
 * It is kept in the overlay's saved audio state (the `overlay-layout` settings area): muted is
 * `alertsMuted`, the two volumes are the "alerts" and "effects" buses. So it survives restarts, and
 * the overlay module publishes it to the page with the rest of the state, where the player applies
 * it: a sound set to "Stay silent too" does not play while muted, "Play anyway" still does, and each
 * sound's own volume is multiplied by its category's level. The music bus and its ducking are not
 * touched.
 *
 * Two engine actions, for deck buttons and rules: "alerts.mute-sounds" (toggle, mute or unmute) and
 * "alerts.sound-volume" (set one category's volume). Test runs change nothing and say what they
 * would have done.
 */
import { ALERT_AUDIO_BUSES, alertAudioFrom, type AlertAudio, type AlertAudioChange, type AppMethodHandlers, type PlayerState } from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { overlayLayoutArea } from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";

export const ALERT_AUDIO_ACTIONS = { mute: "alerts.mute-sounds", volume: "alerts.sound-volume" } as const;

export type MuteSoundsParams = { to: "toggle" | "mute" | "unmute" };
export type SoundVolumeParams = { category: "alerts" | "effects"; volume: number };

export interface AlertAudioDeps {
  /** Must be open (or opened before anything but `state` is used), with `overlayLayoutArea` registered. */
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  logger: Logger;
}

export interface AlertAudioControl {
  /** The current state. Before settings are open: not muted, full volume. */
  state(): AlertAudio;
  /** Changes only the fields given and saves. Resolves with the whole state once saved. */
  set(change: AlertAudioChange): Promise<AlertAudio>;
  /** Called after each change of the alert audio (not of the rest of the overlay), from here or outside (a profile import). */
  subscribe(listener: (state: AlertAudio) => void): () => void;
  readonly muteAction: ActionDefinition<MuteSoundsParams>;
  readonly volumeAction: ActionDefinition<SoundVolumeParams>;
}

const key = (s: AlertAudio) => `${s.muted}|${s.alertVolume}|${s.effectVolume}`;

/** The overlay's settings with the change applied. */
export function withAlertAudio<T extends Pick<PlayerState, "audio">>(state: T, change: AlertAudioChange): T {
  const audio = state.audio ?? { master: 1, buses: {}, ducks: [] };
  const buses = { ...audio.buses };
  if (change.alertVolume !== undefined) buses[ALERT_AUDIO_BUSES.alertVolume] = change.alertVolume / 100;
  if (change.effectVolume !== undefined) buses[ALERT_AUDIO_BUSES.effectVolume] = change.effectVolume / 100;
  return { ...state, audio: { ...audio, buses, ...(change.muted === undefined ? {} : { alertsMuted: change.muted }) } };
}

function parseMute(params: Record<string, unknown>): MuteSoundsParams {
  const { to = "toggle" } = params;
  if (to !== "toggle" && to !== "mute" && to !== "unmute") throw new Error("to must be toggle, mute or unmute");
  return { to };
}

function parseVolume(params: Record<string, unknown>): SoundVolumeParams {
  const { category, volume } = params;
  if (category !== "alerts" && category !== "effects") throw new Error("category must be alerts (Alert sounds) or effects (Effect sounds)");
  if (typeof volume !== "number" || !Number.isInteger(volume) || volume < 0 || volume > 100) throw new Error("volume must be a whole number from 0 to 100");
  return { category, volume };
}

const CATEGORY_WORDS = { alerts: "Alert sounds", effects: "Effect sounds" } as const;

export function createAlertAudio({ settings, logger }: AlertAudioDeps): AlertAudioControl {
  const log = logger.child("alert-audio");

  const state = (): AlertAudio => {
    try {
      return alertAudioFrom(settings.get(overlayLayoutArea).audio);
    } catch {
      return alertAudioFrom(undefined); // settings not open yet
    }
  };

  const set = async (change: AlertAudioChange): Promise<AlertAudio> => {
    await settings.update(overlayLayoutArea, (current) => withAlertAudio(current, change));
    const now = state();
    log.info("alert audio changed", { ...now });
    return now;
  };

  const muteAction: ActionDefinition<MuteSoundsParams> = {
    name: ALERT_AUDIO_ACTIONS.mute,
    label: "Mute alert sounds",
    outsideEffects: false,
    parse: parseMute,
    async run({ to }, ctx) {
      const muted = to === "toggle" ? !state().muted : to === "mute";
      if (ctx.test) return ctx.note(`Test run: would ${muted ? "mute" : "unmute"} alert sounds.`);
      await set({ muted });
      ctx.note(muted ? "Alert sounds muted." : "Alert sounds back on.");
    },
  };

  const volumeAction: ActionDefinition<SoundVolumeParams> = {
    name: ALERT_AUDIO_ACTIONS.volume,
    label: "Set the Alert sounds or Effect sounds volume",
    outsideEffects: false,
    parse: parseVolume,
    async run({ category, volume }, ctx) {
      const words = CATEGORY_WORDS[category];
      if (ctx.test) return ctx.note(`Test run: would set ${words} to ${volume}.`);
      await set(category === "alerts" ? { alertVolume: volume } : { effectVolume: volume });
      ctx.note(`${words} set to ${volume}.`);
    },
  };

  return {
    state,
    set,
    subscribe(listener) {
      let last = key(state());
      return settings.subscribe(overlayLayoutArea, (value) => {
        const next = alertAudioFrom(value.audio);
        const k = key(next);
        if (k === last) return;
        last = k;
        listener(next);
      });
    },
    muteAction,
    volumeAction,
  };
}

/** The `alertAudio.*` methods. A save that fails answers `internal`. */
export function createAlertAudioHandlers(control: AlertAudioControl, logger: Logger): Pick<AppMethodHandlers, "alertAudio.get" | "alertAudio.set"> {
  return {
    "alertAudio.get": () => control.state(),
    "alertAudio.set": async (change) => {
      try {
        return await control.set(change);
      } catch (err) {
        logger.warn("could not save the alert audio", { error: err });
        throw new IpcMethodError("internal", unsavedWords(err) ?? "The alert sound settings could not be saved. Try again.");
      }
    },
  };
}
