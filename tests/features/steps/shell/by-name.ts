/** ShowSteward's own settings, by the words on its General page and beside them. */
import { aSwitch } from "../../run/by-name.js";
import type { Client } from "../../run/world.js";

/** A switch of the General page's: one of a settings area's. */
function kept<T>(words: string, area: string, get: (value: T) => boolean, set: (on: boolean) => Partial<T>): void {
  const now = async (client: Client): Promise<T> => (await client.request("settings.get", { area })).value as T;
  aSwitch(
    words,
    async (client) => get(await now(client)),
    async (client, on) => client.request("settings.set", { area, value: { ...(await now(client)), ...set(on) } }),
  );
}
interface Updates {
  checkAutomatically: boolean;
  channel: "stable" | "beta";
}
kept<Updates>(
  "Check for updates automatically",
  "updates",
  (it) => it.checkAutomatically,
  (checkAutomatically) => ({ checkAutomatically }),
);
kept<Updates>(
  "Try new features early",
  "updates",
  (it) => it.channel === "beta",
  (on) => ({ channel: on ? "beta" : "stable" }),
);
kept<{ openDashboardOnLive: boolean }>(
  "Open the dashboard when I go live",
  "app",
  (it) => it.openDashboardOnLive,
  (openDashboardOnLive) => ({ openDashboardOnLive }),
);
