/** The Studio's menu over the real settings store, with the disk in memory. */
import { FEATURES, type FeatureId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, defineArea } from "../settings/index.js";
import { createFeatures, featuresArea, type FeatureUse } from "./index.js";

/** What stands for every page's settings here: the pages in use. */
const usedArea = defineArea<{ ids: string[] }>({ name: "used", version: 1, defaults: { ids: [] }, parse: (data) => data as { ids: string[] } });

async function boot(isNew: boolean, fs = createMemoryFileSystem()) {
  const clock = { now: () => new Date(Date.UTC(2026, 11, 26, 19)) };
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [featuresArea, usedArea], fs });
  await settings.open();
  const use = (id: FeatureId): FeatureUse => ({ areas: [usedArea.name], used: () => settings.get(usedArea).ids.includes(id) });
  const uses = Object.fromEntries(FEATURES.map((id) => [id, use(id)])) as unknown as Record<FeatureId, FeatureUse>;
  const features = createFeatures({ settings, uses, logger: silentLogger });
  await features.start(isNew);
  return { settings, features, fs };
}

describe("the Studio's menu", () => {
  it("reads a choice from before a page went, and drops that page (decision 99: Queues is a tab of Alerts)", () => {
    expect(featuresArea.parse({ shown: ["wheels", "queues", "automation"] })).toEqual({ shown: ["wheels", "automation"] });
  });

  it("on a copy that has everything, taking pages out takes out only those, also after a start and when another page is first used", async () => {
    const first = await boot(false);
    await first.settings.set(usedArea, { ids: ["wheels"] });
    await first.features.handlers["features.set"]({ show: [], hide: ["wheels", "games"] });
    const left = FEATURES.filter((id) => id !== "wheels" && id !== "games");
    expect(first.features.state().shown).toEqual(left);
    const again = await boot(true, first.fs);
    await again.settings.set(usedArea, { ids: ["wheels", "quotes"] });
    await again.settings.flush();
    expect(again.features.state()).toEqual({ shown: left, inUse: ["quotes", "wheels"] });
  });
});
