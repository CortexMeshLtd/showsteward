/** The lines of the Chat panel as they look: who, the words, and all that is written about them; and the menu of one. */
import { expect } from "vitest";
import { contrast } from "../../../../apps/desktop/src/renderer/chat/chat-format.js";
import { asSaid } from "../../run/not-written.js";
import type { Person } from "../../run/people.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { lineOf, linesOf, openMenu, placeOfMenu } from "../shared/chat-lines.js";

const { When, Then } = at("screen");

const here = (world: World): Screen => world.windows.front();

interface Seen {
  who: string;
  says: string;
  /** All that a table may say of it: it is only compared where a scenario speaks of it, but for what has become of the message. */
  about: string[];
  became: string[];
}
interface El {
  textContent: string;
  className: string;
  getAttribute(name: string): string | null;
  querySelector(selector: string): El | null;
  querySelectorAll(selector: string): Iterable<El>;
}
/** What was noted after it, as a scenario says it. */
const NOTES: Record<string, string> = { "Removed by a moderator": "removed" };

export async function seen(screen: Screen): Promise<Seen[]> {
  const lines = await linesOf(screen).evaluateAll((lines) =>
    (lines as unknown as El[]).map((line) => {
      const said = (selector: string): string[] => [...line.querySelectorAll(selector)].map((el) => el.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
      const event = line.querySelector(".chat-event-words") !== null;
      const [who = ""] = said(".chat-who");
      const quiet = line.querySelector(".chat-text, .chat-event-words") === null;
      return {
        classes: line.className.split(" "),
        announced: line.getAttribute("data-announce"),
        who: event || quiet ? "" : who,
        // A line of ShowSteward's own has its words, and then what can be pressed.
        says: event
          ? [who, ...said(".chat-event-words")].join(" ").trim()
          : quiet
            ? (said(".chat-body > span:first-child")[0] ?? said(".chat-body")[0] ?? "")
            : (said(".chat-text")[0] ?? ""),
        beneath: said(".chat-event-says"),
        badges: said(".badge, .chat-body > .chip"),
        before: said(".badge:has(~ .chat-who)"),
        notes: said(".chat-note, .chat-onair"),
        why: said(".chat-why")[0] ?? "",
        dimmed: line.querySelector(".chat-dimmed") !== null,
      };
    }),
  );
  return lines.map(({ classes, announced, who, says, beneath, badges, before, notes, why, dimmed }) => {
    const has = (name: string): boolean => classes.includes(name);
    return {
      who,
      says,
      became: [
        ...beneath.map((words) => `beneath: ${words}`),
        ...(has("amod") ? [`${dimmed ? "dimmed on amber" : "amber"}: ${why}`] : dimmed ? ["dimmed"] : []),
        ...notes.map((note) => NOTES[note] ?? note),
      ],
      about: [
        ...badges,
        ...before.map((badge) => `"${badge}" before the name`),
        ...(has("sys") ? [has("event") ? "quiet grey" : "grey"] : []),
        ...(has("hl") ? [announced ? `highlighted in ${announced}` : who === "" ? "highlighted" : "highlighted in the panel's colour"] : []),
        ...(has("first") ? ["blue"] : []),
      ],
    };
  });
}
Then("my chat ends with:", async (world: World, { rows }: Under) => {
  const lines = (await seen(here(world))).slice(-rows.length);
  const spokenOf = new Set(rows.flatMap(({ marked = "" }) => marked.split(", ")));
  const row = (who: string, says: string, marks: string[]): string => `${who} | ${says} | ${[...marks].sort().join(", ")}`;
  const now = lines.map(({ who, says, became, about }) => row(who, says, [...became, ...about.filter((one) => spokenOf.has(one))]));
  const wanted = rows.map(({ who = "", says = "", marked = "" }) => row(who, asSaid(says), marked === "" ? [] : marked.split(", ")));
  if (now.join("\n") !== wanted.join("\n")) throw new Error(`It has:\n  ${now.join("\n  ") || "nothing"}\nnot:\n  ${wanted.join("\n  ")}`);
});
Then("{who}'s message is marked {string}", async (world: World, who: Person, mark: string) => {
  const line = (await seen(here(world))).findLast((one) => one.who === who.name);
  expect([...(line?.became ?? []), ...(line?.about ?? [])]).toContain(mark);
});
Then("my chat has {int} grey line(s)", async (world: World, count: number) => {
  const lines = await seen(here(world));
  expect(lines.filter(({ about }) => about.includes("grey")).map(({ says }) => says)).toHaveLength(count);
});
Then("my chat lists the {int} messages under it", async (world: World, count: number) => {
  await expect(here(world).page.locator(".chat-fold-item").filter({ visible: true }).count()).resolves.toBe(count);
});

Then("{who}'s message says {string}", async (world: World, who: Person, words: string) => {
  expect((await (await lineOf(world, who)).innerText()).replace(/\s+/g, " ")).toContain(words);
});
Then("the Chat panel says {string} {int} time(s)", async (world: World, words: string, times: number) => {
  const chat = here(world).page.locator(".chat-scroller").filter({ visible: true });
  expect((await chat.innerText()).split(words).length - 1).toBe(times);
});
/** The buttons of the line, card or panel these words are about: a line in chat has only those. */
Then("on each of these I can press:", async (world: World, { rows }: Under) => {
  const screen = here(world);
  for (const { on = "", buttons = "" } of rows) {
    const line = linesOf(screen).filter({ hasText: on });
    const inChat = (await line.count()) > 0 && !PANELS.includes(on);
    const where = inChat
      ? line.last()
      : PANELS.includes(on)
        ? screen.page.getByRole("region", { name: on, exact: true })
        : await screen.thing(on, screen.page.getByRole("button"));
    const there = (await where.getByRole("button").filter({ visible: true }).allInnerTexts()).map((words) => words.replace(/\s+/g, " ").trim());
    const wanted = buttons.split(", ");
    expect({ on, buttons: inChat ? there : wanted.filter((one) => there.includes(one)) }).toEqual({ on, buttons: wanted });
  }
});
const PANELS = ["Chat", "Chatters", "Ads", "Stream info"];

// ------------------------------------------------------------ the menu of a message

When("I open the menu of my message", (world: World) => openMenu(world, world.onTwitch.me));
/** Three short ones stand in one row, after the word. */
const TIMEOUTS: Record<string, string> = { "Timeout 1m": "Timeout for 1 minute", "Timeout 10m": "Timeout for 10 minutes", "Timeout 1h": "Timeout for 1 hour" };
When("I press {string} on {who}'s message", async (world: World, choice: string, who: Person) => {
  // One that is held has buttons of its own.
  const own = (await lineOf(world, who)).getByRole("button", { name: choice, exact: true });
  if ((await own.count()) === 1) {
    await own.click();
    return world.moment();
  }
  await openMenu(world, who);
  await here(world).press(TIMEOUTS[choice] ?? choice);
});
When("I open the menu of the line {string}", async (world: World, words: string) => {
  const line = linesOf(here(world)).filter({ hasText: words });
  if ((await line.count()) === 0) throw new Error(`My chat has no line "${words}"`);
  await line.last().locator(".chat-event-words").click();
  await world.moment();
});
Then("the keyboard is on {who}'s message", async (world: World, who: Person) => {
  expect(
    await (
      await lineOf(world, who)
    ).evaluate((line) => line === (line as unknown as { ownerDocument: { activeElement: unknown } }).ownerDocument.activeElement),
  ).toBe(true);
});
Then("the menu closes", async (world: World) => expect(await here(world).page.getByRole("menu").filter({ visible: true }).count()).toBe(0));
/** Whose it is stands at its top. */
Then("the menu is about {who}", async (world: World, who: Person) =>
  expect(await here(world).page.getByRole("menu").filter({ visible: true }).getAttribute("aria-label")).toContain(`${who.name}: `),
);
/** From where it stood when it opened. */
Then("the menu hasn't moved, and is still about {who}", async (world: World, who: Person) => {
  const menu = here(world).page.getByRole("menu").filter({ visible: true });
  expect(await menu.getAttribute("aria-label")).toContain(`${who.name}: `);
  expect(await menu.boundingBox()).toEqual(placeOfMenu.get(world));
});
/** Said one after the other, as they were: what a scenario had been said before them comes first. */
Then("{who}'s {int} messages are back in their place, after {string}", async (world: World, who: Person, count: number, words: string) => {
  const lines = (await seen(here(world))).slice(-count - 1).map((one) => `${one.who}: ${one.says}`);
  expect([lines[0]?.split(": ")[1], ...lines.slice(1)]).toEqual([words, ...Array.from({ length: count }, (_, i) => `${who.name}: message ${i + 1}`)]);
});

// ------------------------------------------------------------ reading back

/** The line in the middle of what is in view: which, and where it stands. */
const middle = (screen: Screen): Promise<{ key: string; top: number }> =>
  screen.page
    .locator(".chat-scroller")
    .filter({ visible: true })
    .evaluate((el) => {
      const chat = el as unknown as Scroller;
      const { top, height } = chat.getBoundingClientRect();
      const lines = [...chat.querySelectorAll(".chat-line")];
      const line = lines.find((one) => one.getBoundingClientRect().bottom > top + height / 2)!;
      return { key: line.getAttribute("data-key") ?? "", top: Math.round(line.getBoundingClientRect().top) };
    });
interface Scroller {
  scrollTop: number;
  getBoundingClientRect(): { top: number; bottom: number; height: number };
  querySelectorAll(selector: string): Iterable<Scroller>;
  getAttribute(name: string): string | null;
  addEventListener(event: "scroll", heard: () => void, how: { once: true }): void;
}
const read = new WeakMap<World, { key: string; top: number }>();
When("I scroll up in the Chat panel", async (world: World) => {
  const chat = here(world).page.locator(".chat-scroller").filter({ visible: true });
  await chat.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        const it = el as unknown as Scroller;
        it.addEventListener("scroll", () => resolve(), { once: true });
        it.scrollTop -= 600;
      }),
  );
  await world.moment();
  read.set(world, await middle(here(world)));
});
Then("the message I was reading hasn't moved", async (world: World) => expect(await middle(here(world))).toEqual(read.get(world)));

// ------------------------------------------------------------ the colour of a name

const rgb = (colour: string): number[] => [...colour.matchAll(/[\d.]+/g)].slice(0, 3).map(([part]) => Number(part));
const hex = (colour: number[]): string => `#${colour.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
/** The same colour with white in it, as much as it takes to be read on the panel. */
Then("{who}'s name shows in a lighter shade of its colour", async (world: World, who: Person) => {
  const name = (await lineOf(world, who)).locator(".chat-who");
  const drawn = await name.evaluate((el) => {
    const { getComputedStyle } = globalThis as unknown as { getComputedStyle: (el: unknown) => { color: string; backgroundColor: string } };
    let on = el as unknown as { parentElement: unknown };
    while (/, 0\)$|^transparent$/.test(getComputedStyle(on).backgroundColor)) on = on.parentElement as typeof on;
    return { name: getComputedStyle(el).color, panel: getComputedStyle(on).backgroundColor };
  });
  const own = world.onTwitch.of(who).colour!;
  const was = [1, 3, 5].map((at) => parseInt(own.slice(at, at + 2), 16));
  const now = rgb(drawn.name);
  const [white] = was.map((part, i) => (now[i]! - part) / (255 - part));
  expect(white).toBeGreaterThan(0);
  for (const [i, part] of was.entries()) expect(Math.abs(part + (255 - part) * white! - now[i]!)).toBeLessThan(2);
  expect(contrast(hex(now), hex(rgb(drawn.panel)))).toBeGreaterThanOrEqual(4.5);
});

/** Its lines, however narrow the panel is. The note under the box is one short line on purpose, with the whole of it in its tip. */
Then("nothing in my chat is cut off", async (world: World) => {
  const screen = here(world);
  if ((await linesOf(screen).count()) === 0) throw new Error("Nothing is in my chat");
  const cut = await screen.cutOff(screen.page.locator(".chat-scroller").filter({ visible: true }));
  if (cut.length > 0) throw new Error(`These are cut off: ${cut.join(" · ")}`);
});
