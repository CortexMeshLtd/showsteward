/** Animations as they look: their folders, one that is open, what plays, and what is typed where the cursor is. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import { folderRoute, IMPORT_ROUTE } from "../../../../apps/desktop/src/renderer/animations/animation-routes.js";
import { BUILT_IN_SOUNDS, samplesOf, writeSound } from "../../../../packages/protocol/src/index.js";
import { allAnimations, folderCalled, haveAnimation, htmlAnimation, theAnimation } from "../../run/my-animations.js";
import { fileCalled, whereIs } from "../../run/my-files.js";
import { paints, previewed } from "../../run/look-previews.js";
import { previews } from "../../run/previews.js";
import type { Screen } from "../../run/screen.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { themeCalled } from "../shared/themes.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ pages

const folder = async (world: World, name: string): Promise<void> => {
  await world.windows.goTo("Animations");
  await world.windows.show("studio", folderRoute(await folderCalled(world, name)));
};
Given("I have the folder {string} open", folder);
When("I open the folder {string}", folder);

/** As they were before decision 92: Animation Studio's own. */
const KEPT: Record<string, (world: World) => Promise<string> | string> = {
  "the animation library": () => "#animations",
  "the animation library's files": () => "#animations/assets",
};
When("I open a link I kept to {string}", async (world: World, what: string) => {
  const mine = /^my animation (.+)$/.exec(what)?.[1];
  const route = mine ? `#animations/${(await theAnimation(world, mine)).id}` : await KEPT[what]?.(world);
  if (!route) throw new Error(`Say what link "${what}" is, in steps/animations/on-screen.ts`);
  await world.windows.show("studio", route);
});

/** From its page, where the computer's own window asks for it. */
When("I bring in the file {string}", async (world: World, name: string) => {
  await world.windows.goTo("Animations");
  await world.windows.show("studio", IMPORT_ROUTE);
  const file = await whereIs(world, name);
  await here(world).press("Choose a file");
  void world.windows.computer.choose(file);
  await world.moment();
});

// ------------------------------------------------------------ folders

const tiles = (world: World): Locator => here(world).page.locator(".af-tile").filter({ visible: true });
Then("the list has {int} animation(s)", async (world: World, count: number) => {
  const names = await tiles(world).locator("b").allInnerTexts();
  expect(names, names.join(" · ")).toHaveLength(count);
});
Then("{string} is the biggest folder, with {int} animations drawn on it", async (world: World, name: string, count: number) => {
  const { page } = here(world);
  const all = await page.locator(".af-folder").filter({ visible: true }).all();
  const drawn = await Promise.all(
    all.map(async (one) => ({ name: await one.locator("b").innerText(), box: (await one.boundingBox())!, pictures: await one.locator(".af-pic").count() })),
  );
  const [first, ...others] = drawn.toSorted((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
  expect({ name: first!.name, pictures: first!.pictures }).toEqual({ name, pictures: count });
  expect(first!.box.width * first!.box.height, "bigger than any other").toBeGreaterThan(others[0]!.box.width * others[0]!.box.height);
});
const over = (world: World): Locator => here(world).page.locator(".drawer").filter({ visible: true });
Then("{string} slides over the tiles from the right", async (world: World, name: string) => {
  const { page } = here(world);
  expect(await over(world).count()).toBe(1);
  expect(await over(world).getByRole("heading", { name, exact: true }).count()).toBeGreaterThan(0);
  const box = (await over(world).boundingBox())!;
  const { width } = page.viewportSize()!;
  expect(Math.round(box.x + box.width), "it reaches the right side").toBe(width);
  expect(box.x, "the tiles are still seen beside it").toBeGreaterThan(0);
});
Then("the tiles have the whole width of the page", async (world: World) => {
  const { page } = here(world);
  expect(await over(world).count()).toBe(0);
  const [list, whole] = await Promise.all([page.locator(".af-tiles").boundingBox(), page.locator(".af-folder-view").boundingBox()]);
  expect(whole!.width - list!.width).toBeLessThan(2);
});

// ------------------------------------------------------------ what a preview shows, and what plays

interface Drawn {
  readonly name: string;
  readonly words: string;
  readonly pictures: string[];
  readonly plays: boolean;
}
/** What the page draws by itself: each is a page of its own in this one, which nothing can run in, so this page reads it. */
const drawn = (world: World, where = ".af-doc, .lib-thumb"): Promise<Drawn[]> =>
  here(world)
    .page.locator(where)
    .filter({ visible: true })
    .evaluateAll((all) => {
      interface Page {
        body: { innerText: string };
        querySelectorAll(what: string): Iterable<{ src: string; paused?: boolean }>;
        getAnimations(): { playState: string }[];
      }
      interface Stage {
        getAttribute(name: string): string | null;
        closest(what: string): { querySelector(what: string): { innerText: string } | null } | null;
        querySelectorAll(what: string): Iterable<{ contentDocument: Page | null }>;
      }
      return (all as unknown as Stage[]).map((stage) => {
        const pages = [...stage.querySelectorAll("iframe")].flatMap(({ contentDocument }) => (contentDocument ? [contentDocument] : []));
        return {
          name: stage.getAttribute("aria-label") || (stage.closest("button")?.querySelector("b")?.innerText ?? ""),
          words: pages.map(({ body }) => body.innerText.replace(/\s+/g, " ").trim()).join(" "),
          pictures: pages.flatMap((page) => [...page.querySelectorAll("img")].map(({ src }) => src)),
          // At rest the app holds each of its movements still. One that is over plays all the same: a short one ends in half a real second.
          plays:
            pages.some((page) => page.getAnimations().some(({ playState }) => playState !== "paused")) ||
            [stage, ...pages].some((page) => [...(page as Page).querySelectorAll("video")].some(({ paused }) => paused === false)),
        };
      });
    });
/** "falling confetti": the pieces of that effect, each a shape of its own there, and somewhere else a moment later. */
const EFFECTS: Record<string, string> = {
  "falling confetti": "confetti",
  "fireworks going off": "fireworks",
  "floating hearts": "hearts",
  "flying sparks": "sparks",
  "falling snow": "snow",
  "flying streamers": "streamers",
};
const piecesOf = (world: World, kind: string): Promise<string[]> =>
  here(world)
    .page.locator(PREVIEW)
    .filter({ visible: true })
    .evaluateAll((all, kind) => {
      interface Shape {
        getAttribute(name: string): string;
      }
      interface Stage {
        querySelectorAll(what: string): Iterable<{ contentDocument: { querySelectorAll(what: string): Iterable<Shape> } | null }>;
      }
      return (all as unknown as Stage[]).flatMap((stage) =>
        [...stage.querySelectorAll("iframe")].flatMap(({ contentDocument }) =>
          [...(contentDocument?.querySelectorAll(`ss-effect[kind="${kind}"] path`) ?? [])].map((shape) => shape.getAttribute("d")),
        ),
      );
    }, kind);
// What the checks look at has a long name in it, and is no preview.
const PREVIEW = ".af-doc:not(.af-checks *)";
/** Words that anybody's event would have, as a sample of them. */
const SAMPLES: Record<string, string> = { "an amount": "amount", "a message": "message" };
// Before what reads the overlay's own previews: the tiles left behind are among those.
previews.unshift(async (world, words) => {
  if (!world.windows.isOpen()) return false;
  // It is drawn a moment after the last letter.
  await world.time.advance(300);
  const effect = EFFECTS[words];
  if (effect) {
    const before = await piecesOf(world, effect);
    await world.time.advance(200);
    const after = await piecesOf(world, effect);
    expect(after.length, `pieces of ${words}`).toBeGreaterThan(5);
    expect(after, `${words} moves`).not.toEqual(before);
    return true;
  }
  const sample = SAMPLES[words];
  if (sample) {
    const { [sample]: shown = "" } = samplesOf(htmlAnimation("Any", `{${sample}}`));
    expect(shown).not.toBe("");
    words = shown;
  }
  const all = await drawn(world, PREVIEW);
  if (all.length === 0) return false;
  if (/\.mp4$/.test(words)) {
    const { id } = await fileCalled(world, words);
    const videos = here(world).page.locator(PREVIEW).filter({ visible: true }).locator("video");
    expect(await videos.evaluateAll((els) => els.map((el) => (el as unknown as { src: string }).src))).toEqual([expect.stringMatching(new RegExp(`/${id}$`))]);
  } else if (/\.(png|jpe?g|gif|webp)$/.test(words)) {
    const { id } = await fileCalled(world, words);
    expect(
      all.flatMap(({ pictures }) => pictures).some((src) => src.endsWith(`/${id}`)),
      `"${words}" is in the preview`,
    ).toBe(true);
  } else expect(all.map((one) => one.words)).toContainEqual(expect.stringContaining(words));
  return true;
});

/** The tiles and what is beside them are drawn by the overlay's own page, which is told what to draw: each at a moment of its own, playing or not. */
const askedToPlay = async (world: World): Promise<string[]> => {
  const client = await world.client();
  let told: { items: readonly { props: unknown }[] } = { items: [] };
  const stop = client.subscribe("widgetLooks.preview", (now) => void (told = now));
  await world.time.settle();
  stop();
  const all = await allAnimations(world);
  return told.items.flatMap(({ props }) => {
    const sample = (props as { cardSample?: { playing: boolean; play: { animation: string } } | null }).cardSample;
    return sample?.playing ? [all.find(({ id }) => id === sample.play.animation)?.name ?? sample.play.animation] : [];
  });
};
const playing = async (world: World): Promise<string[]> => {
  const mine = (await drawn(world)).filter(({ plays }) => plays).map(({ name }) => name.replace(/, \d.*$/, ""));
  return [...new Set([...mine, ...(await askedToPlay(world))])];
};
Then("only {string} is playing", async (world: World, name: string) => {
  const now = await playing(world);
  if ((await allAnimations(world)).some((one) => one.name === name)) return expect(now).toEqual([name]);
  // A sound, which I listen to.
  const { assets } = await (await world.client()).request("assets.list", {});
  const heard = (await here(world).plays()).map((src) => assets.find(({ id }) => src.endsWith(`/${id}`))?.name ?? src);
  expect([...now, ...heard]).toEqual([name]);
});
Then("{string} isn't playing", async (world: World, name: string) => expect(await playing(world)).not.toContain(name));
/** Beside the tiles, where the overlay's page draws it in the theme that is on stream. */
Then("{string} has the look of the theme {string}", async (world: World, name: string, theme: string) => {
  const id = await themeCalled(world, theme);
  await world.time.sees(
    () => {
      const looks = previewed(world).filter(({ names }) => names.includes(name));
      expect(looks.length, `"${name}" is drawn`).toBeGreaterThan(0);
      for (const { from } of looks) expect(from, `the theme "${name}" is drawn in`).toBe(id);
    },
    100,
    5_000,
  );
});
/** On the page of its earlier versions. */
Then("version {int} and version {int} are both playing", async (world: World, one: number, other: number) => {
  const names = (await drawn(world)).filter(({ plays }) => plays).map((one) => one.name);
  expect(names).toEqual([one, other].map((number) => expect.stringMatching(new RegExp(`\\bversion ${number}$`, "i")) as string));
});

Then("the lines that putting it back would change are marked", async (world: World) => {
  const { page } = here(world);
  const marked = page.locator(".wl-diff .is-add, .wl-diff .is-del, .wl-diff .is-new, .wl-diff .is-old").filter({ visible: true });
  const lines = (await marked.allInnerTexts()).join("\n");
  expect(lines).toContain("First");
  expect(lines).toContain("Third");
  expect(lines, "one that is the same in both").not.toContain('class="middle"');
});

// ------------------------------------------------------------ typing in its HTML

/** What was before the cursor and after it, for what is put in there. */
const cursor = new WeakMap<World, { before: string; after: string }>();
const html = (world: World): Promise<string> => here(world).valueOf("HTML");
Given("I am typing just after its name in the HTML", async (world: World) => {
  const now = await html(world);
  const place = now.lastIndexOf("{user}") + "{user}".length;
  await here(world).goTo(place, "HTML");
  cursor.set(world, { before: now.slice(0, place), after: now.slice(place) });
});
async function codeOf(world: World, name: string): Promise<string> {
  const built = BUILT_IN_SOUNDS.find((one) => one.name === name);
  if (built) return writeSound({ name: built.id });
  if (/^\{\w+\}$/.test(name)) return name;
  if (/\.\w+$/.test(name)) return `src="${(await fileCalled(world, name)).id}"`;
  return `<ss-effect kind="${name.toLowerCase()}"`;
}
Then("{string} goes in where I am typing", async (world: World, name: string) => {
  const was = cursor.get(world);
  if (!was) throw new Error("Nobody is typing");
  await world.moment();
  const now = await html(world);
  expect(now.startsWith(was.before) && now.endsWith(was.after), `all that was there is as it was in ${now}`).toBe(true);
  const put = now.slice(was.before.length, now.length - was.after.length);
  expect(put).toContain(await codeOf(world, name));
  cursor.set(world, { before: was.before + put, after: was.after });
});
Then("the animation {string} is as I left it", async (world: World, name: string) => {
  await theAnimation(world, name);
  const { before, after } = cursor.get(world)!;
  expect(await html(world)).toBe(before + after);
});
When("I make its words far too big, with nothing to shrink them", async (world: World) => {
  await here(world).press("HTML");
  const now = await html(world);
  await here(world).type(`<p style="font-size: 900px; height: 200px; overflow: hidden">${now.replaceAll(" data-fit", "")}</p>`, "HTML");
  await here(world).choose("Checks");
  await world.time.advance(1_000);
});
/** Each frame on time, as on a PC with nothing else to do, for long enough to tell; then once more from its start, which is when it is told. */
When("I watch it play smoothly", async (world: World) => {
  const { page } = here(world);
  await here(world).press("Play");
  for (let frame = 0; frame < 45; frame++) {
    await world.time.advance(24);
    await page.evaluate(
      () => new Promise<void>((drawn) => (globalThis as unknown as { requestAnimationFrame(run: () => void): void }).requestAnimationFrame(() => drawn())),
    );
  }
  await here(world).press("Play");
});
Then("{string} says how many frames a second it had", async (world: World, name: string) => {
  const says = await here(world).words(await here(world).thing(name));
  expect(says).toMatch(/\d+ frames a second/);
});

// ------------------------------------------------------------ a video

/** Where it is on the stage, each side as a share of it. */
const PLACES: Record<string, { x: [number, number]; y: [number, number]; width: [number, number]; height: [number, number] }> = {
  "in the bottom right corner, just under a third of the screen wide": { x: [0.6, 0.75], y: [0.5, 0.75], width: [0.28, 0.33], height: [0.2, 0.4] },
  "along the bottom, from side to side": { x: [-0.01, 0.01], y: [0.5, 0.6], width: [0.99, 1.01], height: [0.4, 0.5] },
  "over the whole screen": { x: [-0.01, 0.01], y: [-0.01, 0.01], width: [0.99, 1.01], height: [0.99, 1.01] },
};
Then("the preview shows the video {string}", async (world: World, where: string) => {
  const place = PLACES[where];
  if (!place) throw new Error(`Say where "${where}" is, in steps/animations/on-screen.ts`);
  const stage = here(world).page.locator(".af-video-see .af-doc");
  expect(await stage.locator("video").count(), "a video in the preview").toBe(1);
  const [whole, box] = await Promise.all([stage.boundingBox(), stage.locator("video").boundingBox()]);
  const now = {
    x: (box!.x - whole!.x) / whole!.width,
    y: (box!.y - whole!.y) / whole!.height,
    width: box!.width / whole!.width,
    height: box!.height / whole!.height,
  };
  for (const side of ["x", "y", "width", "height"] as const) {
    expect(now[side], side).toBeGreaterThanOrEqual(place[side][0]);
    expect(now[side], side).toBeLessThanOrEqual(place[side][1]);
  }
});

// ------------------------------------------------------------ flashing

Given("the animation {string} fills the screen and flashes {int} times in a second", async (world: World, name: string, times: number) => {
  await haveAnimation(world, name, [{ what: "Flashes", is: `${times} times a second` }]);
});

// ------------------------------------------------------------ what plays it

Then("{string} says why my rewards aren't there", async (world: World, name: string) => {
  const says = await here(world).words(here(world).page.getByRole("region", { name, exact: true }));
  expect(says, "in the words for a Twitch that doesn't answer").toMatch(/Twitch/);
  expect(says).not.toContain("No rewards");
});

// ------------------------------------------------------------ motion

Then("{string} shows its picture", async (world: World, name: string) => {
  const { page } = here(world);
  const tile = page.locator(".af-tile").filter({ visible: true, has: page.getByText(name, { exact: true }) });
  // The tiles take turns to be drawn.
  await world.time.sees(
    async () => {
      paints(world);
      expect(await tile.locator(".af-pic[data-drawn]").count(), `the picture of "${name}"`).toBe(1);
    },
    100,
    10_000,
  );
});

// ------------------------------------------------------------ a file somebody sent me

/** Its pictures and videos are converted one by one, which takes a while. */
When("every file has had its turn", async (world: World) => {
  const working = here(world).page.locator(".pkg-progress");
  await world.time.sees(async () => expect(await working.count(), "a file being brought in").toBe(0), 1_000, 5 * 60_000);
});
Then("a picture stands in for my game behind it", async (world: World) => {
  const behind = here(world).page.locator(".af-details .stage.game").filter({ visible: true });
  expect(
    await behind.evaluateAll((all) =>
      all.map((one) => (globalThis as unknown as { getComputedStyle(of: unknown): { backgroundImage: string } }).getComputedStyle(one).backgroundImage),
    ),
  ).toEqual([expect.stringMatching(/gradient|url/)]);
});
