/**
 * Alert audio (D-20): kept with the overlay's audio across a restart, the `alertAudio.*` methods as
 * the IPC server checks them, and the "Mute alert sounds" and volume actions.
 */
import { appContract, type AlertAudio } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ActionContext } from "../engine/index.js";
import { overlayLayoutArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createAlertAudio, createAlertAudioHandlers } from "./alert-audio.js";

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
  it("is kept with the overlay's audio across a restart, and windows hear only its own changes", async () => {
    const { fs, settings, control } = await setup();
    const handlers = createAlertAudioHandlers(control, silentLogger);
    const call = async (method: "alertAudio.get" | "alertAudio.set", params: unknown): Promise<unknown> => {
      const parsed = appContract.parseParams(method, params);
      if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
      const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
      const checked = appContract.parseResult(method, result);
      if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
      return checked.value;
    };
    const heard: AlertAudio[] = [];
    control.subscribe((state) => heard.push(state));

    expect(await call("alertAudio.get", {})).toEqual({ muted: false, alertVolume: 100, effectVolume: 100 });
    expect(await call("alertAudio.set", { muted: true, alertVolume: 40 })).toEqual({ muted: true, alertVolume: 40, effectVolume: 100 });
    expect(await call("alertAudio.set", { effectVolume: 25 })).toEqual({ muted: true, alertVolume: 40, effectVolume: 25 });
    await expect(call("alertAudio.set", { alertVolume: 101 })).rejects.toThrow(/params refused/);
    await expect(call("alertAudio.set", { effectVolume: 2.5 })).rejects.toThrow(/params refused/);

    // What the overlay page is sent: the page's own buses and mute flag; music is untouched.
    const audio = settings.get(overlayLayoutArea).audio;
    expect(audio).toMatchObject({ alertsMuted: true, buses: { alerts: 0.4, effects: 0.25, music: 1, voice: 1 } });
    // A change to the rest of the overlay is not an alert audio change.
    await settings.update(overlayLayoutArea, (s) => ({ ...s, layouts: s.layouts.map((l) => ({ ...l, widgets: l.widgets.filter((w) => w.id !== "chat") })) }));
    expect(heard).toEqual([
      { muted: true, alertVolume: 40, effectVolume: 100 },
      { muted: true, alertVolume: 40, effectVolume: 25 },
    ]);

    await settings.flush();
    const again = await setup(fs);
    expect(again.control.state()).toEqual({ muted: true, alertVolume: 40, effectVolume: 25 });
  });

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
