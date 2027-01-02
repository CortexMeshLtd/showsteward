/** Opening ShowSteward while something of it is there already (run/opened-twice.ts). */
import { expect } from "vitest";
import { buttonWhile } from "../../run/by-name.js";
import type { Running } from "../../run/opened-twice.js";
import { at, Given, Then, When, word } from "../../run/steps.js";
import { alsoAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const Core = at("core");
const Page = at("screen");

// ------------------------------------------------------------ a copy that is stuck

Core.Given("ShowSteward is open and doesn't answer", async (world: World) => {
  await world.program.open("dashboard");
  await world.program.rests();
  await world.openedTwice.isStuck();
});
Page.Given("ShowSteward is open and doesn't answer", async (world: World) => {
  await world.windows.show("dashboard");
  await world.openedTwice.isStuck();
});
Given("Windows won't let it be closed", (world: World) => void (world.openedTwice.staysWhateverIDo = true));
/** The small window of the copy I have just opened. */
const BUTTONS = { "Bring it to the front": "front", "It isn't responding": "not-responding", "Restart ShowSteward": "restart", "Close this": "close" } as const;
alsoAsked((world) =>
  Promise.resolve(
    world.openedTwice.isAsking
      ? [
          {
            asks: "ShowSteward is already running",
            answers: Object.fromEntries(Object.entries(BUTTONS).map(([words, choice]) => [words, () => world.openedTwice.press(choice)])),
          },
        ]
      : [],
  ),
);
for (const [words, choice] of Object.entries(BUTTONS))
  buttonWhile(
    words,
    (world) => Promise.resolve(world.openedTwice.isAsking),
    (world) => world.openedTwice.press(choice),
  );
Core.When("I press nothing", (world: World) => world.time.advance(10_000));
When("the stuck copy answers after all", async (world: World) => {
  world.openedTwice.answersAfterAll();
  await world.time.advance(2_000);
});
/** The new one waits for Windows to end it. */
When("the stuck copy still doesn't answer", (world: World) => world.time.advance(6_000));
Core.Then("the dashboard is the one that was open", async (world: World) => {
  expect({ left: world.openedTwice.left, startedAgain: world.openedTwice.startedAgain }).toEqual({ left: true, startedAgain: false });
  expect(await world.program.isOpen("dashboard")).toBe(true);
  expect(world.program.opened).toEqual([]);
});
Page.Then("the dashboard is the one that was open", async (world: World) => {
  await world.time.settle();
  expect({ left: world.openedTwice.left, startedAgain: world.openedTwice.startedAgain }).toEqual({ left: true, startedAgain: false });
  expect(world.windows.at("second-copy")).toBeNull();
  expect(world.windows.at("dashboard")).not.toBeNull();
});
Core.Then("the dashboard is a new one", async (world: World) => {
  expect({ left: world.openedTwice.left, startedAgain: world.openedTwice.startedAgain }).toEqual({ left: true, startedAgain: true });
  expect(await world.program.isOpen("dashboard")).toBe(true);
  expect(world.program.opened).toEqual(["dashboard"]);
});

// ------------------------------------------------------------ a background service that is there

const RUNNING: Record<string, Running> = {
  "nothing of ShowSteward": "nothing",
  "the same version": "the same version",
  "an older version": "an older version",
  "an older version that won't stop": "an older version that won't stop",
};
word("running", RUNNING);
Core.Given("{running} runs in the background", (world: World, what: Running) => world.openedTwice.runsInTheBackground(what));
const runs = async (world: World): Promise<{ how: string | null; version: string }> => ({
  how: world.openedTwice.how,
  version: (await (await world.client()).request("app.getStatus", {})).versions.app,
});
const NOW = "0.0.0-test";
Then("a new background service starts", async (world: World) => expect(await runs(world)).toEqual({ how: "started", version: NOW }));
Then("the dashboard uses the one that runs, and no other starts", async (world: World) => expect(await runs(world)).toEqual({ how: "found", version: NOW }));
Then("the older one stops, and a new background service starts", async (world: World) => expect(await runs(world)).toEqual({ how: "restarted", version: NOW }));
Then("I am told to choose {string} from the ShowSteward icon in the system tray, then open ShowSteward again", (world: World, choice: string) => {
  expect(world.answered.join(" ")).toContain(`Choose ${choice} from the ShowSteward icon in the system tray`);
  expect(world.answered.join(" ")).toContain("then open ShowSteward again");
  expect(world.openedTwice.how).toBeNull();
});
