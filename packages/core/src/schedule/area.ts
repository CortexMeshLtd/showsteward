import { migrateScheduleV1, scheduleSettingsSchema, type ScheduleSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-41: what ShowSteward keeps about the Twitch schedule. The schedule itself is Twitch's. */
export const scheduleArea = defineArea<ScheduleSettings>({
  name: "schedule",
  version: 2,
  defaults: { links: [], picked: null, moving: [], holidays: [] },
  parse: (data) => scheduleSettingsSchema.parse(data),
  migrations: [{ from: 1, migrate: migrateScheduleV1 }],
});
