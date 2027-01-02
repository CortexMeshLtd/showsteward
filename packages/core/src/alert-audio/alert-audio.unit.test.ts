/** The "Mute alert sounds" and volume actions (D-20), which a rule uses. Decks and the dashboard are in tests/features/alerts/alert-sounds.feature. */

import { describe, expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import { overlayLayoutArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createAlertAudio } from "./alert-audio.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 18, 20)) };

async function setup(fs = createMemoryFileSystem()) {
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [overlayLayoutArea], fs });
  await settings.open();
  const control = createAlertAudio({ settings, logger: silentLogger });
  return { fs, settings, control };
}

function context(test = false) {
  const notes: string[] = [];
  return { notes, ctx: { test, note: (text: string) => notes.push(text) } as unknown as ActionContext };
}

describe("alert audio", () => {
  it("mutes, unmutes and toggles from a deck button or rule, sets a volume, and changes nothing in a test run", async () => {
    const { control } = await setup();
    const { muteAction, volumeAction } = control;
    const run = async <P>(
      action: { parse(p: Record<string, unknown>): P; run(p: P, ctx: ActionContext): unknown },
      params: Record<string, unknown>,
      test = false,
    ) => {
      const { notes, ctx } = context(test);
      await action.run(action.parse(params), ctx);
      return notes;
    };

    expect(await run(muteAction, {})).toEqual(["Alert sounds muted."]); // toggle is the default
    expect(control.state().muted).toBe(true);
    expect(await run(muteAction, { to: "toggle" })).toEqual(["Alert sounds back on."]);
    expect(await run(muteAction, { to: "mute" })).toEqual(["Alert sounds muted."]);
    expect(await run(muteAction, { to: "mute" })).toEqual(["Alert sounds muted."]);
    expect(await run(muteAction, { to: "unmute" }, true)).toEqual(["Test run: would unmute alert sounds."]);
    expect(control.state().muted).toBe(true);

    expect(await run(volumeAction, { category: "effects", volume: 30 })).toEqual(["Effect sounds set to 30."]);
    expect(await run(volumeAction, { category: "alerts", volume: 0 }, true)).toEqual(["Test run: would set Alert sounds to 0."]);
    expect(control.state()).toEqual({ muted: true, alertVolume: 100, effectVolume: 30 });

    expect(() => muteAction.parse({ to: "loud" })).toThrow("to must be toggle, mute or unmute");
    expect(() => volumeAction.parse({ category: "music", volume: 10 })).toThrow(/category must be alerts/);
    expect(() => volumeAction.parse({ category: "alerts", volume: 150 })).toThrow("volume must be a whole number from 0 to 100");
  });
});
