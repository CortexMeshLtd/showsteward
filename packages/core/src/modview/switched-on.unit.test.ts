/** What is on in ShowSteward, for the mods' pages, over the real settings with the disk in memory. */
import { MOD_TICKS, type FeatureId, type FeaturesState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { chatFiltersArea, familyFriendlyArea } from "../chat-filters/index.js";
import { countersArea } from "../counters/index.js";
import { deckArea } from "../deck/index.js";
import { mixerArea } from "../mixer/index.js";
import { gamesArea } from "../points/index.js";
import { silentLogger, systemClock } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { viewerPointsArea } from "../settings-import/index.js";
import { showsArea } from "../shows/index.js";
import { wheelsArea } from "../wheels/index.js";
import { createSwitchedOn } from "./switched-on.js";

async function boot(shown: readonly FeatureId[]) {
  const areas = [chatFiltersArea, familyFriendlyArea, countersArea, deckArea, mixerArea, gamesArea, viewerPointsArea, showsArea, wheelsArea];
  const settings = createSettings({ root: "/s", clock: systemClock, logger: silentLogger, areas, fs: createMemoryFileSystem() });
  await settings.open();
  const features = { state: (): FeaturesState => ({ shown: [...shown], inUse: [] }), subscribe: () => () => undefined };
  const twitch = { hasFeature: () => true, subscribe: () => () => undefined };
  return createSwitchedOn({ settings, features, twitch });
}

describe("what is on, for the mods' pages", () => {
  it("leaves out what isn't in the Studio's menu, never what every copy has", async () => {
    const on = await boot([]);
    expect(MOD_TICKS.filter((tick) => on.has(tick))).toEqual([
      ...["chat.watch", "chat.moderate", "chat.shoutouts", "chat.shield", "viewers.look", "viewers.yourNotes", "viewers.ownNotes"],
      ...["stream.info", "stream.polls", "stream.clips", "stream.raids", "live.alerts", "live.activity", "live.panic"],
    ]);
  });
});
