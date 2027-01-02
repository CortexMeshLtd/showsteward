/** My title, category, tags and labels, changed in ShowSteward's own window for them, and as Twitch has them. */
import { expect } from "vitest";
import { CONTENT_LABELS, type StreamInfoSaveParams } from "../../../../packages/protocol/src/index.js";
import { aSwitch, setting } from "../../run/by-name.js";
import { listed } from "../../run/fields.js";
import { at, type Under } from "../../run/steps.js";
import { isSentAs } from "../../run/twitch-sent.js";
import { refusedAs } from "../../run/twitch-world.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("core");

refusedAs("branded content was changed a moment ago", 409, "The branded content flag was changed too recently.");
refusedAs("there were too many changes in a short time", 429, "Too Many Requests");

const labelCalled = (words: string): string => {
  const found = CONTENT_LABELS.find(({ label }) => label === words);
  if (!found) throw new Error(`Twitch has no label "${words}". There are: ${CONTENT_LABELS.map(({ label }) => label).join(" · ")}`);
  return found.id;
};
// The pretend channel takes a title and a category; its labels are kept here, as Twitch keeps them.
isSentAs("PATCH /helix/channels", (world, { body }) => {
  const labels = (body.content_classification_labels ?? []) as { id: string; is_enabled: boolean }[];
  const off = new Set(labels.map(({ id }) => id));
  world.raids.labels = [...world.raids.labels.filter((id) => !off.has(id)), ...labels.flatMap(({ id, is_enabled }) => (is_enabled ? [id] : []))];
  return [{ what: "Stream info", is: JSON.stringify(body) }];
});

type Changes = StreamInfoSaveParams;
const IN_IT: Record<string, (is: string, world: World) => Changes> = {
  Title: (title) => ({ title }),
  Category: (is, world) => ({ categoryId: is === "none" ? "" : world.stats.categoryId(is) }),
  Tags: (is) => ({ tags: listed(is) }),
  "Content labels": (is) => ({ labels: Object.fromEntries(CONTENT_LABELS.map(({ id }) => [id, listed(is).map(labelCalled).includes(id)])) }),
};
When("I save the stream info, with:", async (world: World, { rows }: Under) => {
  const changes = rows.map(({ what = "", is = "" }) => {
    const change = IN_IT[what];
    if (!change) throw new Error(`Say what "${what}" of my stream is, in steps/show/stream-info.ts`);
    return change(is, world);
  });
  await world.does((client) => client.request("streamInfo.save", Object.assign({}, ...changes) as Changes));
  // Its window closes on that, with these words of its own.
  if (world.answered.length === 0) world.answered.push("Stream info updated");
});
const LABELS = (world: World): string => CONTENT_LABELS.flatMap(({ id, label }) => (world.raids.labels.includes(id) ? [label] : [])).join(", ");
Then("my stream on Twitch has:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const has: Record<string, string> = {
    Title: world.stats.state.title,
    Category: world.stats.state.category,
    Tags: world.raids.tags.join(", "),
    "Content labels": LABELS(world),
  };
  expect(rows.map(({ what = "" }) => ({ what, is: has[what] }))).toEqual(rows);
});

// ------------------------------------------------------------ !clip

const clip = async (world: World) => (await (await world.client()).request("builtinCommands.list", {})).commands.find(({ id }) => id === "clip")!;
aSwitch(
  "Also add a stream marker",
  async (client) => (await client.request("builtinCommands.list", {})).commands.find(({ id }) => id === "clip")!.alsoMarker,
  (client, alsoMarker) => client.request("builtinCommands.save", { id: "clip", alsoMarker }),
);
/** Mine and ShowSteward's have one name, and I am asked which to keep. */
setting("!clip", {
  get: async (world) => {
    const { clashes, enabled } = await clip(world);
    return clashes.length > 0 ? "both" : enabled ? "the built-in" : "mine";
  },
  set: async (world, whose) => {
    if (whose !== "the built-in" && whose !== "mine") throw new Error(`"!clip" is the built-in or mine, and never "${whose}"`);
    return (await world.client()).request("builtinCommands.resolveClash", { id: "clip", word: "clip", keep: whose === "mine" ? "mine" : "builtin" });
  },
});
