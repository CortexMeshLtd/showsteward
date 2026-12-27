/**
 * S-31's settings, in the "read-aloud" area. They go out with a profile like every area; Your voices
 * do not (they are files on this PC). A profile whose usual voice is one of Your voices that this
 * PC does not have simply reads with the first voice there is.
 */
import { READ_ALOUD_AREA, readAloudSettingsSchema, type ReadAloudSettings } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export const READ_ALOUD_DEFAULTS: ReadAloudSettings = readAloudSettingsSchema.parse({});

export const readAloudArea = defineArea<ReadAloudSettings>({
  name: READ_ALOUD_AREA,
  version: 1,
  defaults: READ_ALOUD_DEFAULTS,
  parse(data) {
    const parsed = readAloudSettingsSchema.safeParse(data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`read aloud settings: ${issue ? `${issue.path.join(".") || "value"} ${issue.message}` : "not valid"}`);
    }
    return parsed.data;
  },
});
