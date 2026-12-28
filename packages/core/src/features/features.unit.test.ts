/** The Studio's menu over the real settings store, with the disk in memory. */
import { FEATURES, FEATURES_TO_START, type FeatureId } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, defineArea } from "../settings/index.js";
import { createSetup, setupArea } from "../setup/index.js";
import { createFeatures, featuresArea, type FeatureUse } from "./index.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 26, 19)) };
/** What stands for every page's settings here: the pages in use. */
const usedArea = defineArea<{ ids: string[] }>({ name: "used", version: 1, defaults: { ids: [] }, parse: (data) => data as { ids: string[] } });

async function boot({ isNew = true, used = [] as FeatureId[], fs = createMemoryFileSystem() } = {}) {
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [featuresArea, usedArea, setupArea], fs });
  await settings.open();
  if (used.length > 0) await settings.set(usedArea, { ids: used });
  const uses = Object.fromEntries(
    FEATURES.map((id) => [id, { areas: [usedArea.name], used: () => settings.get(usedArea).ids.includes(id) }]),
  ) as unknown as Record<FeatureId, FeatureUse>;
  const features = createFeatures({ settings, uses, logger: silentLogger });
  await features.start(isNew);
  const use = (...ids: FeatureId[]): Promise<void> => settings.set(usedArea, { ids });
  return { settings, features, h: features.handlers, use, fs };
}

describe("the Studio's menu", () => {
  it("is short on a new copy, and has everything on one already in use", async () => {
    expect((await boot()).features.state()).toEqual({ shown: FEATURES.filter((id) => FEATURES_TO_START.includes(id)), inUse: [] });
    expect((await boot({ isNew: false })).features.state().shown).toEqual(FEATURES);
  });

  it("keeps a choice over a restart, and one made on a copy that had everything takes out only what was named", async () => {
    const first = await boot({ isNew: false });
    await first.h["features.set"]({ show: [], hide: ["wheels", "games"] });
    const again = await boot({ isNew: true, fs: first.fs });
    expect(again.features.state().shown).toEqual(FEATURES.filter((id) => id !== "wheels" && id !== "games"));
    await again.h["features.set"]({ show: ["wheels"], hide: ["wheels"] });
    expect(again.features.state().shown).toContain("wheels");
  });

  it("gains a page when something is first set up on it, and says it is in use; taken out while in use, it stays out", async () => {
    const { features, h, use } = await boot();
    const heard: FeatureId[][] = [];
    features.subscribe((s) => heard.push(s.shown));
    await use("wheels");
    await expect.poll(() => features.state().shown).toContain("wheels");
    expect(features.state().inUse).toEqual(["wheels"]);
    expect(heard.at(-1)).toContain("wheels");
    await h["features.set"]({ show: [], hide: ["wheels"] });
    await use("wheels", "quotes");
    await expect.poll(() => features.state().shown).toContain("quotes");
    expect(features.state()).toMatchObject({ inUse: ["quotes", "wheels"] });
    expect(features.state().shown).not.toContain("wheels");
  });

  it("does not put back at the next start what was taken out while in use", async () => {
    const first = await boot();
    await first.use("decks");
    await expect.poll(() => first.features.state().shown).toContain("decks");
    const { shown } = await first.h["features.set"]({ show: [], hide: ["decks"] });
    expect(shown).not.toContain("decks");
    const again = await boot({ fs: first.fs });
    await again.settings.flush();
    expect(again.features.state()).toEqual({ shown, inUse: ["decks"] });
  });

  it("leaves setup's steps out while their pages are, never one that is done, and tells it when that changes", async () => {
    const { settings, features, h } = await boot();
    const setup = createSetup({ settings, features, logger: silentLogger });
    expect(setup.state().leftOut).toEqual(["donations"]);
    const heard: unknown[] = [];
    setup.subscribe((s) => heard.push(s.leftOut));
    await h["features.set"]({ show: [], hide: ["music", "chat-filters"] });
    await h["features.set"]({ show: ["quotes"], hide: [] }); // no step's page
    expect(heard).toEqual([["family", "music", "donations"]]);
    for (const step of ["twitch", "obs", "theme", "alerts", "commands"] as const) await setup.handlers["setup.mark"]({ step, as: "done" });
    expect(setup.state().next).toBe("finish");
    await setup.handlers["setup.mark"]({ step: "music", as: "done" });
    expect(setup.state().leftOut).toEqual(["family", "donations"]);
  });
});
