/** What plays an animation: a command, an alert in a theme, a channel point reward. By its name, as "Used by" has it: "!party", "Follow", "Hydrate!". */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { ALERT_TYPES } from "../../../../packages/protocol/src/index.js";
import { allAnimations, saysOf, theAnimation } from "../../run/my-animations.js";
import type { Play } from "../../run/overlay-world.js";
import { newAnimationStep } from "../../../../packages/core/src/rules-ipc/index.js";
import { actionStep } from "../../run/rules-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { nameOf } from "./alerts.js";
import { animationCalled, haveReward } from "./rewards.js";
import { themeCalled } from "./themes.js";

/** The theme on stream now. */
const onStream = async (world: World): Promise<string> => (await (await world.client()).request("overlayTheme.get", {})).theme;
const alertCalled = (name: string): string | undefined => {
  const key = ALERT_TYPES.find(({ label }) => label === name)?.key;
  return key && STARTER_ALERT_IDS[key];
};

/** What each does with an animation, as "Use this animation for…" does it: null takes it off. */
interface Player {
  now(): Promise<string | null>;
  plays(animation: string | null): Promise<unknown>;
  /** What a test of it is of. */
  rule?: string;
}
async function player(world: World, name: string, on?: string): Promise<Player | null> {
  const client = await world.client();
  if (name.startsWith("!")) {
    const command = await world.commands.named(name);
    return (
      command && {
        now: () => Promise.resolve(command.animation ?? null),
        plays: (animation) => client.request("commands.save", { command: { id: command.id, name: command.name, animation } }),
        rule: command.id,
      }
    );
  }
  const alert = alertCalled(name);
  if (alert) {
    const theme = on === undefined ? await onStream(world) : await themeCalled(world, on);
    return {
      now: async () => {
        const { alerts } = await client.request("themeAlerts.list", { theme });
        const it = alerts.find(({ key }) => key === alert)!;
        return it.pick !== null && !it.pickGone ? it.pick : it.own;
      },
      plays: (animation) => client.request("themeAlerts.pick", { theme, key: alert, animation }),
      rule: alert,
    };
  }
  const { rewards } = await client.request("rules.channelRewards", {});
  const reward = rewards.find(({ title }) => title === name);
  if (!reward) return null;
  return {
    now: async () => {
      const { fits } = await client.request("rules.animationUsage", { animation: "hype-burst" });
      return fits.find(({ id }) => id === reward.rule)?.uses[0] ?? null;
    },
    plays: (animation) => client.request("rules.useAnimation", { reward: { id: reward.id, title: reward.title }, animation }),
    ...(reward.rule ? { rule: reward.rule } : {}),
  };
}
const thePlayer = async (world: World, name: string, on?: string): Promise<Player> => {
  const found = await player(world, name, on);
  if (!found) throw new Error(`Nothing here is called "${name}": say it as "!hype", "Follow", or a channel point reward's name`);
  return found;
};

async function goesOnPlaying(world: World, name: string, animation: string, on?: string): Promise<void> {
  await world.core();
  if (name.startsWith("!")) {
    await animationCalled(world, animation);
    return world.commands.have(name, [{ what: "Animation", is: animation }]);
  }
  if (!alertCalled(name)) return haveReward(world, name, [{ what: "Animation", is: animation }]);
  const id = await animationCalled(world, animation);
  const it = await thePlayer(world, name, on);
  if ((await it.now()) !== id) await world.puts(() => it.plays(id));
}
async function playsIt(world: World, name: string, animation: string, on?: string): Promise<void> {
  await world.time.settle();
  const now = await (await thePlayer(world, name, on)).now();
  const all = await allAnimations(world);
  expect(all.find(({ id }) => id === now)?.name ?? "nothing", `"${name}" plays`).toBe(animation);
}
Given("{string} plays the animation {string}", (world: World, name: string, animation: string) => goesOnPlaying(world, name, animation));
Then("{string} plays the animation {string}", (world: World, name: string, animation: string) => playsIt(world, name, animation));
Then("{string} plays the animation {string} in the theme {string}", (world: World, name: string, animation: string, on: string) =>
  playsIt(world, name, animation, on),
);
/** One of a list: a name alone, or what it is and its name, or a command and what it says in chat. */
function kindOf(what: string): (world: World, animation: string) => Promise<unknown> {
  const [, kind, name = ""] = /^the (reward|timed message|rule) "(.+)"$/.exec(what) ?? [];
  const [, command, reply] = /^(!\w+), which (replies|says nothing) in chat$/.exec(what) ?? [];
  if (kind === "reward") return (world, animation) => goesOnPlaying(world, name, animation);
  if (command)
    return async (world, animation) => {
      await animationCalled(world, animation);
      const says = reply === "replies" ? [{ what: "Reply in chat", is: "Party time!" }] : [];
      return world.commands.have(command, [{ what: "Animation", is: animation }, ...says]);
    };
  if (!kind) return (world, animation) => goesOnPlaying(world, what, animation);
  return async (world, animation) => {
    const step = newAnimationStep(await animationCalled(world, animation), kind === "rule" ? "custom" : "timer");
    if (kind === "rule") return world.rules.have(name, { steps: [step, actionStep("chat.send", { text: "Hello" })] });
    await world.timers.have(name);
    // Its own page has no animation: the rule editor gives it one.
    const client = await world.client();
    const { rule } = await client.request("rules.get", { id: (await world.timers.named(name))!.id });
    return client.request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: [rule.actions, step] } } });
  };
}
Given("these play the animation {string}:", async (world: World, animation: string, { rows }: Under) => {
  for (const { what = "" } of rows) await kindOf(what)(world, animation);
});

async function chooses(world: World, animation: string | null, name: string, on?: string): Promise<void> {
  const id = animation === null ? null : (await theAnimation(world, animation)).id;
  const it = await thePlayer(world, name, on);
  await world.does(() => it.plays(id));
}
When("I choose the animation {string} for {string}", (world: World, animation: string, name: string) => chooses(world, animation, name));
When("I choose the animation {string} for {string} in the theme {string}", (world: World, animation: string, name: string, on: string) =>
  chooses(world, animation, name, on),
);
When("I take the animation {string} off {string}", async (world: World, animation: string, name: string) => {
  await playsIt(world, name, animation);
  await chooses(world, null, name);
});
/** "Test first": as that plays it, and nothing of it changes. */
When("I test the animation {string} for {string}", async (world: World, animation: string, name: string) => {
  await world.overlay.isThereForIt();
  const { id } = await theAnimation(world, animation);
  const { rule } = await thePlayer(world, name);
  await world.does((client) => client.request("rules.testAnimation", { animation: id, ...(rule ? { id: rule } : {}) }));
});

// ------------------------------------------------------------ on stream

Then("no animation plays", async (world: World) => {
  await world.time.advance(2_000);
  expect(world.overlay.since().map(nameOf), "what has played").toEqual([]);
});
/** "Airhorn", "none", or "its own" for whatever is in it, by what is heard of it as it begins. */
async function soundOf(world: World, play: Play, is: string): Promise<string> {
  const heard = new Set<string>();
  for (let ms = 0; ms < 2_000; ms += 250) {
    for (const { asset, loud } of world.overlay.sounds()) if (loud > 0) heard.add(asset);
    await world.time.advance(250);
  }
  const { assets } = await (await world.client()).request("assets.list", {});
  const names = [...heard].map((id) => assets.find((one) => one.id === id)?.name ?? id);
  if (is === "its own" && play.document && names.length > 0 && [...heard].every((id) => JSON.stringify(play.document).includes(id))) return is;
  return names.join(", ") || "none";
}
/** What a play is like, for a table: what the page shows and plays of it, and where that is by its document. */
const OF_A_PLAY: Record<string, (world: World, play: Play, is: string) => string | Promise<string>> = {
  Sound: soundOf,
  "Where it shows": (world, { document }) => {
    if (!document) throw new Error("That is said of an animation of mine");
    return saysOf(world, document, "Where it shows", "");
  },
  Volume: async (world, { document }) => {
    const id = document?.kind === "video" ? document.video.asset : null;
    let loudest = 0;
    for (let ms = 0; ms < 1_000; ms += 100) {
      for (const { asset, loud } of world.overlay.sounds()) if (asset === id) loudest = Math.max(loudest, loud);
      await world.time.advance(100);
    }
    return `${Math.round(loudest * 100)}%`;
  },
  "Name tag": (world, { tag }) => {
    const shown = world.overlay.called("Name tag").flatMap(({ now }) => (now ? [`${now.texts.name}, ${now.texts.what}`] : []));
    const its = tag && `${tag.name}, ${tag.what}`;
    // Another's may be there still, beside one that has none.
    return its === null ? "none" : shown.includes(its) ? its : `${its}, and no tag shows that. Tags: ${shown.join(" · ") || "none"}`;
  },
};
Then("the animation {string} plays with:", async (world: World, name: string, { rows }: Under) => {
  const isIt = (play: Play): boolean => nameOf(play) === name;
  const ITS_TURN = 60_000;
  await world.time.sees(() => expect(world.overlay.since().map(nameOf), "what has played").toContain(name), 100, ITS_TURN);
  const play = world.overlay.since().findLast(isIt)!;
  await world.time.sees(
    () =>
      expect(
        world.overlay.shows().map((one) => one.play?.id),
        `"${name}" is there`,
      ).toContain(play.id),
    50,
    2_000,
  );
  const now: Under["rows"] = [];
  for (const { what = "", is = "" } of rows) {
    const says = OF_A_PLAY[what];
    if (!says) throw new Error(`Say what "${what}" of a play is, in steps/shared/plays-animation.ts. There are: ${Object.keys(OF_A_PLAY).join(" · ")}`);
    now.push({ what, is: await says(world, play, is) });
  }
  expect(now).toEqual(rows);
});
/** Of the last one that began. */
const isPlaying = (world: World): boolean => world.overlay.shows().some(({ play }) => play !== null && play.id === world.overlay.plays.at(-1)?.id);
Then("the music is lowered while it plays", async (world: World) => {
  expect(isPlaying(world), "it plays").toBe(true);
  expect((await world.music.state()).ducked, "the music is lowered").toBe(true);
});
Then("the music is as loud as before while it plays", async (world: World) => {
  expect(isPlaying(world), "it plays").toBe(true);
  let lowered = false;
  await world.time.sees(
    async () => {
      lowered ||= (await world.music.state()).ducked;
      expect(isPlaying(world), "it is still playing").toBe(false);
    },
    100,
    30_000,
  );
  expect(lowered, "the music was lowered").toBe(false);
});
When("I hide the animation {string}", async (world: World, name: string) => {
  const { id } = await theAnimation(world, name);
  await world.does((client) => client.request("animations.hide", { id }));
});
Then("the animation {string} plays its way out", (world: World, name: string) =>
  world.time.sees(() => expect(world.overlay.leftSince().map(nameOf), "what has begun its way out").toContain(name), 50, 2_000),
);
When("I refresh my overlay in OBS", (world: World) => world.overlay.refreshes());
