/** HTML for alerts that came in a file: looked at on its page before it is used, and what is found out about it there. */
import { expect } from "vitest";
import { ADDABLE_WIDGET_TYPES, ALERT_LOOK_KINDS, type LookContent, type LookType } from "../../../../packages/protocol/src/index.js";
import { previewed } from "../../run/look-previews.js";
import { kindNames } from "../../run/overlay-page.js";
import { previews } from "../../run/previews.js";
import { htmlCalled, meetsHtml, nameOf } from "../../run/own-html.js";
import { sourceOf } from "../../run/own-looks.js";
import { at, justBefore } from "../../run/steps.js";
import { cardsUnder } from "../../run/theme-screen.js";
import type { World } from "../../run/world.js";
import { choose } from "../shared/folders.js";
import { alertCalled, alertsIn } from "./alert-preview.js";
import { fileOfMine } from "./files.js";
import { opensHtml } from "./html-editor.js";
import { hides } from "./html-trouble.js";
import { importsTheme, previewDraws } from "./theme-page.js";

const page = at("screen");

// ------------------------------------------------------------ what is in one

const IS_FINE = ["shows", "is quick"];
const NEVER = "never finishes being drawn";
const HIDES = "has words nobody can see";
/** "as a donation | never finishes being drawn": whichever of them is so, and the others are fine. */
export async function cardThat(world: World, name: string, rows: readonly { what?: string; is?: string }[]): Promise<LookContent | null> {
  let card: LookContent | null = null;
  for (const { what = "", is = "" } of rows) {
    const [, as] = /^as an? (.+)$/.exec(what) ?? [];
    if (as === undefined) return null;
    // Each file's is another, by the line it begins with.
    const plain = await htmlCalled(world, "my own HTML", "alert");
    const named = (it: LookContent): LookContent => ({ ...it, html: `<!-- ${name} -->\n${it.html}` });
    card ??= named(plain);
    if (is === HIDES) card = named(await hides(world, alertCalled(as)));
    else if (is === NEVER) neverDraws(world, card, as);
    else if (!IS_FINE.includes(is)) throw new Error(`Say what a card that "${is}" is, in steps/looks/cards-from-a-file.ts`);
  }
  if (card) meetsHtml(world, `what ${name} has`, "alert", card);
  return card;
}
const neverDraws = (world: World, it: { html: string; css: string }, as: string): void =>
  void world.overlay.troubles.neverAs.set(sourceOf(it), ALERT_LOOK_KINDS[alertCalled(as)].className);

const NEVER_AS = /^I type "(<p>HTML that never finishes as an? (.+)<\/p>)" in "HTML"$/;
justBefore(NEVER_AS, async (world) => {
  const [, html = "", as = ""] = [...world.story, ...world.toCome].map((words) => NEVER_AS.exec(words)).find(Boolean)!;
  const css = await world.windows.front().page.locator('textarea[aria-label="CSS"]').inputValue();
  neverDraws(world, { html, css }, as);
});

// ------------------------------------------------------------ looking at it

/** On its own line: where one waits, the dialog's own button says the same. */
async function looksAt(world: World, name: string): Promise<void> {
  const { page: open } = world.windows.front();
  await open
    .locator("dialog:modal .lks-row")
    .getByRole("button", { name: `Look at ${name}`, exact: true })
    .click();
  await world.moment();
}

/** How long the page has to wait for it, where the story is about what comes before. */
const LATE_MS = 1_500;
const DRAWN = "the preview has drawn it";
const PLAYED = "the preview has played the alert";
page.When("I look at the HTML for {string} in {string}", async (world: World, name: string, file: string) => {
  // What the page had open before is behind it.
  if (world.windows.isOpen() && (await world.windows.front().offers("Use it"))) await world.windows.front().press("Cancel");
  // It plays by itself only where Windows shows animations: from here, so that nothing else on the page plays with it.
  const begins = async (): Promise<void> => {
    if (world.toCome.includes(DRAWN)) world.overlay.troubles.allLoading = world.time.now() + LATE_MS;
    if (world.toCome.includes(PLAYED)) await world.windows.windowsIsSetTo({ reducedMotion: "no-preference" });
  };
  if (/\.html$/.test(file)) {
    await importsTheme(world, file);
    await begins();
    await looksAt(world, name);
  } else {
    if (!world.windows.isOpen()) await opensHtml(world, name, "My Marquee");
    await fileOfMine(world, file);
    const screen = world.windows.front();
    // One that never draws has it in what is said of that, too.
    const another = screen.page.locator("dialog:modal").getByRole("button", { name: "Choose a different file" });
    if ((await another.count()) > 0) {
      await another.last().click();
      await world.moment();
    } else {
      await screen.press("More");
      await screen.press("Start from something else…");
      await screen.choose("A file…");
      await screen.press("Use this one");
    }
    await begins();
    await choose(world, file);
  }
  // Each kind of alert is drawn once, one after another.
  if (!world.toCome.includes(DRAWN)) await hasDrawn(world);
});
/** Looked at on its own page, and kept: the next that waits to be looked at is open then. */
page.Given("I kept the HTML in {string} for {string}", async (world: World, file: string, name: string) => {
  await importsTheme(world, file);
  const screen = world.windows.front();
  await looksAt(world, name);
  await hasDrawn(world);
  await screen.press("Keep it, see the next");
});
justBefore(/^I (press "Look again" on|choose the file) /, (world) => {
  if (world.toCome.includes(DRAWN)) world.overlay.troubles.allLoading = world.time.now() + LATE_MS;
});
const WAITING = /^Drawing it/m;
const hasDrawn = (world: World): Promise<void> =>
  world.time.sees(
    async () => expect(await world.windows.front().page.locator(".lks-inside").innerText(), "what is said of it").not.toMatch(WAITING),
    // An alert that plays is drawn afresh in every moment that is looked at.
    500,
    15_000,
  );
page.When(DRAWN, async (world: World) => {
  await world.time.advance(LATE_MS);
  await hasDrawn(world);
});
page.Then(PLAYED, (world: World) =>
  world.time.sees(
    () =>
      expect(
        alertsIn(world).map(({ time }) => time.held),
        "alerts that stand still",
      ).toContain(false),
    100,
    5_000,
  ),
);
/** What is looked at by its own name, "Goal bar", or by the kind of alert it is tried as, "Donation". */
previews.push(async (world, words) => {
  if (!world.windows.isOpen() || (await world.windows.front().page.locator("dialog:modal .lks-inside").count()) === 0) return false;
  const kind = Object.entries(ALERT_LOOK_KINDS).find(([, { label }]) => label === words)?.[0];
  if (kind === undefined && !ADDABLE_WIDGET_TYPES.some((type) => kindNames(type).includes(words))) return false;
  await world.time.sees(
    () => {
      const drawn = [...previewed(world).flatMap(({ names }) => names), ...alertsIn(world).flatMap(({ sample }) => (sample.alert === kind ? [words] : []))];
      expect(drawn, "what is drawn in the preview").toContain(words);
    },
    100,
    5_000,
  );
  return true;
});
page.Then('the page has a time line and "Try it as"', async (world: World) => {
  const { page: open } = world.windows.front();
  expect(await open.locator("dialog:modal").getByRole("slider").count(), "a time line").toBe(1);
  expect(await open.locator("dialog:modal").getByRole("combobox", { name: "Try it as" }).count(), "Try it as").toBe(1);
});
page.Then("the page shows what is inside it, its HTML as words, and buttons that try it", async (world: World) => {
  const open = world.windows.front().page.locator("dialog:modal");
  const inside = await open.locator(".lks-inside").innerText();
  expect(inside.split("\n").length, `what is said to be inside: ${inside}`).toBeGreaterThan(2);
  const code = open.locator(".lks-code");
  expect(await code.innerText(), "its HTML, to be read").toMatch(/<\w+[^>]*>/);
  expect(await code.locator("textarea, [contenteditable]").count(), "places to change it").toBe(0);
  const tries = open.getByRole("group", { name: "Try it with made-up events" }).getByRole("button");
  expect(await tries.count(), "buttons that try it").toBeGreaterThan(0);
  const before = JSON.stringify(previewed(world).map(({ now }) => now));
  await tries.first().click();
  await world.time.sees(
    () => expect(JSON.stringify(previewed(world).map(({ now }) => now)), "what the preview draws once I press one").not.toBe(before),
    100,
    5_000,
  );
});
page.Then("{string} is the first choice for {string}", async (world: World, choice: string, name: string) => {
  expect((await world.windows.front().choices(name))[0]).toBe(choice);
});
/** "Goal bar, on Arcade's card": what the picture of a theme has of mine, by the Themes page. */
previewDraws.push(async (world, part, what) => {
  const [, name, theme] = /^(.+), on (.+)'s card$/.exec(part) ?? [];
  if (name === undefined || what !== "HTML") return null;
  let is = "nothing";
  await world.time.sees(
    async () => {
      const cards = await cardsUnder(world.windows.front(), "Your themes");
      expect(
        cards.map((one) => one.name),
        "the cards of my themes",
      ).toContain(theme);
      const found = previewed(world).filter(({ names, drawnWith }) => names.includes(name) && drawnWith?.look);
      if (found.length !== 1)
        throw new Error(
          `${found.length} previews of "${name}" have HTML of mine. On it: ${previewed(world)
            .map(({ names }) => names[0])
            .join(" · ")}`,
        );
      is = nameOf(world, found[0]!.type as LookType, found[0]!.drawnWith!);
    },
    100,
    5_000,
  );
  return is;
});
page.Then("I am told that it is not saved, and why", async (world: World) => {
  await world.time.sees(() => world.windows.front().told("Not saved"), 250, 10_000);
  await world.windows.front().told("Alert card couldn't be drawn. Its Checks tab says why.");
});
