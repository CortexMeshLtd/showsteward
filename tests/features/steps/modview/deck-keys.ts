/** The buttons of my phone's deck, by the key a moderator's page presses each with. */
import type { World } from "../../run/world.js";

export async function deckButtons(world: World): Promise<{ label: string; key: string }[]> {
  const { deckKey } = await import("../../../../packages/core/src/modview/desk.js");
  const { phone } = await (await world.client()).request("deck.get", {});
  return phone.pages.flatMap((page) =>
    page.buttons.flatMap((button, slot) => (button ? [{ label: button.label, key: deckKey("phone", page.id, slot, button) }] : [])),
  );
}
export async function deckButtonKey(world: World, name: string): Promise<string> {
  const all = await deckButtons(world);
  const words = await world.decks.phone.wordsOn(name);
  const found = all.find(({ label }) => label === name || label === words);
  if (!found) throw new Error(`My phone's deck has no button "${name}". There are: ${all.map(({ label }) => label).join(" · ") || "none"}`);
  return found.key;
}
