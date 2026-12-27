/** Making and changing shows (S-37, S-38), scenes followed in OBS, what counts as done once, and telling whether the stream is on. */
import type { Show } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { ActionNode, Rule } from "../engine/index.js";
import { sceneFor } from "./edit.js";
import { doneOnce, joinTitleAndCategory, leavesOf, onlyListed } from "./kinds.js";
import { createStreamWatch } from "./live.js";
import { act, FRIDAY, MIN, P, say, setup, thing } from "./shows.harness.js";

const sceneOf = (p: Show["parts"][number]): string | null => (p.things[0]?.action as { params?: { scene?: string } } | undefined)?.params?.scene ?? null;

describe("making and changing shows", () => {
  it("makes one from a template with OBS's scenes, copies it, deletes it and puts it back where it was", async () => {
    const { shows, now } = await setup({ show: null });
    expect(shows.create({ template: "normal" })).toMatchObject({ ok: true });
    const { show } = now().shows[0]!;
    expect(now().picked).toBe(show.id);
    expect(show.parts.map((p) => [p.name, sceneOf(p)])).toEqual([
      ["Starting soon", "Starting Soon"],
      ["Chat", null],
      ["Gameplay", "Gameplay"],
      ["Ending", null],
    ]);
    shows.create({ copyOf: show.id });
    expect(now().shows.map((s) => s.show.name)).toEqual(["Normal stream", "Normal stream copy"]);
    expect(now().shows[1]!.show.parts[0]!.id).not.toBe(show.parts[0]!.id);

    expect(shows.remove(show.id)).toEqual({ ok: true, id: show.id });
    expect(shows.remove(show.id)).toEqual({ ok: true, id: null });
    expect(now().picked).toBe(now().shows[0]!.show.id);
    shows.restore(show, 0);
    shows.restore(show, 0);
    expect(now().shows.map((s) => s.show.name)).toEqual(["Normal stream", "Normal stream copy"]);
    expect(now().picked).toBe(show.id);
    shows.create({ template: "normal" });
    expect(now().shows[2]!.show.name).toBe("Normal stream 2");
  });

  it("finds a part's scene by name, whole words only, and the sure one first", () => {
    expect(sceneFor("Break", ["Breakdown", "My BRB screen"])).toBe("My BRB screen");
    expect(sceneFor("Chat", ["Chat overlay", "Just Chatting"])).toBe("Just Chatting");
    expect(sceneFor("Gameplay", ["01 - Game (main)", "Endgame"])).toBe("01 - Game (main)");
    expect(sceneFor("Ending", ["Weekend"])).toBeNull();
  });

  it("refuses an old revision, deleting the part that is on or a show that runs, and parts that move the show", async () => {
    const { shows, now, started } = await setup();
    const { rev, show } = now().shows[0]!;
    expect(shows.save(rev, { ...show, name: "Saturday" })).toEqual({ ok: true, id: show.id });
    expect(shows.save(rev, { ...show, name: "Sunday" })).toMatchObject({ ok: false, changedElsewhere: true });
    const latest = now().shows[0]!;
    expect(latest.show.name).toBe("Saturday");
    const moving = { ...latest.show, parts: [{ ...latest.show.parts[0]!, things: [thing(9, act("show.next"))] }] };
    expect(shows.save(latest.rev, moving)).toEqual({ ok: false, reason: "A part can't start, move or end the running order itself." });
    await started();
    expect(shows.save(latest.rev, { ...latest.show, parts: latest.show.parts.slice(1) })).toEqual({
      ok: false,
      reason: `The show is in "Starting soon" now, so that part can't be deleted.`,
    });
    expect(shows.remove(show.id)).toMatchObject({ ok: false });
    expect(shows.create({ template: "empty" })).toMatchObject({ ok: true });
    expect(shows.pick(now().shows[1]!.show.id)).toMatchObject({ ok: false });
  });

  it("doesn't throw the part that is on out while its length is being typed", async () => {
    const { shows, now, started, time, running } = await setup();
    await started();
    await time.advance(8 * MIN);
    const length = (minutes: number): void => {
      const { rev, show } = now().shows[0]!;
      shows.save(rev, { ...show, parts: show.parts.map((p, i) => (i === 0 ? { ...p, minutes, movesOn: true } : p)) });
    };
    length(1);
    await time.advance(30_000);
    expect(running()).toMatchObject({ part: P.soon });
    length(15);
    await time.advance(5 * MIN);
    expect(running()).toMatchObject({ part: P.soon });
  });

  it("follows a scene renamed in OBS, also one renamed while ShowSteward was closed, and lists those that are missing", async () => {
    const first = await setup();
    first.fake.renameScene("BRB", "Be right back");
    await first.time.settle();
    expect(first.now().shows[0]!.show.parts.map(sceneOf)).toEqual(["Starting Soon", "Live Scene", "Gameplay", "Be right back"]);
    first.fake.quit();
    await first.time.settle();
    expect(first.now().shows[0]!.missingScenes).toEqual([]);
    first.fake.renameScene("Gameplay", "The game");
    first.fake.launch();
    const second = await first.reopen(MIN);
    expect(second.now().shows[0]!.show.parts.map(sceneOf)[2]).toBe("The game");
    expect(second.now().shows[0]!.missingScenes).toEqual([]);
    second.fake.removeScene("The game");
    await second.time.settle();
    expect(second.now().shows[0]!.missingScenes).toEqual([{ part: P.game, scene: "The game" }]);
  });

  it("takes the schedule's pick, but not over the streamer's own, nor while a show runs", async () => {
    const { shows, now, time, started } = await setup();
    shows.create({ template: "chatting" });
    const other = now().shows[1]!.show.id;
    shows.pickDue(other);
    expect(now().picked).toBe(other);
    shows.pick(FRIDAY.id);
    shows.pickDue(other);
    expect(now().picked).toBe(FRIDAY.id);
    time.sleep(7 * 60 * MIN);
    await started();
    shows.pickDue(other);
    expect(now().picked).toBe(FRIDAY.id);
  });
});

describe("what is done once a show", () => {
  const rules = new Map<string, Pick<Rule, "actions">>([
    ["says", { actions: { type: "random", choices: [{ weight: 1, action: say("hi") }] } }],
    ["shows", { actions: act("overlay.animation") }],
    ["loops", { actions: act("rule.run", { rule: "loops" }) }],
  ]);
  const once = (node: ActionNode): boolean => leavesOf(node).some(({ node: leaf }) => doneOnce(leaf, (id) => rules.get(id)));

  it("is what can't be taken back, also through a rule, and an action nobody knows", () => {
    expect([say("x"), act("counter.add"), act("rule.run", { rule: "says" }), act("new.thing")].map(once)).toEqual([true, true, true, true]);
    expect(
      [act("obs.switch-scene"), act("rule.run", { rule: "shows" }), act("rule.run", { rule: "loops" }), act("rule.run", { rule: "gone" })].map(once),
    ).toEqual([false, false, false, false]);
  });

  it("and trying a part leaves out all of Twitch too", () => {
    const listed = (node: ActionNode): boolean => leavesOf(node).every(({ node: leaf }) => onlyListed(leaf, (id) => rules.get(id)));
    expect([act("twitch.set-title"), act("twitch.shield-mode"), say("x"), act("music.play"), act("obs.switch-scene")].map(listed)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it("title and category beside each other are one change, and everything keeps its place", () => {
    const tree: ActionNode = {
      type: "sequence",
      stopOnError: false,
      steps: [act("twitch.set-category", { category: "Chess" }), say("x"), act("twitch.set-title", { title: "T" })],
    };
    expect(leavesOf(joinTitleAndCategory(tree)).map(({ path, node }) => [path, node.params])).toEqual([
      ["actions.steps[1]", { text: "x" }],
      ["actions.steps[2]", { title: "T", category: "Chess" }],
    ]);
  });
});

describe("whether the stream is on", () => {
  it("goes by OBS and Twitch together, and not knowing is never off", () => {
    let changes = 0;
    const stream = createStreamWatch(() => void changes++);
    expect(stream.on()).toBeNull();
    stream.obsReading(false);
    expect(stream.on()).toBe(false);
    stream.obsChanged(true);
    stream.twitch(false); // Twitch is a minute behind.
    expect(stream.on()).toBe(true);
    stream.twitch(true);
    stream.obsReading(null); // OBS's connection drops.
    expect(stream.on()).toBe(true);
    stream.twitch(null);
    expect(stream.on()).toBeNull();
    stream.obsChanged(true);
    stream.twitch(true);
    stream.obsChanged(false); // Twitch's "live" is out of date from here.
    expect(stream.on()).toBe(false);
    expect(changes).toBe(5);
    // Streaming from another PC: OBS here is off, and Twitch says live.
    const elsewhere = createStreamWatch(() => undefined);
    elsewhere.obsReading(false);
    elsewhere.twitch(true);
    expect([elsewhere.on(), elsewhere.elsewhere()]).toEqual([true, true]);
    elsewhere.obsReading(null);
    expect(elsewhere.elsewhere()).toBe(false);
  });
});
