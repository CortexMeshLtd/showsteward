/** Which widgets the layout has that viewers see now. */
import { expect } from "vitest";
import { ADDABLE_WIDGET_TYPES, OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { kindNames } from "../../run/overlay-page.js";
import { Given, Then, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const typeOf = (name: string): (typeof ADDABLE_WIDGET_TYPES)[number] => {
  const type = ADDABLE_WIDGET_TYPES.find((one) => kindNames(one).includes(name));
  if (!type) throw new Error(`There is no widget "${name}"`);
  return type;
};
/** The one every scene has is on air. */
const inLayoutOnAir = async (world: World, name: string, is: boolean): Promise<void> => {
  const type = typeOf(name);
  if (is) await world.overlay.hasWidget(type);
  else {
    const client = await world.client();
    const layout = (await client.request("overlayLayouts.get", {})).defaultLayout;
    const { widgets } = await client.request("overlayWidgets.list", { layout });
    for (const { id } of widgets.filter((one) => one.type === type)) await world.puts((core) => core.request("overlayLayout.remove", { layout, id }));
  }
  await world.overlay.ready();
};
word("isIn", { "is in": true, "isn't in": false });
Given("{string} {isIn} the layout on air", (world: World, name: string, is: boolean) => inLayoutOnAir(world, name, is));
Given("these widgets are on my overlay:", async (world: World, { rows }: Under) => {
  for (const { widget = "" } of rows) await inLayoutOnAir(world, widget, true);
});
Then("on stream, these are drawn in {string}:", async (world: World, theme: string, { rows }: Under) => {
  const { id } = OVERLAY_THEMES.find(({ name }) => name === theme)!;
  await world.time.sees(
    () => {
      const from = (widget: string): string => world.overlay.called(widget)[0]?.from ?? "not on stream";
      expect(rows.map(({ widget = "" }) => ({ widget, from: from(widget) }))).toEqual(rows.map(({ widget }) => ({ widget, from: id })));
      return Promise.resolve();
    },
    100,
    5_000,
  );
});
