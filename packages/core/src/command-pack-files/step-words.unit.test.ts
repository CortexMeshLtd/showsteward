/** What a set-up file's steps do, for the question before it comes in, and which actions arrive held (lesson 110). */
import { actionNodeSchema, holdArriving, needsLook, type ActionNode } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { ACTION_REACH } from "../assistants/index.js";
import { FAR_STEPS_SHOWN, farSteps } from "./step-words.js";

const act = (action: string, params: Record<string, unknown> = {}): ActionNode => actionNodeSchema.parse({ type: "action", action, params });
const names = { animation: () => null, label: () => null };

/**
 * Every action, judged for a file from somebody else. "held": it reaches past this PC, the overlay, chat, OBS and the
 * streamer's own channel, so it does nothing until it is looked at. "program": it loses its program instead. "as it is":
 * it stays inside those, and the question before an import names it when it does more than draw, play, talk or count.
 */
const FROM_A_FILE: Readonly<Record<string, "held" | "program" | "as it is">> = {
  "web.request": "held",
  "home-assistant.run": "held", // a scene, a script or an action; lights come in as they are
  "discord.post": "held",
  "obs.set-file": "held", // a file on another computer; one on this PC comes in as it is
  "program.run": "program",
  ...Object.fromEntries(
    [
      "alerts.hold alerts.mute-sounds alerts.release alerts.sound-volume",
      "chat.command-reply chat.highlight.hide chat.highlight.show chat.next-message chat.pin chat.send",
      "counter.add counter.reset counter.set counter.show counter.subtract",
      "giveaway.close giveaway.draw giveaway.run hue.lights log music.control music.play",
      "obs.chapter obs.media obs.recording obs.replay obs.set-filter obs.set-muted obs.set-source-visible obs.set-text obs.set-volume obs.switch-scene",
      "overlay.animation overlay.animation.hide overlay.countdown.start overlay.emote-wall overlay.widget.show",
      "points.take raffle.start raid.welcome read-aloud read-aloud.skip rule.run",
      "show.back show.end show.next show.start sound.play",
      "twitch.clip twitch.marker twitch.poll.end twitch.poll.start twitch.prediction.lock twitch.prediction.resolve twitch.prediction.start",
      "twitch.reward-done twitch.set-category twitch.set-title twitch.shield-mode twitch.shoutout wheel.spin",
    ]
      .flatMap((line) => line.split(" "))
      .map((name) => [name, "as it is" as const]),
  ),
};
/** Params with which a step of a held kind reaches furthest. */
const FURTHEST: Readonly<Record<string, Record<string, unknown>>> = {
  "home-assistant.run": { what: "action", action: { id: "lock.unlock" } },
  "obs.set-file": { source: "Logo", file: "\\\\192.0.2.1\\art\\logo.png" },
};

describe("steps in a file from somebody else", () => {
  it("has a judgement for every action there is, and holds the ones that reach furthest", () => {
    expect(Object.keys(FROM_A_FILE).sort()).toEqual(Object.keys(ACTION_REACH).sort());
    const held = (action: string): boolean => {
      const step = holdArriving(act(action, FURTHEST[action]));
      return step.type === "action" && needsLook(step.params);
    };
    expect(Object.keys(FROM_A_FILE).filter(held).sort()).toEqual(
      Object.entries(FROM_A_FILE)
        .filter(([, judged]) => judged === "held")
        .map(([name]) => name)
        .sort(),
    );
  });

  it("names what they do beyond the overlay, sounds, chat and counters: those that wait first, each thing once", () => {
    const post = holdArriving(act("discord.post", { channel: "1", words: "Free gift cards" }));
    const found = farSteps(
      [
        act("chat.send", { text: "hi" }),
        act("obs.switch-scene", { scene: "Ending" }),
        actionNodeSchema.parse({
          type: "sequence",
          stopOnError: false,
          steps: [post, act("obs.switch-scene", { scene: "Ending" }), act("rule.run", { rule: "r1" })],
        }),
        act("program.run", { program: null }),
      ],
      names,
    );
    expect(found).toEqual({
      does: [
        'Post to your Discord: "Free gift cards", once you have checked it in the rule editor',
        "Run a program, once you have chosen it on this computer",
        'Switch OBS to the scene "Ending"',
      ],
      more: 0,
      waiting: 2,
    });
  });

  it("names every kind of step before any kind twice, and counts what doesn't fit", () => {
    const scenes = Array.from({ length: 40 }, (_, i) => act("obs.switch-scene", { scene: `Scene ${i}` }));
    const found = farSteps([...scenes, act("twitch.clip"), act("music.play")], names);
    expect(found.does).toHaveLength(FAR_STEPS_SHOWN);
    expect(found.does).toEqual(expect.arrayContaining(["Make a clip", "Choose the music that plays"]));
    expect(found.more).toBe(42 - FAR_STEPS_SHOWN);
  });
});
