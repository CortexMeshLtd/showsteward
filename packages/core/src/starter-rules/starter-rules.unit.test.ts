/**
 * Starter alerts with the real rule store, engine, overlay animation action and OBS actions (with no
 * OBS); only the clock, the disk and the overlay server are fakes.
 */
import { describe, expect, it } from "vitest";
import { ALERT_TYPES, DONOR_ALERT_KEYS, type AnimationPlayPayload, type StreamEvent } from "@showsteward/protocol";
import { readAlert } from "../alerts/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, parseRule, RULE_SET_FORMAT, rulesArea } from "../engine/index.js";
import { registerObsActions } from "../obs-actions/index.js";
import { createOverlay, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createStarterRules, STARTER_ALERT_IDS, starterRules, starterRulesArea, TEST_ALERT_KINDS, type TestAlertKind } from "./index.js";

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

const ids = (outcomes: { ruleId: string; fired: boolean }[]) => outcomes.filter((o) => o.fired).map((o) => o.ruleId);

const EXPECTED: Record<TestAlertKind, string> = {
  follow: STARTER_ALERT_IDS.follow,
  sub: STARTER_ALERT_IDS.subscription,
  resub: STARTER_ALERT_IDS.resub,
  gift: STARTER_ALERT_IDS.gift,
  "gift-single": STARTER_ALERT_IDS.gift,
  cheer: STARTER_ALERT_IDS.cheer,
  raid: STARTER_ALERT_IDS.raid,
  donation: STARTER_ALERT_IDS.donation,
  membership: STARTER_ALERT_IDS.membership,
  "shop-order": STARTER_ALERT_IDS["shop-order"],
  commission: STARTER_ALERT_IDS.commission,
  "chat-gift": STARTER_ALERT_IDS["chat-gift"],
};

describe("starter alerts: the data", () => {
  it("are one editable Marquee alert per S-09 type, valid engine rules, with no 'Thanks for' lines, and Hype Train off", async () => {
    const { actions } = await boot();
    const rules = starterRules(clock.now().getTime());
    expect(rules.map((r) => r.id)).toEqual(ALERT_TYPES.map((t) => STARTER_ALERT_IDS[t.key]));
    for (const rule of rules) {
      expect(parseRule(rule)).toEqual(rule);
      expect(actions.check(rule.actions)).toEqual([]);
      expect(rule.kind).toBe("alert");
      expect(readAlert(rule)).toMatchObject({ editable: true, builtIn: true, showMessage: true, variations: [] });
    }
    // Pay it forward and Bits badge start off too: the gift or cheer before them has its own alert (decision record 38).
    expect(rules.filter((r) => !r.enabled).map((r) => r.id)).toEqual([
      STARTER_ALERT_IDS["hype-train"],
      STARTER_ALERT_IDS["pay-it-forward"],
      STARTER_ALERT_IDS["bits-badge"],
    ]);
    // The Catch-up thanks the people it names, as O-09 does; no other starter has the old "Thanks for" lines.
    expect(JSON.stringify(rules.filter((r) => r.id !== STARTER_ALERT_IDS["catch-up"]))).not.toMatch(/Thanks for|Thank you/);
  });
});

describe("starter alerts: each event plays exactly its own alert", () => {
  it("a sample of each kind fires only its own rule, a gift of three plays one alert, and the play is filled from the event", async () => {
    const { starter, engine, plays } = await boot();
    await starter.install();
    for (const kind of TEST_ALERT_KINDS) {
      expect(ids(engine.handle(starter.sampleEvent(kind), { test: true })), kind).toEqual([EXPECTED[kind]]);
    }

    const event = (type: string, payload: unknown): StreamEvent => ({ id: `e-${type}`, type, timestamp: 0, source: "twitch", payload });
    const gifter = { id: "1", login: "gifter", displayName: "Gifter" };
    await settle();
    plays.length = 0;
    const fired = [
      engine.handle(event("twitch.gift.batch", { user: gifter, tier: 1, count: 3, cumulativeTotal: null })),
      ...[1, 2, 3].map((i) => engine.handle(event("twitch.sub", { user: { id: `r${i}`, login: `r${i}`, displayName: `R${i}` }, tier: 1, isGift: true }))),
      engine.handle(event("twitch.cheer", { user: gifter, bits: 250, message: "Cheer250 for the creeper's funeral" })),
    ].flatMap(ids);
    expect(fired).toEqual([STARTER_ALERT_IDS.gift, STARTER_ALERT_IDS.cheer]);
    await settle();
    expect(plays.map(({ animation, variables, text, test }) => ({ animation, variables, text, test }))).toEqual([
      { animation: "marquee-gift", variables: { user: "Gifter", count: "3" }, text: { main: "Gifted {count|a sub|# subs}", second: "" }, test: false },
      // "Show what the viewer wrote" starts off: the message is left blank, so its line is hidden.
      {
        animation: "marquee-cheer",
        variables: { user: "Gifter", bits: "250", message: "Cheer250 for the creeper's funeral" },
        text: { main: "Cheered {bits|# bit|# bits}", second: "{message}" },
        test: false,
      },
    ]);
  });
});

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
  it("plays each kind's alert on the overlay marked as a test, leaves OBS alone, and says when there is nothing to test", async () => {
    const { starter, store, plays } = await boot();
    await starter.install();
    for (const kind of TEST_ALERT_KINDS) {
      const result = starter.testAlert(kind);
      expect(
        result.played.map((p) => p.ruleId),
        kind,
      ).toEqual([EXPECTED[kind]]);
      expect(result.message).toBe("Test alert sent to the overlay.");
    }
    await settle();
    expect(plays.length).toBe(TEST_ALERT_KINDS.length);
    expect(plays.every((p) => p.test && p.variables.user === "SampleViewer")).toBe(true);

    await store.remove(STARTER_ALERT_IDS.raid);
    await store.update(STARTER_ALERT_IDS.follow, {
      actions: {
        type: "sequence",
        steps: [
          { type: "action", action: "obs.scene", params: { scene: "Celebrate" } },
          { type: "action", action: "overlay.animation", params: { animation: "marquee-follow" } },
        ],
        stopOnError: false,
      },
    });
    plays.length = 0;
    expect(starter.testAlert("follow").played).toHaveLength(1);
    expect(starter.testAlert("raid").message).toBe("There is no overlay alert for raids yet, so there was nothing to test.");
    await settle();
    expect(plays.map((p) => p.animation)).toEqual(["marquee-follow"]);
  });
});
