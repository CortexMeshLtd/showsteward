/** My web deck's own page, open on my phone, my tablet or something else (run/deck-page.ts). What it shows is in steps/decks. */
import { UPRIGHT, type Size } from "../../run/deck-page.js";
import type { WebDeck } from "../../run/decks.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, When } = at("screen");

const open = async (world: World, device: WebDeck, size?: Size): Promise<void> => {
  await device.isMine();
  await world.deckPage.open(device, size);
};
Given("my web deck is open", (world: World) => open(world, world.decks.phone));
When("I open my web deck", (world: World) => open(world, world.decks.phone));
Given("my web deck is open on my phone", (world: World) => open(world, world.decks.phone));
Given("my web deck is open on my tablet", (world: World) => open(world, world.decks.tablet));

const on = ({ width, height }: Size): Size => ({ width: height, height: width });
const SCREENS: Record<string, (world: World) => [WebDeck, Size]> = {
  "a phone": ({ decks }) => [decks.phone, UPRIGHT.phone],
  "a phone on its side": ({ decks }) => [decks.phone, on(UPRIGHT.phone)],
  "a tablet on its side": ({ decks }) => [decks.tablet, UPRIGHT.tablet],
  "a tablet held upright": ({ decks }) => [decks.tablet, on(UPRIGHT.tablet)],
  "a computer's browser window as wide as a tablet": ({ decks }) => [decks.device("Windows PC · Chrome"), { width: 1200, height: 800 }],
};
When("I open my web deck on {string}", (world: World, screen: string) => {
  const [device, size] = SCREENS[screen]?.(world) ?? [];
  if (!device) throw new Error(`Say what "${screen}" is, in steps/decks/deck-page.ts`);
  return open(world, device, size);
});
