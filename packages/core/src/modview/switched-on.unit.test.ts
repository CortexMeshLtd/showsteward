/** What is on in ShowSteward, for the mods' pages, over the real settings with the disk in memory. */
import { FEATURES, MOD_TICKS, type FeatureId, type FeaturesState } from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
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
  let state: FeaturesState = { shown: [...shown], inUse: [] };
  const listeners = new Set<(s: FeaturesState) => void>();
  const features = {
    state: () => state,
    subscribe: (listener: (s: FeaturesState) => void) => (listeners.add(listener), () => void listeners.delete(listener)),
  };
  const menu = (next: readonly FeatureId[]): void => {
    state = { shown: [...next], inUse: [] };
    listeners.forEach((listener) => listener(state));
  };
  let given = true;
  const askers = new Set<() => void>();
  const twitch = { hasFeature: () => given, subscribe: (listener: () => void) => (askers.add(listener), () => void askers.delete(listener)) };
  const permit = (next: boolean): void => {
    given = next;
    askers.forEach((listener) => listener());
  };
  return { settings, menu, permit, on: createSwitchedOn({ settings, features, twitch }) };
}

describe("what is on, for the mods' pages", () => {
  it("leaves out what isn't in the Studio's menu, never what every copy has", async () => {
    const { on } = await boot([]);
    expect(MOD_TICKS.filter((tick) => on.has(tick))).toEqual([
      ...["chat.watch", "chat.moderate", "chat.shoutouts", "chat.shield", "viewers.look", "viewers.yourNotes", "viewers.ownNotes"],
      ...["stream.info", "stream.polls", "stream.clips", "stream.raids", "live.alerts", "live.activity", "live.panic"],
    ]);
  });

  it("goes by a page's own switch too, and says so only when something changed", async () => {
    const { settings, menu, permit, on } = await boot(FEATURES);
    const heard = vi.fn();
    const stop = on.subscribe(heard);
    const mixer = settings.get(mixerArea);
    await settings.set(mixerArea, { ...mixer, on: true });
    expect(on.has("live.mixer")).toBe(true);
    const calls = heard.mock.calls.length;
    await settings.set(mixerArea, { ...mixer, on: true, splitMusic: !mixer.splitMusic });
    expect(heard).toHaveBeenCalledTimes(calls);
    await settings.set(mixerArea, { ...mixer, on: false });
    expect(on.has("live.mixer")).toBe(false);
    expect(heard).toHaveBeenCalledTimes(calls + 1);

    const games = settings.get(gamesArea);
    const all = (value: boolean) => ({
      ...games,
      slots: { ...games.slots, on: value },
      heist: { ...games.heist, on: false },
      duel: { ...games.duel, on: false },
    });
    await settings.set(gamesArea, all(false));
    expect(on.has("games.change")).toBe(false);
    await settings.set(gamesArea, all(true));
    expect(on.has("games.change")).toBe(true);
    // Nothing to use: no counters, no running order, no wheel that is on; but a wheel can still be made.
    expect((["live.counters", "live.runningOrder", "wheels.spin", "wheels.change"] as const).map((tick) => on.has(tick))).toEqual([false, false, false, true]);

    // Twitch's permission for the blocked words, taken back.
    expect(on.has("chat.blockedWords")).toBe(true);
    const before = heard.mock.calls.length;
    permit(false);
    expect(on.has("chat.blockedWords")).toBe(false);
    expect(heard).toHaveBeenCalledTimes(before + 1);

    menu(FEATURES.filter((id) => id !== "games"));
    expect(on.has("games.change")).toBe(false);
    stop();
    const last = heard.mock.calls.length;
    menu(FEATURES);
    expect(heard).toHaveBeenCalledTimes(last);
  });
});
