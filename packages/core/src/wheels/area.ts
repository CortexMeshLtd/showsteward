import { wheelPaidSchema, wheelsSettingsSchema, type WheelPaid, type WheelsSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-44: the streamer's wheels, with their choices and who can spin them. */
export const wheelsArea = defineArea<WheelsSettings>({
  name: "wheels",
  version: 1,
  defaults: { wheels: [] },
  parse: (data) => wheelsSettingsSchema.parse(data),
});

/** Paid spins that haven't landed yet, so the points still go back after a crash. Only on this PC. */
export const wheelPaidArea = defineArea<WheelPaid>({
  name: "wheel-paid",
  version: 1,
  defaults: { waiting: [] },
  oneBackup: true,
  parse: (data) => wheelPaidSchema.parse(data),
  // What waits here is no part of a set-up: a file or a backup never adds or drops one.
  keepRunning: (_next, now) => now,
});
