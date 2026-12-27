import { PANIC_STARTING_SETTINGS, panicNowSchema, panicSettingsSchema, type PanicNow, type PanicSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-33: the steps, and how the button is pressed. */
export const panicArea = defineArea<PanicSettings>({
  name: "panic",
  version: 1,
  defaults: PANIC_STARTING_SETTINGS,
  parse: (data) => panicSettingsSchema.parse(data),
});

/** The panic that is on, with what each step found, so Undo works after a restart (D-38). Only on this PC. */
export const panicNowArea = defineArea<PanicNow>({
  name: "panic-now",
  version: 1,
  defaults: { panic: null },
  parse: (data) => panicNowSchema.parse(data),
});
