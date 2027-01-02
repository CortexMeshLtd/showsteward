/** The compact strip: its counters and its chat. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import { canBeAsked } from "../../run/asked.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";
import { liveFor } from "../shared/stream.js";

const Page = at("screen");
const here = (world: World) => world.windows.front();
canBeAsked<{ text: string }>("Send a message", "chat.send", { with: ({ text }) => ({ Message: text }) });

/** What each part of the strip is there, and what it says. */
const PARTS: [RegExp, (strip: Screen["page"], said: string) => Locator][] = [
  [/^how long I've been live$/, (strip) => strip.locator("#compact-live .num")],
  [/ viewers$/, (strip) => strip.locator("#compact-viewers")],
  [/^OBS, in green$/, (strip) => strip.locator("#compact-obs.good")],
  [/^next ad in /, (strip) => strip.locator("#compact-ad")],
  [/^(Pause alerts|Chat)$/, (strip, said) => strip.getByRole("button", { name: said, exact: true })],
  [/^Panic$/, (strip) => strip.getByRole("button", { name: /^Panic button\. / })],
  [/^\w+: /, (strip, said) => strip.locator("#compact-chat .chat-line").filter({ hasText: said })],
  [/^Shared chat started\. /, (strip, said) => strip.locator("#compact-chat .chat-line").filter({ hasText: said })],
  [/^the message box$/, (strip) => strip.locator("#compact-message")],
  [/^the music$/, (strip) => strip.locator("#compact-music")],
];
/** From its top, and from the left on one line. Nothing else is said in its chat. */
Page.Then("the compact strip has, from its top:", async (world: World, { rows }: Under) => {
  await world.moment();
  const { page } = here(world);
  const names = rows.map(({ what = "" }) => what);
  let before = { x: 0, y: 0, width: 0, height: 0 };
  for (const name of names) {
    const part = PARTS.find(([words]) => words.test(name));
    if (!part) throw new Error(`Say what "${name}" is in the strip, in steps/shell/strip.ts`);
    const it = part[1](page, name);
    expect({ name, there: await it.count() }).toEqual({ name, there: 1 });
    const says = /^how long/.test(name) ? await liveFor(world) : (/^\d+ viewers$/.exec(name)?.[0] ?? /^next ad in (.+)$/.exec(name)?.[1]);
    if (says) expect((await it.innerText()).replace(/\s+/g, " ").toLowerCase()).toContain(says);
    const box = (await it.boundingBox())!;
    const [middle, was] = [box.y + box.height / 2, before.y + before.height / 2];
    if (middle <= before.y + before.height && Math.abs(middle - was) < Math.max(box.height, before.height) / 2)
      expect(box.x).toBeGreaterThanOrEqual(before.x + before.width - 1);
    else expect(middle).toBeGreaterThan(was);
    before = box;
  }
  expect(await page.locator("#compact-chat .chat-line").count()).toBe(names.filter((name) => /^(\w+: |Shared chat )/.test(name)).length);
});
Page.Then("the compact strip says how long I've been live", async (world: World) => {
  await world.moment();
  expect(await here(world).page.locator("#compact-live .num").innerText()).toBe(await liveFor(world));
});
Page.Then("{int} counters fit in the compact strip", async (world: World, count: number) => {
  await world.moment();
  const { page } = here(world);
  const counters = page.getByRole("list", { name: "Counters", exact: true }).getByRole("listitem");
  expect(await counters.count()).toBe(count);
  // None of them is cut off, or reaches over what is beside it.
  const { width } = page.viewportSize()!;
  let end = 0;
  for (const counter of await counters.all()) {
    const box = (await counter.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(end);
    end = box.x + box.width;
  }
  expect(end).toBeLessThanOrEqual(width);
});
Page.Then("the compact strip shows at least {int} lines of chat", async (world: World, lines: number) => {
  const { page } = here(world);
  const chat = (await page.getByRole("log", { name: "Latest chat" }).boundingBox())!;
  // One line of it, as high as the words are.
  const line = await page.getByRole("log", { name: "Latest chat" }).evaluate((it) => {
    const { fontSize, lineHeight } = (globalThis as unknown as { getComputedStyle(it: unknown): Record<string, string> }).getComputedStyle(it);
    return parseFloat(lineHeight!) || parseFloat(fontSize!) * 1.4;
  });
  expect(chat.height / line).toBeGreaterThanOrEqual(lines);
});
