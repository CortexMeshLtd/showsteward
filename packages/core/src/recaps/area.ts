import {
  RECAP_SETTINGS_DEFAULTS,
  recapNowKeptSchema,
  recapSettingsSchema,
  recapsKeptSchema,
  type RecapNowKept,
  type RecapSettings,
  type RecapsKept,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/**
 * S-45: the past recaps, with the names of people to thank. Only on this PC (never in set-up files or
 * support bundles). One backup only: a recap deleted, or too old to keep, must not live on in older copies.
 */
export const recapsArea = defineArea<RecapsKept>({
  name: "recaps",
  version: 1,
  defaults: { recaps: [], ready: null },
  parse: (data) => recapsKeptSchema.parse(data),
  oneBackup: true,
});

/** The stream under way, kept so that a restart in the middle of it, or a short drop, keeps everything. */
export const recapNowArea = defineArea<RecapNowKept>({
  name: "recap-now",
  version: 1,
  defaults: { now: null },
  parse: (data) => recapNowKeptSchema.parse(data),
  oneBackup: true,
});

/** S-45's dots: the marker when chat goes wild, and how long recaps are kept. */
export const recapSettingsArea = defineArea<RecapSettings>({
  name: "recap-settings",
  version: 1,
  defaults: RECAP_SETTINGS_DEFAULTS,
  parse: (data) => recapSettingsSchema.parse(data),
});
