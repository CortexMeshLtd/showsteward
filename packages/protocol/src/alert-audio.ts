/**
 * Alert audio (dashboard D-20, deck "Mute alert sounds"): whether alert sounds are muted, and the
 * volume of the two sound categories an animation's sound can count as (S-A09 "Counts as").
 *
 * The Core keeps it in the overlay's saved audio state (`overlay-layout`), so it survives restarts
 * and reaches the overlay page with the rest of the state: muted is `alertsMuted`, the volumes are
 * the "alerts" and "effects" buses. On the page a sound set to "Stay silent too" does not play while
 * muted, one set to "Play anyway" still does, and each sound's own volume is multiplied by its
 * category's level. Windows see whole numbers from 0 to 100; the page uses 0 to 1.
 */
import { z } from "zod";
import type { PlayerAudioState } from "./overlay-player.js";

const level = z.number("must be a number").int("must be a whole number").min(0, "must be from 0 to 100").max(100, "must be from 0 to 100");

export const alertAudioSchema = z.object({
  /** Alert sounds are muted (sounds set to "Play anyway" still play). */
  muted: z.boolean(),
  /** "Alert sounds" volume, 0 to 100. */
  alertVolume: level,
  /** "Effect sounds" volume, 0 to 100. */
  effectVolume: level,
});
export type AlertAudio = z.output<typeof alertAudioSchema>;

/** A change: only the fields sent are changed. */
export const alertAudioChangeSchema = z.object({
  muted: z.boolean().optional(),
  alertVolume: level.optional(),
  effectVolume: level.optional(),
});
export type AlertAudioChange = z.output<typeof alertAudioChangeSchema>;

/** The overlay buses the two categories play through (a sound layer's `bus`). */
export const ALERT_AUDIO_BUSES = { alertVolume: "alerts", effectVolume: "effects" } as const;

const percent = (v: number | undefined) => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? (v as number) : 1)) * 100);

/** What the overlay's audio state says. A missing state or bus means not muted, full volume. */
export function alertAudioFrom(audio: Pick<PlayerAudioState, "buses" | "alertsMuted"> | undefined): AlertAudio {
  return {
    muted: audio?.alertsMuted ?? false,
    alertVolume: percent(audio?.buses[ALERT_AUDIO_BUSES.alertVolume]),
    effectVolume: percent(audio?.buses[ALERT_AUDIO_BUSES.effectVolume]),
  };
}
