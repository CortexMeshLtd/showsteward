/** The chat box on stream: how many lines, whose, and in which order. */
import { expect } from "vitest";
import { personCalled, type Person } from "../../run/people.js";
import type { Line, OnShow } from "../../run/overlay-page.js";
import { Given, justBefore, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const chatBox = (world: World): OnShow => {
  const one = world.overlay.shows().find(({ type }) => type === "chat");
  if (!one) throw new Error(`No chat box is on stream. On stream now:\n  ${world.overlay.inWords()}`);
  return one;
};
const said = ({ it }: Line): string => `${it.texts.name}: ${it.texts.message}`;
const ofWords = (world: World, words: string): Line => {
  const { lines } = chatBox(world);
  const line = lines.find(({ it }) => it.texts.message === words);
  if (!line) throw new Error(`The chat box doesn't have "${words}". It has: ${lines.map(said).join(" / ") || "nothing"}`);
  return line;
};

const shows = (world: World, count: number, words: string, who: Person): Promise<void> =>
  world.time.sees(() => {
    const { lines, now } = chatBox(world);
    const newest = now?.newest === "top" ? lines[0] : lines.at(-1);
    expect({ messages: lines.length, newest: newest && said(newest) }).toEqual({ messages: count, newest: `${who.name}: ${words}` });
  });
Given(
  "on stream, {string} shows {int} messages, the newest {string} from {who}",
  async (world: World, _name: string, count: number, words: string, who: Person) => {
    await world.overlay.isThereForIt();
    // More than it has room for, so that it is full.
    for (let i = 1; i < count + 4; i++) await world.says(personCalled(`viewer_${i}`), `line ${i}`);
    await world.says(who, words);
    await shows(world, count, words, who);
  },
);
Then("on stream, {string} shows {int} messages, the newest {string} from {who}", (world: World, _name: string, count: number, words: string, who: Person) =>
  shows(world, count, words, who),
);
/** Most people never chose a colour for their name. In a story about it, whoever it names has one from before they say anything. */
justBefore(/ in chat$/, (world) => {
  for (const line of world.story) {
    const [, name] = /^on stream, ".+" is from (\S+), in their own colour$/.exec(line) ?? [];
    if (name) world.onTwitch.of(personCalled(name)).colour = "#8FD0FF";
  }
});
Then("on stream, {string} is from {who}, in their own colour", (world: World, words: string, who: Person) =>
  world.time.sees(
    () => {
      const colour = world.onTwitch.of(who).colour!;
      const { it } = ofWords(world, words);
      expect({ name: it.texts.name, colour: it.colours?.["--name-colour"]?.toLowerCase() }).toEqual({ name: who.name, colour: colour.toLowerCase() });
      // No longer: old lines go by themselves, and then it would say there is nothing.
    },
    250,
    5_000,
  ),
);
Then('on stream, "Chat" has "no moderator badge beside {word}"', async (world: World, name: string) => {
  const beside = (): string[] =>
    chatBox(world).lines.flatMap(({ it }) =>
      it.texts.name === name ? (it.pieces?.name ?? []).flatMap((one) => (typeof one === "string" ? [] : [one.text])) : [],
    );
  await world.time.sees(() => expect(beside(), `the badges beside ${name}`).toEqual([]), 250, 5_000);
  expect(
    chatBox(world).lines.some(({ it }) => it.texts.name === name),
    `${name} is still in the chat box`,
  ).toBe(true);
});
/** The first line is at the top of the box. */
Then("on stream, {string} is above {string}", (world: World, one: string, other: string) =>
  world.time.sees(() => {
    const { lines } = chatBox(world);
    const [a, b] = [ofWords(world, one), ofWords(world, other)].map((line) => lines.findIndex(({ it }) => it.key === line.it.key));
    expect(a!, `where "${one}" is, and "${other}"`).toBeLessThan(b!);
  }),
);
/** What my CSS gives a kind of message, by the class it has: on this message, or not. */
const goldEdge = (world: World, words: string): boolean => {
  const { css } = chatBox(world).drawnWith!;
  const [, kind] = /\.(\w+) \{\s*border-left: [^;]*gold/.exec(css) ?? [];
  if (!kind) throw new Error("The HTML of the chat box gives nothing a gold edge");
  return ofWords(world, words).it.classes.includes(kind);
};
Then('on stream, {string} has "a gold edge"', (world: World, words: string) =>
  world.time.sees(() => expect(goldEdge(world, words), `"${words}" has a gold edge`).toBe(true), 250, 5_000),
);
Then('on stream, {string} doesn\'t have "a gold edge"', async (world: World, words: string) => {
  await world.time.sees(() => ofWords(world, words), 250, 5_000);
  expect(goldEdge(world, words), `"${words}" has a gold edge`).toBe(false);
});
