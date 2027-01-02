/** Where the music comes from: folders, Plex and the sites of the web player. */
import { expect } from "vitest";
import { at, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Then } = at("screen");

Given("I have folders, Plex libraries and sites in the web player", async (world: World) => {
  await world.music.have([
    { title: "First Light", folder: "My music" },
    { title: "Low Tide", folder: "Quiet" },
  ]);
  await world.plex.has("Attic", [
    { name: "Music", songs: 220, label: "stream" },
    { name: "Picks for stream", songs: 12, label: "listen-only" },
  ]);
  const client = await world.client();
  expect(await client.request("webPlayer.addSite", { name: "Moss Radio", url: "https://moss-radio.example", label: "stream" })).toMatchObject({ ok: true });
});

interface Box {
  left: number;
  top: number;
  bottom: number;
}
/** The Sources page as it is laid out: each group of places with its column's edge, and the parts of each line in it. */
const layout = (world: World): Promise<{ group: Box; lines: { name: Box; count: Box | null; label: Box | null; words: string[] }[] }[]> =>
  world.windows
    .front()
    .page.locator(".page-cols > *")
    .evaluateAll((groups) => {
      interface El {
        innerText: string;
        querySelector(selector: string): El | null;
        querySelectorAll(selector: string): Iterable<El>;
        getBoundingClientRect(): Box & { width: number };
      }
      const box = (el: El | null): Box | null => {
        const { left, top, bottom, width } = el?.getBoundingClientRect() ?? { left: 0, top: 0, bottom: 0, width: 0 };
        return width > 0 ? { left: Math.round(left), top: Math.round(top), bottom: Math.round(bottom) } : null;
      };
      return (groups as unknown as El[]).map((group) => ({
        group: box(group)!,
        lines: [...group.querySelectorAll(".music-src-row")].map((row) => ({
          name: box(row.querySelector(".music-src-name .t") ?? row.querySelector(".music-src-name"))!,
          count: row.querySelector(".music-src-count")!.innerText.trim() ? box(row.querySelector(".music-src-count")) : null,
          label: box(row.querySelector(".music-src-label button")),
          words: row.innerText.split(/[\n·]/).map((words) => words.trim()),
        })),
      }));
    });
Then("the label buttons in each column start one under the other", async (world: World) => {
  const groups = await layout(world);
  const labels = groups.flatMap(({ group, lines }) => lines.flatMap(({ label }) => (label ? [{ column: group.left, ...label }] : [])));
  // Two folders, two libraries and Moss Radio, at the least.
  expect(labels.length).toBeGreaterThanOrEqual(5);
  for (const column of new Set(labels.map((label) => label.column))) {
    const here = labels.filter((label) => label.column === column).sort((a, b) => a.top - b.top);
    expect(here.map(({ left }) => left)).toEqual(here.map(() => here[0]!.left));
    for (const [i, label] of here.slice(1).entries()) expect(label.top).toBeGreaterThanOrEqual(here[i]!.bottom);
  }
});
Then("the groups are in {string}", async (world: World, columns: string) => {
  const groups = await layout(world);
  const edges = [...new Set(groups.map(({ group }) => group.left))];
  const tops = edges.map((edge) => Math.min(...groups.filter(({ group }) => group.left === edge).map(({ group }) => group.top)));
  const counts = groups.flatMap(({ lines }) => lines).filter(({ count }) => count !== null);
  expect(counts.length).toBeGreaterThanOrEqual(4);
  if (columns === "two columns that start level") {
    expect(edges).toHaveLength(2);
    expect(tops[1]).toBe(tops[0]);
  } else if (columns === "one column, with counts under names") {
    expect(edges).toHaveLength(1);
    for (const { name, count } of counts) expect(count!.top).toBeGreaterThanOrEqual(name.bottom);
  } else throw new Error(`Say how the groups are when they are in "${columns}", in steps/music/sources.ts`);
});
Then("no line repeats {string}, {string} or {string}", async (world: World, ...names: string[]) => {
  const words = (await layout(world)).flatMap(({ lines }) => lines.flatMap((line) => line.words));
  expect(words).toContain("Moss Radio");
  expect(words.filter((word) => names.includes(word))).toEqual([]);
});
Then("Plex's {string} is on the same line as its heading", async (world: World, button: string) => {
  const head = world.windows.front().page.locator("#sources-plex .sec-head");
  const middle = async (role: "heading" | "button", name: string): Promise<number> => {
    const { y, height } = (await head.getByRole(role, { name }).boundingBox())!;
    return y + height / 2;
  };
  expect(Math.abs((await middle("button", button)) - (await middle("heading", "Plex")))).toBeLessThan(8);
});

Given("the web player has the site {string}", (world: World, name: string) => world.sites.have(name));
Then("the page names no music service that can't be used", async (world: World) => {
  const said = await world.windows.front().page.locator("main").innerText();
  expect(said.match(/not checked|stream-safe|(can.t|cannot|can not) be used|not allowed|not supported|rights\b|terms\b|broadcast/gi)).toBeNull();
});
Then("only {string} has a button to remove it", async (world: World, name: string) => {
  const removing = (await world.windows.front().names(["button"])).filter((button) => button.startsWith("Remove "));
  expect(removing).toEqual([`Remove ${name}`]);
});
Then("none of its sites can be opened", async (world: World) => {
  // The page says how to switch it on where a site would be, whichever one is chosen.
  const page = world.windows.front();
  for (const site of ["Epidemic Sound", "Moss Radio"]) {
    await page.press(site);
    await page.says("The web player is switched off");
  }
});
