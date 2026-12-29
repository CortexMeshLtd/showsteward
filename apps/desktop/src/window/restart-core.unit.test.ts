import { describe, expect, it } from "vitest";
import { createRestartCore, pageAfterRestart, type Ending } from "./restart-core.js";

function setup(fail: { stop?: boolean; start?: boolean; reload?: boolean } = {}) {
  const did: string[] = [];
  const logged: string[] = [];
  let other: Ending | null = null;
  const step = (name: "stop" | "start" | "reload") => async (): Promise<void> => {
    did.push(name);
    await Promise.resolve();
    if (fail[name]) throw new Error(`no ${name}`);
  };
  const core = createRestartCore({
    ending: () => other ?? (core.restarting() ? "restart" : null),
    stop: step("stop"),
    start: step("start"),
    reload: step("reload"),
    keep: () => did.push("keep"),
    log: (message) => logged.push(message),
  });
  return { core, did, logged, endWith: (why: Ending | null) => (other = why) };
}

describe("starting the Core again for a restore", () => {
  it("stops it, starts it, then loads the windows again, and says so meanwhile", async () => {
    const { core, did } = setup();
    const done = core.restart("restore");
    expect(core.restarting()).toBe(true);
    await done;
    expect(did).toEqual(["stop", "start", "reload"]);
    expect(core.restarting()).toBe(false);
  });

  it("asked twice, it starts again once", async () => {
    const { core, did } = setup();
    await Promise.all([core.restart("restore"), core.restart("undo")]);
    expect(did).toEqual(["stop", "start", "reload"]);
  });

  it.each(["quit", "install"] as const)("does nothing while ShowSteward ends with %s", async (why) => {
    const { core, did, endWith } = setup();
    endWith(why);
    await core.restart("restore");
    expect(did).toEqual([]);
  });

  it.each([{ stop: true }, { start: true }])("leaves it to the keeper when that fails (%o), and loads the windows once it is back", async (fail) => {
    const { core, did } = setup(fail);
    await core.restart("restore");
    expect(core.restarting()).toBe(false);
    expect(did.at(-1)).toBe("keep");
    expect(did).not.toContain("reload");
    core.connected();
    core.connected();
    expect(did.filter((d) => d === "reload")).toHaveLength(1);
  });

  it("a connection that comes back at any other time loads nothing again", async () => {
    const { core, did } = setup();
    core.connected();
    const done = core.restart("restore");
    core.connected();
    await done;
    core.connected();
    expect(did).toEqual(["stop", "start", "reload"]);
  });

  it("opens no window once ShowSteward is quitting", async () => {
    const { core, did, endWith } = setup();
    const done = core.restart("restore");
    endWith("quit");
    await done;
    expect(did).toEqual(["stop", "start"]);
  });

  it("windows that could not be loaded again are logged, and the restart is over", async () => {
    const { core, logged } = setup({ reload: true });
    await core.restart("undo");
    expect(core.restarting()).toBe(false);
    expect(logged).toEqual([expect.stringContaining("undo of a restore"), expect.stringContaining("could not be reloaded")]);
  });
});

describe("where the pages start afterwards", () => {
  it("is Home on the dashboard, and Backups and moving in a Studio that was restoring; other pages stay", () => {
    expect(pageAfterRestart("dashboard", "showsteward://app/index.html#setup/restore")).toBe("showsteward://app/index.html#dashboard");
    for (const was of ["#import-export/restore-whole", "#general/restore-whole/2"])
      expect(pageAfterRestart("studio", `showsteward://app/studio.html${was}`)).toBe("showsteward://app/studio.html#import-export");
    expect(pageAfterRestart("studio", "showsteward://app/studio.html#alerts")).toBe("showsteward://app/studio.html#alerts");
    expect(pageAfterRestart("extra", "showsteward://app/extra-window.html#window01")).toBe("showsteward://app/extra-window.html#window01");
  });
});
