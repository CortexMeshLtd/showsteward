/**
 * The `obs` settings area: whether ShowSteward connects to OBS at all, and a port that overrides
 * the one found in OBS's settings. The password is never here: one found in OBS's settings is
 * read fresh each time, and one typed into ShowSteward lives in the secret store
 * (OBS_PASSWORD_SECRET).
 */
import { defineArea } from "../settings/index.js";

export interface ObsSettings {
  /** False: ShowSteward does not connect to OBS. */
  enabled: boolean;
  /** null: use the port in OBS's own settings (or 4455). */
  port: number | null;
  /** ShowSteward has connected to an OBS here before: not a setting the streamer changes. */
  found: boolean;
}

/** The secret store name for a password typed into ShowSteward. */
export const OBS_PASSWORD_SECRET = "obs.password";

const validPort = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65536;

export const obsArea = defineArea<ObsSettings>({
  name: "obs",
  version: 1,
  defaults: { enabled: true, port: null, found: false },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("obs settings must be an object");
    const d = data as Record<string, unknown>;
    const enabled = d.enabled ?? true;
    if (typeof enabled !== "boolean") throw new Error("enabled must be true or false");
    const port = d.port ?? null;
    if (port !== null && !validPort(port)) throw new Error("port must be a whole number from 1 to 65535, or null");
    return { enabled, port, found: d.found === true };
  },
});
