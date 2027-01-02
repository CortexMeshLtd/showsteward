/** The Chat on my overlay: the badges and pictures in its lines, as the real page draws them (@real-overlay). */
import { CHAT_BURST } from "../../../../apps/desktop/src/renderer/overlays/layout-test-format.js";
import { PRETEND_PEOPLE } from "../../../../packages/core/src/rehearsal/audience.js";
import type { LooksLike } from "../../run/overlay-in-page.mjs";
import type { Line, OnShow } from "../../run/overlay-page.js";
import { aColumn } from "../../run/seeing.js";
import { Given, When } from "../../run/steps.js";
import { cameFrom } from "../../run/twitch-pictures.js";
import type { World } from "../../run/world.js";

Given("Twitch's badge pictures can load", (world: World) => void (world.onTwitch.pictures.away = false));
Given("Twitch's badge pictures can't load", (world: World) => void (world.onTwitch.pictures.away = true));
/** What "Chat burst" in the Test menu sends. */
When("the lines of {string} come into the overlay's chat", async (world: World, name: string) => {
  if (name !== "Chat burst") throw new Error(`Say what lines "${name}" sends, in steps/overlays/chat.ts`);
  await world.does((client) => client.request("overlayPreview.sendChat", { lines: CHAT_BURST.map((line) => ({ ...line, badges: line.badges ?? [] })) }));
});

// ------------------------------------------------------------ what is in a line

const PICTURES: readonly [RegExp, string][] = [
  [/\/badges\/v1\/mine-subscriber\//, "my channel's subscriber badge"],
  [/\/badges\/v1\/twitch-vip\//, "Twitch's VIP badge"],
  [/\/badges\/v1\/twitch-moderator\//, "Twitch's moderator badge"],
  [/\/actions\/cheer\//, "the cheer's picture"],
];
const pictureOf = (bytes: string): string => {
  if (bytes === "") return "a broken picture";
  const from = cameFrom(`base64,${bytes}`);
  return PICTURES.find(([where]) => where.test(from))?.[1] ?? `a picture from ${from}`;
};
/** This part of the line on the real page: they stand there in the same order. */
async function partsOf(world: World, line: Line, { lines = [] }: Partial<OnShow>, selector: string): Promise<LooksLike["parts"]> {
  const all = await world.realOverlay.looksLike(`.line ${selector}`);
  if (all.length !== lines.length) throw new Error(`The chat has ${lines.length} lines, and its page shows ${all.length}`);
  return all[lines.indexOf(line)]!.parts;
}
aColumn(
  "badge",
  async (line, seen, world) => {
    // The last is the name itself.
    const badges = (await partsOf(world, line, seen, ".name")).filter(({ words, picture }) => picture !== undefined || words.trim() !== "").slice(0, -1);
    return badges.map(({ words, picture }) => (picture === undefined ? `the word "${words}"` : pictureOf(picture))).join(" and ") || "none";
  },
  "chat",
);
aColumn(
  "says",
  async (line, seen, world) => {
    const parts = (await partsOf(world, line, seen, ".message")).filter(({ words, picture }) => picture !== undefined || words.trim() !== "");
    if (parts.every(({ picture }) => picture === undefined)) return parts.map(({ words }) => words).join("");
    return parts.map(({ words, picture }) => (picture !== undefined ? pictureOf(picture) : /^\d+$/.test(words) ? words : `"${words.trim()}"`)).join(", then ");
  },
  "chat",
);
/** One of the rehearsal's audience goes by what they are: which of them says it is chance. */
aColumn(
  "who",
  ({ it }) => {
    const name = String(it.texts?.name ?? "");
    const pretend = PRETEND_PEOPLE.find((one) => one.name === name);
    return pretend ? `a pretend ${pretend.sub ? "subscriber" : "viewer"}` : name;
  },
  "chat",
);
