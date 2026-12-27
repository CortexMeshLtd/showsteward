/**
 * Alert sets of the streamer's own (S-A15, S-A16, S-A01 "Copy to Mine") and deleting an animation,
 * through the IPC handlers and the contract's own schemas, with the real rule store, starter
 * alerts, Alerts module and animation library; only the clock and the disk are fakes.
 */
import {
  appContract,
  BUILT_IN_ANIMATIONS,
  builtInAnimation,
  builtInSound,
  SET_PALETTES,
  type AppContract,
  type MethodName,
  type MethodResult,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createAlerts } from "../alerts/index.js";
import { createAnimationsHandlers } from "../animations-ipc/index.js";
import { createAnimationLibrary } from "../animations/index.js";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { ANIMATION_ACTION_NAME } from "../overlay/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type MemoryFileSystem } from "../settings/index.js";
import { createStarterRules, starterRulesArea } from "../starter-rules/index.js";
import { createAnimationSets } from "./sets.js";

const clock = { now: () => new Date(Date.UTC(2026, 11, 18, 19)) };
const never: Schedule = () => () => undefined;

/** A built-in's document as the window's player would send it (only what the schema needs). */
const builtInDoc = (id: string) => ({
  format: "showsteward-animation",
  version: 2,
  id,
  name: builtInAnimation(id)!.name,
  group: "alert-sets",
  set: id.split("-")[0],
  stage: { width: 1920, height: 1080 },
  durationMs: builtInAnimation(id)!.durationMs,
  credit: { madeBy: "ShowSteward", licence: "no-credit" },
  layers: [{ type: "text", id: "name", name: "Name", width: 800, height: 120, text: "{user}" }],
});

async function boot(fs: MemoryFileSystem = createMemoryFileSystem()) {
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [rulesArea, starterRulesArea], fs });
  await settings.open();
  let n = 0;
  const newId = () => `id-${++n}`;
  const rules = createRuleStore({ settings, clock, logger: silentLogger, newId });
  const bus = createEventBus({ clock, logger: silentLogger });
  const engine = createEngine({ bus, rules, actions: createActionRegistry(), clock, schedule: never, logger: silentLogger, newId });
  await createStarterRules({ settings, rules, engine, clock, logger: silentLogger, newId }).install();
  const library = createAnimationLibrary({ dir: "/data/animations", fs, rules, clock, logger: silentLogger });
  const userAnimations = (id: string) => {
    try {
      return library.get(id);
    } catch {
      return undefined;
    }
  };
  const alerts = createAlerts({
    rules,
    engine,
    clock,
    logger: silentLogger,
    newId,
    catalogue: { animations: builtInAnimation, sounds: builtInSound, userAnimations },
    ownSets: { get: (id) => sets.find(id), setOf: (a) => sets.setOf(a) },
  });
  const sets = createAnimationSets({ file: "/data/animation-sets.json", fs, library, alerts, rules, clock, logger: silentLogger });
  await library.open();
  await sets.open();
  const handlers = createAnimationsHandlers(library, sets);
  const call = async <M extends keyof typeof handlers & MethodName<AppContract>>(method: M, params: unknown): Promise<MethodResult<AppContract, M>> => {
    const parsed = appContract.parseParams(method, params);
    if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
    const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
    const checked = appContract.parseResult(method, result);
    if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
    return checked.value;
  };
  const alertOf = (type: string) => alerts.list().alerts.find((a) => a.type === type)!;
  return { fs, rules, library, alerts, sets, call, alertOf };
}

describe("alert sets of your own", () => {
  it("makes a set by hand in a look, uses it for every alert like a built-in set, and keeps it across a restart", async () => {
    const { fs, call, alertOf, alerts, library, sets } = await boot();
    // Open windows hear of every change to the sets (an AI assistant's too).
    let heard = 0;
    sets.subscribe(() => heard++);
    const neon = SET_PALETTES.find((p) => p.id === "neon")!.colours;
    const set = await call("animationSets.create", { name: "Pixel Party", look: { colours: neon, headingFont: "bungee", textFont: "nunito" } });
    expect(set).toMatchObject({ id: "pixel-party", name: "Pixel Party", basedOn: null, look: { colours: neon } });
    // One new animation per alert a built-in set covers, each a card in the set's look with the alert's lines.
    expect(Object.keys(set.members)).toEqual(["follow", "subscription", "resub", "gift", "cheer", "raid", "donation", "reward", "hype-train", "catch-up"]);
    const follow = library.get(set.members.follow!);
    expect(follow).toMatchObject({ id: "pixel-party-follow", name: "Pixel Party · Follow", group: "mine", durationMs: 6000 });
    const layer = (id: string) => follow.layers.find((l) => l.id === id) as { text: string; colour: unknown; font: { face: unknown } };
    expect(layer("small-line")).toMatchObject({ text: "New follower", colour: "#f6ff5c", font: { face: { kind: "built-in", id: "nunito" } } });
    expect(layer("name")).toMatchObject({ text: "{user}", font: { face: { kind: "built-in", id: "bungee" } } });
    expect(follow.markers.map((m) => m.name)).toContain("exit");
    expect(follow.layers.find((l) => l.type === "sound")).toMatchObject({ asset: "soft-chime.ogg" });
    // Blank, and colours that follow the overlay's theme.
    const blank = await call("animationSets.create", {
      name: "Pixel Party",
      start: "blank",
      alerts: ["raid"],
      look: { colours: null, headingFont: "nunito", textFont: "nunito" },
    });
    expect(blank).toMatchObject({ id: "pixel-party-2", name: "Pixel Party 2", members: { raid: "pixel-party-2-raid" } });
    expect(library.get("pixel-party-2-raid").layers).toEqual([]);

    // "Use whole set": every alert plays the set's animation for it, and S-09 names the set.
    // Watch streak and Mod anniversary wait for a Milestone of the set's own, Slots jackpot and Big heist for a Big win of its own;
    // the others borrow its Donation, Subscriber, Gift, Cheer and Reward.
    const used = await alerts.useSet("pixel-party");
    expect(used.changed).toBe(19);
    expect(used.skipped.map((s) => s.id)).toEqual(["alert-watch-streak", "alert-mod-anniversary", "alert-slots-jackpot", "alert-big-heist"]);
    expect(alertOf("sub-upgrade").animation?.id).toBe("pixel-party-subscription");
    expect(alertOf("follow").animation?.id).toBe("pixel-party-follow");
    expect(alerts.list().set).toBe("pixel-party");
    await expect(alerts.useSet("no-such-set")).rejects.toThrow("There is no alert set");

    // S-A16: rename, a new look, and another animation (or none) for an alert.
    const changed = await call("animationSets.update", {
      id: "pixel-party",
      name: "Pixel Parade",
      members: { raid: "pixel-party-2-raid", "hype-train": null },
    });
    expect(changed).toMatchObject({ name: "Pixel Parade", members: { raid: "pixel-party-2-raid" } });
    expect(changed.members["hype-train"]).toBeUndefined();
    expect(heard).toBe(3);
    await expect(call("animationSets.update", { id: "pixel-party", members: { raid: "not-there" } })).rejects.toMatchObject({ code: "bad_request" });
    await expect(call("animationSets.update", { id: "marquee", name: "Mine now" })).rejects.toThrow(/params refused|built-in/);

    // A restart reads them back.
    const again = await boot(fs);
    expect((await again.call("animations.list", {})).ownSets?.map((s) => s.name)).toEqual(["Pixel Parade", "Pixel Party 2"]);
  });

  it("leaves a file it can't read as it is, says so, and keeps a set it can't read in the file (MEDIA-12)", async () => {
    const first = await boot();
    const look = { colours: null, headingFont: "nunito" as const, textFont: "nunito" as const };
    const make = (name: string) => ({ name, start: "blank" as const, alerts: ["raid" as const], look });
    await first.call("animationSets.create", make("One"));
    const key = [...first.fs.files.keys()].find((k) => k.endsWith("animation-sets.json"))!;
    const file = () => JSON.parse(first.fs.files.get(key)!) as { sets: { id: string }[] };
    const odd = { id: "odd", from: "a later version" };
    first.fs.files.set(key, JSON.stringify({ ...file(), sets: [...file().sets, odd] }));
    const asItWas = first.fs.files.get(key);

    let locked = true;
    const fs = {
      ...first.fs,
      readText: (p: string) => (locked && p.endsWith("animation-sets.json") ? Promise.reject(new Error("EBUSY")) : first.fs.readText(p)),
    };
    const { call, sets } = await boot(fs);
    await expect(call("animationSets.create", make("Two"))).rejects.toThrow(/couldn't read your alert sets yet, so nothing was changed/);
    expect(first.fs.files.get(key)).toBe(asItWas);
    expect(sets.problems()).toHaveLength(1);

    locked = false;
    await call("animationSets.create", make("Two"));
    expect(file().sets.map((s) => s.id)).toEqual(["one", "two", "odd"]);
    expect(file().sets[2]).toEqual(odd);
    expect(sets.problems()).toEqual([]);

    const newer = JSON.stringify({ format: "showsteward-animation-sets", version: 2, sets: [] });
    first.fs.files.set(key, newer);
    const later = await boot(first.fs);
    await expect(later.call("animationSets.create", make("Three"))).rejects.toThrow(/newer ShowSteward/);
    expect(first.fs.files.get(key)).toBe(newer);
  });

  it("copies a whole built-in set into Mine as one set of your own, with every variation, and without ShowSteward's credit", async () => {
    const { call, library } = await boot();
    const members = BUILT_IN_ANIMATIONS.filter((a) => a.set === "marquee");
    await expect(call("animationSets.copyBuiltIn", { set: "marquee", sources: members.slice(1).map((m) => builtInDoc(m.id)) })).rejects.toThrow(
      "Marquee · Follow is missing",
    );
    await expect(call("animationSets.copyBuiltIn", { set: "marquee", sources: [builtInDoc("clean-follow")] })).rejects.toThrow(
      "not one of the Marquee Lights set's",
    );
    const set = await call("animationSets.copyBuiltIn", { set: "marquee", sources: members.map((m) => builtInDoc(m.id)) });
    expect(set).toMatchObject({
      id: "marquee-lights-mine",
      name: "Marquee Lights (mine)",
      basedOn: "marquee",
      members: { follow: "marquee-follow-mine", "big-cheer": "marquee-big-cheer-mine", "gift-storm": "marquee-gift-storm-mine" },
    });
    expect(Object.keys(set.members)).toHaveLength(17);
    expect(set.members.milestone).toBe("marquee-milestone-mine");
    expect(set.members["big-win"]).toBe("marquee-big-win-mine");
    const copy = library.list().animations.find((a) => a.id === "marquee-follow-mine")!;
    // The streamer's own: no "shared by ShowSteward", no set of the built-ins'.
    expect(copy).toMatchObject({ name: "Marquee · Follow (mine)", basedOn: "marquee-follow", madeBy: null, set: null, builtIn: false });
    expect(library.get("marquee-follow-mine").credit).toBeUndefined();
    // A second copy gets its own names.
    expect(await call("animationSets.copyBuiltIn", { set: "marquee", sources: members.map((m) => builtInDoc(m.id)) })).toMatchObject({
      name: "Marquee Lights (mine) 2",
      members: { follow: "marquee-follow-mine-2" },
    });
  });

  it("deletes an animation only after moving every alert, variation, command and rule off it, and deletes a set with or without its animations", async () => {
    const { call, rules, alertOf, alerts, library } = await boot();
    const set = await call("animationSets.create", { name: "Mine", alerts: ["follow", "cheer"] });
    const party = set.members.follow as string;
    await alerts.useAnimation(alertOf("follow").id, party);
    await alerts.saveVariations(alertOf("cheer").id, [{ min: 100, max: null, animation: party }]);
    const play = {
      type: "action",
      action: ANIMATION_ACTION_NAME,
      params: { animation: party, lane: "effects", sound: { source: "animation", volume: 1 }, wait: false },
    } as const;
    const reply = { type: "action", action: "chat.send", params: { text: "Party time, {user}!" } } as const;
    const command = await rules.add({
      name: "!party",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "party", aliases: [] } }],
      actions: { type: "sequence", steps: [play, reply], stopOnError: false },
    });
    const reward = await rules.add({ name: "Confetti", kind: "reward", triggers: [{ event: "twitch.reward.redeemed", reward: { id: "r1" } }], actions: play });
    expect(
      library
        .list()
        .animations.find((a) => a.id === party)
        ?.usedBy.map((u) => u.name),
    ).toEqual(["Follow alert", "Cheer alert", "!party", "Confetti"]);

    // Built-ins cannot be renamed or deleted; your own can be renamed.
    await expect(call("animations.remove", { id: "marquee-follow" })).rejects.toThrow("cannot be deleted");
    await expect(call("animations.rename", { id: "marquee-follow", name: "x" })).rejects.toThrow("cannot be renamed");
    expect(await call("animations.rename", { id: party, name: "  Party   card " })).toMatchObject({ id: party, name: "Party card" });

    const result = await call("animations.remove", { id: party });
    expect(result).toEqual({
      id: party,
      changed: [
        { kind: "alert", name: "Follow alert", now: "Marquee · Follow" },
        { kind: "alert", name: "Cheer alert", now: "Marquee · Cheer" },
        { kind: "command", name: "!party", now: null },
        { kind: "reward", name: "Confetti", now: null },
      ],
      sets: ["Mine"],
    });
    // Nothing points at it: the alert has its built-in back, the variation plays the alert's main one, the command keeps its reply.
    expect(alerts.get(alertOf("follow").id).animation).toBe("marquee-follow");
    expect(alerts.get(alertOf("cheer").id).variations[0]?.animation).toBe("marquee-cheer");
    expect(rules.get(command.id)?.actions).toEqual({ type: "sequence", steps: [reply], stopOnError: false });
    expect(rules.get(reward.id)?.actions).toEqual({ type: "sequence", steps: [], stopOnError: false });
    expect(() => library.get(party)).toThrow("not in your library");
    expect((await call("animationSets.get", { id: set.id })).members).toEqual({ cheer: set.members.cheer });

    // Deleting a set keeps its animations unless asked; with them, each goes as animations.remove does.
    const other = await call("animationSets.create", { name: "Other", alerts: ["raid"] });
    expect(await call("animationSets.remove", { id: other.id })).toEqual({ id: other.id, animations: [] });
    expect(library.get(other.members.raid!).id).toBe(other.members.raid);
    await alerts.useAnimation(alertOf("cheer").id, set.members.cheer!);
    const gone = await call("animationSets.remove", { id: set.id, withAnimations: true });
    expect(gone.animations).toEqual([{ id: set.members.cheer, changed: [{ kind: "alert", name: "Cheer alert", now: "Marquee · Cheer" }], sets: [] }]);
    expect((await call("animationSets.list", {})).sets).toEqual([]);
  });
});
