/**
 * Alerts through S-10's form, with the real rule store, engine, overlay animation action and
 * starter alerts; only the clock, the disk and the overlay server are fakes.
 */
import { describe, expect, it } from "vitest";
import {
  ALERT_LOOK_KINDS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  appContract,
  builtInAnimation,
  builtInSound,
  BUILT_IN_SOUNDS,
  cardSampleSchema,
  catalogueEntryFor,
  LONG_SAMPLE,
  parseAnimationDocument,
  type AlertLookKind,
  type AnimationDocument,
  type AnimationPlayPayload,
  type AnyAlertKey,
  type StreamEvent,
} from "@showsteward/protocol";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, parseActionNode, rulesArea, type RunReport } from "../engine/index.js";
import { registerObsActions } from "../obs-actions/index.js";
import { createOverlay, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createStarterRules, STARTER_ALERT_IDS, starterRulesArea } from "../starter-rules/index.js";
import { createAlerts } from "./alerts.js";
import { AlertsError, readAlert, type AlertCatalogue } from "./compile.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 19)) };
const never: Schedule = () => () => undefined;
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};

/** One of ShowSteward's own sounds, as it ships. */
const chime = { id: "soft-chime", name: "Soft chime", asset: "soft-chime.ogg" };
const airhorn = { asset: "0123456789abcdef0123456789abcdef.wav", name: "airhorn.wav", durationMs: 2100, streamSafety: "unchecked" as const };
const soundFiles = { list: () => [airhorn], get: (asset: string) => (asset === airhorn.asset ? airhorn : undefined) };

async function boot(
  options: {
    sounds?: boolean;
    files?: boolean;
    mine?: AnimationDocument;
    currency?: () => string;
    pointsName?: (type: "slots-jackpot" | "big-heist") => string | undefined;
  } = {},
) {
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [rulesArea, starterRulesArea, overlayLayoutArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  let n = 0;
  const newId = () => `id-${++n}`;
  const store = createRuleStore({ settings, clock, logger: silentLogger, newId });
  const bus = createEventBus({ clock, logger: silentLogger });
  const plays: AnimationPlayPayload[] = [];
  const music: string[] = [];
  const catalogue: AlertCatalogue = {
    animations: builtInAnimation,
    // The real built-in sound library, or none.
    sounds: (id) => (options.sounds ? builtInSound(id) : undefined),
    ...(options.files ? { soundFiles: soundFiles.get } : {}),
    // The streamer's own animations (the animation library), as the Core gives them.
    userAnimations: (id) => (options.mine && id === options.mine.id ? options.mine : undefined),
  };
  const overlay = createOverlay({
    settings,
    bus,
    publishState: () => undefined,
    publishEvent: (e) => void (e.type === "overlay.animation.play" && plays.push(e.payload as AnimationPlayPayload)),
    duck: (key) => void music.push(`duck ${key}`),
    restore: (key) => void music.push(`restore ${key}`),
    lookups: catalogue,
    clock,
    logger: silentLogger,
    newId,
  });
  const actions = createActionRegistry();
  actions.register(overlay.animationAction);
  // The real OBS actions with no OBS: a real run would fail, a test run only says what it would do.
  registerObsActions(actions, null);
  const engine = createEngine({ bus, rules: store, actions, clock, schedule: never, logger: silentLogger, newId });
  await createStarterRules({ settings, rules: store, engine, clock, logger: silentLogger, newId }).install();
  const mine = options.mine;
  const alerts = createAlerts({
    rules: store,
    engine,
    clock,
    logger: silentLogger,
    newId,
    catalogue,
    ...(options.files ? { soundFiles } : {}),
    ...(options.currency ? { currency: options.currency } : {}),
    ...(options.pointsName ? { pointsName: options.pointsName } : {}),
    ...(mine ? { mine: () => [catalogueEntryFor(mine)] } : {}),
  });
  const played = async () => {
    await settle();
    return plays.splice(0);
  };
  return { store, engine, alerts, played, music, actions };
}

const cheer = (bits: number): StreamEvent => ({
  id: `c${bits}`,
  type: "twitch.cheer",
  timestamp: 0,
  source: "twitch",
  payload: { user: { id: "1", login: "alexplays", displayName: "alexplays" }, bits, message: "for the creeper's funeral" },
});

describe("alerts: changed in two places", () => {
  it("carries its version, and a save or variations from an older one leave the newer alert as it is", async () => {
    const { alerts } = await boot();
    const opened = alerts.get(STARTER_ALERT_IDS.cheer);
    const newer = await alerts.save({ id: opened.id, mainLine: "Thank you, {user}" }, opened.updated);
    const stale = { code: "invalid", message: "This was changed somewhere else after you opened it, so nothing was saved." };
    await expect(alerts.save({ id: opened.id, secondLine: "Wow" }, opened.updated)).rejects.toMatchObject(stale);
    await expect(alerts.saveVariations(opened.id, [], opened.updated)).rejects.toMatchObject(stale);
    expect(alerts.get(opened.id)).toEqual(newer);
    // Without a version (an AI assistant, an import) it is simply written.
    expect(await alerts.save({ id: opened.id, secondLine: "Wow" })).toMatchObject({ mainLine: "Thank you, {user}", secondLine: "Wow" });
  });
});

describe("alerts: each variation's own number (decision 72)", () => {
  const id = STARTER_ALERT_IDS.cheer;
  const line = (min: number, max: number | null, animation = "marquee-gift", number?: number) => ({
    min,
    max,
    animation,
    ...(number === undefined ? {} : { number }),
  });
  const said = (alert: { variations: readonly { min: number; number?: number | undefined }[] }) => alert.variations.map((v) => `${v.min}:${v.number}`);

  it("keeps a variation's number wherever it is moved to, and never gives a number twice", async () => {
    const { alerts, store } = await boot();
    // An alert without variations is the rule it always was.
    expect(JSON.stringify(store.get(id))).not.toContain("variation");
    expect(said(await alerts.saveVariations(id, [line(1000, null), line(100, 999)]))).toEqual(["1000:1", "100:2"]);
    // One added above, the others the other way round; then one with its amounts changed.
    expect(said(await alerts.saveVariations(id, [line(5000, null), line(100, 999, undefined, 2), line(1000, 4999, undefined, 1)]))).toEqual([
      "5000:3",
      "100:2",
      "1000:1",
    ]);
    // Without numbers, as an older window or an assistant sends them: by what each line says.
    expect(said(await alerts.saveVariations(id, [line(1000, 4999), line(100, 999), line(5000, null)]))).toEqual(["1000:1", "100:2", "5000:3"]);
    // The last one made is deleted, and another made: 3 was somebody else's.
    await alerts.saveVariations(id, [line(1000, 4999, undefined, 1)]);
    expect(said(await alerts.saveVariations(id, [line(1000, 4999, undefined, 1), line(1, 99)]))).toEqual(["1000:1", "1:4"]);
    // A copy of a line has a number of its own.
    expect(said(await alerts.saveVariations(id, [line(1000, 4999, undefined, 1), line(200, 300, undefined, 1)]))).toEqual(["1000:1", "200:5"]);
    // None at all, and even the built-in alert again: still no number twice.
    await alerts.saveVariations(id, []);
    await alerts.reset(id);
    expect(said(await alerts.saveVariations(id, [line(100, null)]))).toEqual(["100:6"]);
  });

  it("numbers alerts saved before there were numbers in the order they are in, once, and reads them in the form before that", async () => {
    const { alerts, store } = await boot();
    await alerts.saveVariations(id, [line(1000, null), line(100, 999)]);
    const strip = (text: string) => text.replace(/,"(?:variation|variationsMade)":\d+/g, "");
    const rule = store.get(id)!;
    const old = JSON.parse(strip(JSON.stringify(rule))) as typeof rule;
    expect(JSON.stringify(old)).not.toContain("variation");
    await store.update(id, { actions: old.actions });
    const read = readAlert(store.get(id)!)!;
    expect([read.editable, said(read)]).toEqual([true, ["1000:1", "100:2"]]);
    expect(await alerts.numberVariations()).toBe(1);
    const { updatedAt: _then, ...meta } = rule.meta;
    expect(store.get(id)).toMatchObject({ actions: rule.actions, meta });
    expect(await alerts.numberVariations()).toBe(0);
    // Another rule by hand that has a line of its own beside them is left alone.
    await store.update(id, { actions: { type: "sequence", stopOnError: false, steps: [old.actions, { type: "wait", ms: 5 }] } });
    expect(await alerts.numberVariations()).toBe(0);
  });

  it("carries the numbers in the rule, so a copy of it has them, and playing one says which it is", async () => {
    const { alerts, store, engine, played } = await boot();
    await alerts.saveVariations(id, [line(1000, null), line(100, 999)]);
    const kept = JSON.parse(JSON.stringify(store.get(id)!)) as { id: string } & Parameters<typeof store.add>[0];
    const { id: _own, ...rest } = kept;
    const copy = await store.add({ ...rest, name: "Cheer again" });
    expect(readAlert(copy)).toMatchObject({
      variations: [{ number: 1 }, { number: 2 }],
      variationsMade: 2,
      editable: true,
    });
    // The form's own Save keeps them, whatever a window sends.
    const saved = await alerts.save({ id, mainLine: "Hi", variations: [line(1000, null, undefined, 1), line(100, 999, undefined, 2)] });
    expect(saved).toMatchObject({ variations: [{ number: 1 }, { number: 2 }] });
    engine.handle(cheer(250));
    expect((await played()).every((p) => p.card === undefined)).toBe(true);
  });
});

describe("alerts: the list and the form", () => {
  it("lists S-09's alerts and the Catch-up with their animation, sound and variations, and reads each back as its built-in form", async () => {
    const { alerts } = await boot();
    const list = alerts.list();
    expect(list.set).toBe("marquee");
    // Decision record 38's Pay it forward and Bits badge start off, like the Hype Train.
    // Decision record 60: both big wins start on. Gap fixes 2026-12-22: Twitch's own reward and Power-up start on. Decision record 65: Gift to chat.
    expect(list.enabledCount).toBe(20);
    expect(list.alerts.map((a) => `${a.type}:${a.animation?.name}:${a.variations.by ?? "-"}`)).toEqual([
      "follow:Marquee · Follow:-",
      "subscription:Marquee · Subscriber:tier",
      "resub:Marquee · Resub:months",
      "gift:Marquee · Gift:gifts",
      "cheer:Marquee · Cheer:bits",
      "raid:Marquee · Raid:-",
      "donation:Marquee · Donation:money",
      "membership:Marquee · Donation:money",
      "shop-order:Marquee · Donation:money",
      "commission:Marquee · Donation:money",
      "chat-gift:Marquee · Donation:money",
      "reward:Marquee · Reward:per-reward",
      "hype-train:Marquee · Hype Train:-",
      "catch-up:Marquee · Catch-up:-",
      "watch-streak:Marquee · Milestone:streak",
      "sub-upgrade:Marquee · Subscriber:-",
      "pay-it-forward:Marquee · Gift:-",
      "bits-badge:Marquee · Cheer:-",
      "mod-anniversary:Marquee · Milestone:months",
      "twitch-reward:Marquee · Reward:-",
      "power-up:Marquee · Cheer:bits",
      "slots-jackpot:Marquee · Big win:-",
      "big-heist:Marquee · Big win:-",
    ]);
    expect(list.alerts.every((a) => a.editable && a.builtIn && a.sound === null)).toBe(true);
    expect(list.alerts.filter((a) => a.problem)).toEqual([]);
    expect(alerts.get(STARTER_ALERT_IDS.cheer)).toMatchObject({
      name: "Cheer alert",
      animation: "marquee-cheer",
      mainLine: "Cheered {bits|# bit|# bits}",
      secondLine: "{message}",
      showMessage: true,
      sound: { source: "animation" },
      volume: 0.7,
      duration: { mode: "animation" },
      currency: null,
    });
    expect(alerts.get(STARTER_ALERT_IDS.donation).currency).toBe("GBP");
  });

  it("saves S-10's fields onto the rule and plays them, and refuses what cannot work yet in plain words", async () => {
    const { alerts, engine, played } = await boot();
    const saved = await alerts.save({
      id: STARTER_ALERT_IDS.cheer,
      mainLine: "{user} cheered {amount} bits",
      showMessage: true,
      duration: { mode: "fixed", ms: 9000 },
    });
    expect(saved).toMatchObject({ editable: true, mainLine: "{user} cheered {amount} bits", showMessage: true, duration: { mode: "fixed", ms: 9000 } });
    engine.handle(cheer(250));
    expect(await played()).toEqual([
      expect.objectContaining({
        animation: "marquee-cheer",
        variables: { user: "alexplays", bits: "250", amount: "250", message: "for the creeper's funeral" },
        text: { "small-line": "{user} cheered {amount} bits", message: "{message}" },
        durationMs: 9000,
        sound: null,
      }),
    ]);

    const refuse = (input: Parameters<typeof alerts.save>[0]) => expect(alerts.save(input)).rejects.toMatchObject({ code: "invalid" });
    await refuse({ id: STARTER_ALERT_IDS.cheer, sound: { source: "library", id: "coin-drop" } });
    await refuse({ id: STARTER_ALERT_IDS.cheer, sound: { source: "file", asset: "sounds/mine.ogg" } });
    await refuse({ id: STARTER_ALERT_IDS.cheer, animation: "marquee-no-such-cheer" });
    await refuse({ id: STARTER_ALERT_IDS.follow, variations: [{ min: 1, max: null, animation: "marquee-follow" }] });
    await refuse({ id: STARTER_ALERT_IDS.reward, variations: [{ min: 1, max: null, animation: "marquee-reward" }] });
    await expect(alerts.save({ id: STARTER_ALERT_IDS.cheer, mainLine: "x".repeat(201) })).rejects.toThrow("The main line can be at most 200 characters.");
    await expect(alerts.save({ id: STARTER_ALERT_IDS.subscription, variations: [{ min: 1, max: 4, animation: "marquee-subscriber" }] })).rejects.toThrow(
      "Variation 1: tiers are 1, 2 and 3.",
    );
  });

  it("shows a rule changed in the rule editor as not editable, refuses the form over it, and Reset puts the built-in back", async () => {
    const { alerts, store } = await boot();
    await store.update(STARTER_ALERT_IDS.raid, {
      actions: parseActionNode({
        type: "sequence",
        steps: [
          { type: "wait", ms: 500 },
          { type: "action", action: "overlay.animation", params: { animation: "marquee-raid" } },
        ],
      }),
    });
    const row = alerts.list().alerts.find((a) => a.id === STARTER_ALERT_IDS.raid);
    expect(row).toMatchObject({ editable: false, animation: { id: "marquee-raid" } });
    await expect(alerts.save({ id: STARTER_ALERT_IDS.raid, mainLine: "Raid!" })).rejects.toMatchObject({ code: "not-editable" });
    await alerts.setEnabled(STARTER_ALERT_IDS.raid, false);
    expect(await alerts.reset(STARTER_ALERT_IDS.raid)).toMatchObject({ editable: true, enabled: false, mainLine: "Raid · {viewers|# viewer|# viewers}" });
  });

  it("takes the level-up off a Hype Train alert saved before decision record 40, with its old words", async () => {
    const { alerts, store } = await boot();
    const id = STARTER_ALERT_IDS["hype-train"];
    const rule = store.get(id)!;
    const params = (rule.actions as { params: Record<string, unknown> }).params;
    // As it was saved before: begin, level-up and end, saying "Level {level}".
    await store.update(id, {
      triggers: ["twitch.hype_train.begin", "twitch.hype_train.level_up", "twitch.hype_train.end"].map((event) => ({ event })),
      actions: parseActionNode({ ...rule.actions, params: { ...params, lines: { main: "Level {level}", second: "" } } }),
    });
    expect(alerts.get(id).editable).toBe(false);
    expect(await alerts.dropHypeTrainLevelUps()).toBe(1);
    expect(store.get(id)?.triggers.map((t) => t.event)).toEqual(["twitch.hype_train.begin", "twitch.hype_train.end"]);
    expect(alerts.get(id)).toMatchObject({ editable: true, mainLine: "{train}", secondLine: "{train_note}" });
    expect(await alerts.dropHypeTrainLevelUps()).toBe(0);
  });
});

describe("alerts: Read aloud (S-10, decision record 40)", () => {
  it("puts the reading after the alert's own animation with its amount check, stays editable, and is refused where it cannot work", async () => {
    const { alerts, store } = await boot();
    const step = { voice: null, speed: 1, volume: 1, read: "message" as const, text: "" };
    const saved = await alerts.save({ id: STARTER_ALERT_IDS.cheer, readAloud: { ...step, minAmount: 100 } });
    expect(saved).toMatchObject({ editable: true, readAloud: { read: "message", minAmount: 100 } });
    const top = store.get(STARTER_ALERT_IDS.cheer)!.actions;
    expect(top).toMatchObject({
      type: "sequence",
      steps: [{ action: "overlay.animation" }, { action: "read-aloud", params: { minAmount: { field: "bits", min: 100 } } }],
    });
    // The animation holds the Alerts lane while it shows, so the reading comes straight after it.
    expect(top.type === "sequence" && top.steps[0]?.type === "action" && top.steps[0].params.wait).not.toBe(false);

    // Variations and Read aloud together still read back as the form.
    const both = await alerts.saveVariations(STARTER_ALERT_IDS.cheer, [{ min: 1000, max: null, animation: "marquee-raid" }]);
    expect(both).toMatchObject({ editable: true, variations: [{ min: 1000 }], readAloud: { minAmount: 100 } });
    // And with Read aloud on, it is previewed and tried as it plays.
    expect(alerts.tryAmount(STARTER_ALERT_IDS.cheer, 5000)).toEqual({ variation: 1, message: "Uses line 1: 1,000 or more" });
    expect(alerts.preview(STARTER_ALERT_IDS.cheer, { amount: 5000 })).toMatchObject({ animation: "marquee-raid", variation: 1 });
    expect(alerts.previewUse(STARTER_ALERT_IDS.cheer, "marquee-gift", 1)).toMatchObject({ animation: "marquee-gift", variation: 1 });
    expect(alerts.previewUse(STARTER_ALERT_IDS.cheer, "marquee-gift")).toMatchObject({ animation: "marquee-gift", variation: null });
    expect((await alerts.save({ id: STARTER_ALERT_IDS.cheer, readAloud: null })).readAloud).toBeNull();
    expect(store.get(STARTER_ALERT_IDS.cheer)!.actions.type).toBe("first");

    await expect(alerts.save({ id: STARTER_ALERT_IDS.follow, readAloud: { ...step, minAmount: 5 } })).rejects.toThrow(/have no amount/);
    await expect(alerts.save({ id: STARTER_ALERT_IDS.follow, readAloud: { ...step, read: "words", text: "  ", minAmount: null } })).rejects.toThrow(
      "Read aloud: the words to read cannot be empty.",
    );
    expect(await alerts.save({ id: STARTER_ALERT_IDS.follow, readAloud: { ...step, read: "words", text: " Thanks {user} ", minAmount: null } })).toMatchObject({
      editable: true,
      readAloud: { read: "words", text: "Thanks {user}", minAmount: null },
    });
  });
});

describe("alerts: variations (S-11)", () => {
  it("plays the first line the amount fits, else the main alert, for real events through the engine", async () => {
    const { alerts, engine, played, store } = await boot();
    const saved = await alerts.saveVariations(STARTER_ALERT_IDS.cheer, [
      { min: 1000, max: null, animation: "marquee-raid" },
      { min: 100, max: 999, animation: "marquee-gift" },
      { min: 50, max: 2000, animation: "marquee-follow" },
    ]);
    expect(saved.variations).toHaveLength(3);
    expect(store.get(STARTER_ALERT_IDS.cheer)?.actions.type).toBe("first");
    expect(readAlert(store.get(STARTER_ALERT_IDS.cheer)!)?.variations).toEqual(saved.variations);
    const wait = { type: "wait", ms: 0 };
    expect(() => parseActionNode({ type: "first", cases: [{ when: [{ kind: "live", when: "live" }], action: wait }] })).toThrow(
      /cannot use a stream is live check/,
    );
    for (const bits of [5000, 250, 60, 10]) engine.handle(cheer(bits));
    expect((await played()).map((p) => p.animation)).toEqual(["marquee-raid", "marquee-gift", "marquee-follow", "marquee-cheer"]);

    expect(alerts.tryAmount(STARTER_ALERT_IDS.cheer, 250)).toEqual({ variation: 2, message: "Uses line 2: 100 to 999" });
    expect(alerts.tryAmount(STARTER_ALERT_IDS.cheer, 1500)).toEqual({ variation: 1, message: "Uses line 1: 1,000 or more" });
    expect(alerts.tryAmount(STARTER_ALERT_IDS.cheer, 5)).toEqual({ variation: null, message: "Nothing fits, so the main alert plays." });
    expect(alerts.preview(STARTER_ALERT_IDS.cheer, { amount: 250, user: "alexplays" })).toMatchObject({
      animation: "marquee-gift",
      variation: 2,
      variables: { user: "alexplays" },
    });
  });

  it("tries and previews watch streak lines with a streak, and says when the streak is too short to play anything", async () => {
    const { alerts } = await boot();
    const id = STARTER_ALERT_IDS["watch-streak"];
    await alerts.saveVariations(id, [{ min: 50, max: null, animation: "marquee-raid" }]);
    expect(alerts.tryAmount(id, 60)).toEqual({ variation: 1, message: "Uses line 1: 50 or more" });
    expect(alerts.tryAmount(id, 12)).toEqual({ variation: null, message: "Nothing fits, so the main alert plays." });
    expect(alerts.tryAmount(id, 3)).toEqual({ variation: null, message: "Watch streak alerts start at 5, so nothing plays." });
    expect(alerts.tryAmount(id, 1.5)).toEqual({ variation: null, message: "Streaks are whole numbers from 1." });
    expect(alerts.previewUse(id, "marquee-gift", 1)).toMatchObject({ variables: { streak: "50" } });
  });

  it("splits gifts by subs gifted (a single gifted sub is one) and donations by money in the alert's currency only", async () => {
    const { alerts, engine, played } = await boot();
    await alerts.saveVariations(STARTER_ALERT_IDS.gift, [{ min: 5, max: null, animation: "marquee-raid" }]);
    const gifter = { id: "1", login: "gifter", displayName: "Gifter" };
    engine.handle({
      id: "g1",
      type: "twitch.gift.batch",
      timestamp: 0,
      source: "twitch",
      payload: { user: gifter, tier: 1, count: 20, cumulativeTotal: null },
    });
    engine.handle({
      id: "g2",
      type: "twitch.gift.single",
      timestamp: 0,
      source: "twitch",
      payload: { user: gifter, tier: 1, recipient: { id: "2", login: "r", displayName: "R" } },
    });
    expect((await played()).map((p) => `${p.animation}:${p.variables.count}`)).toEqual(["marquee-raid:20", "marquee-gift:1"]);

    await alerts.save({ id: STARTER_ALERT_IDS.donation, currency: "GBP", variations: [{ min: 10, max: null, animation: "marquee-raid" }] });
    expect(alerts.tryAmount(STARTER_ALERT_IDS.donation, 12.5)).toEqual({ variation: 1, message: "Uses line 1: £10.00 or more" });
    const donation = (value: number, currency: string): StreamEvent => ({
      id: `d${value}${currency}`,
      type: "donation.received",
      timestamp: 0,
      source: "kofi",
      payload: { provider: "kofi", donorName: "Dee", amount: { value, currency }, message: "" },
    });
    engine.handle(donation(20, "GBP"));
    engine.handle(donation(20, "USD"));
    // A raid card has no amount line; the main donation card shows the money as viewers read it.
    expect((await played()).map((p) => `${p.animation}:${p.variables.amount ?? ""}`)).toEqual(["marquee-raid:", "marquee-donation:US$20.00"]);
  });

  it("compares money in the streamer's own currency, and follows it when it changes", async () => {
    let currency = "USD";
    const { alerts, engine, played, store } = await boot({ currency: () => currency });
    const id = STARTER_ALERT_IDS.donation;
    expect(alerts.get(id).currency).toBe("USD");
    await alerts.saveVariations(id, [{ min: 10, max: null, animation: "marquee-raid" }]);
    const play = async (code: string): Promise<string[]> => {
      engine.handle({
        id: `d-${currency}-${code}`,
        type: "donation.received",
        timestamp: 0,
        source: "kofi",
        payload: { provider: "kofi", donorName: "Dee", amount: { value: 20, currency: code }, message: "" },
      });
      return (await played()).map((p) => p.animation);
    };
    expect(await play("USD")).toEqual(["marquee-raid"]);

    currency = "EUR";
    expect(await alerts.useCurrency()).toBe(1);
    expect(alerts.get(id)).toMatchObject({ editable: true, currency: "EUR", variations: [{ min: 10, max: null }] });
    expect(await play("EUR")).toEqual(["marquee-raid"]);
    expect(await play("USD")).toEqual(["marquee-donation"]);
    // Nothing left to change, so nothing is written.
    const before = store.get(id);
    expect(await alerts.useCurrency()).toBe(0);
    expect(store.get(id)).toEqual(before);
  });
});

describe("alerts: test, preview, sound and sets", () => {
  it("tests an alert with the window's sample, marked as a test, never acting on OBS or Twitch, and not when turned off", async () => {
    const { alerts, store, engine, played } = await boot();
    const reports: RunReport[] = [];
    engine.subscribe((activity) => void (activity.type === "finished" && reports.push(activity.report)));
    const result = alerts.test(STARTER_ALERT_IDS.cheer, { user: "alexplays", amount: 250, message: "for the creeper's funeral" });
    expect(result).toMatchObject({ played: [{ ruleId: STARTER_ALERT_IDS.cheer }], message: "Test cheer sent to your overlay. Nothing was sent to Twitch." });
    expect(await played()).toEqual([
      expect.objectContaining({
        animation: "marquee-cheer",
        test: true,
        variables: expect.objectContaining({ user: "alexplays", bits: "250", message: "for the creeper's funeral" }) as unknown,
      }),
    ]);

    // Hype Train starts off (S-09); turned on, its test plays a train starting at the sample level.
    await alerts.setEnabled(STARTER_ALERT_IDS["hype-train"], true);
    expect(alerts.test(STARTER_ALERT_IDS["hype-train"], { level: 4 }).played).toEqual([expect.objectContaining({ ruleId: STARTER_ALERT_IDS["hype-train"] })]);
    expect((await played()).map((p) => p.animation)).toEqual(["marquee-hype-train"]);
    expect(alerts.test(STARTER_ALERT_IDS.donation).played).toHaveLength(1);
    await alerts.setEnabled(STARTER_ALERT_IDS.follow, false);
    expect(alerts.test(STARTER_ALERT_IDS.follow).message).toBe("No test was played. This alert is turned off. Turn it on to test it.");
    await store.update(STARTER_ALERT_IDS.raid, {
      actions: parseActionNode({
        type: "sequence",
        steps: [
          { type: "action", action: "obs.switch-scene", params: { scene: "Raid" } },
          { type: "action", action: "overlay.animation", params: { animation: "marquee-raid" } },
        ],
      }),
    });
    const raid = alerts.test(STARTER_ALERT_IDS.raid);
    expect(raid.played).toHaveLength(1);
    expect((await played()).map((p) => p.animation)).toEqual(["marquee-donation", "marquee-raid"]);
    // Its animation is still on screen: the run is ended here, to read what each step did.
    engine.cancelAll();
    await settle();
    expect(reports.find((r) => r.rule.id === STARTER_ALERT_IDS.raid)?.steps[0]).toMatchObject({
      action: "obs.switch-scene",
      status: "done",
      note: 'Test run: would switch OBS to the scene "Raid".',
    });
  });

  it("offers ShowSteward's own sounds, previews what would play, and lowers the music only while an alert has a sound", async () => {
    const { alerts, engine, played, music } = await boot({ sounds: true });
    // S-10's Sound menu lists the built-in sound library, named as S-09 words them.
    expect(alerts.catalogue().sounds).toEqual(BUILT_IN_SOUNDS.map((s) => ({ id: s.id, name: s.name })));
    expect(alerts.catalogue().sounds.map((s) => s.name)).toEqual([
      "Soft chime",
      "Curtain up",
      "Ticket booth",
      "Coin drop",
      "Crowd arrives",
      "Applause",
      "Whistle",
      "Fanfare",
      "Airhorn",
      "Party pop",
      "Whoosh",
      "Ta-da",
      "Crowd cheer",
      "Whoopee",
      "Boing",
      "Slide whistle",
      "Rimshot",
      "Clown horn",
      "Sad trombone",
    ]);
    expect(builtInSound(chime.id)).toEqual(chime);
    expect(alerts.preview(STARTER_ALERT_IDS.follow, { user: "mossy_owl" })).toEqual({
      animation: "marquee-follow",
      lane: "alerts",
      variables: { user: "mossy_owl" },
      text: { "small-line": "New follower", message: "" },
      durationMs: 6000,
      sound: { asset: chime.asset, volume: 0.7 }, // Marquee · Follow brings its Soft chime (S-09)
      variation: null,
      card: { alert: "follow", variation: null, values: { user: "mossy_owl" } },
    });
    await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "none" } });
    engine.handle(cheer(10));
    await played();
    expect(music).toEqual([]);

    await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "library", id: chime.id }, volume: 0.4 });
    expect(alerts.list().alerts.find((a) => a.type === "cheer")?.sound).toEqual({ name: "Soft chime" });
    engine.handle(cheer(10));
    expect((await played())[0]?.sound).toEqual({ asset: chime.asset, volume: 0.4 });
    expect(music).toHaveLength(1); // still playing: the music comes back when it ends
    expect(music[0]).toMatch(/^duck animation:/);
  });

  it("plays one of the streamer's own sound files from the media library, and refuses one that is not there", async () => {
    const { alerts, engine, played, music } = await boot({ files: true });
    const catalogue = alerts.catalogue();
    expect(catalogue.soundFile).toEqual({ available: true, reason: null });
    expect(catalogue.soundFiles).toEqual([airhorn]);
    expect(appContract.parseResult("alerts.catalogue", catalogue).ok).toBe(true);

    const saved = await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "file", asset: airhorn.asset }, volume: 0.5 });
    expect(saved).toMatchObject({ editable: true, sound: { source: "file", asset: airhorn.asset }, volume: 0.5 });
    expect(alerts.list().alerts.find((a) => a.type === "cheer")?.sound).toEqual({ name: "airhorn.wav" });
    expect(alerts.preview(STARTER_ALERT_IDS.cheer).sound).toEqual({ asset: airhorn.asset, volume: 0.5 });
    engine.handle(cheer(10));
    expect((await played())[0]?.sound).toEqual({ asset: airhorn.asset, volume: 0.5 });
    expect(music[0]).toMatch(/^duck animation:/);

    await expect(alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "file", asset: "ffffffffffffffffffffffffffffffff.ogg" } })).rejects.toThrow(
      "That sound file is no longer in your media library. Choose another sound, or No sound.",
    );
  });

  it("plays each Ko-fi payment with its own words on the Donation card, a membership's tier as its big line (O-22)", async () => {
    const { alerts, engine, played } = await boot();
    const fire = async (type: string, payload: object) => {
      const base = { provider: "kofi", donorName: "Ada", amount: { value: 4, currency: "GBP" }, message: "hello" };
      engine.handle({ id: `${type}-${JSON.stringify(payload)}`, type, timestamp: 0, source: "kofi", payload: { ...base, ...payload } });
      return (await played()).at(-1);
    };
    expect(await fire("donation.membership", { tier: "Gold", first: true })).toMatchObject({
      animation: "marquee-donation",
      variables: { user: "Ada", tier: "Gold", message: "hello" },
      text: { "small-line": "{user} became a member", name: "{tier}" },
    });
    expect((await fire("donation.membership", { tier: "", first: true }))?.variables).toMatchObject({ tier: "Member" });
    // New members only (decision record 51): a renewal plays nothing.
    expect(await fire("donation.membership", { tier: "Gold", first: false })).toBeUndefined();
    // A service lets both be 100 characters long, which no card can show at a size viewers can read.
    const long = await fire("donation.membership", { donorName: "n".repeat(100), tier: `${"t".repeat(38)}🎉${"t".repeat(60)}`, first: true });
    expect(long?.variables).toMatchObject({ user: `${"n".repeat(39)}…`, tier: `${"t".repeat(38)}…` });
    expect(await fire("donation.shop_order", { items: 3 })).toMatchObject({
      variables: { user: "Ada", items: "3", amount: "£4.00", service: "Ko-fi" },
      text: { "small-line": "{user} bought {items|something|# things}", message: "from the {service} shop" },
    });
    const commission = await fire("donation.commission", {});
    expect(commission).toMatchObject({ variables: { user: "Ada", amount: "£4.00", message: "hello" }, text: { "small-line": "{user} commissioned" } });
    expect(commission?.text).not.toHaveProperty("name");
    const gift = await fire("donation.received", { charity: "SpecialEffect", provider: "twitch-charity" });
    expect(gift).toMatchObject({ animation: "marquee-donation", text: { "small-line": "{user} donated" } });

    // The editor's chips: the service and the charity in words, and a sample of each kind.
    await alerts.save({ id: STARTER_ALERT_IDS.donation, secondLine: "{service} for {charity}" });
    expect((await fire("donation.received", { charity: "SpecialEffect", provider: "twitch-charity" }))?.variables).toMatchObject({
      service: "Twitch charity",
      charity: "SpecialEffect",
    });
    expect(alerts.preview(STARTER_ALERT_IDS.membership, { tierName: "Diamond" }).variables).toMatchObject({ tier: "Diamond" });
    expect(alerts.preview(STARTER_ALERT_IDS["shop-order"], { items: 1 }).variables).toMatchObject({ items: "1" });
    // Another set, and another animation from the library: the tier stays the big line.
    await alerts.useSet("neon");
    expect(await fire("donation.membership", { tier: "Silver", first: true })).toMatchObject({ animation: "neon-donation", text: { name: "{tier}" } });
    await alerts.save({ id: STARTER_ALERT_IDS.membership, animation: "neon-subscriber" });
    expect(await fire("donation.membership", { tier: "Gold", first: true })).toMatchObject({ animation: "neon-subscriber", text: { name: "{tier}" } });
    expect(alerts.get(STARTER_ALERT_IDS.membership).editable).toBe(true);
  });

  it("uses one set for every alert", async () => {
    const { alerts } = await boot();
    await alerts.save({ id: STARTER_ALERT_IDS.follow, animation: "marquee-raid" });
    expect(alerts.list().set).toBe("marquee");
    expect(await alerts.useSet("marquee")).toEqual({ changed: 1, skipped: [] });
    expect(alerts.get(STARTER_ALERT_IDS.follow)).toMatchObject({ animation: "marquee-follow", mainLine: "New follower" });
    expect(await alerts.useSet("neon")).toMatchObject({ skipped: [] });
    expect(alerts.get(STARTER_ALERT_IDS.raid)).toMatchObject({ animation: "neon-raid" });
    // Decision record 60: both big wins move to the set's Big win.
    expect(alerts.get(STARTER_ALERT_IDS["big-heist"])).toMatchObject({ animation: "neon-big-win", mainLine: "Big heist" });
    expect(alerts.get(STARTER_ALERT_IDS["slots-jackpot"])).toMatchObject({ animation: "neon-big-win", mainLine: "JACKPOT!" });
    expect(alerts.list().set).toBe("neon");
  });

  it("adds an alert of a type and removes it", async () => {
    const { alerts } = await boot();
    const added = await alerts.save({ type: "cheer", mainLine: "Big cheer!" });
    expect(added).toMatchObject({ type: "cheer", builtIn: false, editable: true, mainLine: "Big cheer!" });
    expect(alerts.list().alerts).toHaveLength(24);
    await alerts.remove(added.id);
    expect(alerts.list().alerts).toHaveLength(23);
    await expect(alerts.save({})).rejects.toThrow("Choose which kind of alert to add.");
  });
});

describe("alerts: the streamer's own animations (S-A11, S-10 Mine)", () => {
  // A copy of a Marquee card keeps its line layers, so an alert's lines still find them.
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-confetti",
    name: "My confetti",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    samples: { user: "mossy_owl" },
    layers: [
      { type: "text", id: "small-line", name: "Small line", width: 800, height: 80, text: "Hooray" },
      { type: "text", id: "name", name: "Name", width: 800, height: 120, text: "{user}" },
    ],
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const mine = parsed.value;
  const follow = (): StreamEvent => ({
    id: "f1",
    type: "twitch.follow",
    timestamp: 0,
    source: "twitch",
    payload: { user: { id: "9", login: "mossy_owl", displayName: "mossy_owl" }, followedAt: 0 },
  });

  it("lists it in the picker's Mine tab, plays it with its whole document when the alert fires, and puts the built-in back", async () => {
    const { alerts, engine, played } = await boot({ mine });
    expect(alerts.catalogue().groups.find((g) => g.id === "mine")?.animations).toEqual([
      expect.objectContaining({ id: "my-confetti", name: "My confetti", group: "mine", builtIn: false }),
    ]);

    // The words that were Marquee's own become this animation's own.
    const used = await alerts.useAnimation(STARTER_ALERT_IDS.follow, "my-confetti");
    expect(used).toMatchObject({ animation: "my-confetti", mainLine: "Hooray", editable: true });
    expect(alerts.list().alerts.find((a) => a.id === STARTER_ALERT_IDS.follow)?.animation).toEqual({ id: "my-confetti", name: "My confetti" });
    engine.handle(follow());
    expect(await played()).toEqual([
      expect.objectContaining({ animation: "my-confetti", document: mine, variables: { user: "mossy_owl" }, text: { "small-line": "Hooray" }, test: false }),
    ]);

    expect(await alerts.useAnimation(STARTER_ALERT_IDS.follow, null)).toMatchObject({ animation: "marquee-follow", mainLine: "New follower" });
    await expect(alerts.useAnimation(STARTER_ALERT_IDS.follow, "not-there")).rejects.toThrow(
      'There is no animation called "not-there" in this copy of ShowSteward.',
    );
  });

  it("gives one variation the animation, previews a use before it is saved, and refuses a variation that is not there", async () => {
    const { alerts, engine, played } = await boot({ mine });
    await alerts.saveVariations(STARTER_ALERT_IDS.cheer, [{ min: 1000, max: null, animation: "marquee-cheer" }]);
    const saved = await alerts.useAnimation(STARTER_ALERT_IDS.cheer, "my-confetti", 1);
    expect(saved).toMatchObject({ animation: "marquee-cheer", variations: [{ min: 1000, max: null, animation: "my-confetti" }] });
    engine.handle(cheer(5000));
    engine.handle(cheer(10));
    expect((await played()).map((p) => [p.animation, p.document?.id ?? null])).toEqual([
      ["my-confetti", "my-confetti"],
      ["marquee-cheer", null],
    ]);
    expect((await alerts.useAnimation(STARTER_ALERT_IDS.cheer, null, 1)).variations[0]?.animation).toBe("marquee-cheer");
    await expect(alerts.useAnimation(STARTER_ALERT_IDS.cheer, "my-confetti", 2)).rejects.toThrow("This alert has no variation 2.");

    const preview = alerts.previewUse(STARTER_ALERT_IDS.raid, "my-confetti");
    expect(preview).toMatchObject({ animation: "my-confetti", variables: { user: "BlockByBlockBea" }, durationMs: 4000, variation: null });
    expect(alerts.get(STARTER_ALERT_IDS.raid).animation).toBe("marquee-raid");
    expect(appContract.parseResult("alerts.useAnimation", saved)).toMatchObject({ ok: true });
  });
});

describe("alerts: made-up ones to try a look on (S-O67)", () => {
  it("makes one of every kind, with only made-up viewers, a long name, a long message and a large amount", async () => {
    const { alerts } = await boot();
    for (const [kind, { values }] of Object.entries(ALERT_LOOK_KINDS) as [AnyAlertKey, AlertLookKind][]) {
      const plain = alerts.sampleCard({ kind }, null);
      const card = alerts.sampleCard({ kind, big: true, longName: true, longMessage: true }, null);
      for (const sample of [plain, card]) {
        expect(cardSampleSchema.safeParse({ ...sample, look: null, at: 0, playing: false, turn: 0 }).error, kind).toBeUndefined();
        expect(Object.keys(sample.values), kind).toEqual(values);
        expect(sample).toMatchObject({ alert: kind, variation: null, play: { sound: null, test: false } });
      }
      if (values.includes("user") && kind !== "big-heist") expect(card.values.user, kind).toBe(LONG_SAMPLE.user);
      if (card.values.message && kind !== "mod-anniversary") {
        expect(card.values.message, kind).toBe(LONG_SAMPLE.message);
        expect(card.play.durationMs, kind).toBeGreaterThan(plain.play.durationMs!);
      }
    }
  });

  it("uses the streamer's own alert, one of its variations by its number, the layout's length and any animation", async () => {
    const { alerts } = await boot();
    const id = STARTER_ALERT_IDS.cheer;
    await alerts.save({ id, mainLine: "{user} threw {amount}" });
    await alerts.saveVariations(id, [
      { min: 5_000, max: null, animation: "marquee-raid" },
      { min: 1_000, max: 4_999, animation: "clean-cheer" },
    ]);
    const { variations } = alerts.get(id);
    const [big, small] = variations.map((v) => v.number!);
    expect(alerts.sampleCard({ kind: "cheer", id, variation: big! }, null)).toMatchObject({
      variation: big,
      play: { animation: "marquee-raid" },
      values: { amount: "5000" },
    });
    expect(alerts.sampleCard({ kind: "cheer", variation: small! }, 9_000)).toMatchObject({
      variation: small,
      play: { animation: "clean-cheer", durationMs: 9_000 },
    });
    const own = alerts.sampleCard({ kind: "cheer", animation: "neon-cheer" }, null);
    expect([own.play.animation, Object.values(own.play.text)]).toEqual(["neon-cheer", expect.arrayContaining(["{user} threw {amount}"])]);
    for (const gone of [{ id: "gone" }, { variation: 99 }, { animation: "gone" }])
      expect(() => alerts.sampleCard({ kind: "cheer", ...gone }, null)).toThrow(AlertsError);
  });
});

describe("alerts: big wins (S-09-wins, S-10-wins, decision record 60)", () => {
  const heist = (won: number, crew = 3): StreamEvent => ({
    id: `h${won}`,
    type: "points.big_heist",
    timestamp: 0,
    source: "showsteward",
    payload: { user: { id: "9001", login: "alexplays", displayName: "alexplays" }, won, currency: "Coins", crew, winners: "alexplays, mossy_owl and Rookwood" },
  });

  it("plays Big heist on the Big win only from its Only for amount, keeps the amount on the rule, and tells the engine the least", async () => {
    const { alerts, engine, played } = await boot();
    const id = STARTER_ALERT_IDS["big-heist"];
    expect(alerts.get(id)).toMatchObject({
      enabled: true,
      editable: true,
      onlyFor: 5000,
      animation: "marquee-big-win",
      mainLine: "Big heist",
      secondLine: "{crew} got away: {winners}",
    });
    expect(alerts.list().alerts.find((a) => a.id === id)?.onlyFor).toBe(5000);
    expect(alerts.bigHeistOnlyFor()).toBe(5000);
    // The bug this catches: a 4,999 heist played the alert anyway, because the amount was kept only in the form.
    engine.handle(heist(4999));
    expect(await played()).toEqual([]);
    engine.handle(heist(6400));
    expect(await played()).toEqual([
      expect.objectContaining({
        animation: "marquee-big-win",
        text: expect.objectContaining({ "small-line": "Big heist", name: "{won} {currency}", message: "{crew} got away: {winners}" }) as unknown,
        variables: expect.objectContaining({
          won: "6,400",
          currency: "Coins",
          crew: "3",
          winners: "alexplays, mossy_owl and Rookwood",
          user: "alexplays",
        }) as unknown,
      }),
    ]);
    // Saved lower: the rule plays from there, stays editable, and the engine is told.
    expect(await alerts.save({ id, onlyFor: 1000 })).toMatchObject({ onlyFor: 1000, editable: true });
    engine.handle(heist(1200));
    expect(await played()).toHaveLength(1);
    expect(alerts.bigHeistOnlyFor()).toBe(1000);
    await expect(alerts.save({ id, onlyFor: 99 })).rejects.toThrow("from 100 up to");
    await expect(alerts.save({ id: STARTER_ALERT_IDS.cheer, onlyFor: 500 })).rejects.toThrow("Cheer alerts have no");
    await alerts.setEnabled(id, false);
    expect(alerts.bigHeistOnlyFor()).toBeNull();
  });

  it("tests both with S-10's sample values, and no Coins move", async () => {
    const { alerts, played } = await boot();
    expect(alerts.test(STARTER_ALERT_IDS["slots-jackpot"], { user: "Kettle_Kat", won: 1000, bet: 50 }).played).toHaveLength(1);
    expect(await played()).toEqual([
      expect.objectContaining({
        animation: "marquee-big-win",
        test: true,
        variables: expect.objectContaining({ user: "Kettle_Kat", won: "1,000", bet: "50", currency: "Coins" }) as unknown,
      }),
    ]);
    // Test plays the sample as it is (like every alert's Test, it is not held to the alert's checks).
    expect(alerts.test(STARTER_ALERT_IDS["big-heist"], { won: 6400, crew: 3, winners: "alexplays, mossy_owl, Rookwood" }).played).toHaveLength(1);
    expect((await played())[0]?.variables).toMatchObject({ won: "6,400", crew: "3", winners: "alexplays, mossy_owl, Rookwood" });
  });

  it("tests and previews each in its own game's currency, as the streamer named it, not always Coins", async () => {
    const asked: string[] = [];
    const { alerts, played } = await boot({
      pointsName: (type) => {
        asked.push(type);
        return type === "big-heist" ? "Gems" : "Coins";
      },
    });
    // S-09's Test sends no sample at all.
    alerts.test(STARTER_ALERT_IDS["big-heist"]);
    expect((await played())[0]?.variables).toMatchObject({ won: "6,400", currency: "Gems" });
    alerts.test(STARTER_ALERT_IDS["slots-jackpot"], { won: 1000, bet: 50 });
    expect((await played())[0]?.variables).toMatchObject({ currency: "Coins" });
    expect(alerts.preview(STARTER_ALERT_IDS["big-heist"]).variables).toMatchObject({ currency: "Gems" });
    expect(asked).toEqual(["big-heist", "slots-jackpot", "big-heist"]);
    // Other alerts never ask.
    alerts.test(STARTER_ALERT_IDS.raid);
    await played();
    expect(asked).toHaveLength(3);
  });

  it("tests in the sample's Coins when the points' name is not known", async () => {
    const { alerts, played } = await boot({ pointsName: () => undefined });
    alerts.test(STARTER_ALERT_IDS["big-heist"]);
    expect((await played())[0]?.variables).toMatchObject({ currency: "Coins" });
  });
});

describe("alerts: what crosses to the window", () => {
  it("fits the contract's shapes", async () => {
    const { alerts } = await boot();
    const fits = (method: Parameters<typeof appContract.parseResult>[0], result: unknown) =>
      expect(appContract.parseResult(method, result)).toMatchObject({ ok: true });
    fits("alerts.list", alerts.list());
    fits("alerts.catalogue", alerts.catalogue());
    fits("alerts.get", alerts.get(STARTER_ALERT_IDS.donation));
    fits("alerts.preview", alerts.preview(STARTER_ALERT_IDS.resub));
    fits("alerts.test", alerts.test(STARTER_ALERT_IDS.raid));
  });
});
