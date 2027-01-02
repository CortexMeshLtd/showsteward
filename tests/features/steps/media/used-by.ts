/** What can use a file of mine, each by the page that puts it there. */
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { builtInThemeParts, type Asset, type HtmlAnimation } from "../../../../packages/protocol/src/index.js";
import { documentOf, haveAnimation } from "../../run/my-animations.js";
import { myFile } from "../../run/my-files.js";
import { Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { rewardCalled, haveReward } from "../shared/rewards.js";

const inTheWidget = async (world: World, file: Asset): Promise<{ layout: string; id: string }> => {
  const { defaultLayout: layout } = await (await world.client()).request("overlayLayouts.get", {});
  const { widget } = await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "image", props: { asset: file.id } } }));
  return { layout, id: widget.id };
};
const picture = ({ id }: Asset): string => `<img src="${id}" alt="">`;
const USES: Record<string, (world: World, file: Asset) => Promise<unknown>> = {
  "an alert": (world, { id: asset }) =>
    world.puts((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS.follow, sound: { source: "file", asset } } })),
  "a command": (world, { name }) => world.commands.have("!party", [{ what: "Sound", is: name }]),
  "a channel point reward": async (world, { id: asset }) => {
    await haveReward(world, "Dance");
    const { id } = await rewardCalled(world, "Dance");
    const plays = { type: "action" as const, action: "sound.play", params: { sound: { source: "file", asset }, volume: 1 } };
    await world.rules.have("Dance", { triggers: [{ event: "twitch.reward.redeemed", reward: { id } }], steps: [plays] }, "reward");
  },
  "a theme": (world, { id: asset, name, bytes, width, height, addedAt }) =>
    world.puts((client) =>
      client.request("overlayThemes.create", {
        ...{ name: "Autumn", from: { kind: "built-in", id: "marquee" } },
        look: { parts: builtInThemeParts("marquee"), picture: { asset, name, format: "png", bytes, width, height, added: addedAt! }, font: null },
      }),
    ),
  "a widget on my overlay": inTheWidget,
  "a profile that isn't in use": async (world, file) => {
    const { layout, id } = await inTheWidget(world, file);
    // A new one is a copy of the one in use, which stays in use. Then this one goes on without it.
    await world.puts((client) => client.request("profiles.create", { name: "Minecraft" }));
    await world.puts((client) => client.request("overlayLayout.remove", { layout, id }));
  },
  "what I typed in an animation and didn't save": async (world, file) => {
    const { id, updatedAt } = await haveAnimation(world, "Party");
    const document = (await documentOf(world, "Party")) as HtmlAnimation;
    const draft = { html: picture(file), css: document.css, document, madeFrom: updatedAt! };
    await world.puts((client) => client.request("animationHistory.keepDraft", { id, draft }));
  },
  "an earlier version of an animation": async (world, file) => {
    await haveAnimation(world, "Party", [{ what: "Files", is: file.name }]);
    const document = (await documentOf(world, "Party")) as HtmlAnimation;
    await world.puts((client) => client.request("animations.save", { document: { ...document, html: "<p>Nothing to see</p>" } }));
  },
};
Given("the file {string} is used by {string}", async (world: World, name: string, what: string) => {
  const uses = USES[what];
  if (!uses) throw new Error(`Say how ${what} uses a file, in steps/media/used-by.ts. There are: ${Object.keys(USES).join(" · ")}`);
  await uses(world, await myFile(world, name));
  await world.time.settle();
});
