/** The setup wizard's progress over the real settings store, with the disk in memory. */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createSetup, setupArea } from "./index.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 20, 19)) };

async function boot({ usedBefore = false, enabled, fs = createMemoryFileSystem() }: { usedBefore?: boolean; enabled?: boolean; fs?: MemoryFileSystem } = {}) {
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [setupArea], fs });
  await settings.open();
  const setup = createSetup({ settings, logger: silentLogger, enabled });
  await setup.start(usedBefore);
  return { setup, h: setup.handlers, fs };
}

describe("setup", () => {
  it("is new on a new install, and finished on a copy already in use", async () => {
    expect((await boot()).setup.state()).toMatchObject({ status: "new", next: "twitch", music: [] });
    expect((await boot({ usedBefore: true })).setup.state().status).toBe("finished");
  });

  it("keeps its answer: an install that closed setup on day one is still setting up on day two", async () => {
    const first = await boot();
    await first.h["setup.setStatus"]({ status: "open" });
    await first.h["setup.mark"]({ step: "twitch", as: "done" });
    // By now the starter alerts have been offered.
    const second = await boot({ usedBefore: true, fs: first.fs });
    expect(second.setup.state()).toMatchObject({ status: "open", next: "obs", steps: { twitch: "done", obs: "todo" } });
  });

  it("marks steps: a skipped one can be done later, a done one is never turned into a skipped one", async () => {
    const { setup, h } = await boot();
    const heard: string[] = [];
    setup.subscribe((s) => heard.push(`${s.steps.obs} ${s.next}`));
    await h["setup.mark"]({ step: "twitch", as: "done" });
    await h["setup.mark"]({ step: "obs", as: "skipped" });
    await h["setup.mark"]({ step: "obs", as: "done" });
    await h["setup.mark"]({ step: "obs", as: "skipped" });
    expect(heard).toEqual(["todo obs", "skipped theme", "done theme", "done theme"]);
  });

  it("is finished by its last step, whatever was skipped, and starts again with every step to do, still finished", async () => {
    const { setup, h } = await boot();
    await h["setup.setMusic"]({ music: ["folders", "plex"] });
    await h["setup.mark"]({ step: "finish", as: "done" });
    expect(setup.state()).toMatchObject({ status: "finished", steps: { finish: "done", twitch: "todo" } });
    expect(await h["setup.restart"]({})).toMatchObject({ status: "finished", next: "twitch", steps: { finish: "todo" }, music: ["folders", "plex"] });
  });

  it("remembers what was done when it is started again before it was finished (FIXC3-4)", async () => {
    const { setup, h, fs } = await boot();
    expect(setup.state().doneBefore).toEqual([]);
    await h["setup.mark"]({ step: "family", as: "done" });
    await h["setup.mark"]({ step: "music", as: "skipped" });
    await h["setup.setStatus"]({ status: "later" });
    expect(await h["setup.restart"]({})).toMatchObject({ status: "open", next: "twitch", steps: { family: "todo" }, doneBefore: ["family"] });
    await h["setup.mark"]({ step: "commands", as: "done" });
    await h["setup.restart"]({});
    expect((await boot({ fs })).setup.state().doneBefore).toEqual(["commands", "family"]);
    // A file from before this was kept.
    expect(setupArea.parse({ status: "later", steps: { family: "done" }, music: [] })).toMatchObject({ doneBefore: [], steps: { family: "done" } });
  });

  it("sends nobody back for a step added since (W-26), and asks it of those who had not got that far", () => {
    const steps = { twitch: "done", obs: "done", theme: "done", alerts: "done", commands: "done", music: "todo", donations: "todo", finish: "todo" } as const;
    const from = (kept: Record<string, string>) => setupArea.parse({ status: "open", steps: kept, music: [] }).steps;
    expect(from(steps).family).toBe("todo");
    expect(from({ ...steps, music: "skipped" })).toMatchObject({ family: "skipped", donations: "todo" });
    expect(from({ ...steps, music: "done", donations: "done", finish: "done" }).family).toBe("skipped");
    expect(from({ ...steps, music: "done", family: "todo" }).family).toBe("todo"); // it was there, and is still to do
    expect(from({}).family).toBe("todo");
  });

  it("counts as finished, and writes nothing, when switched off", async () => {
    const { setup, fs } = await boot({ enabled: false });
    expect(setup.state().status).toBe("finished");
    expect((await boot({ fs })).setup.state().status).toBe("new");
  });
});
