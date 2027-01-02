/** Making and changing shows (S-37, S-38), scenes followed in OBS, what counts as done once, and telling whether the stream is on. */
import { describe, expect, it } from "vitest";
import type { ActionNode, Rule } from "../engine/index.js";
import { sceneFor } from "./edit.js";
import { doneOnce, joinTitleAndCategory, leavesOf } from "./kinds.js";
import { createStreamWatch } from "./live.js";
import { act, FRIDAY, MIN, say, setup, thing } from "./shows.harness.js";

describe("making and changing shows", () => {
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
