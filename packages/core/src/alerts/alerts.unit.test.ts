/**
 * Alerts through S-10's form, with the real rule store, engine and starter alerts: an older copy saved late, each
 * variation's own number, alerts from older versions, and the made-up ones to try a look on. The rest is in tests/features/alerts.
 */
import { describe, expect, it } from "vitest";
import {
  ALERT_LOOK_KINDS,
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  builtInAnimation,
  builtInSound,
  cardSampleSchema,
  catalogueEntryFor,
  LONG_SAMPLE,
  parseAnimationDocument,
  slotAnimation,
  type AlertLookKind,
  type AnimationDocument,
  type AnimationPlayPayload,
  type AnyAlertKey,
  type StreamEvent,
} from "@showsteward/protocol";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, parseActionNode, rulesArea } from "../engine/index.js";
import { registerObsActions } from "../obs-actions/index.js";
import { createOverlay, overlayLayoutArea } from "../overlay/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createStarterRules, STARTER_ALERT_IDS, starterRulesArea } from "../starter-rules/index.js";
import { createAlerts } from "./alerts.js";
import { AlertsError, readAlert, settleAlert, type AlertCatalogue } from "./compile.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 19)) };
const never: Schedule = () => () => undefined;
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
};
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
  // The theme on stream, and the streamer's picks in it.
  const stage: { theme: string; picks: Record<string, string> } = { theme: "marquee", picks: {} };
  const music: string[] = [];
  const catalogue: AlertCatalogue = {
    animations: builtInAnimation,
    themeAnimation: (slot, key) => stage.picks[key ?? ""] ?? slotAnimation(stage.theme, slot)!.id,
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
  return { store, engine, alerts, played, music, actions, stage };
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
  const line = (min: number, max: number | null, number?: number) => ({
    min,
    max,
    ...(number === undefined ? {} : { number }),
  });
  const said = (alert: { variations: readonly { min: number; number?: number | undefined }[] }) => alert.variations.map((v) => `${v.min}:${v.number}`);

  it("keeps a variation's number wherever it is moved to, and never gives a number twice", async () => {
    const { alerts, store } = await boot();
    // An alert without variations is the rule it always was.
    expect(JSON.stringify(store.get(id))).not.toContain("variation");
    expect(said(await alerts.saveVariations(id, [line(1000, null), line(100, 999)]))).toEqual(["1000:1", "100:2"]);
    // One added above, the others the other way round; then one with its amounts changed.
    expect(said(await alerts.saveVariations(id, [line(5000, null), line(100, 999, 2), line(1000, 4999, 1)]))).toEqual(["5000:3", "100:2", "1000:1"]);
    // Without numbers, as an older window or an assistant sends them: by what each line says.
    expect(said(await alerts.saveVariations(id, [line(1000, 4999), line(100, 999), line(5000, null)]))).toEqual(["1000:1", "100:2", "5000:3"]);
    // The last one made is deleted, and another made: 3 was somebody else's.
    await alerts.saveVariations(id, [line(1000, 4999, 1)]);
    expect(said(await alerts.saveVariations(id, [line(1000, 4999, 1), line(1, 99)]))).toEqual(["1000:1", "1:4"]);
    // A copy of a line has a number of its own.
    expect(said(await alerts.saveVariations(id, [line(1000, 4999, 1), line(200, 300, 1)]))).toEqual(["1000:1", "200:5"]);
    // None at all, and even the built-in alert again: still no number twice.
    await alerts.saveVariations(id, []);
    await alerts.reset(id);
    expect(said(await alerts.saveVariations(id, [line(100, null)]))).toEqual(["100:6"]);
  });

  it("numbers alerts saved before there were numbers in the order they are in, once, and reads them in the form before that", async () => {
    const { alerts, store } = await boot();
    const numbered = () => settleAlert(store.get(id)!).actions;
    await alerts.saveVariations(id, [line(1000, null), line(100, 999)]);
    const strip = (text: string) => text.replace(/,"(?:variation|variationsMade)":\d+/g, "");
    const rule = store.get(id)!;
    const old = JSON.parse(strip(JSON.stringify(rule))) as typeof rule;
    expect(JSON.stringify(old)).not.toContain("variation");
    await store.update(id, { actions: old.actions });
    const read = readAlert(store.get(id)!)!;
    expect([read.editable, said(read)]).toEqual([true, ["1000:1", "100:2"]]);
    expect(numbered()).toEqual(rule.actions);
    await store.update(id, { actions: numbered() });
    expect(numbered()).toBe(store.get(id)!.actions);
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
    const saved = await alerts.save({ id, mainLine: "Hi", variations: [line(1000, null, 1), line(100, 999, 2)] });
    expect(saved).toMatchObject({ variations: [{ number: 1 }, { number: 2 }] });
    engine.handle(cheer(250));
    expect((await played()).every((p) => p.card === undefined)).toBe(true);
  });
});

describe("alerts: the list and the form", () => {
  it("refuses what cannot work yet in plain words", async () => {
    const { alerts } = await boot();
    const refuse = (input: Parameters<typeof alerts.save>[0]) => expect(alerts.save(input)).rejects.toMatchObject({ code: "invalid" });
    await refuse({ id: STARTER_ALERT_IDS.cheer, sound: { source: "library", id: "coin-drop" } });
    await refuse({ id: STARTER_ALERT_IDS.cheer, sound: { source: "file", asset: "sounds/mine.ogg" } });
    await refuse({ id: STARTER_ALERT_IDS.follow, variations: [{ min: 1, max: null }] });
    await refuse({ id: STARTER_ALERT_IDS.reward, variations: [{ min: 1, max: null }] });
    await expect(alerts.save({ id: STARTER_ALERT_IDS.cheer, mainLine: "x".repeat(201) })).rejects.toThrow("The main line can be at most 200 characters.");
    await expect(alerts.save({ id: STARTER_ALERT_IDS.subscription, variations: [{ min: 1, max: 4 }] })).rejects.toThrow("Size 1: tiers are 1, 2 and 3.");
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

describe("alerts: variations (S-11)", () => {
  it("tries and previews watch streak lines with a streak, and says when the streak is too short to play anything", async () => {
    const { alerts } = await boot();
    const id = STARTER_ALERT_IDS["watch-streak"];
    await alerts.saveVariations(id, [{ min: 50, max: null }]);
    expect(alerts.tryAmount(id, 60)).toEqual({ variation: 1, message: "Uses line 1: 50 or more" });
    expect(alerts.tryAmount(id, 12)).toEqual({ variation: null, message: "Nothing fits, so the main alert plays." });
    expect(alerts.tryAmount(id, 3)).toEqual({ variation: null, message: "Watch streak alerts start at 5, so nothing plays." });
    expect(alerts.tryAmount(id, 1.5)).toEqual({ variation: null, message: "Streaks are whole numbers from 1." });
    expect(alerts.previewUse(id, "marquee-gift", 1)).toMatchObject({ variables: { streak: "50" } });
  });

  it("splits gifts by subs gifted (a single gifted sub is one) and donations by money in the alert's currency only", async () => {
    const { alerts, engine, played, stage } = await boot();
    await alerts.saveVariations(STARTER_ALERT_IDS.gift, [{ min: 20, max: null }]);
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
    expect((await played()).map((p) => `${p.animation}:${p.variables.count}`)).toEqual(["marquee-gift-storm:20", "marquee-gift:1"]);

    await alerts.save({ id: STARTER_ALERT_IDS.donation, currency: "GBP", variations: [{ min: 10, max: null }] });
    expect(alerts.tryAmount(STARTER_ALERT_IDS.donation, 12.5)).toEqual({ variation: 1, message: "Uses line 1: £10.00 or more" });
    const donation = (value: number, currency: string): StreamEvent => ({
      id: `d${value}${currency}`,
      type: "donation.received",
      timestamp: 0,
      source: "kofi",
      payload: { provider: "kofi", donorName: "Dee", amount: { value, currency }, message: "" },
    });
    stage.picks[`${STARTER_ALERT_IDS.donation}/1`] = "marquee-raid";
    engine.handle(donation(20, "GBP"));
    engine.handle(donation(20, "USD"));
    // A raid card has no amount line; the main donation card shows the money as viewers read it.
    expect((await played()).map((p) => `${p.animation}:${p.variables.amount ?? ""}`)).toEqual(["marquee-raid:", "marquee-donation:US$20.00"]);
  });
});

describe("alerts: test, preview and sound", () => {
  it("names what a theme plays each alert and variation with, in the alerts' order", async () => {
    const { alerts, store, engine, played, stage } = await boot();
    const [cheers, gifts, heists] = [STARTER_ALERT_IDS.cheer, STARTER_ALERT_IDS.gift, STARTER_ALERT_IDS["big-heist"]];
    await alerts.saveVariations(cheers, [
      { min: 1000, max: null },
      { min: 100, max: 999 },
      { min: 1, max: 99 },
    ]);
    await alerts.saveVariations(gifts, [
      { min: 20, max: null },
      { min: 5, max: 19 },
    ]);
    const steps = alerts.steps();
    expect(steps.filter((s) => [cheers, gifts, heists].includes(s.alert)).map((s) => [s.key, s.slot, s.label])).toEqual([
      [gifts, "gift", "Gift subs"],
      [`${gifts}/1`, "gift-storm", "Gift subs, 20 subs or more"],
      [`${gifts}/2`, "gift-tickets", "Gift subs, 5 to 19 subs"],
      [cheers, "cheer", "Cheer"],
      [`${cheers}/1`, "big-cheer", "Cheer, 1,000 bits or more"],
      [`${cheers}/2`, "cheer-confetti", "Cheer, 100 to 999 bits"],
      [`${cheers}/3`, "small-cheer", "Cheer, 1 to 99 bits"],
      [heists, "big-win", "Big heist"],
    ]);
    expect(steps.every((s) => s.named === null)).toBe(true);
    // No rule names an animation, and what plays is the theme's on stream at that moment, or the pick in it.
    expect(JSON.stringify(store.list("alert"))).not.toContain("marquee-");
    engine.handle(cheer(5000));
    expect((await played()).map((p) => p.animation)).toEqual(["marquee-big-cheer"]);
    stage.theme = "neon";
    stage.picks[`${cheers}/2`] = "cosy-raid";
    engine.handle(cheer(5000));
    engine.handle(cheer(250));
    expect((await played()).map((p) => p.animation)).toEqual(["neon-big-cheer", "cosy-raid"]);
  });

  it("adds an alert of a type and removes it", async () => {
    const { alerts } = await boot();
    const added = await alerts.save({ type: "cheer", mainLine: "Big cheer!" });
    expect(added).toMatchObject({ type: "cheer", builtIn: false, editable: true, mainLine: "Big cheer!" });
    expect(alerts.list().alerts).toHaveLength(25);
    await alerts.remove(added.id);
    expect(alerts.list().alerts).toHaveLength(24);
    await expect(alerts.save({})).rejects.toThrow("Choose which kind of alert to add.");
  });
});

describe("alerts: the streamer's own animations (S-A11, S-10 Mine)", () => {
  // Its lines are found by `data-line`.
  const parsed = parseAnimationDocument({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: "my-confetti",
    name: "My confetti",
    stage: { width: 1920, height: 1080 },
    durationMs: 4000,
    samples: { user: "mossy_owl" },
    kind: "html",
    html: '<p data-line="main">Hooray</p><p data-line="title">{user}</p>',
    css: "",
  });
  if (!parsed.ok) throw new Error(parsed.error);
  const mine = parsed.value;

  it("tries one on an alert or a variation without picking it, and refuses one that is not there", async () => {
    const { alerts } = await boot({ mine });
    await alerts.saveVariations(STARTER_ALERT_IDS.cheer, [{ min: 1000, max: null }]);
    expect(alerts.previewUse(STARTER_ALERT_IDS.cheer, "my-confetti", 1)).toMatchObject({ animation: "my-confetti", variation: 1 });
    expect(() => alerts.previewUse(STARTER_ALERT_IDS.cheer, "my-confetti", 2)).toThrow("This alert has no size 2.");
    expect(() => alerts.previewUse(STARTER_ALERT_IDS.cheer, "not-there")).toThrow("That animation isn't there any more.");
    const preview = alerts.previewUse(STARTER_ALERT_IDS.raid, "my-confetti");
    expect(preview).toMatchObject({ animation: "my-confetti", variables: { user: "BlockByBlockBea" }, durationMs: 4000, variation: null });
    expect(alerts.preview(STARTER_ALERT_IDS.raid).animation).toBe("marquee-raid");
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
    const { alerts, stage } = await boot();
    const id = STARTER_ALERT_IDS.cheer;
    await alerts.save({ id, mainLine: "{user} threw {amount}" });
    await alerts.saveVariations(id, [
      { min: 5_000, max: null },
      { min: 1_000, max: 4_999 },
    ]);
    const { variations } = alerts.get(id);
    const [big, small] = variations.map((v) => v.number!);
    stage.picks[`${id}/${small}`] = "clean-cheer";
    expect(alerts.sampleCard({ kind: "cheer", id, variation: big! }, null)).toMatchObject({
      variation: big,
      play: { animation: "marquee-big-cheer" },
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

describe("alerts: what the scenarios don't show", () => {
  const heist = (won: number): StreamEvent => ({
    id: `h${won}`,
    type: "points.big_heist",
    timestamp: 0,
    source: "showsteward",
    payload: { user: { id: "9001", login: "alexplays", displayName: "alexplays" }, won, currency: "Coins", crew: 3, winners: "alexplays and Rookwood" },
  });

  it("reads aloud after the alert's own animation, from its amount up, stays in the form, and is refused where it can't work", async () => {
    const { alerts, store } = await boot();
    const id = STARTER_ALERT_IDS.cheer;
    const reading = { voice: null, speed: 1.2, volume: 0.6, read: "message" as const, text: "" };
    const steps = [{ action: "overlay.animation" }, { type: "action", action: "read-aloud", params: { ...reading, minAmount: { field: "bits", min: 100 } } }];
    expect(await alerts.save({ id, readAloud: { ...reading, minAmount: 100 } })).toMatchObject({ editable: true, readAloud: { ...reading, minAmount: 100 } });
    expect(store.get(id)!.actions).toMatchObject({ type: "sequence", steps });
    // With variations too it still reads back as the form, and is tried and previewed as it plays.
    expect(await alerts.saveVariations(id, [{ min: 1000, max: null }])).toMatchObject({ editable: true, readAloud: { minAmount: 100 } });
    expect(alerts.tryAmount(id, 5000).variation).toBe(1);
    expect(alerts.preview(id, { amount: 5000 })).toMatchObject({ animation: "marquee-big-cheer", variation: 1 });
    expect((await alerts.save({ id, readAloud: null })).readAloud).toBeNull();

    const follow = STARTER_ALERT_IDS.follow;
    const words = { ...reading, read: "words" as const, minAmount: null };
    await expect(alerts.save({ id: follow, readAloud: { ...reading, minAmount: 5 } })).rejects.toThrow("Follow alerts have no amount");
    await expect(alerts.save({ id: follow, readAloud: { ...words, text: "  " } })).rejects.toThrow("Read aloud: the words to read cannot be empty.");
    expect((await alerts.save({ id: follow, readAloud: { ...words, text: " Thanks {user} " } })).readAloud).toEqual({ ...words, text: "Thanks {user}" });
  });

  it("compares money in the streamer's own currency, and follows it when it changes", async () => {
    let currency = "USD";
    const { alerts, engine, played, store, stage } = await boot({ currency: () => currency });
    const id = STARTER_ALERT_IDS.donation;
    stage.picks[`${id}/1`] = "marquee-raid";
    await alerts.saveVariations(id, [{ min: 10, max: null }]);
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
    expect([await play("EUR"), await play("USD")]).toEqual([["marquee-raid"], ["marquee-donation"]]);
    // Nothing left to change, so nothing is written.
    const before = store.get(id);
    expect([await alerts.useCurrency(), store.get(id)]).toEqual([0, before]);
  });

  it("offers the streamer's own sound files and animations by their names, and says so in the list", async () => {
    const parsed = parseAnimationDocument({
      format: ANIMATION_FORMAT,
      version: ANIMATION_VERSION,
      id: "my-confetti",
      name: "My confetti",
      stage: { width: 1920, height: 1080 },
      durationMs: 4000,
      samples: { user: "mossy_owl" },
      kind: "html",
      html: '<p data-line="main">Hooray</p>',
      css: "",
    });
    if (!parsed.ok) throw new Error(parsed.error);
    const { alerts } = await boot({ files: true, sounds: true, mine: parsed.value });
    const offered = alerts.catalogue();
    expect([offered.soundFile, offered.soundFiles]).toEqual([{ available: true, reason: null }, [airhorn]]);
    expect(offered.groups.find((g) => g.id === "mine")?.animations).toMatchObject([{ id: "my-confetti", name: "My confetti", group: "mine", builtIn: false }]);
    expect(offered.groups.filter((g) => g.animations.some((a) => a.id === "marquee-follow"))).toHaveLength(1);
    const cheers = () => alerts.list().alerts.find((a) => a.type === "cheer")?.sound;
    await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "file", asset: airhorn.asset }, volume: 0.4 });
    expect([cheers(), alerts.preview(STARTER_ALERT_IDS.cheer).sound]).toEqual([{ name: "airhorn.wav" }, { asset: airhorn.asset, volume: 0.4 }]);
    await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "library", id: "soft-chime" } });
    expect(cheers()).toEqual({ name: "Soft chime" });
    await alerts.save({ id: STARTER_ALERT_IDS.cheer, sound: { source: "none" } });
    expect(cheers()).toBeNull();
  });

  it("tells viewer points the least a heist has to bring for its alert, and tries it in the heist's own currency", async () => {
    const { alerts, engine, played } = await boot({ pointsName: (type) => (type === "big-heist" ? "Gems" : "Coins") });
    const id = STARTER_ALERT_IDS["big-heist"];
    expect(alerts.bigHeistOnlyFor()).toBe(5000);
    await alerts.save({ id, onlyFor: 1000 });
    expect(alerts.bigHeistOnlyFor()).toBe(1000);
    for (const won of [999, 1200]) engine.handle(heist(won));
    expect((await played()).map((p) => p.variables.won)).toEqual(["1,200"]);
    await expect(alerts.save({ id, onlyFor: 99 })).rejects.toThrow("from 100 up to");
    await alerts.setEnabled(id, false);
    expect(alerts.bigHeistOnlyFor()).toBeNull();
    expect(alerts.test(id).message).toBe("Test big heist sent to your overlay. Nothing was sent to Twitch. This alert is still switched off.");
    expect(alerts.test(STARTER_ALERT_IDS["slots-jackpot"]).message).toMatch(/Nothing was sent to Twitch\.$/);
    expect((await played()).map((p) => p.variables.currency)).toEqual(["Gems", "Coins"]);
  });
});
