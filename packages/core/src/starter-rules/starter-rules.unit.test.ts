/**
 * Starter alerts with the real rule store, engine, overlay animation action and OBS actions (with no
 * OBS); only the clock, the disk and the overlay server are fakes.
 */
import { describe, expect, it } from "vitest";
import { ALERT_TYPES, DONOR_ALERT_KEYS, type AnimationPlayPayload } from "@showsteward/protocol";
import { readAlert } from "../alerts/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, parseRule, RULE_SET_FORMAT, rulesArea } from "../engine/index.js";
import { registerObsActions } from "../obs-actions/index.js";
import { createOverlay, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createStarterRules, STARTER_ALERT_IDS, starterRules, starterRulesArea } from "./index.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 19)) };
/** Alerts wait on this; it never fires, so a run stays on screen for the length of a test. */
const never: Schedule = () => () => undefined;
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

async function boot(fs: MemoryFileSystem = createMemoryFileSystem()) {
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [rulesArea, starterRulesArea, overlayLayoutArea], fs });
  await settings.open();
  let n = 0;
  const newId = () => `id-${++n}`;
  const store = createRuleStore({ settings, clock, logger: silentLogger, newId });
  const bus = createEventBus({ clock, logger: silentLogger });
  const plays: AnimationPlayPayload[] = [];
  const overlay = createOverlay({
    settings,
    bus,
    publishState: () => undefined,
    publishEvent: (e) => void (e.type === "overlay.animation.play" && plays.push(e.payload as AnimationPlayPayload)),
    clock,
    logger: silentLogger,
    newId,
  });
  const actions = createActionRegistry();
  actions.register(overlay.animationAction);
  registerObsActions(actions, null);
  const engine = createEngine({ bus, rules: store, actions, clock, schedule: never, logger: silentLogger, newId });
  const starter = createStarterRules({ settings, rules: store, engine, clock, logger: silentLogger, newId });
  return { fs, settings, store, actions, engine, starter, plays };
}

describe("starter alerts: install", () => {
  it("installs once, and never re-adds a deleted alert or overwrites an edited one, across restarts", async () => {
    const first = await boot();
    const result = await first.starter.install();
    expect(result.added).toEqual(Object.values(STARTER_ALERT_IDS));
    expect(result.problem).toBeNull();
    expect((await first.starter.install()).added).toEqual([]);

    await first.store.remove(STARTER_ALERT_IDS.follow);
    await first.store.update(STARTER_ALERT_IDS.raid, { name: "My raid alert" });
    await first.settings.flush();

    const second = await boot(first.fs);
    expect(await second.starter.install()).toEqual({ added: [], skipped: [], problem: null });
    expect(second.store.get(STARTER_ALERT_IDS.follow)).toBeNull();
    expect(second.store.get(STARTER_ALERT_IDS.raid)?.name).toBe("My raid alert");
    expect(second.store.list().length).toBe(ALERT_TYPES.length - 1);
  });

  it("adds nothing, and says why, when its record was saved by a newer ShowSteward", async () => {
    const first = await boot();
    await first.starter.install();
    await first.store.remove(STARTER_ALERT_IDS.follow);
    await first.settings.flush();
    const recordPath = [...first.fs.files.keys()].find((p) => p.endsWith("starter-rules.json"))!;
    first.fs.files.set(recordPath, JSON.stringify({ schemaVersion: 99, data: { offered: [], fromTheFuture: true } }));
    const next = await boot(first.fs);
    expect(await next.starter.install()).toMatchObject({ added: [], skipped: [], problem: expect.stringContaining("newer ShowSteward") as unknown });
    expect(next.store.get(STARTER_ALERT_IDS.follow)).toBeNull();
  });

  it("leaves out a starter alert when the streamer already has an overlay alert for that event", async () => {
    const { starter, store } = await boot();
    await store.add({
      name: "My follow alert",
      kind: "alert",
      triggers: [{ event: "twitch.follow" }],
      actions: { type: "action", action: "overlay.animation", params: { animation: "fireworks" } },
    });
    const result = await starter.install();
    expect(result.skipped.map((s) => s.id)).toEqual([STARTER_ALERT_IDS.follow]);
    expect(store.list().filter((r) => r.triggers[0]?.event === "twitch.follow").length).toBe(1);
  });

  it("leaves the old text-card starters as they are, never running, and gives those events a Marquee alert (decision 72)", async () => {
    const old = await boot();
    const textCard = (id: string, event: string) =>
      parseRule({
        id,
        name: id,
        kind: "alert",
        triggers: [{ event }],
        actions: { type: "action", action: "overlay.alert", params: { kind: "follow", title: "{user}", message: "Thanks for the follow!", durationMs: 6000 } },
        meta: { group: "Starter alerts", tags: ["starter"] },
      });
    const rules = [textCard("starter-follow", "twitch.follow"), textCard("starter-raid", "twitch.raid")];
    await old.store.importRules(JSON.stringify({ format: RULE_SET_FORMAT, schemaVersion: 1, exportedAt: "", rules }));
    await old.settings.set(starterRulesArea, { offered: ["starter-follow", "starter-cheer", "starter-raid"] });
    const before = old.store.list();

    expect(await old.starter.install()).toEqual({ added: Object.values(STARTER_ALERT_IDS), skipped: [], problem: null });
    expect(old.store.list().slice(0, 2)).toEqual(before);
    expect(old.starter.testAlert("follow").played.map((p) => p.ruleId)).toEqual([STARTER_ALERT_IDS.follow]);
    await settle();
    expect(old.plays.map((p) => p.test)).toEqual([true]);
    old.plays.length = 0;
    // The event plays the Marquee alert only: the old rule starts nothing on the overlay.
    old.engine.handle({ id: "e", type: "twitch.follow", timestamp: 0, source: "twitch", payload: { user: { id: "1", login: "sam", displayName: "Sam" } } });
    await settle();
    expect(old.plays.map((p) => p.animation)).toEqual(["marquee-follow"]);

    // Deleted, it doesn't come back with the next start.
    await old.store.remove("starter-follow");
    await old.settings.flush();
    const next = await boot(old.fs);
    expect(await next.starter.install()).toEqual({ added: [], skipped: [], problem: null });
    expect(next.store.get("starter-follow")).toBeNull();
    expect(next.store.get("starter-raid")).toEqual(old.store.get("starter-raid"));
  });

  it("puts Membership, Shop order, Commission and Gift to chat after Donation in an existing install, touching nothing else", async () => {
    const donors = DONOR_ALERT_KEYS.map((k) => STARTER_ALERT_IDS[k]);
    // An install from before them: every other starter, with the streamer's own changes.
    const app = await boot();
    const rules = starterRules(0).filter((r) => !donors.includes(r.id));
    rules.find((r) => r.id === STARTER_ALERT_IDS.donation)!.name = "Thank you jar";
    await app.store.importRules(JSON.stringify({ format: RULE_SET_FORMAT, schemaVersion: 1, exportedAt: "", rules }));
    await app.settings.set(starterRulesArea, { offered: rules.map((r) => r.id) });
    const before = app.store.list();
    expect((await app.starter.install()).added).toEqual(donors);
    const after = app.store.list();
    expect(after.filter((r) => !donors.includes(r.id))).toEqual(before);
    const at = after.findIndex((r) => r.id === STARTER_ALERT_IDS.donation) + 1;
    expect(after.slice(at, at + donors.length).map((r) => r.id)).toEqual(donors);
    // Switched on, and still the alert editor's to change.
    expect(
      after
        .slice(at, at + donors.length)
        .map((r) => readAlert(r))
        .every((a) => a?.enabled && a.editable),
    ).toBe(true);
    expect((await app.starter.install()).added).toEqual([]);
  });
});

describe("starter alerts: the older per-event test", () => {
  it("says when there is nothing to test", async () => {
    const { starter, store } = await boot();
    await starter.install();
    await store.remove(STARTER_ALERT_IDS.raid);
    expect(starter.testAlert("raid")).toMatchObject({ played: [], message: "There is no overlay alert for raids yet, so there was nothing to test." });
  });
});
