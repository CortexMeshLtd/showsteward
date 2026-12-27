import { WARNINGS_STARTING_SETTINGS, warningsNowSchema, warningsSettingsSchema, type WarningsNow, type WarningsSettings } from "@showsteward/protocol";
import { notificationsArea } from "../notifications/index.js";
import { defineArea, type Settings } from "../settings/index.js";

/** S-42 and S-48: what the streamer is told about while live, how, and the scene for ad breaks. */
export const warningsArea = defineArea<WarningsSettings>({
  name: "warnings",
  version: 1,
  defaults: WARNINGS_STARTING_SETTINGS,
  parse: (data) => warningsSettingsSchema.parse(data),
});

/** "I'm being quiet", and the scene to go back to after the ads, kept over a restart. Only on this PC. */
export const warningsNowArea = defineArea<WarningsNow>({
  name: "warnings-now",
  version: 1,
  defaults: { quietUntil: null, adSwitch: null },
  parse: (data) => warningsNowSchema.parse(data),
});

/**
 * The first time there are warnings settings, "A Windows message with a sound" starts from the streamer's old choice
 * for "Stream problems" in Notifications (X-08), whose row S-42 took over: on if it went to Windows or made a sound.
 * Null when there is nothing to carry over (warnings already saved, or Notifications never was).
 */
export function carryNotificationsChoice(settings: Pick<Settings, "get" | "set" | "status">): Promise<void> | null {
  if (settings.status(warningsArea).state !== "defaults" || settings.status(notificationsArea).state === "defaults") return null;
  const old = settings.get(notificationsArea).events["stream-problems"];
  return settings.set(warningsArea, { ...settings.get(warningsArea), windows: old.system || old.sound });
}
