/** The row at the top of the Chat panel, the chips beneath it, and the bar along the top of the dashboard that they leave in sight. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { personCalled } from "../../run/people.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");

const dashboard = (world: World): Promise<Screen> => world.windows.show("dashboard");
const chatPanel = async (world: World): Promise<Locator> => (await dashboard(world)).thing("Chat");

Given("I opened {string}", async (world: World, name: string) => (await dashboard(world)).unfold(name));

/** In pixels. */
const WIDTHS: Record<string, number> = { wide: 700, "too narrow for both names": 600, "a little narrow": 440, "narrower still": 340 };
When("the Chat panel is made {string}", async (world: World, how: string) => {
  const width = WIDTHS[how];
  if (width === undefined) throw new Error(`Say how wide "${how}" is. There are: ${Object.keys(WIDTHS).join(" · ")}`);
  await (await dashboard(world)).widenPanel("Chat", width);
});

/** What is written on each, or else its name. All in one row, and nothing of it cut off. */
Then("the top of the Chat panel has, on one row:", async (world: World, { rows }: Under) => {
  const screen = await dashboard(world);
  const head = screen.headOf(await chatPanel(world));
  const buttons = await head.getByRole("button").filter({ visible: true }).all();
  const has = await Promise.all(
    buttons.map(async (one) => {
      const name = (await one.getAttribute("aria-label")) ?? "";
      if (await one.evaluate((el) => (el as unknown as { matches(selector: string): boolean }).matches(".dash-options"))) return "⋯";
      return (await one.innerText()).replace(/\s+/g, " ").trim() || name;
    }),
  );
  expect(has).toEqual(rows.map((one) => one.button));
  const [first, ...rest] = await Promise.all(buttons.map((one) => one.boundingBox()));
  const middle = first!.y + first!.height / 2;
  if (rest.some((box) => box!.y > middle || box!.y + box!.height < middle)) throw new Error("They are not on one row");
  const cut = await screen.cutOff(head);
  if (cut.length > 0) throw new Error(`These are cut off: ${cut.join(" · ")}`);
});

// ------------------------------------------------------------ the chips

/** "Pinned: Rookwood: …" is that, and whatever the message is. */
const isChip = (chip: string | null, wanted: string): boolean => (wanted.endsWith("…") ? chip?.startsWith(wanted.slice(0, -1)) === true : chip === wanted);
Then("the Chat panel has the chips:", async (world: World, { rows }: Under) => {
  const all = (await dashboard(world)).page.getByRole("group", { name: "What is on in chat" }).locator(".chat-strip-chip").filter({ visible: true });
  const chips = await all.evaluateAll((all) => (all as unknown as { getAttribute(name: string): string | null }[]).map((el) => el.getAttribute("aria-label")));
  const wanted = rows.map(({ chip = "" }) => chip);
  if (chips.length !== wanted.length || !chips.every((chip, i) => isChip(chip, wanted[i]!))) throw new Error(`The chips are:\n  ${chips.join("\n  ")}`);
});
/** What each stands for has happened. */
Given("the Chat panel has the chips:", async (world: World, { rows }: Under) => {
  const { onTwitch } = world;
  const client = await world.client();
  const says = async (who: string): Promise<string> => {
    await world.says(personCalled(who), "hello");
    return onTwitch.lastLineOf(personCalled(who)).id;
  };
  for (const { chip = "" } of rows) {
    const [, what, who = ""] = /^(Shield mode on|Shared with|Pinned|On stream):? ?([^:]*)/.exec(chip) ?? [];
    if (what === "Shield mode on") await world.puts(() => client.request("shield.set", { on: true }));
    else if (what === "Shared with") await onTwitch.shares([personCalled(who)]);
    else if (what === "Pinned") {
      const messageId = await says(who);
      await world.puts(() => client.request("chat.pin", { messageId }));
    } else if (what === "On stream") {
      await world.overlay.ready();
      const messageId = await says(who);
      await world.puts(() => client.request("chatHighlight.show", { messageId }));
    } else throw new Error(`Say what puts the chip "${chip}" there`);
  }
});
Then("the messages have more than half of the Chat panel", async (world: World) => {
  const panel = await (await chatPanel(world)).boundingBox();
  const log = await (await dashboard(world)).page.locator(".chat-scroller").boundingBox();
  expect(log!.height / panel!.height).toBeGreaterThan(0.5);
});

// ------------------------------------------------------------ the bar along the top

Then("the whole top bar is in view, with Panic, the ad timer and how long I have been live", async (world: World) => {
  const { page } = await dashboard(world);
  const bar = page.locator("#topbar");
  expect(await bar.locator("#live-chip").innerText()).toMatch(/LIVE\s+\d+:\d\d/);
  expect((await bar.innerText()).replace(/\s+/g, " ")).toMatch(/ad in 1[12]:\d\d/i);
  expect(await bar.getByRole("button", { name: /^Panic button/ }).count()).toBe(1);
  // Nothing in front of it, all the way along.
  const hidden = await bar.evaluate((el) => {
    const { left, top, width, height } = (
      el as unknown as { getBoundingClientRect(): Record<"left" | "top" | "width" | "height", number> }
    ).getBoundingClientRect();
    const { document } = globalThis as unknown as { document: { elementFromPoint(x: number, y: number): unknown } };
    const there = (x: number): boolean => (el as unknown as { contains(other: unknown): boolean }).contains(document.elementFromPoint(x, top + height / 2));
    return Array.from({ length: 50 }, (_, i) => left + ((i + 0.5) * width) / 50).filter((x) => !there(x));
  });
  expect(hidden).toEqual([]);
});
