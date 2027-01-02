/** HTML an assistant suggests for a widget or for alerts: what it sends, what waits for me, and the question it is shown in. */
import { expect } from "vitest";
import { suggestionTitle } from "../../../../apps/desktop/src/renderer/widget-looks/suggestion-format.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { lookPlaceKey, lookPlaceType, type LookPlace, type LookSuggestionSummary, type LookType } from "../../../../packages/protocol/src/index.js";
import { AssistantWorld } from "../../run/assistant-world.js";
import { previewed } from "../../run/look-previews.js";
import { htmlCalled, htmlIn, lookIn, nameOf, placeCalled, placesCalled } from "../../run/own-html.js";
import type { OnShow } from "../../run/overlay-page.js";
import { plain } from "../../run/seeing.js";
import { at, justBefore, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { allPlayed } from "../shared/alerts.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { alertCalled, alertsIn, DRAWN_SOON } from "./alert-preview.js";

const Core = at("core");
const Page = at("screen");
const SUGGESTED = "the suggested HTML";
const NEWER = "the newer suggested HTML";

const waiting = async (world: World): Promise<readonly LookSuggestionSummary[]> => (await (await world.client()).request("lookSuggestions.list", {})).waiting;
const themeNow = async (world: World): Promise<string> => (await (await world.client()).request("overlayTheme.get", {})).theme;

// ------------------------------------------------------------ what it sends

interface Told {
  /** The revision it read last, by its place, until it has made a change to that. */
  readonly read: Map<string, number | null>;
  /** What the last thing it asked was about. */
  type: LookType | null;
}
const known = new WeakMap<World, Told>();
const toldOf = (world: World): Told => {
  const told = known.get(world) ?? { read: new Map<string, number | null>(), type: null };
  known.set(world, told);
  return told;
};

async function reads(world: World, from: AssistantWorld, place: LookPlace): Promise<void> {
  const key = lookPlaceKey(place);
  await from.calls({ tool: "get_widget_look", args: { place: key } });
  const told = toldOf(world);
  told.type = lookPlaceType(place);
  told.read.set(key, (from.gets() as { revision: number | null }).revision);
}
When("my assistant reads the HTML of {string}", async (world: World, name: string) => {
  await widgetsAreThere(world);
  await reads(world, world.assistant, await placeCalled(world, name));
});

/** As its app does: it reads what is there now, unless it has already, and sends all of it with its change made. */
async function suggests(
  world: World,
  from: AssistantWorld,
  assistant: string,
  name: string,
  { html, note }: { html?: string; note?: string } = {},
): Promise<void> {
  await widgetsAreThere(world);
  const theme = await themeNow(world);
  for (const place of await placesCalled(world, name)) {
    const type = lookPlaceType(place);
    const key = lookPlaceKey(place);
    const { read } = toldOf(world);
    const isMine = (await (await world.client()).request("overlayThemes.list", {})).themes.some(({ id }) => id === theme);
    if (!read.has(key) && isMine && (await lookIn(world, theme, place))) await reads(world, from, place);
    const earlier = (await waiting(world)).some((one) => one.assistant.name === assistant && lookPlaceKey(one.home.place) === key);
    const { html: is, css } = await htmlCalled(world, html ?? (earlier ? NEWER : SUGGESTED), type);
    const revision = read.get(key) ?? undefined;
    read.delete(key);
    toldOf(world).type = type;
    await from.calls({
      tool: "suggest_widget_look",
      args: { place: key, html: is, css, ...(revision === undefined ? {} : { revision }), ...(note === undefined ? {} : { note }) },
    });
  }
}
const mine = async (world: World): Promise<[AssistantWorld, string]> => [world.assistant, (await world.assistant.state()).assistants[0]!.name];
When("my assistant suggests/suggested HTML for {string}", async (world: World, name: string) => suggests(world, ...(await mine(world)), name));
When("my assistant suggests/suggested HTML for {string}, as {string}", async (world: World, name: string, note: string) =>
  suggests(world, ...(await mine(world)), name, { note }),
);
When("my assistant suggests/suggested HTML for {string}, with {string} on line 4", async (world: World, name: string, what: string) =>
  suggests(world, ...(await mine(world)), name, { html: `${what} on line 4` }),
);
/** Another one, in an app of its own. */
When("Codex suggests HTML for {string}", async (world: World, name: string) => {
  const { key } = await world.puts((client) => client.request("assistants.add", { name: "Codex", kind: "other", groups: ["look", "setup", "html"] }));
  const app = new AssistantWorld(world);
  await app.opens(key);
  await suggests(world, app, "Codex", name);
});
/** What it did wrong, and where in its HTML. */
Then("my assistant is told {string}, of line {int}", (world: World, words: string, line: number) => {
  const { problems = [] } = JSON.parse(world.assistant.told().join("\n").split("\n").at(-1)!) as {
    problems?: { where: string; line?: number; text: string }[];
  };
  expect(problems).toEqual([expect.objectContaining({ where: "html", line, text: expect.stringContaining(words) as string })]);
});
/** The HTML that is in its answer, and none other that the story has a name for. */
Then("my assistant gets {string}", (world: World, html: string) => {
  const { type } = toldOf(world);
  if (!type) throw new Error("My assistant has asked for no HTML");
  expect(htmlIn(world, type, world.assistant.told().join("\n")), "the HTML in what it is told").toEqual([html]);
});

// ------------------------------------------------------------ what waits for me

const waitsFor = async (world: World, place: LookPlace): Promise<LookSuggestionSummary | undefined> =>
  (await waiting(world)).find(({ home }) => lookPlaceKey(home.place) === lookPlaceKey(place));
Then("a suggestion for {string} {is} waiting for me", async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  for (const place of await placesCalled(world, name))
    expect((await waitsFor(world, place)) !== undefined, `a suggestion for ${lookPlaceKey(place)} waits`).toBe(is);
});
Then("these suggestions are waiting for me:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const all = [];
  for (const { id, assistant, type, name } of await waiting(world)) {
    const { suggestion } = await (await world.client()).request("lookSuggestions.get", { id });
    const html = nameOf(world, type, suggestion!.content);
    all.push({ for: name, from: assistant.name, which: html === NEWER ? "the newer" : html === SUGGESTED ? "the only" : html });
  }
  expect(all).toEqual(rows);
});

/** What alerts are drawn with is seen when one plays: the next, as one that is on stream already ends as it began. */
justBefore(/^on stream, "Alerts" is drawn with/, async (world) => {
  if (!world.story.some((text) => /^my assistant suggest(?:s|ed) HTML for "Alerts"/.test(text))) return;
  await allPlayed(world);
  await world.puts((client) => client.request("alerts.test", { id: STARTER_ALERT_IDS.follow }));
});

// ------------------------------------------------------------ my answer

/** What I was shown last for each: it can have been answered since. */
const shown = new WeakMap<World, Map<string, { id: string; hash: string }>>();
Core.When("I answer/answered the suggestion for {string} with {string}", async (world: World, name: string, answer: string) => {
  const key = lookPlaceKey(await placeCalled(world, name));
  const seen = shown.get(world) ?? new Map<string, { id: string; hash: string }>();
  shown.set(world, seen);
  const now = await waitsFor(world, await placeCalled(world, name));
  const it = now ? { id: now.id, hash: now.hash } : seen.get(key);
  if (!it) throw new Error(`Nothing is suggested for "${name}"`);
  seen.set(key, it);
  const { suggestion } = await (await world.client()).request("lookSuggestions.get", { id: it.id });
  const revision = suggestion?.current?.revision ?? null;
  await world.does((client) => {
    if (answer === "Don't use it") return client.request("lookSuggestions.turnDown", it);
    if (answer === "Open in the editor") return client.request("lookSuggestions.keep", { ...it, revision });
    if (answer === "Use on stream" || /^Use it in /.test(answer)) return client.request("lookSuggestions.use", { ...it, revision });
    throw new Error(`It has no button "${answer}"`);
  });
});
When("the suggestion for {string} is answered in another window", async (world: World, name: string) => {
  const it = await waitsFor(world, await placeCalled(world, name));
  if (!it) throw new Error(`Nothing is suggested for "${name}"`);
  await world.puts((client) => client.request("lookSuggestions.turnDown", { id: it.id, hash: it.hash }));
});

// ------------------------------------------------------------ the question it is shown in

Page.Given("I am looking at my assistant's HTML for {string}", async (world: World, name: string) => {
  await suggests(world, ...(await mine(world)), name);
  const one = (await waitsFor(world, await placeCalled(world, name)))!;
  await world.windows.goTo("AI assistants");
  await world.windows.front().press("Look at it", suggestionTitle(one));
});

/** The two of them: what is there now, and the suggested one. */
const both = (world: World): OnShow[] => {
  const all = previewed(world).filter((one) => one.drawnWith ?? one.time);
  expect(all, "pictures side by side").toHaveLength(2);
  return all;
};
/** Those that say more than their words. */
const SAYS: readonly [RegExp, (one: OnShow, found: string[], world: World, nth: number) => void][] = [
  [
    /^(\d+) made-up messages, the newest (\S+): (.+)$/,
    ({ lines }, [count, who, words]) => {
      expect(lines, "messages").toHaveLength(Number(count));
      expect(plain(lines.map(({ it }) => `${it.texts.name}: ${it.texts.message}`).at(-1)!)).toContain(plain(`${who}: ${words}`));
    },
  ],
  [/^a made-up (.+)$/, (_one, [alert = ""], world, nth) => expect(alertsIn(world)[nth]?.sample.alert, "the alert in it").toBe(alertCalled(alert))],
];
Page.Then("both say {string}", (world: World, words: string) =>
  world.time.sees(
    () =>
      both(world).forEach((one, nth) => {
        for (const [said, says] of SAYS) {
          const found = said.exec(words);
          if (found) return says(one, found.slice(1), world, nth);
        }
        for (const part of words.split(", ")) expect(plain(one.words), `what the ${nth === 0 ? "first" : "second"} says`).toContain(plain(part));
      }),
    100,
    DRAWN_SOON,
  ),
);
Page.Then("neither says {string}", async (world: World, words: string) => {
  await world.time.settle();
  for (const one of both(world)) expect(plain(one.words)).not.toContain(plain(words));
});
Page.When("I move the time line to {int} second", async (world: World, seconds: number) => {
  const { page } = world.windows.front();
  await page.getByRole("slider", { name: "Time in the alert" }).focus();
  await page.keyboard.press("Home");
  for (let nth = 0; nth < seconds; nth++) await page.keyboard.press("PageUp");
});
Page.Then("both are {int} second in", (world: World, seconds: number) =>
  world.time.sees(
    () => {
      const times = alertsIn(world).map(({ time }) => ({ seconds: time.at / 1_000, held: time.held }));
      expect(times, "where each alert is").toEqual([
        { seconds, held: true },
        { seconds, held: true },
      ]);
    },
    100,
    DRAWN_SOON,
  ),
);
