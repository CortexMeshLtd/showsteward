/** What my assistant changes in my overlay: its layouts, their widgets and the theme, and which layout a scene has. */
import { ADDABLE_WIDGET_TYPES } from "../../../../packages/protocol/src/index.js";
import { asksTo } from "../../run/assistant-asks.js";
import { layoutNamed } from "../shared/layouts.js";
import { themeCalled } from "../shared/themes.js";

const quoted = (words: string): string[] => [...words.matchAll(/"([^"]*)"/g)].map(([, one]) => one!);

asksTo(/^Create the overlay layout "(.+)"$/, "create_overlay_layout", (_world, _rows, name) => ({ args: { name } }));
asksTo(/^Add an? (.+) to "(.+)"$/, "add_overlay_widget", (_world, _rows, what, layout) => {
  const type = ADDABLE_WIDGET_TYPES.find((one) => one === what.replaceAll(" ", "-"));
  if (!type) throw new Error(`Say what kind of widget "${what}" is`);
  return { args: { layout, type } };
});
asksTo(/^Switch the overlay theme to "(.+)"$/, "set_overlay_theme", async (world, _rows, name) => ({ args: { theme: await themeCalled(world, name) } }));
asksTo(/^Show "([^"]+)" in (".+")$/, "add_overlay_to_obs", (_world, _rows, layout, scenes) => ({ args: { layout, scenes: quoted(scenes) } }));
asksTo(/^Take the ShowSteward overlay out of (".+") in OBS$/, "remove_overlay_from_obs", (_world, _rows, scenes) => ({ args: { scenes: quoted(scenes) } }));
asksTo(/^Change the text in "(.+)" to "(.+)"$/, "change_overlay_widget", async (world, _rows, layout, text) => {
  const { id } = await layoutNamed(world, layout);
  const { widgets } = (await (await world.client()).request("overlayLayout.get", { layout: id })).layout;
  const widget = widgets.find(({ type }) => type === "text-label");
  if (!widget) throw new Error(`"${layout}" has no text`);
  return { args: { layout, widget: widget.id, settings: { text } } };
});
