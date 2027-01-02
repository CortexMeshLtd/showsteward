/**
 * Every page of the app, one after another, and what is wrong on each. Each is opened once, and everything the story goes on to say of
 * them is looked at there and then: the sentences only read it. Said of one page, they look at the page I am on.
 */
import { expect } from "vitest";
import type { StudioGroup } from "../../../../apps/desktop/src/renderer/studio/studio-routes.js";
import { SETUP_STEPS } from "../../../../packages/protocol/src/index.js";
import { Access } from "../../run/access.js";
import { stillMoving } from "../../run/access-in-page.mjs";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");

/** One page as it stands: what is found out about it once is there for every sentence. */
interface Visit {
  screen: Screen;
  access: Access;
  /** Whether it is one of many. */
  isOneOfMany: boolean;
}
type Look = (visit: Visit) => Promise<string[]>;
const looks = new Map<string, Look>();
/** What was wrong, by the sentence and by the page: until the next thing is done. */
const found = new WeakMap<World, { after: number; all: Map<string, Record<string, string[]>> }>();

/** A sentence that is right when nothing is wrong: on the page I am on, or on each I went through. */
export function everywhere(words: string, look: Look): void {
  looks.set(words, look);
  Then(words, async (world: World) => {
    const last = found.get(world);
    if (last?.after === world.things) return expect(last.all.get(words)).toEqual({});
    const screen = world.windows.front();
    expect(await look({ screen, access: new Access(screen.page), isOneOfMany: false })).toEqual([]);
  });
}

/** Pages of the Studio that the menu has no entry for: the editors, and what is under another page. A new one has its line here. */
const BELOW: Record<Exclude<StudioGroup, "Home">, readonly string[]> = {
  "Alerts and chat": [
    ...["alerts/alert-cheer", "alerts/alert-cheer/variations", "alerts/taking-turns", "commands/new", "commands/built-in/title"],
    ...["rewards/new", "automation/rule/new", "counters/new"],
  ],
  Sound: ["sounds/new", "sounds/settings", "read-aloud/make", "music/albums", "music/playlists", "music/queue", "music/web", "music/settings"],
  "Viewers and games": ["games/heist", "giveaways/new", "giveaways/settings"],
  "Your show": ["running-order/check"],
  Safety: ["chat-filters/links", "chat-filters/blocked-words", "warnings/ad-breaks", "warnings/notifications"],
  Look: [
    ...["overlay-themes/marquee", "overlay-themes/marquee/chat", "overlay-themes/marquee/alerts", "overlay-themes/marquee/animations"],
    ...["overlay-themes/marquee/files", "overlay-themes/animations", "overlay-themes/animations/base", "overlay-themes/animations/import"],
    ...["overlay-themes/files", "overlay-themes/files/add"],
  ],
  Connections: ["integrations/kofi", "integrations/tiltify", "integrations/discord", "integrations/hue", "integrations/home-assistant", "decks/layout"],
  App: [
    ...["import-export/backups", "import-export/restore-whole", "import-export/firebot", "import-export/v1", "import-export/last"],
    ...["import-export/place", "about/notices", "features"],
  ],
};
const isGroup = (name: string): name is keyof typeof BELOW => name in BELOW;

/** Which window, the page in it, and what I open there. */
type Place = readonly ["studio" | "dashboard", string, ((screen: Screen) => Promise<unknown>)?];
/** `sizes`: each page is looked at in a window of each of these. */
async function goThrough(world: World, places: readonly Place[], sizes: readonly string[] = []): Promise<void> {
  const wanted = [...looks].filter(([words]) => world.story.includes(words));
  if (wanted.length === 0) throw new Error("The story says nothing of the pages it goes through");
  const all = new Map<string, Record<string, string[]>>(wanted.map(([words]) => [words, {}]));
  let isFirst = true;
  for (const [window, route, opens] of places) {
    const screen = await world.windows.show(window, `#${route}`);
    await opens?.(screen);
    for (const size of sizes.length > 0 ? sizes : [""]) {
      const [width, height] = size.split(" by ").map(Number);
      if (size !== "") await screen.size(width!, height!);
      const visit: Visit = { screen, access: new Access(screen.page, isFirst ? null : "#content"), isOneOfMany: true };
      // What is round a page, its menu too, is the same on each: gone through with the first.
      isFirst = false;
      for (const [words, look] of wanted) {
        const wrong = await look(visit);
        if (wrong.length > 0) all.get(words)![`${route} ${size}`.trim()] = wrong;
      }
    }
  }
  found.set(world, { after: world.things, all });
}
const inMenu = async (world: World, group?: string): Promise<Place[]> => {
  if (group === "Home") return [["studio", "home"]];
  const screen = await world.windows.show("studio");
  const pages = (await screen.studioPages()).filter(({ under }) => group === undefined || under === group);
  expect(pages.length).toBeGreaterThan(0);
  return pages.map(({ route }) => ["studio", route]);
};
const below = (group: keyof typeof BELOW): Place[] => BELOW[group].map((route) => ["studio", route]);

When("I open each page of the menu", async (world: World) => goThrough(world, await inMenu(world)));
const sizesIn = ({ rows }: Under): string[] => rows.map(({ size = "" }) => size);
const group = (name: string): keyof typeof BELOW => {
  if (!isGroup(name)) throw new Error(`There is no "${name}" in the menu: ${Object.keys(BELOW).join(" · ")} · the dashboard · setup`);
  return name;
};
const menuOf = (world: World, name: string): Promise<Place[]> => inMenu(world, name === "Home" ? name : group(name));
When("I go through every page in the menu under {string}", async (world: World, name: string) => goThrough(world, await menuOf(world, name)));
When("I go through every page in the menu under {string}, in windows of these sizes:", async (world: World, name: string, under: Under) =>
  goThrough(world, await menuOf(world, name), sizesIn(under)),
);
When("I go through every page below {string}", (world: World, name: string) => goThrough(world, below(group(name))));
When("I go through every page below {string}, in windows of these sizes:", (world: World, name: string, under: Under) =>
  goThrough(world, below(group(name)), sizesIn(under)),
);
When("I go through every page of {string}", async (world: World, name: string) => {
  if (name === "the dashboard") return goThrough(world, [["dashboard", "dashboard"]]);
  if (name === "setup")
    return goThrough(
      world,
      ["setup", "setup/features", ...SETUP_STEPS.map((step) => `setup/${step}`)].map((route): Place => ["dashboard", route]),
    );
  await goThrough(world, [...(await inMenu(world, group(name))), ...below(group(name))]);
});
When("I open menus and drawers in every window", (world: World) =>
  goThrough(world, [
    ["dashboard", "dashboard"],
    ["dashboard", "dashboard", (screen) => screen.openMenuOf("Chat")],
    // What these open stays open, over some of what is under it.
    ["dashboard", "dashboard", (screen) => screen.pressPill()],
    ["dashboard", "dashboard", (screen) => screen.press("Help")],
    ["studio", "home", (screen) => screen.press("Help")],
  ]),
);

// ------------------------------------------------------------ what can be wrong on a page

// Nor past the page's side: what must be scrolled to sideways can't be read as it is.
everywhere("nothing is cut off", async ({ screen }) => [...(await screen.cutOff()), ...(await screen.sticksOut())]);
everywhere("no page scrolls sideways", ({ screen }) => screen.sticksOut());
/** This far under what the page is headed with, as every page has it. */
const RIGHT_UNDER = 48;
everywhere("everything starts right under the page's title", async ({ screen }) => {
  // One that opens as a question has nothing under it yet.
  if ((await screen.page.locator("dialog:modal").count()) > 0) return [];
  const { gap, columns } = await screen.columns();
  const tops = columns.map(({ top }) => top);
  return [
    ...(gap >= 0 && gap <= RIGHT_UNDER ? [] : [`it starts ${gap} pixels under its title`]),
    ...(tops.length === 0 || Math.max(...tops) - Math.min(...tops) <= 1 ? [] : [`its columns start at ${tops.join(" and ")}`]),
  ];
});
everywhere("a screen reader can name everything on the page", async ({ screen, access }) => [
  ...(await screen.nameless()),
  ...(await access.wrong("name", "id", "ref", "nested", "hidden-focus", "image")),
]);
everywhere("the page's headings are in order", ({ access }) => access.wrong("headings"));
everywhere("all the words on the page are easy to read", ({ access }) => access.wrong("contrast", "edge"));
everywhere("everything on the page is large enough to press", ({ access }) => access.wrong("small"));
everywhere("everything on the page can be scrolled to", ({ access }) => access.wrong("side"));
everywhere("the keyboard reaches everything on the page", async ({ screen, access, isOneOfMany }) => [
  // In their order too: what an area says of its own page.
  ...(isOneOfMany ? await access.withTab("reach") : await screen.notByKeyboard()),
  ...(await access.wrong("keyboard")),
]);
everywhere("I can see where the keyboard is", ({ access }) => access.withTab("focus"));
everywhere("the keyboard is never stuck", ({ access }) => access.withTab("trap"));
everywhere("nothing slides, spins or pulses", ({ screen }) => screen.page.evaluate(stillMoving));
everywhere("every page opens", async ({ screen }) => ((await screen.page.locator("#content").innerText()).trim() === "" ? ["it is empty"] : []));
