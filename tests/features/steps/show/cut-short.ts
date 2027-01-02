/** What comes in between while a show or a stream runs: ShowSteward closed in the middle of a part, everything out of reach, the chat timers paused. */
import { at, Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { getsTo, runs } from "../shared/my-show.js";

const Core = at("core");

/** Twitch hasn't answered that message yet: ShowSteward can't know whether it was posted. */
Core.Given("I closed ShowSteward while the part {string} was saying {string}", async (world: World, name: string, words: string) => {
  const client = await world.client();
  await getsTo(world, "Starting soon");
  world.onTwitch.takesNext("POST /helix/chat/messages", "doesn't answer");
  const { show, part } = await runs(world);
  await client.request("shows.goTo", { from: "dashboard", in: part.id, to: show.parts.find((one) => one.name === name)!.id });
  await world.time.sees(() => {
    const sent = world.onTwitch.sent.flatMap(({ rows }) => rows.filter(({ what }) => what === "Message").map(({ is }) => [is].flat()[0]));
    if (sent.at(-1) !== words) throw new Error(`It says: ${sent.join(" · ") || "nothing"}`);
  }, 100);
  await world.closeShowSteward();
});
Given("only OBS can say that I am live", async (world: World) => {
  await world.onTwitch.leavesOpenWhetherLive();
  await world.obs.does((obs) => obs.setStreaming(true));
});
When("OBS and Twitch can't be reached for {time}", async (world: World, ms: number) => {
  await world.obs.losesTouch();
  await world.onTwitch.isAway();
  await world.time.advance(ms);
  await world.onTwitch.answersAgain();
  await world.obs.isBack();
});
/** What pauses them is the panic button. Here with nothing on but that, the rest being another story. */
When("I pause the chat timers", async (world: World) => {
  const client = await world.client();
  const { settings } = await client.request("panic.get", {});
  const steps = [...settings.steps.map((step) => ({ ...step, on: false })), { id: "x-timers", kind: "pause-timers" as const, on: true }];
  await client.request("panic.saveSettings", { settings: { ...settings, steps } });
  await world.does((client) => client.request("panic.press", { from: "dashboard" }));
  await world.time.sees(async () => {
    const { phase } = await client.request("panic.get", {});
    if (phase !== "on") throw new Error(`The panic button is ${phase}`);
  }, 100);
});
