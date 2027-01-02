/** Countdowns on my overlay: started, stopped, and what comes of one at zero. */
import { aTrigger } from "../../run/rules-world.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import { seenNow } from "../../run/seeing.js";
import type { World } from "../../run/world.js";
import { msOf } from "./words.js";

/** What its page calls each setting. */
const SETTINGS: Readonly<Record<string, string>> = { "At zero, show": "doneText", Label: "label" };
const layoutOf = async (world: World): Promise<string> => (await (await world.client()).request("overlayLayouts.get", {})).defaultLayout;
async function countdown(world: World, label: string): Promise<{ layout: string; id: string } | undefined> {
  const layout = await layoutOf(world);
  const { widgets } = await (await world.client()).request("overlayWidgets.list", { layout });
  const found = widgets.find(({ type, props }) => type === "countdown" && props.label === label);
  return found && { layout, id: found.id };
}
async function theOne(world: World, label: string): Promise<{ layout: string; id: string }> {
  const found = await countdown(world, label);
  if (!found) throw new Error(`I have no countdown "${label}"`);
  return found;
}
async function has(world: World, label: string, rows: Under["rows"] = []): Promise<void> {
  await world.overlay.ready();
  const layout = await layoutOf(world);
  const props: Record<string, string> = { label };
  for (const { what = "", is = "" } of rows) {
    if (!(what in SETTINGS)) throw new Error(`Say what "${what}" of a countdown is, in steps/shared/countdowns.ts`);
    props[SETTINGS[what]!] = is;
  }
  const there = await countdown(world, label);
  const id = there?.id ?? (await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "countdown" } }))).widget.id;
  await world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props, merge: true }));
}
Given("I have the countdown {string} on my overlay", (world: World, label: string) => has(world, label));
Given("I have the countdown {string}, with:", (world: World, label: string, { rows }: Under) => has(world, label, rows));

const runs = async (world: World, label: string, seconds: number | null): Promise<void> => {
  const it = await theOne(world, label);
  await world.does((client) => client.request("overlayWidgets.setCountdown", { ...it, seconds }));
};
When("I start the countdown {string} for {string}", (world: World, label: string, time: string) => runs(world, label, msOf(time) / 1_000));
export const stopsCountdown = (world: World, label: string): Promise<void> => runs(world, label, null);

/** Its words at zero, or 00:00; and no time left on it. */
Then("the countdown {string} has reached zero", async (world: World, label: string) => {
  await world.time.sees(
    async () => {
      const one = (await seenNow(world)).find(({ names }) => names.includes(label));
      if (!one) throw new Error(`The countdown "${label}" isn't on stream`);
      if (!/\b00:00$/.test(one.words.trim())) throw new Error(`The countdown "${label}" says "${one.words}"`);
    },
    100,
    2_000,
  );
});

aTrigger(/^"(.+)" reaches zero$/, async (world, label) => ({
  triggers: [{ event: "overlay.countdown.finished" }],
  checks: [{ kind: "field", field: "widget", equals: (await theOne(world, label)).id }],
}));
