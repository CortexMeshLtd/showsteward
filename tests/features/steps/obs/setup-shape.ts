/** The shape every page of setup has: its heading, its foot, and the buttons in it. */
import { expect } from "vitest";
import { goInSetup } from "../../run/setup-pages.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

interface Side {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Shape {
  heading: string;
  /** "Step 1 of 7 · Twitch". */
  where: string;
  /** How far down the page it opened, and where its heading is. */
  scrolled: number;
  headingAt: number;
  /** More than the window has room for: its foot stays at the window's bottom. */
  isLong: boolean;
  page: Side;
  step: Side;
  foot: Side;
  buttons: (Side & { words: string; isMain: boolean; isBack: boolean })[];
}
const shapeNow = async (world: World): Promise<Shape> =>
  world.windows.front().page.evaluate(() => {
    interface El {
      innerText: string;
      scrollTop: number;
      scrollHeight: number;
      clientHeight: number;
      className: string;
      parentElement: El;
      getBoundingClientRect(): Side;
      querySelector(selector: string): El;
      querySelectorAll(selector: string): Iterable<El>;
    }
    const { document } = globalThis as unknown as { document: El };
    const side = (el: El): Side => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left, right, top, bottom };
    };
    const main = document.querySelector("#content");
    const foot = main.querySelector(".wizard-foot");
    return {
      heading: main.querySelector("h1").innerText.trim(),
      where: foot.querySelector(".where").innerText,
      scrolled: main.scrollTop,
      headingAt: side(main.querySelector("h1")).top,
      isLong: main.scrollHeight > main.clientHeight,
      page: side(main),
      step: side(main.querySelector(".wizard-card")),
      foot: side(foot),
      buttons: [...foot.querySelectorAll("button")].map((el) => ({
        ...side(el),
        words: el.innerText.trim(),
        isMain: el.className.split(" ").includes("primary"),
        isBack: el.parentElement.className.split(" ").includes("wz-start"),
      })),
    };
  });

const steps = new WeakMap<World, Shape[]>();
Page.Given("setup is open", (world: World) => goInSetup(world, "Connect your Twitch channel"));
Page.When("I go through every step", async (world: World) => {
  const shapes: Shape[] = [];
  steps.set(world, shapes);
  const { page } = world.windows.front();
  while (!(await world.windows.front().setupPlace())?.includes("Finish")) {
    const shape = await shapeNow(world);
    if (shapes.some(({ heading }) => heading === shape.heading)) throw new Error(`"${shape.heading}" comes twice`);
    shapes.push(shape);
    // As far down as whoever has read all of it is.
    await page.locator("#content").evaluate((main) => {
      const it = main as unknown as { scrollTop: number; scrollHeight: number };
      it.scrollTop = it.scrollHeight;
    });
    await world.windows.front().press("Skip this step");
  }
  shapes.push(await shapeNow(world));
  // As many as its foot says, and Finish.
  expect(shapes.length).toBe(Number(/ of (\d+)/.exec(shapes[0]!.where)?.[1]) + 1);
});
const each = (world: World): Shape[] => {
  const all = steps.get(world);
  if (!all) throw new Error("I have not gone through setup's steps yet");
  return all;
};
Page.Then("each starts at the top, with its heading in the same place", (world: World) => {
  const [first, ...more] = each(world);
  expect(first!.scrolled).toBe(0);
  expect(more.map(({ heading, scrolled, headingAt }) => ({ heading, scrolled, headingAt }))).toEqual(
    more.map(({ heading }) => ({ heading, scrolled: 0, headingAt: first!.headingAt })),
  );
});
/** The most there is between a step and its buttons, and how exactly they are in line. */
const [GAP, NEAR] = [60, 2];
Page.Then('"Back" and the main button are right under the step', (world: World) => {
  const wrong = each(world).flatMap(({ heading, isLong, page, step, foot, buttons }) => {
    const says = (what: string): string[] => [`${heading}: ${what}`];
    const isUnder = isLong ? Math.abs(foot.bottom - page.bottom) <= NEAR : foot.top >= step.bottom && foot.top - step.bottom <= GAP;
    const back = buttons.find(({ isBack }) => isBack);
    const main = buttons.at(-1);
    return [
      ...(isUnder ? [] : says(`the buttons are at ${foot.top}, and the step ends at ${step.bottom}`)),
      ...(back?.words === "Back" && Math.abs(back.left - step.left) <= NEAR ? [] : says(`"Back" is at ${back?.left}, and the step begins at ${step.left}`)),
      ...(main && Math.abs(main.right - step.right) <= NEAR ? [] : says(`the main button ends at ${main?.right}, and the step at ${step.right}`)),
    ];
  });
  expect(wrong).toEqual([]);
});
Page.Then("the button to pass over it always says {string}", (world: World, words: string) => {
  // Finish is the end: there is nothing to pass over.
  const skips = each(world)
    .slice(0, -1)
    .map(({ heading, buttons }) => ({ heading, says: buttons.filter(({ isMain, isBack }) => !isMain && !isBack).map((one) => one.words) }));
  expect(skips).toEqual(skips.map(({ heading }) => ({ heading, says: [words] })));
});
Page.Then("the foot of setup stays in sight", async (world: World) => {
  const { foot, page, buttons } = await shapeNow(world);
  const size = world.windows.front().page.viewportSize()!;
  expect(foot.top).toBeGreaterThanOrEqual(page.top);
  expect(foot.bottom).toBeLessThanOrEqual(size.height + 1);
  expect(buttons.length).toBeGreaterThan(0);
  for (const { left, right, top, bottom } of buttons) {
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(size.width);
    expect(top).toBeGreaterThanOrEqual(foot.top);
    expect(bottom).toBeLessThanOrEqual(foot.bottom);
  }
});
