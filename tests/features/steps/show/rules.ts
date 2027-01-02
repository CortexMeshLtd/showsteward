/** Rules and a show: what starts one with a show or a part of it, the steps that move the show, and a part that runs a rule. */
import { expect } from "vitest";
import { defaultProgramStep, RUN_PROGRAM_ACTION, SHIELD_MODE_ACTION, SHOW_EVENTS } from "../../../../packages/protocol/src/index.js";
import { newThingId } from "../../../../apps/desktop/src/renderer/shows/show-things.js";
import { actionStep, aStep, aTrigger, stepOf } from "../../run/rules-world.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { aPartDoes, changeShow, showCalled, withPart } from "../shared/my-show.js";
import { activity } from "../shared/told.js";

const { When, Then } = at("core");

aTrigger(/^the part "(.+)" of "(.+)" starts$/, async (world, name, of) => {
  const { show } = await showCalled(world, of);
  const part = show.parts.find((one) => one.name === name);
  if (!part) throw new Error(`"${of}" has no part "${name}"`);
  return { triggers: [{ event: SHOW_EVENTS.partStarted, show: show.id, part: part.id }] };
});
/** Nothing else starts it: the part has "Run a command or a rule". */
aTrigger(/^the part "(.+)" runs it$/, (world, name) => ({
  triggers: [{ event: "manual.fired" }],
  once: ({ id }) =>
    changeShow(world, (show) =>
      withPart(show, name, (part) => ({
        ...part,
        things: [...part.things, { id: newThingId(), action: actionStep("rule.run", { rule: id, wait: true }) }],
      })),
    ),
}));

aStep(/^Run a command or a rule: "(.+)"$/, async (world, name) => actionStep("rule.run", { rule: (await world.rules.now(name)).id, wait: true }));
// By its name in the list of steps, as a part of a show has it: set as the page starts it.
aStep(/^Turn shield mode on or off$/, () => actionStep(SHIELD_MODE_ACTION, { to: "on" }));
aStep(/^Set the category to (.+)$/, (_world, category) => actionStep("twitch.set-category", { category }));

const MOVES = {
  "Start the show": "show.start",
  "Next part of the show": "show.next",
  "Back to the part before": "show.back",
  "End the show": "show.end",
} as const;
for (const [words, action] of Object.entries(MOVES)) aStep(new RegExp(`^${words}$`), () => actionStep(action, {}));

When("I add {string} to the part {string}", async (world: World, step: string, name: string) => {
  const thing = { id: newThingId(), action: await stepOf(world, step) };
  await changeShow(world, (show) => withPart(show, name, (part) => ({ ...part, things: [...part.things, thing] })));
});

Given("I have the rule {string}, which changes my title", (world: World, name: string) =>
  world.rules.have(name, { triggers: [{ event: "manual.fired" }], steps: [actionStep("twitch.set-title", { title: "Changed by a rule" })] }),
);
Then("the test lists the chat message, with a made-up clip link", (world: World) => {
  expect(world.rules.tested.filter((line) => line.includes("https://clips.twitch.tv/TestClip"))).toHaveLength(1);
});
Given("I have the rule {string}, which moves the show on and back in turn", (world: World, name: string) =>
  // A second between the two: the show takes no notice of one that comes sooner after another.
  world.rules.have(name, {
    steps: [actionStep(MOVES["Next part of the show"], {}), { type: "wait", ms: 1_000 }, actionStep(MOVES["Back to the part before"], {})],
  }),
);
When("the rule {string} runs {int} times within {time}", async (world: World, name: string, times: number, ms: number) => {
  for (let i = 0; i < times; i++) {
    await world.rules.run(name);
    await world.time.advance(Math.floor(ms / (times + 1)));
  }
});
Then("the show has moved {int} times", async (world: World, times: number) => {
  await world.time.settle();
  const moves = (await activity(world)).filter((line) => /^The show (?:moved on|went back) to /.test(line));
  expect(moves).toHaveLength(times);
});

// ------------------------------------------------------------ on a page

const Page = at("screen");
/** The menu that "Add a trigger" or "Add a step" opens: each under the heading it is under, with "New" beside those I haven't used. */
const areAmong = async (world: World, { rows }: Under): Promise<void> => {
  const all = await world.windows
    .front()
    .page.getByRole("menuitem")
    .filter({ visible: true })
    .evaluateAll((them) =>
      (
        them as unknown as {
          closest(selector: string): { getAttribute(name: string): string | null } | null;
          querySelector(selector: string): { innerText: string } | null;
        }[]
      ).map((el) => ({
        group: el.closest("[role=group]")?.getAttribute("aria-label") ?? "",
        choice: el.querySelector(".grow")?.innerText.trim() ?? "",
        mark: el.querySelector(".tag")?.innerText.trim() ?? "",
      })),
    );
  expect(rows.map((row) => all.find(({ choice }) => choice === row.choice) ?? { ...row, group: "", mark: "it isn't there" })).toEqual(rows);
};
Page.Then("the triggers to choose from have these among others:", areAmong);
Page.Then("the steps to choose from have these among others:", areAmong);
/** "Built in" on the Commands page, by what stands in each row. */
Page.Then("the built-in commands are:", async (world: World, { rows }: Under) => {
  const all = await world.windows
    .front()
    .page.locator("tr:has(select.bi-who)")
    .filter({ visible: true })
    .evaluateAll((them) =>
      (
        them as unknown as {
          querySelector(selector: string): { innerText: string; checked: boolean; selectedOptions: { text: string }[] } | null;
          querySelectorAll(selector: string): Iterable<{ innerText: string }>;
        }[]
      ).map((row) => {
        const others = [...row.querySelectorAll(".cmd-alias")].map((el) => el.innerText.trim()).join(", ");
        return {
          command: `${row.querySelector(".cmd-name")!.innerText.trim()}${others && ` (also ${others})`}`,
          switched: row.querySelector("input[type=checkbox]")!.checked ? "on" : "off",
          "who can use it": row.querySelector("select.bi-who")!.selectedOptions[0]!.text.trim(),
          cooldown: row.querySelector(".cmd-cooldown")!.innerText.trim(),
        };
      }),
    );
  expect(all).toEqual(rows);
});

// ------------------------------------------------------------ what a part did, and never does twice

/** Of what can't be taken back: how many there have been, where each is done. */
const DONE: Record<string, (world: World) => number | Promise<number>> = {
  "Start a poll": ({ polls }) => polls.polls.length,
  "Make a clip": ({ onTwitch }) => onTwitch.clips.length,
  "Shout out a channel": ({ onTwitch }) => onTwitch.shoutouts.filter(({ byShowSteward }) => byShowSteward).length,
  "Add to a counter": async (world) => {
    const { counters } = await (await world.client()).request("counters.list", {});
    return counters.reduce((all, { value }) => all + value, 0);
  },
  "Post to Discord": ({ discord }) => discord.posts().length,
  "Run a program": ({ programs }) => programs.started.length,
};
Then("ShowSteward has done these:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const now: string[] = [];
  for (const { what = "" } of rows) {
    const done = DONE[what];
    if (!done) throw new Error(`Say where "${what}" is seen, in steps/show/rules.ts`);
    now.push(`${what}: ${await done(world)}`);
  }
  const wanted = rows.map(({ what, times }) => `${what}: ${times}`);
  if (now.join() !== wanted.join()) throw new Error(`ShowSteward has done these:\n  ${now.join("\n  ")}`);
});
Then("the playlist {string} plays", async (world: World, name: string) => {
  await world.time.settle();
  const { playlist, status } = await world.music.state();
  expect({ playlist: playlist?.name, status }).toEqual({ playlist: name, status: "playing" });
});
aPartDoes("Music", async (world, is) => {
  if (is === "Stop") return actionStep("music.control", { do: "pause" });
  // A playlist that plays has a song in it.
  const client = await world.client();
  const { playlists } = await client.request("music.getPlaylists", {});
  const mine = playlists.find((one) => one.name === is);
  const id = mine?.id ?? (await world.music.playlist(is, [`A song of ${is}`]));
  if (mine?.count === 0) await client.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: [await world.music.key(`A song of ${is}`)] } });
  return actionStep("music.play", { playlist: id, when: "now" });
});
aPartDoes("Run a program", async (world, name) => {
  const file = await (await world.disk()).write(`C:\\Tools\\${name}`, "a program");
  const { path } = await (await world.client()).request("programs.allow", { path: file });
  return actionStep(RUN_PROGRAM_ACTION, { ...defaultProgramStep(), program: path });
});
Given("the file {string} is damaged", async (world: World, name: string) => {
  if (world.isRunning) await world.closeShowSteward();
  await world.damageKept(name);
});
