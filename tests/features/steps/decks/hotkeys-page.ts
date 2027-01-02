/** The Hotkeys page, and what my computer lets ShowSteward have (run/decks.ts). */
import { ADDABLE_WIDGET_TYPES } from "../../../../packages/protocol/src/index.js";
import { kindNames } from "../../run/overlay-page.js";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

Page.When("I add the hotkey {string} on the keys {string}", async (world: World, what: string, keys: string) => {
  const page = world.windows.front();
  // The question what it is to do may be open already.
  if ((await page.page.getByLabel("What should it do?").count()) === 0) await page.press("Add a hotkey for a command, effect or rule");
  await page.set("What should it do?", what);
  await page.press("Next: press the keys");
  await page.key(keys);
});
Given("another program has the keys {string}", (world: World, keys: string) => world.decks.keyboard.otherProgramHas(keys, true));
Page.When("no other program has the keys {string}", (world: World, keys: string) => world.decks.keyboard.otherProgramHas(keys, false));
Given("my computer lets no program have hotkeys", (world: World) => void (world.decks.keyboard.letsNone = true));

/** The keyboard layout decides that, and a browser says it of the key as Alt Gr is held. */
Page.Given("on my keyboard, {string} types {string}", (world: World, keys: string, types: string) => {
  const letter = /^Ctrl \+ Alt \+ ([A-Z])$/.exec(keys)?.[1];
  if (!letter) throw new Error(`Only Ctrl + Alt and a letter types something, and "${keys}" isn't that`);
  return world.windows.front().page.evaluate(
    ([code, typed]) => {
      interface Key {
        code: string;
        ctrlKey: boolean;
        altKey: boolean;
      }
      const page = globalThis as unknown as { addEventListener: (type: string, listener: (event: Key) => void, first: boolean) => void };
      page.addEventListener(
        "keydown",
        (event) => {
          if (event.code !== code || !event.ctrlKey || !event.altKey) return;
          Object.defineProperty(event, "key", { value: typed });
          Object.defineProperty(event, "getModifierState", { value: () => true });
        },
        true,
      );
    },
    [`Key${letter}`, types] as const,
  );
});

Given("{string} is in the layout {string}", async (world: World, name: string, layout: string) => {
  const type = ADDABLE_WIDGET_TYPES.find((it) => kindNames(it).includes(name));
  if (!type) throw new Error(`There is no widget "${name}" to add`);
  // The layout on every scene.
  const client = await world.client();
  const main = (await client.request("overlayLayout.get", { layout: await world.overlay.layoutCalled(layout) })).layout;
  if (!main.widgets.some((widget) => widget.type === type)) await world.overlay.hasWidget(type);
});
/** On a counter's own page, which has other things called the same. */
at("screen").Then("the hotkey {string} says {string}", async (world: World, name: string, words: string) => {
  const screen = world.windows.front();
  await screen.says(words, screen.page.locator("[data-hotkey]").filter({ has: screen.page.getByText(name, { exact: true }) }));
});
