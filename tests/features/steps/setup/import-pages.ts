/** The pages that bring settings across from Firebot and Intermission V1, in the Studio and in setup, and the lists they show. */
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { BUILT_IN_SOUNDS, setAnimationFor, OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { canBeAsked } from "../../run/asked.js";
import { bringingOf } from "../../run/bringing-across.js";
import { restoringOf } from "../../run/restoring.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, type Under } from "../../run/steps.js";
import { V1_PROGRAM, V1_SETTINGS, v1Of } from "../../run/v1-world.js";
import type { World } from "../../run/world.js";
import { hasSomething, isAFirebotFile } from "./from-another-app.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();
const texts = async (screen: Screen, selector: string): Promise<string[]> =>
  (await screen.page.locator(selector).filter({ visible: true }).allInnerTexts()).map((one) => one.replace(/\s+/g, " ").trim());

// ------------------------------------------------------------ on the way to a page

type App = "Firebot" | "Intermission V1";
/** Each page by the heading it has, or by what a story calls it. */
const PAGES: Record<string, RegExp> = {
  "What to read": /^(What should come across from Firebot\?|Your Intermission V1 set-up)$/,
  "Here is what comes across": /^Here is what comes across$/,
  "the names": /already taken$/,
  "the alerts": /^Your alerts, in /,
  "Your alerts, in ShowSteward": /^Your alerts, in ShowSteward$/,
  "Where V1's pages were": /^Where V1's pages were$/,
};
/** A small heading is drawn in capitals. */
const heads = async (screen: Screen, name: string): Promise<void> => {
  const all = await texts(screen, "h2, h3, h4, h5");
  expect(all.map((one) => one.toLowerCase())).toContain(name.toLowerCase());
};
const heading = async (screen: Screen): Promise<string> => (await texts(screen, "h1"))[0] ?? "";
/** As a person gets there: from the first page, with the file Firebot made, and on with each page's own button. */
async function comesTo(world: World, name: string, app: App, inSetup: boolean): Promise<void> {
  const wanted = PAGES[name];
  if (!wanted) throw new Error(`These pages are ${Object.keys(PAGES).join(" · ")}, and never "${name}"`);
  const isV1 = app === "Intermission V1";
  if (isV1) await v1Of(world).isHere();
  // A story that is only about the pages doesn't say what is in it.
  else if (!(await world.firebot.makesASetupFile())) hasSomething(world);
  const screen = await world.windows.show(inSetup ? "dashboard" : "studio", `#${inSetup ? "setup" : "import-export"}/${isV1 ? "v1" : "firebot"}`);
  await world.moment();
  await restoringOf(world).begins();
  if (wanted.test(await heading(screen))) return;
  if (!isV1) {
    const file = (await world.firebot.makesASetupFile())!;
    await screen.press("Choose file…");
    await world.time.during(world.windows.computer.choose(file));
    await world.time.sees(() => screen.says(file.split(/[\\/]/).at(-1)!));
    if (world.firebot.quotes.length === 0) await screen.turn("Quotes", false);
    if (world.firebot.points.size === 0) await screen.turn("Viewer points", false);
  }
  await screen.press("Read them");
  const been: string[] = [];
  for (;;) {
    const now = await heading(screen);
    if (wanted.test(now)) return;
    if (been.at(-1) === now) throw new Error(`"${name}" never came. I have been on: ${been.join(" · ")}`);
    been.push(now);
    await screen.press((await screen.offers("Continue to alerts")) ? "Continue to alerts" : "Continue");
  }
}
for (const app of ["Firebot", "Intermission V1"] as const)
  for (const [where, inSetup] of [
    ["", false],
    [" in setup", true],
  ] as const) {
    for (const come of ["come to", "have come to"]) {
      Page.When(`I ${come} {string} for ${app}${where}`, (world: World, name: string) => comesTo(world, name, app, inSetup));
      for (const name of ["the names", "the alerts"]) Page.When(`I ${come} ${name} for ${app}${where}`, (world: World) => comesTo(world, name, app, inSetup));
    }
  }

// ------------------------------------------------------------ what Firebot has, and the files it made

Given("Firebot isn't open, and it has saved {string} and {string}", async (world: World, setup: string, quotes: string) => {
  world.firebot.isOpen = false;
  world.firebot.holds.commands.push({ trigger: "!hug", type: "custom", active: true, effects: { list: [{ type: "firebot:chat", message: "Hugs" }] } });
  const disk = await world.disk();
  disk.called.set(setup, (await world.firebot.makesASetupFile())!);
  const line = '1,"Never dig straight down",Rookwood,ModMina,Minecraft,2026-12-01T12:00:00.000Z';
  disk.called.set(quotes, await disk.write(`D:\\Firebot\\${quotes}`, `_id,text,originator,creator,game,createdAt\n${line}\n`));
});

/** One of each outcome a command can have. */
const COMES: Record<string, (world: World, i: number) => Promise<unknown> | void> = {
  "not at all": ({ firebot }, i) => void firebot.holds.commands.push({ trigger: `!own${i}`, type: "system", active: true, effects: { list: [] } }),
  "with a change": ({ firebot }, i) =>
    void firebot.holds.commands.push({
      ...{ trigger: `!long${i}`, type: "custom", active: true },
      effects: {
        list: [
          { type: "firebot:chat", message: "Hello" },
          { type: "firebot:send-discord-message", content: "Hello" },
        ],
      },
    }),
  "with a name I use": async (world, i) => {
    await world.commands.have(`!mine${i}`);
    reply(world, `!mine${i}`);
  },
  "as they are": (world, i) => reply(world, `!same${i}`),
};
const reply = ({ firebot }: World, trigger: string): void =>
  void firebot.holds.commands.push({ trigger, type: "custom", active: true, effects: { list: [{ type: "firebot:chat", message: "Hello" }] } });
/** And one of everything else it can have. */
Given("Firebot has {int} commands, and of these:", async (world: World, count: number, { rows }: Under) => {
  const { firebot } = world;
  firebot.isOpen = true;
  let made = 0;
  for (const { "how many": many = "", "come across": come = "" } of rows) {
    const make = COMES[come];
    if (!make) throw new Error(`A command comes across ${Object.keys(COMES).join(" · ")}, and never "${come}"`);
    for (let i = 0; i < Number(many); i++) await make(world, ++made);
  }
  expect(made).toBe(count);
  firebot.holds.timers.push({
    name: "Follow",
    active: true,
    interval: 1_800,
    requiredChatLines: 5,
    effects: { list: [{ type: "firebot:chat", message: "Follow me!" }] },
  });
  firebot.holds.counters.push({ name: "Deaths", value: 340 });
  firebot.holds.viewerRoles.push({ id: "role-1", name: "Regulars" });
  firebot.people.set("role-1", [world.onTwitch.me]);
  firebot.points.set(world.onTwitch.me, 5);
  firebot.quotes.push({
    _id: 1,
    text: "Never dig straight down",
    originator: "Rookwood",
    creator: "ModMina",
    game: "Minecraft",
    createdAt: "2026-12-01T12:00:00.000Z",
  });
});

// ------------------------------------------------------------ what to read

Page.When("I untick everything on the page", async (world: World) => {
  const boxes = here(world).page.locator("main input[type=checkbox]:checked").filter({ visible: true });
  expect(await boxes.count()).toBeGreaterThan(0);
  while ((await boxes.count()) > 0) {
    await boxes.first().uncheck();
    await world.moment();
  }
});
const stops = new WeakMap<World, string[]>();
/** Round once with Tab, from the top. */
Page.When("I go through the page with the keyboard", async (world: World) => {
  const screen = here(world);
  const been: string[] = [];
  for (;;) {
    await screen.key("Tab");
    const now = await screen.focus();
    if (been.includes(now) || been.length > 60) break;
    been.push(now);
  }
  stops.set(world, been);
});
Page.Then("the keyboard has been on:", (world: World, { rows }: Under) => {
  const been = stops.get(world) ?? [];
  let from = 0;
  for (const { what = "" } of rows) {
    const found = been.findIndex((one, i) => i >= from && one.startsWith(what));
    if (found === -1) throw new Error(`Never on "${what}" after the one before it. It has been on:\n${been.map((one) => `  ${one}`).join("\n")}`);
    from = found + 1;
  }
});
Page.Then("the page says where V1's settings and V1's program are", async (world: World) => {
  const disk = await world.disk();
  const paths = await here(world)
    .page.locator(".si-path")
    .evaluateAll((all) => all.map((one) => (one as unknown as { title: string }).title));
  expect(paths.map((one) => disk.said(one))).toEqual([V1_SETTINGS, V1_PROGRAM]);
});
Page.Then("these are never read:", async (world: World, { rows }: Under) => {
  expect(await texts(here(world), ".si-perms .perm b")).toEqual(rows.map(({ what }) => what));
});

// ------------------------------------------------------------ the check

Page.Then("I can choose what to show:", async (world: World, { rows }: Under) =>
  expect(await here(world).choices("What to show")).toEqual(rows.map(({ tab }) => tab)),
);
/** The groups of the check, in the order they are read: how many each says it has, how many are in rows, and whether it can be opened. */
const groups = async (world: World) =>
  Promise.all(
    (await here(world).page.locator(".si-check tbody").all()).map(async (body) => {
      const head = body.locator(".si-head");
      const isOpen = (await head.count()) > 0;
      const words = (await (isOpen ? head : body.locator(".st")).innerText()).replace(/\s+/g, " ").trim();
      const all = Number(/\d+/.exec(words)?.[0]);
      const rows = await body.locator("tr:not(.si-head, .si-fold)").count();
      return { words, all, rows, more: (await body.getByRole("button", { name: /^Show them/ }).count()) === 1 };
    }),
  );
const GROUPS: Record<string, RegExp> = {
  "Can't come across": /^Can't come across/,
  "With a change": /^With a change/,
  "Names to choose": /names? to choose$/,
  "As they are": /as they are$/,
};
Page.Then("the commands are listed as:", async (world: World, { rows }: Under) => {
  const is = (await groups(world)).map(({ words, all, rows: shown, more }) => ({
    group: Object.entries(GROUPS).find(([, said]) => said.test(words))?.[0] ?? words,
    shown: `${shown === 0 ? "on one line" : shown < all ? "its first few" : "all of it"}${more ? ', with "Show them"' : ""}`,
  }));
  expect(is).toEqual(rows);
});
Page.Then("{int} commands are listed", async (world: World, count: number) => expect((await groups(world)).reduce((sum, { all }) => sum + all, 0)).toBe(count));
Page.Then("the page has one scroll bar", async (world: World) => {
  const scroll = await here(world).page.evaluate(() => {
    type El = { scrollHeight: number; clientHeight: number; className: unknown; tagName: string };
    const page = globalThis as unknown as {
      document: { querySelectorAll(all: string): Iterable<El> };
      getComputedStyle(el: El): { overflowY: string };
    };
    return [...page.document.querySelectorAll("main, main *")]
      .filter((el) => el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(page.getComputedStyle(el).overflowY))
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className)}`);
  });
  expect(scroll).toHaveLength(1);
});
/** The rows of the check, or what the end lists as left behind: each with its reason, on a line of its own in the file. */
Page.Then("the file {string} has every line of the page, with the reasons", async (world: World, name: string) => {
  const lines = (await readFile(await (await world.disk()).find(name), "utf8")).split("\n");
  const page = await here(world).page.evaluate(() => {
    type El = { innerText: string; querySelector(one: string): El | null };
    const all = (selector: string): El[] => [
      ...(globalThis as unknown as { document: { querySelectorAll(all: string): Iterable<El> } }).document.querySelectorAll(selector),
    ];
    const said = (el: El | null | undefined): string => (el?.innerText ?? "").replace(/\s+/g, " ").trim();
    return [
      ...all(".si-check tr:not(.si-head, .si-fold)").map((row) => [said(row.querySelector("td")), said(row.querySelector(".why"))]),
      ...all(".si-perms .perm").map((one) => [said(one.querySelector("b")), said(one.querySelector("span"))]),
    ].filter(([what]) => what !== "");
  });
  expect(page).not.toEqual([]);
  for (const [what = "", why = ""] of page)
    if (!lines.some((line) => line.includes(what) && line.includes(why)))
      throw new Error(`Not in the file: "${what}", as "${why}". It has:\n${lines.join("\n")}`);
});

// ------------------------------------------------------------ the names

const nameRow = async (world: World, name: string) => {
  const row = here(world)
    .page.locator(".clash")
    .filter({ has: here(world).page.locator(".si-clash-name b", { hasText: new RegExp(`^${name.replace("!", "\\!")}$`) }) });
  if ((await row.count()) !== 1) throw new Error(`"${name}" isn't one of the names: ${(await texts(here(world), ".si-clash-name b")).join(" · ")}`);
  return row;
};
Page.Then("the names are on:", async (world: World, { rows }: Under) => {
  const is = await Promise.all(
    (await texts(here(world), ".si-clash-name b")).map(async (name) => ({
      name,
      choice: (await (await nameRow(world, name)).locator("[aria-checked=true], [aria-pressed=true], input:checked + *").first().innerText()).trim(),
    })),
  );
  expect(is).toEqual(rows);
});
Page.Then("each name says what mine does, what Firebot's does, and has {string}", async (world: World, choice: string) => {
  const names = await texts(here(world), ".si-clash-name b");
  expect(names).not.toEqual([]);
  for (const name of names) {
    const row = await nameRow(world, name);
    const sides = (await row.locator(".side").allInnerTexts()).map((one) =>
      one
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    );
    expect(sides.map(([whose]) => whose)).toEqual([name === "!clip" ? "ShowSteward's built-in" : "Yours", "Firebot's"]);
    for (const [whose, does] of sides) expect(does, `what ${whose} ${name} does`).toBeTruthy();
    expect(await row.getByText(choice, { exact: true }).count()).toBe(1);
  }
});
Page.Then("Firebot's {string} becomes {string}", async (world: World, name: string, becomes: string) =>
  expect(await (await nameRow(world, name)).getByRole("textbox").inputValue()).toBe(becomes),
);
Page.When("I name Firebot's {string} {string}", async (world: World, name: string, becomes: string) => {
  await (await nameRow(world, name)).getByRole("textbox").fill(becomes);
  await world.moment();
});

// ------------------------------------------------------------ brought across, and out again

canBeAsked("Bring it all across", "settingsImport.apply");
Page.Then("the page lists what came across, and {string} what didn't, each with why", async (world: World, list: string) => {
  const screen = here(world);
  await heads(screen, list);
  const lines = async (selector: string, why: string) =>
    Promise.all(
      (await screen.page.locator(selector).filter({ visible: true }).all()).map(async (one) => ({
        what: (await one.locator("b").first().innerText()).trim(),
        why: (await one.locator(why).first().innerText()).trim(),
      })),
    );
  const last = (await (await world.client()).request("settingsImport.last", {})).last!;
  expect(last.lines).not.toEqual([]);
  expect(last.leftBehind).not.toEqual([]);
  const flat = (words: string): string => words.replace(/\s+/g, " ").trim();
  expect((await lines(".si-ticks > div", ".muted")).map(({ what, why }) => [what, flat(why)])).toEqual(
    last.lines.map(({ title, detail }) => [title, flat(detail)]),
  );
  const left = await lines(".si-perms .perm", ".grow > span");
  expect(left.map(({ what, why }) => [what, flat(why)])).toEqual(last.leftBehind.slice(0, left.length).map(({ name, why }) => [name, flat(why)]));
  for (const { what, why } of left) expect(why, `why "${what}" was left behind`).not.toBe("");
});
Page.Then("it says it takes out:", async (world: World, { rows }: Under) => {
  const is = await texts(here(world), ".outlist b");
  const kind = (title: string): string =>
    /^\d+ commands?$/.test(title)
      ? "Commands"
      : /\bvideos?$/.test(title)
        ? "Videos"
        : /^\d+ timed messages?$/.test(title)
          ? "Timed messages"
          : title.startsWith("Theme: ")
            ? "Theme"
            : /^\d+ layouts?$/.test(title)
              ? "Layouts"
              : title;
  expect(is.map(kind)).toEqual(rows.map(({ what }) => what));
});
Page.Then("there is no command {string}", async (world: World, name: string) => expect(await world.commands.named(name)).toBeNull());

// ------------------------------------------------------------ V1

Given("Intermission V1 is on this PC", (world: World) => v1Of(world).isHere());
Given("V1's settings are on this PC, and V1's program isn't", async (world: World) => {
  v1Of(world).has.program = false;
  await v1Of(world).isHere();
  // Where the story chooses them from: one with something else in it, and one with the program.
  await v1Of(world).elsewhere();
  await v1Of(world).runsFrom("D:\\Intermission");
});
Given("V1's settings aren't in its folder", async (world: World) => {
  v1Of(world).has.settings = false;
  await v1Of(world).isHere();
  await isAFirebotFile(world, "other-config.json", "another app's settings");
});
Page.Then("each of the first {int} commands says what its video is and how long it lasts", async (world: World, count: number) => {
  const rows = (await texts(here(world), ".si-v1-commands tbody tr td:nth-child(2)")).slice(0, count);
  expect(rows).toHaveLength(count);
  for (const row of rows) expect(row).toMatch(/\w.* · \d+(\.\d+)? s$/);
});
/** What each row says it will play, by the alert. */
const v1Alerts = async (world: World) =>
  Promise.all(
    (await here(world).page.locator(".si-v1-alerts tbody tr").all()).map(async (row) => {
      const [, , alert = "", animation = "", sound = ""] = (await row.locator("td").allInnerTexts()).map((one) => one.replace(/\s+/g, " ").trim());
      return { alert, animation, sound };
    }),
  );
Page.Then("each alert has the animation and the sound it has in {string}", async (world: World, name: string) => {
  const theme = OVERLAY_THEMES.find((one) => one.name === name)!;
  const rows = await v1Alerts(world);
  await bringingOf(world).reads("v1");
  const { alerts } = bringingOf(world).check;
  expect(rows).toHaveLength(alerts.length);
  const wanted = alerts.map(({ targets, note }) => {
    const built = setAnimationFor(theme.id, targets[0] as never)!;
    return {
      animation: `Intermission · ${built.name.split("·").at(-1)!.trim()}`,
      sound: note ? "No sound, as in V1" : (BUILT_IN_SOUNDS.find(({ id }) => id === built.sound)?.name ?? "None"),
    };
  });
  expect(rows.map(({ animation, sound }) => ({ animation, sound }))).toEqual(wanted);
});
/** What is drawn there is something else a moment later, and no sound is heard. */
Page.Then("the alert {string} plays on the page, and I hear nothing", async (world: World, name: string) => {
  const screen = here(world);
  const stage = screen.page.locator("dialog .alerts-stage-box");
  await screen.says(name);
  const seen = new Set<string>();
  await world.time.sees(
    async () => {
      seen.add(await stage.evaluate((el) => (el as unknown as { innerHTML: string }).innerHTML));
      expect(await screen.plays()).toEqual([]);
      expect(seen.size, "how many ways it has been drawn").toBeGreaterThan(3);
    },
    100,
    10_000,
  );
});

// ------------------------------------------------------------ where V1's pages were

Page.Given("I left where V1's pages were for later in setup", (world: World) =>
  bringingOf(world).brings("v1", [{ name: "Where V1's pages were", choice: "Do it later" }]),
);
const scenesShown = async (world: World): Promise<string[]> => (await texts(here(world), ".v1scene .row.top b")).sort();
const scenesOf = (world: World): string[] => [...v1Of(world).places.keys()].sort();
Page.Then("the page shows the {int} scenes V1's pages were in", async (world: World, count: number) => {
  expect(scenesOf(world)).toHaveLength(count);
  await world.time.sees(async () => expect(await scenesShown(world)).toEqual(scenesOf(world)));
});
Page.Then("{string} and its {int} scenes are above setup's own list", async (world: World, heading: string, count: number) => {
  expect(scenesOf(world)).toHaveLength(count);
  expect(await scenesShown(world)).toEqual(scenesOf(world));
  const screen = here(world);
  const [theirs, own] = [screen.page.locator(".si-setup-places"), screen.page.locator("[data-scenes], .setup-scenes, .so-scenes").first()];
  await screen.says(heading, theirs);
  const [above, below] = [await screen.box(theirs), await screen.box(own)];
  expect(above.y + above.height).toBeLessThanOrEqual(below.y);
});
/** A box for each page, where that was, and the same page in words under it with what it becomes. */
Page.Then("each set of scenes shows where each of V1's pages sat, and what it becomes", async (world: World) => {
  const cards = await here(world).page.locator(".v1scene").all();
  expect(cards.length).toBeGreaterThan(0);
  for (const card of cards) {
    const drawn = (await card.locator(".si-v1-stage > *").allInnerTexts()).map((one) => one.trim()).sort();
    const keyed = await card.locator(".v1key > div").all();
    const named = await Promise.all(keyed.map(async (one) => (await one.locator("b").innerText()).trim()));
    const pages = scenesOf(world).map((scene) =>
      Object.keys(v1Of(world).places.get(scene)!)
        .map((page) => page[0]!.toUpperCase() + page.slice(1))
        .sort()
        .join(),
    );
    expect(drawn.map((one) => one.toLowerCase())).toEqual([...named].sort().map((one) => one.toLowerCase()));
    expect(pages).toContain([...named].sort().join());
    for (const one of keyed) expect((await one.locator("span").last().innerText()).trim()).toMatch(/^(Alerts|Command videos|Chat|Now playing), /);
  }
});
Page.Then("the page has only the layouts and V1's sources", async (world: World) => {
  expect(await texts(here(world), ".si-ticks b")).toEqual([expect.stringMatching(/layouts/i)]);
  await heads(here(world), "V1's sources in OBS");
  await here(world).hasNo("Take it all out again");
  await here(world).saysNot("Left behind");
});
