/** What the widgets of a story show of my stream: whatever has to happen for it, before it is looked at. */
import { expect } from "vitest";
import { addDays, instantOf, wallTime } from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { PEOPLE, personCalled } from "../../run/people.js";
import { justBefore, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { choose } from "../chat/messages.js";
import { gives } from "../shared/coins.js";
import { haveGiveaway } from "../shared/giveaways.js";
import { putOn } from "../shared/music.js";
import { goalIsThere, widgetsAreThere } from "../shared/own-html.js";
import { follows } from "../shared/stream.js";
import { topOfTrain, trainStarts } from "../shared/support.js";
import { haveWheel, wheelCalled } from "../shared/wheels.js";
import { haveSound } from "../shared/sounds.js";
import { onMyOverlay, widgetsOf } from "../shared/widgets.js";
import { putsThere } from "../shared/on-stream.js";

const Kettle = PEOPLE.Kettle_Kat!;
const ZONE = "Europe/London";
/** Viewers have points, and play for them, only while those are on. */
const playsFor = (world: World): Promise<unknown> => world.puts((client) => client.request("points.save", { on: true }));
/** The end credits, as they are set. */
async function theCredits(world: World): Promise<{ layout: string; id: string; props: Record<string, unknown> }> {
  await widgetsAreThere(world);
  const { layout, id } = await onMyOverlay(world, "End credits");
  return { layout, id, props: (await widgetsOf(world, layout)).find((one) => one.id === id)!.props };
}
const setsCredits = async (world: World, props: Record<string, unknown>): Promise<void> => {
  const { layout, id } = await theCredits(world);
  await world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props, merge: true }));
};
const MINUTES: Readonly<Record<string, number>> = { "30 seconds": 30, "1 minute": 60, "2 minutes": 120 };
setting("How fast", {
  get: async (world) => {
    const { props } = await theCredits(world);
    return Object.keys(MINUTES).find((words) => MINUTES[words] === props.speed) ?? "By itself";
  },
  set: (world, words) => setsCredits(world, { speed: MINUTES[words] ?? "auto" }),
});
setting("Go round again", {
  get: async (world) => ((await theCredits(world)).props.loop === true ? "on" : "off"),
  set: (world, to) => setsCredits(world, { loop: to === "on" }),
});
/** By widget, with the words it is to show: "Which map?, The desert, The castle". */
const COMES: Readonly<Record<string, (world: World, words: readonly string[]) => Promise<unknown>>> = {
  "Event list": (world) => follows(world, Kettle),
  Leaderboard: async (world) => {
    await playsFor(world);
    await gives(world, Kettle, 9, "Coins");
    await world.time.sees(() => expect(world.overlay.called("Leaderboard")[0]?.lines, "who is in it").toHaveLength(1));
  },
  "Now playing": (world, [song]) => putOn(world, song!),
  Text: async (world, [text]) => {
    const { layout, id } = await onMyOverlay(world, "Text");
    return world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props: { text }, merge: true }));
  },
  Poll: async (world, [title, ...choices]) => {
    await world.polls.isHeard();
    world.polls.startsPoll(title!, choices.length > 0 ? choices : ["Yes", "No"]);
  },
  Prediction: async (world, [title, ...outcomes]) => {
    await world.polls.isHeard();
    world.polls.startsPrediction(title!, outcomes.length > 0 ? outcomes : ["Yes", "No"]);
  },
  "Hype train bar": (world) => {
    topOfTrain(world, [{ who: Kettle, gave: "bits" }]);
    return trainStarts(world);
  },
  "Chat highlight": async (world, [said]) => {
    await world.says(Kettle, said!.replace(/^Kettle_Kat:? /, ""));
    await choose(world, "Show on stream", Kettle);
  },
  "Giveaway card": async (world, [prize]) => {
    const { id } = await haveGiveaway(world, prize!);
    await world.puts((client) => client.request("giveaways.run", { id }));
  },
  "Heist card": async (world) => {
    // Viewers play while I am live.
    await world.goLive();
    await playsFor(world);
    const { settings } = await (await world.client()).request("games.get", {});
    await world.puts((client) => client.request("games.save", { settings: { ...settings, heist: { ...settings.heist, on: true } } }));
    await gives(world, Kettle, 100, "Coins");
    await world.says(Kettle, "!heist 100");
  },
  Wheel: async (world, [choice]) => {
    await haveWheel(world, "What next", [{ what: "Choices", is: `${choice!}, Rookwood` }]);
    const { wheel } = await wheelCalled(world, "What next");
    await world.puts((client) => client.request("wheels.spin", { id: wheel.id, from: "dashboard" }));
  },
  "Next stream": async (world, [, clock, title]) => {
    const today = wallTime(world.time.now(), ZONE).date;
    world.schedule.it.put({ startsAt: instantOf(addDays(today, 1), clock!, ZONE), weekly: false, title: title!, minutes: 180, category: null });
    expect(await world.time.during((await world.client()).request("schedule.refresh", {}), 50)).toMatchObject({ ok: true });
  },
  // They roll from when they come on, so whoever is in them was here before.
  "End credits": async (world, names) => {
    // Only who is there while I am live is in them.
    await world.goLive();
    for (const name of names) await follows(world, personCalled(name));
    // They are told of new people once a second.
    await world.time.advance(1_500);
    const { layout, id, props } = await theCredits(world);
    await world.puts((client) => client.request("overlayLayout.remove", { layout, id }));
    await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "end-credits", props } }));
  },
  Chat: (world, [said]) => world.says(Kettle, said!.replace(/^Kettle_Kat:? /, "")),
  Sounds: async (world, [name]) => {
    // Viewers play them while I am live.
    await world.goLive();
    await haveSound(world, name!, [{ what: "File", is: `${name!.slice(1)}.mp4, a video` }]);
    await world.says(Kettle, name!);
  },
  "Emote wall": (world, [emote]) => world.says(Kettle, emote!),
};
async function comes(world: World, name: string, words: string): Promise<void> {
  const come = COMES[name];
  if (!come) throw new Error(`Say what makes "${name}" show anything, in steps/looks/what-comes.ts`);
  await widgetsAreThere(world);
  await come(world, words.split(name === "Leaderboard" ? "\n" : ", "));
  await world.time.settle();
}

When("{string} comes on stream with {string}", comes);
/** The same as something that is so already: only in the stories about HTML of mine, whose widgets I named there. */
const SAYS = /^on stream, "(.*)" says "(.*)"$/;
justBefore(SAYS, async (world) => {
  const text = world.story.find((one) => SAYS.test(one));
  if (!text || !world.story.includes('I press "Look closer"') || !world.story.some((one) => one.includes("has my own HTML for"))) return;
  const [, name = "", words = ""] = SAYS.exec(text)!;
  if (name in COMES) await comes(world, name, words);
});

const CREDITS: Readonly<Record<string, { goesOn: string; says: "last" | "first" }>> = {
  "the last card": { goesOn: "over", says: "last" },
  "the first line": { goesOn: "rolling", says: "first" },
};
/** Only the last card is on show once they are over; from the top, their first line is. */
Then('on stream, "End credits" has {string}', async (world: World, what: string) => {
  const looked = CREDITS[what];
  if (!looked) throw new Error(`Say what "${what}" of the end credits is, in steps/looks/what-comes.ts`);
  await world.time.settle();
  const [one] = world.overlay.called("End credits");
  expect(one?.now?.classes ?? [], "what goes on with the end credits").toContain(looked.goesOn);
  expect(one!.now!.texts[looked.says], `the words of ${what}`).not.toBe("");
});

// ------------------------------------------------------------ so before the story

/** The Nether fund, with £35 of its £100. */
putsThere("Goal bar", goalIsThere);
putsThere("Event list", async (world, words) => {
  const [, name] = /^(\S+) followed$/.exec(words) ?? [];
  if (!name) throw new Error(`Say how "${words}" comes into the event list, in steps/looks/what-comes.ts`);
  await follows(world, personCalled(name));
});
putsThere("Leaderboard", async (world, _words, rows) => {
  // In words, it came just before.
  if (rows.length === 0) return;
  await playsFor(world);
  for (const { name = "", amount = "" } of rows) {
    const [, count, coins = "Coins"] = /^([\d,]+)(?: (.+))?$/.exec(amount)!;
    await gives(world, personCalled(name), Number(count!.replaceAll(",", "")), coins);
  }
  await world.time.sees(() => expect(world.overlay.called("Leaderboard")[0]?.lines, "who is in it").toHaveLength(rows.length));
  // What came in with them has come to rest.
  await world.time.advance(2_000);
});
