/** Your files and Add files, as they look: what is in a list, what plays, and a font's own letters. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { BUILT_IN_SOUNDS } from "../../../../packages/protocol/src/index.js";
import { animationRoute } from "../../../../apps/desktop/src/renderer/animations/animation-routes.js";
import { themeRoute } from "../../../../apps/desktop/src/renderer/overlays/look-routes.js";
import { haveAnimation, theAnimation } from "../../run/my-animations.js";
import { fileCalled, myFiles } from "../../run/my-files.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, Then as Tells, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");
word("files", { file: "file", files: "files" });
const here = (world: World): Screen => world.windows.front();
interface Drawn {
  readonly width: number;
  readonly picture: string;
}

Given("I have no files", async (world: World) => expect(await myFiles(world)).toEqual([]));
Tells("these sounds come with it, and no others:", async (world: World, { rows }: Under) => {
  const { assets } = await (await world.client()).request("assets.list", { kind: "sound" });
  expect(assets.map(({ name }) => ({ name })).toSorted((a, b) => a.name.localeCompare(b.name))).toEqual(
    rows.toSorted((a, b) => a.name!.localeCompare(b.name!)),
  );
});

// ------------------------------------------------------------ being added

/** All that the story says I have, in one go. The first is on its way until the story lets time go on. */
When("I choose all four files", async (world: World) => {
  const names = [...(await world.disk()).asWritten("D:\\My files").keys()];
  expect(names).toHaveLength(4);
  const disk = await world.disk();
  const working = disk.waitsAt(/\.png$/).is;
  void world.computer.choose(...names);
  await working;
  await world.moment();
});
const files = async (world: World): Promise<string[][]> => (await here(world).lists(await here(world).listCalled("Files"))).flat();
Then("only {string} is being worked on", async (world: World, name: string) => {
  const working = (await files(world)).filter((row) => row.some((words) => /^(Checking|Converting)/.test(words)));
  expect(working.map((row) => row.find((words) => /^\S.*\.\w+$/.test(words)))).toEqual([name]);
});
When("every file has had its turn", async (world: World) => {
  (await world.disk()).goesOn();
  await world.time.sees(
    async () => {
      const { jobs } = await (await world.client()).request("assets.importJobs", {});
      expect(jobs.filter(({ state }) => state !== "added").map(({ fileName }) => fileName)).toEqual([]);
    },
    1_000,
    30 * 60_000,
  );
});

// ------------------------------------------------------------ in the list

const inside = (world: World) => here(world).page.locator(".as-content");
Then("the list has {int} {files}", async (world: World, count: number) => {
  expect(await inside(world).locator(".acard, [role=listitem]").count()).toBe(count);
});
Then("{string} isn't chosen", async (world: World, name: string) => {
  expect(await (await here(world).button(name)).getAttribute("aria-pressed")).toBe("false");
});
/** The page fetches the font itself, and has it once the words are drawn in it. */
Then("{string} writes {string} in its own letters", async (world: World, name: string, words: string) => {
  const sample = inside(world)
    .getByRole("listitem")
    .filter({ has: here(world).page.getByText(name, { exact: true }) })
    .getByText(words, { exact: true });
  await sample.and(here(world).page.locator(".is-loaded")).waitFor();
  const family = await sample.evaluate(
    (el) => (globalThis as unknown as { getComputedStyle(el: unknown): { fontFamily: string } }).getComputedStyle(el).fontFamily,
  );
  const { id } = await fileCalled(world, name);
  expect(family).toContain(id.replace(/[^A-Za-z0-9_-]/g, "-"));
  const width = (of: string): Promise<number> =>
    here(world).page.evaluate(
      ([font, words]) => {
        const { document } = globalThis as unknown as {
          document: { createElement(what: string): { getContext(kind: string): { font: string; measureText(words: string): { width: number } } } };
        };
        const pen = document.createElement("canvas").getContext("2d");
        pen.font = `40px ${font}`;
        return pen.measureText(words!).width;
      },
      [of, words],
    );
  expect(await width(family.split(",")[0]!), "as wide as in no font at all").not.toBe(await width("no-such-font"));
});

// ------------------------------------------------------------ sounds

const sounds = (world: World) => inside(world).getByRole("list", { name: "Sounds" }).getByRole("listitem");
/** Each is drawn once it is in sight and has been read, which the page does by itself. */
async function pictures(world: World): Promise<Map<string, Drawn>> {
  const drawn = new Map<string, Drawn>();
  for (const row of await sounds(world).all()) {
    await row.scrollIntoViewIfNeeded();
    const wave = row.locator(".as-wave");
    await row.locator("[data-wave=ready] svg, [data-wave=ready] canvas, [data-wave=ready] .as-wave-bars").first().waitFor();
    const width = (await wave.boundingBox())!.width;
    drawn.set(await row.locator(".t").innerText(), { width, picture: await wave.innerHTML() });
  }
  return drawn;
}
Then("every sound has a picture of its own sound, all equally wide", async (world: World) => {
  const drawn = await pictures(world);
  expect([...drawn.keys()].toSorted()).toEqual(BUILT_IN_SOUNDS.map(({ name }) => name).toSorted());
  expect(new Set([...drawn.values()].map(({ width }) => Math.round(width))).size, "how many widths there are").toBe(1);
  expect(Math.min(...[...drawn.values()].map(({ width }) => width))).toBeGreaterThan(50);
});
Then("{string} and {string} have different pictures", async (world: World, one: string, other: string) => {
  const drawn = await pictures(world);
  expect(drawn.get(one)!.picture).not.toBe(drawn.get(other)!.picture);
});
/** Nothing is left over in the row, and no name is cut short. */
Then("the names have the rest of the row", async (world: World) => {
  for (const row of await sounds(world).all()) {
    const [button, name, wave] = await Promise.all(
      [row.getByRole("button").first(), row.locator(".as-row-pick"), row.locator(".as-wave")].map((it) => it.boundingBox()),
    );
    expect(name!.x - (button!.x + button!.width), "between the play button and the name").toBeLessThan(24);
    expect(wave!.x - (name!.x + name!.width), "between the name and the picture").toBeLessThan(24);
    expect(await here(world).cutOff(row)).toEqual([]);
  }
});
const plays = async (world: World): Promise<string[]> => {
  const { assets } = await (await world.client()).request("assets.list", {});
  return (await here(world).plays()).map((src) => assets.find(({ id }) => src.endsWith(`/${id}`))?.name ?? src);
};
/** What its button then does is stop it. */
const stoppable = async (world: World): Promise<string[]> =>
  (
    await sounds(world)
      .getByRole("button", { name: /^Stop / })
      .evaluateAll((all) => (all as unknown as { getAttribute(name: string): string }[]).map((one) => one.getAttribute("aria-label")))
  ).map((name) => name.replace("Stop ", ""));
Then("only {string} is playing", async (world: World, name: string) => {
  expect({ plays: await plays(world), stops: await stoppable(world) }).toEqual({ plays: [name], stops: [name] });
});
Then("{string} isn't playing", async (world: World, name: string) => {
  expect({ [name]: (await plays(world)).includes(name), stops: await stoppable(world) }).toEqual({ [name]: false, stops: [] });
});
Then("no sound has a picture of its own sound", async (world: World) => {
  expect(await inside(world).locator(".as-wave").filter({ visible: true }).count()).toBe(0);
});
Then("every sound still has its name and its play button", async (world: World) => {
  for (const { name } of BUILT_IN_SOUNDS) {
    const row = sounds(world).filter({ has: here(world).page.getByText(name, { exact: true }) });
    await row.scrollIntoViewIfNeeded();
    for (const it of [row.getByText(name, { exact: true }), row.getByRole("button", { name: `Play ${name}`, exact: true })])
      expect(await it.isVisible(), name).toBe(true);
    expect(await here(world).cutOff(row)).toEqual([]);
  }
});

// ------------------------------------------------------------ the same files, wherever one is chosen

const CHOOSING: Record<string, (world: World) => Promise<void>> = {
  "an animation": async (world) => {
    await haveAnimation(world, "Party");
    await world.windows.show("studio", animationRoute(await theAnimation(world, "Party")));
    await here(world).press("Picture or font…");
    await here(world).press("A picture…");
  },
  "a widget on my overlay": async (world) => {
    const { defaultLayout: layout } = await (await world.client()).request("overlayLayouts.get", {});
    const { widget } = await world.puts((client) => client.request("overlayLayout.add", { layout, widget: { type: "image", props: {} } }));
    await world.windows.show("studio", `#overlay-layout/-/${encodeURIComponent(widget.id)}`);
    await here(world).press("Choose a picture…");
  },
  "a theme's HTML": async (world) => {
    const { id } = await world.puts((client) => client.request("overlayThemes.create", { name: "Autumn", from: { kind: "built-in", id: "marquee" } }));
    await world.windows.show("studio", themeRoute(id, { kind: "type", type: "now-playing" }, "html"));
    await here(world).press("Picture or font…");
    await here(world).press("A picture…");
  },
  "an alert's sound": async (world) => {
    await world.windows.show("studio", `#alerts/${encodeURIComponent(STARTER_ALERT_IDS.follow)}`);
    await here(world).press("Use another…");
    await here(world).press("Choose a file…");
  },
};
When("I choose a file for {string}", async (world: World, what: string) => {
  const opens = CHOOSING[what];
  if (!opens) throw new Error(`Say where a file for ${what} is chosen, in steps/media/on-screen.ts`);
  await opens(world);
});
