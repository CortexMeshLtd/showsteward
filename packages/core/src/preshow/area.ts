import { PRESHOW_STARTING_SETTINGS, preshowSettingsSchema, preshowTickedSchema, type PreshowSettings, type PreshowTicked } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-39: what the check looks at, the microphone, and the streamer's reminders. */
export const preshowArea = defineArea<PreshowSettings>({
  name: "preshow",
  version: 1,
  defaults: PRESHOW_STARTING_SETTINGS,
  parse: (data) => preshowSettingsSchema.parse(data),
});

/** The reminders ticked for this stream, so a restart in the middle of it keeps them. Only on this PC. */
export const preshowTickedArea = defineArea<PreshowTicked>({
  name: "preshow-ticked",
  version: 1,
  defaults: { ticked: [], stream: null, leftOut: [] },
  parse: (data) => preshowTickedSchema.parse(data),
});
