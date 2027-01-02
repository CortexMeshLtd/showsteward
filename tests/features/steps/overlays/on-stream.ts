/** What each kind of widget has on stream, by the words this part's scenarios have for it. */
import { expect } from "vitest";
import { drawnThere, saysDrawn } from "../../run/look-previews.js";
import { aColumn, plain, says } from "../../run/seeing.js";
import { at, beforeWhen, justBefore, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** The place is before each name, and no list says it again. */
aColumn("who", ({ it }) => String(it.texts.name ?? ""), "leaderboard");
aColumn("has", ({ it }) => String(it.texts.amount ?? ""), "leaderboard");
/** "+200 Coins" and "200" are the same to a story. */
const amount = ({ it }: { it: { texts: Readonly<Record<string, string>> } }): string => (it.texts.amount ?? "").replace(/^\+/, "").replaceAll(",", "");
aColumn("crew", ({ it }) => String(it.texts.name ?? ""), "heist-card");
aColumn("put in", amount, "heist-card");
aColumn("result", amount, "heist-card");
/** The names its page was given, which are never saved in the layout. */
Then("the emote wall leaves out {string}", async (world: World, name: string) => {
  await world.time.settle();
  const walls = world.overlay.onAir().flatMap((page) => page.state?.layout.widgets.filter(({ type }) => type === "emote-wall") ?? []);
  expect(walls).toHaveLength(1);
  expect((walls[0]!.live as { hiddenNames?: string[] } | undefined)?.hiddenNames ?? []).toContain(name.toLowerCase());
});
Then("on stream, {string} has {int} event(s)", (world: World, name: string, count: number) =>
  world.time.sees(
    () => {
      const [list] = world.overlay.called(name);
      const has = list?.lines.length ?? 0;
      if (has !== count) throw new Error(`"${name}" has ${has}. On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    2_000,
  ),
);

/** Every theme moves the time of the card that it is told is at its last call. On its settings' page it is the pretend one. */
Then("the time left pulses", async (world: World) => {
  await world.time.settle();
  const picture = await drawnThere(world);
  const cards =
    picture && (await picture.count()) > 0
      ? (await picture.locator(".ss-drawn body").evaluateAll((all) => (all as unknown as { className: string }[]).map((one) => one.className))).map((one) =>
          one.split(" "),
        )
      : world.overlay.called("Heist card").map(({ now }) => now?.classes);
  expect(cards).toEqual([expect.arrayContaining(["last-call"])]);
});

/** A line that stands out for a moment. Whoever is at the top already has only their number lit when it goes up. */
const isLit = (world: World, words: string): boolean =>
  world.overlay
    .shows()
    .flatMap(({ lines }) => lines)
    .some(({ words: line, it: { classes, texts } }) =>
      classes.includes("ahead")
        ? String(texts.amount ?? "").includes(words)
        : ["lit", "up", "lead"].some((one) => classes.includes(one)) && line.includes(words),
    );
Then("on stream, {string} {is} lit", async (world: World, words: string, is: boolean) => {
  const { overlay, time } = world;
  const there = (): void => {
    if (!overlay.inWords().includes(words)) throw new Error(`"${words}" isn't on stream. On stream now:\n  ${overlay.inWords()}`);
  };
  if (is)
    return time.sees(
      () => {
        there();
        if (!isLit(world, words)) throw new Error(`"${words}" is there, and isn't lit`);
      },
      100,
      1_000,
    );
  await time.settle();
  there();
  if (isLit(world, words)) throw new Error(`"${words}" is lit`);
});

/** What a widget has said since what I did last, one after another: looked at every tenth of a second. */
const said = new WeakMap<World, string[]>();
const wordsOf = (world: World, name: string): string => world.overlay.called(name)[0]?.words ?? "nothing";
beforeWhen(/^on stream, "(.*)" has changed \d+ times?$/, (world, name) => {
  if (!said.has(world)) {
    const looks = setInterval(() => {
      const all = said.get(world)!;
      const now = wordsOf(world, name);
      if (now !== all.at(-1)) all.push(now);
    }, 100);
    world.after(() => clearInterval(looks));
  }
  said.set(world, [wordsOf(world, name)]);
  return Promise.resolve();
});
Then("on stream, {string} has changed {int} time(s)", (world: World, _: string, times: number) => {
  const all = said.get(world)!;
  if (all.length - 1 !== times) throw new Error(`It has changed ${all.length - 1} times:\n  ${all.join("\n  ")}`);
});

// ------------------------------------------------------------ the Leaderboard's own page

/** All that its preview has said since its page opened, however short it was there. */
const everShown = (world: World): Promise<string[]> =>
  world.windows.front().page.evaluate(() => (globalThis as unknown as { previewSaid: string[] }).previewSaid);
justBefore(/^I open the settings of the widget "Leaderboard"$/, async (world) => {
  if (!world.story.some((words) => words.startsWith("the preview never showed"))) return;
  await world.windows.show("studio");
  await world.windows.front().page.evaluate(() => {
    interface Root {
      textContent: string | null;
    }
    const it = globalThis as unknown as {
      previewSaid: string[];
      Element: { prototype: { attachShadow: (this: unknown, how: unknown) => Root } };
      MutationObserver: new (seen: () => void) => { observe(of: unknown, what: object): void };
    };
    const said: string[] = (it.previewSaid = []);
    const attaches = it.Element.prototype.attachShadow;
    it.Element.prototype.attachShadow = function (how) {
      const root = attaches.call(this, how);
      new it.MutationObserver(() => said.push(root.textContent ?? "")).observe(root, { subtree: true, childList: true, characterData: true });
      return root;
    };
  });
});
at("screen").Then("the preview never showed {string}", async (world: World, words: string) => {
  const all = await everShown(world);
  // It is seen to have been looked at: what it shows now is among it.
  const now = (await (await drawnThere(world))!.locator(".ss-drawn .label").allInnerTexts())[0];
  expect(
    all.some((one) => saysDrawn(one, now!)),
    `what the preview has said: ${all.join(" / ")}`,
  ).toBe(true);
  expect(all.filter((one) => saysDrawn(one, words))).toEqual([]);
});
at("screen").Then("the preview shows {int} viewers, with {string} first at {string}", (world: World, count: number, name: string, has: string) =>
  world.time.sees(async () => {
    const rows = (await (await drawnThere(world))!.locator(".ss-drawn .row").allInnerTexts()).map(plain);
    expect(rows).toHaveLength(count);
    expect(says(rows[0]!, name) && says(rows[0]!, has), rows[0]).toBe(true);
  }),
);
