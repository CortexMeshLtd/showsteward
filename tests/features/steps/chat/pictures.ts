/** Twitch's own pictures in the Chat panel: which one is drawn, and where in the line. */
import { expect } from "vitest";
import { cameFrom } from "../../run/twitch-pictures.js";
import { at, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

/** What stands before and after a picture, in its line. */
interface Drawn {
  src: string;
  before: string;
  after: string;
}
interface El {
  src: string;
  getBoundingClientRect(): { width: number; height: number };
}
type Look = (drawn: Drawn, name: string) => boolean;
const at100 = /^100(?!\d)/;
/** Each said as a scenario says it: where the picture comes from, and what is beside it. */
const PICTURES: [RegExp, (found: string[]) => { from: RegExp; stands: Look }][] = [
  [/^Twitch's picture of LUL, after "(.+)"$/, ([words]) => ({ from: /\/emoticons\/v2\/425618\//, stands: ({ before }) => before.endsWith(words!) })],
  [
    /^Twitch's (moderator|VIP) badge, before the name$/,
    ([badge]) => ({ from: new RegExp(`/badges/v1/twitch-${badge!.toLowerCase()}/`), stands: ({ after }, name) => after.startsWith(name) }),
  ],
  [
    /^my channel's own subscriber badge, before the name$/,
    () => ({ from: /\/badges\/v1\/mine-subscriber\//, stands: ({ after }, name) => after.startsWith(name) }),
  ],
  [
    /^Twitch's cheer picture with 100 beside it, before "(.+)"$/,
    ([words]) => ({ from: /\/actions\/cheer\//, stands: ({ after }) => at100.test(after) && after.replace(at100, "").trim().startsWith(words!) }),
  ],
  [
    /^(\w+)'s picture and name, in front$/,
    ([whose]) => ({
      from: new RegExp(`/jtv_user_pictures/${whose!.toLowerCase()}\\.png$`),
      stands: ({ before, after }, name) => before === "" && after.startsWith(whose!) && after.slice(whose!.length).trim().startsWith(name),
    }),
  ],
];
Then("my chat has the pictures:", async (world: World, { rows }: Under) => {
  await world.moment();
  const lines = world.windows.front().page.locator(".chat-scroller .chat-line").filter({ visible: true });
  for (const { message = "", picture = "" } of rows) {
    const [name = "", said = ""] = message.split(": ");
    const [wanted] = PICTURES.flatMap(([words, of]) => {
      const found = words.exec(picture);
      return found ? [of(found.slice(1))] : [];
    });
    if (!wanted) throw new Error(`Say what "${picture}" is, in steps/chat/pictures.ts`);
    // The cheer's own words are what its picture is drawn for.
    const theirs = lines.filter({ hasText: name }).filter({ hasText: said.replace(/\b(LUL|Cheer100)\b/g, "").trim() });
    if ((await theirs.count()) === 0) throw new Error(`My chat has no "${message}"`);
    const drawn = await theirs
      .last()
      .locator("img")
      .evaluateAll((all) =>
        (all as unknown as El[]).map((img) => {
          const { document } = globalThis as unknown as {
            document: {
              createRange(): {
                setStart(at: unknown, i: number): void;
                setEndBefore(at: unknown): void;
                setStartAfter(at: unknown): void;
                setEndAfter(at: unknown): void;
                toString(): string;
              };
            };
          };
          const line = (img as unknown as { closest(selector: string): unknown }).closest(".chat-body");
          const before = document.createRange();
          before.setStart(line, 0);
          before.setEndBefore(img);
          const after = document.createRange();
          after.setStartAfter(img);
          after.setEndAfter(line);
          const { width, height } = img.getBoundingClientRect();
          return {
            src: width > 0 && height > 0 ? img.src : "",
            before: before.toString().replace(/\s+/g, " ").trim(),
            after: after.toString().replace(/\s+/g, " ").trim(),
          };
        }),
      );
    const it = drawn.map(({ src, ...rest }) => ({ from: cameFrom(src), ...rest }));
    const found = it.some(({ from, ...rest }) => wanted.from.test(from) && wanted.stands({ src: from, ...rest }, name));
    if (!found) throw new Error(`"${message}" hasn't ${picture}. It has: ${it.length > 0 ? JSON.stringify(it) : "no pictures"}`);
  }
  expect(rows.length).toBeGreaterThan(0);
});
When("Twitch's pictures can't be reached", (world: World) => void (world.onTwitch.pictures.away = true));
