import { describe, expect, it } from "vitest";
import type { UpdateState } from "../../bridge/api.js";
import { updateLook } from "./format.js";

const look = (state: UpdateState, extra: { live?: boolean; deferred?: boolean } = {}) =>
  updateLook({ current: "1.0.0", channel: "stable", state, live: extra.live ?? false, deferred: extra.deferred ?? false });

describe("Updates card wording", () => {
  it("offers a restart only for a downloaded update, and no button at all when updating is off", () => {
    expect(look({ kind: "ready", version: "1.1.0" }).action).toEqual({ kind: "install", label: "Restart and update" });
    expect(look({ kind: "up-to-date", checkedAt: 0 }).action?.kind).toBe("check");
    for (const reason of ["development", "no-feed", "unsigned-mac", "bad-feed"] as const) {
      const off = look({ kind: "off", reason });
      expect(off.action, reason).toBeNull();
      expect(`${off.title} ${off.text}`, reason).not.toMatch(/up to date|checking|ready/i);
    }
  });

  it("an unsigned copy says a newer version is out with nothing to install, and a refused file isn't called a failed download", () => {
    const out = look({ kind: "out", version: "1.1.0" });
    expect(out).toMatchObject({ title: "Version 1.1.0 is out", action: { kind: "check" }, secondary: null, whatsNew: true });
    expect(out.text).toMatch(/isn't signed/);
    expect(look({ kind: "error", during: "verify", at: 0 })).toMatchObject({ title: "The update was refused", tone: "bad", action: { kind: "check" } });
  });

  it("X-09: a download can be paused and resumed, waits while live with no restart, and links to what's new", () => {
    expect(look({ kind: "downloading", version: "1.1.0", percent: 40 })).toMatchObject({
      action: { kind: "pause" },
      busy: true,
      progress: 0.4,
      whatsNew: true,
    });
    expect(look({ kind: "paused", version: "1.1.0", percent: 40 })).toMatchObject({ action: { kind: "resume" }, busy: false, progress: 0.4 });
    expect(look({ kind: "ready", version: "1.1.0" }).secondary).toEqual({ kind: "later", label: "When I next quit" });
    const live = look({ kind: "ready", version: "1.1.0" }, { live: true });
    expect(live).toMatchObject({ action: null, secondary: null, tone: "good", whatsNew: true });
    expect(live.title).toMatch(/never restarts while you are live/);
    expect(live.text).toMatch(/you choose when it installs/);
    expect(look({ kind: "ready", version: "1.1.0" }, { live: true, deferred: true }).text).toMatch(/the next time you quit ShowSteward/);
    expect(look({ kind: "ready", version: "1.1.0" }, { deferred: true })).toMatchObject({ action: { kind: "install" }, secondary: null });
    expect(look({ kind: "up-to-date", checkedAt: 0 }).whatsNew).toBe(false);
  });
});
