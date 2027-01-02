/** The choice of an older version, carried over with the real settings store. The warnings themselves are in the scenarios. */
import { describe, expect, it } from "vitest";
import { notificationsArea } from "../notifications/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { carryNotificationsChoice, warningsArea, warningsNowArea } from "./area.js";

describe("WARN4-12: the Windows message starts from the old Stream problems choice", () => {
  it("is off when Notifications had Stream problems off for Windows and sound, once, with the real settings store", async () => {
    const time = createFakeTime();
    const fs = createMemoryFileSystem();
    const areas = [warningsArea, warningsNowArea, notificationsArea];
    const before = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await before.open();
    expect(carryNotificationsChoice(before)).toBeNull();
    const prefs = before.get(notificationsArea);
    await before.set(notificationsArea, { ...prefs, events: { ...prefs.events, "stream-problems": { app: true, system: false, sound: false } } });
    await before.flush();

    const after = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await after.open();
    expect(after.get(warningsArea).windows).toBe(true);
    await carryNotificationsChoice(after);
    expect(after.get(warningsArea).windows).toBe(false);
    await after.flush();

    // Done once: the streamer's later choice on S-42 stays.
    const later = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas, fs });
    await later.open();
    await later.set(warningsArea, { ...later.get(warningsArea), windows: true });
    expect(carryNotificationsChoice(later)).toBeNull();
    expect(later.get(warningsArea).windows).toBe(true);
  });
});
