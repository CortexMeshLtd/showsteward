import { obsBuiltSettingsSchema, type ObsBuiltSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/**
 * S-05 "Made by ShowSteward" (decision record 20): every scene and source ShowSteward built in OBS, who
 * asked for it and when, so it can be listed and removed, and undone from S-26. OBS UUIDs and names
 * only. Never in set-up files: the scenes are this PC's OBS.
 */
export const obsBuiltArea = defineArea<ObsBuiltSettings>({
  name: "obs-built",
  version: 1,
  defaults: { builds: [] },
  parse: (data) => obsBuiltSettingsSchema.parse(data),
});
