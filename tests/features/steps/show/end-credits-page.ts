/** How the end credits roll on stream, and the page of their settings. Who is in them is in end-credits.ts. */
import { expect } from "vitest";
import {
  END_CREDITS_GROUP_WORDS,
  END_CREDITS_GROUPS,
  END_CREDITS_LIMITS,
  END_CREDITS_SAMPLE,
  END_CREDITS_WIDGET,
  NO_CREDITS,
  type EndCreditsOnStream,
} from "../../../../packages/protocol/src/index.js";
import { areDrawn, creditsSeen, groupsListed, lookCloser, noteUnderIt, readOut, type CreditsSeen } from "../../run/credits-page.js";
import { aSwitch, opens, setting } from "../../run/by-name.js";
import type { OnShow } from "../../run/overlay-page.js";
import type { Screen } from "../../run/screen.js";
import type { Person } from "../../run/people.js";
import { at, shape, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { becomes } from "../shared/stream.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const SECOND = 1_000;

// ------------------------------------------------------------ the layout they are in

type Client = Awaited<ReturnType<World["client"]>>;
/** The layout that has them, and which of its widgets they are; null while none has. */
async function theirs(client: Client): Promise<{ layout: string; id: string; props: Record<string, unknown> } | null> {
  for (const { id: layout } of (await client.request("overlayLayouts.get", {})).layouts) {
    const { widgets } = (await client.request("overlayLayout.get", { layout })).layout;
    const it = widgets.find(({ type }) => type === END_CREDITS_WIDGET);
    if (it) return { layout, id: it.id, props: it.props };
  }
  return null;
}
async function haveThem(world: World, name = "Ending"): Promise<{ layout: string; id: string }> {
  const client = await world.client();
  const has = await theirs(client);
  if (has) return has;
  const layout = await world.overlay.layoutCalled(name);
  const { widget } = await world.puts((mine) => mine.request("overlayLayout.add", { layout, widget: { type: END_CREDITS_WIDGET } }));
  return { layout, id: widget.id };
}
const sets = async (client: Client, props: Record<string, unknown>): Promise<unknown> => {
  const has = await theirs(client);
  if (!has) throw new Error("No layout of mine has end credits");
  return client.request("overlayWidgets.setProps", { layout: has.layout, id: has.id, props, merge: true });
};
Given("my layout {string} has end credits", async (world: World, name: string) => void (await haveThem(world, name)));
aSwitch(
  "Go round again",
  async (client) => (await theirs(client))?.props.loop === true,
  (client, on) => sets(client, { loop: on }),
);
const SPEEDS: Record<string, "auto" | number> = { "By itself": "auto", "30 seconds": 30, "1 minute": 60, "2 minutes": 120 };
setting("How fast", {
  get: async (world) => {
    const { speed = "auto" } = (await theirs(await world.client()))?.props ?? {};
    return Object.keys(SPEEDS).find((words) => SPEEDS[words] === speed) ?? String(speed);
  },
  set: async (world, words) => {
    if (!(words in SPEEDS)) throw new Error(`"How fast" can't be "${words}"`);
    await haveThem(world);
    return sets(await world.client(), { speed: SPEEDS[words] });
  },
});

// ------------------------------------------------------------ on stream

shape("dayAndMonth", /[A-Z][a-z]+day \d+ [A-Z][a-z]+/, (said) => said);
Given("today is {dayAndMonth}", (world: World, day: string) => becomes(world, day));
Given("I am live on {dayAndMonth}", async (world: World, day: string) => {
  await becomes(world, day);
  await world.goLive();
});
/** What viewers see is my choice, not my computer's. ShowSteward's own windows go by it. */
Given("animation effects are switched off in Windows", (world: World) => void (world.realOverlay.lessMotion = true));
Given("nobody has taken part in this stream", async (world: World) => {
  await world.goLive();
  expect((await (await world.client()).request("recaps.credits", {})).credits ?? NO_CREDITS).toEqual(NO_CREDITS);
});
When("the layout {string} comes on", (world: World, name: string) => world.overlay.comesOn(name));
When("the layout {string} goes, and comes on again", async (world: World, name: string) => {
  const { obs } = world;
  const other = obs.it.scenes.find((scene) => scene.name !== name)!.name;
  await obs.does((it) => it.switchScene(other));
  await world.time.advance(5 * SECOND);
  expect(world.overlay.called("End credits")).toEqual([]);
  await obs.does((it) => it.switchScene(name));
});
/** OBS opens the page of every scene as it starts, whichever is on air. */
Given("OBS has had the layout {string} open for {duration}", async (world: World, name: string, ms: number) => {
  await world.overlay.hasItsScene(name);
  await world.overlay.isLoaded();
  await world.time.leap(ms);
});

interface OnStream {
  isRolling: boolean;
  /** Which roll it is, and how many seconds of it had gone when they were last told something new. */
  run: number;
  passed: number;
  length: number;
  first: string;
  groups: { title: string; names: string[] }[];
  last: string;
  time: string;
}
function onStream(world: World): OnStream {
  const [it] = world.overlay.called("End credits") as (OnShow | undefined)[];
  if (!it?.now) throw new Error(`The end credits aren't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  const { texts, vars = {}, classes, lists = {}, start } = it.now;
  return {
    isRolling: classes.includes("rolling"),
    run: Number(start?.run),
    passed: Number(start?.vars["--passed"]),
    length: Number(vars["--length"]),
    first: String(texts.first),
    groups: (lists.group ?? []).map((group) => ({
      title: String(group.texts.label),
      names: (group.lines?.names ?? []).map((line) => String((line as { text: string }).text)),
    })),
    last: String(texts.last),
    time: String(texts.time),
  };
}
const rolls = new WeakMap<World, { run: number }>();
/** On the real page, where a scenario has it: the same words are higher up a second later. */
async function goesUp(world: World): Promise<void> {
  if (!world.realOverlay.isUsed) return;
  // The first of them come in at the bottom.
  await world.time.advance(4 * SECOND);
  const before = await world.realOverlay.wordsNow("End credits");
  await world.time.advance(SECOND);
  const now = await world.realOverlay.wordsNow("End credits");
  const went = before.flatMap(({ words, boxes: [was] }) => {
    const [is] = now.find((one) => one.words === words)?.boxes ?? [];
    return was && is ? [{ words, up: was.top - is.top > 10 }] : [];
  });
  expect(went.length, "the words that are there both times").toBeGreaterThan(0);
  expect(went.filter(({ up }) => !up)).toEqual([]);
}
async function rollsFromTheTop(world: World): Promise<OnStream> {
  await world.time.sees(() => expect(onStream(world)).toMatchObject({ isRolling: true, passed: 0 }), 100, 1_500);
  const it = onStream(world);
  rolls.set(world, { run: it.run });
  await goesUp(world);
  return it;
}
/** All the names there are, with the first line before them. The last card is under them, and is seen after them. */
Then("viewers see these, rolling from the top:", async (world: World, { rows }: Under) => {
  const { first, groups, last } = await rollsFromTheTop(world);
  const all = [first, ...groups.flatMap(({ names }) => names)];
  const wanted = rows.map(({ words }) => words);
  expect(wanted.length > all.length ? [...all, last] : all).toEqual(wanted);
});
Then("the credits roll from the top", async (world: World) => void (await rollsFromTheTop(world)));
const isUnder = (world: World, { name }: Person, title: string): Promise<void> =>
  world.time.sees(() => expect(onStream(world).groups.find((group) => group.title === title)?.names).toContain(name), 100, 2_000);
Then("{who} is in the credits, under {string}", isUnder);
Then("the credits go on from where they were", (world: World) => {
  const { isRolling, run, passed } = onStream(world);
  // Told of somebody new part of the way through, and not begun again.
  expect({ isRolling, run, hasGone: passed > 0 }).toEqual({ isRolling: true, run: rolls.get(world)!.run, hasGone: true });
});
Then("no group without names is there", (world: World) => {
  expect(onStream(world).groups.filter(({ names }) => names.length === 0)).toEqual([]);
  const said = world.overlay.called("End credits")[0]!.words.toLowerCase();
  expect(END_CREDITS_GROUPS.map((group) => END_CREDITS_GROUP_WORDS[group].title).filter((title) => said.includes(title.toLowerCase()))).toEqual([]);
});
const haveRolled = async (world: World): Promise<void> => {
  const { length } = onStream(world);
  await world.time.sees(() => expect(onStream(world).isRolling).toBe(false), 250, (length + 1) * SECOND);
};
When("the credits have rolled", haveRolled);
When("the last card comes up", async (world: World) => {
  await haveThem(world);
  await world.overlay.comesOn("Ending");
  await haveRolled(world);
});
const lastCard = (world: World): { isRolling: boolean; words: string; isSeen: boolean } => {
  const { isRolling, last } = onStream(world);
  return { isRolling, words: last, isSeen: world.overlay.called("End credits")[0]!.words.includes(last) };
};
Then("it says {string}", (world: World, words: string) => expect(lastCard(world)).toEqual({ isRolling: false, words, isSeen: true }));
Then("the last card stays, and says {string}, with {string}", async (world: World, words: string, small: string) => {
  // Six times as long as it stays when they go round again, and not come back to after another time round.
  const { run } = rolls.get(world)!;
  for (const wait of [0, 60 * SECOND]) {
    await world.time.advance(wait);
    const now = onStream(world);
    expect({ ...lastCard(world), small: now.time, run: now.run }).toEqual({ isRolling: false, words, isSeen: true, small, run });
  }
});

// ------------------------------------------------------------ the page of their settings

const routeOf = async (world: World): Promise<string> => {
  const { layout, id } = await haveThem(world);
  return `#overlay-layout/${layout}/${id}`;
};
const openIt = async (world: World): Promise<void> => {
  const studio = await world.windows.show("studio");
  // The windows of the tests are told to show less motion. Here it is as Windows comes, unless I switched it off.
  await studio.page.emulateMedia({ reducedMotion: world.realOverlay.lessMotion ? "reduce" : "no-preference" });
  await world.windows.show("studio", await routeOf(world));
};
opens("End credits", openIt);
Given("{string} is open", async (world: World, name: string) => {
  if (name !== "End credits") throw new Error(`Say how "${name}" is opened, in steps/show/end-credits-page.ts`);
  await openIt(world);
});
Given("I am editing the layout {string}", async (world: World, name: string) => {
  await world.windows.show("studio", `#overlay-layout/${await world.overlay.layoutCalled(name)}`);
});
Then("the widget {string} is as big as the canvas", async (world: World, name: string) => {
  await world.time.settle();
  const client = await world.client();
  const has = await theirs(client);
  expect(has, `a layout with "${name}"`).not.toBeNull();
  const { widgets, canvas } = (await client.request("overlayLayout.get", { layout: has!.layout })).layout;
  const { x, y, width, height } = widgets.find(({ id }) => id === has!.id)!;
  expect({ x, y, width, height }).toEqual({ x: 0, y: 0, ...canvas });
});
Then("a screen reader hears {string}", (world: World, words: string) =>
  world.time.sees(async () => expect(await readOut(here(world))).toContain(words), 100, 1_000),
);

/** Looks at the preview as "Look closer" shows it, and leaves the page as it was. */
async function preview<T>(world: World, look: () => Promise<T>): Promise<T> {
  const mine = await lookCloser(here(world));
  await world.time.sees(async () => expect(await areDrawn(here(world)), "the preview is drawn").toBe(true), 100, 5 * SECOND);
  const seen = await look();
  if (mine) await here(world).press("Close");
  return seen;
}
const seen = (world: World): Promise<CreditsSeen> => preview(world, () => creditsSeen(here(world)));

shape("nth", /\d+(?:st|nd|rd|th)/, (said) => parseInt(said, 10));
Then("{string} is the {nth} of the list, and of the preview", async (world: World, name: string, nth: number) => {
  await world.time.settle();
  const [listed, { groups }] = [await groupsListed(here(world)), await seen(world)];
  expect({ list: listed[nth - 1], preview: groups[nth - 1]?.toLowerCase() }).toEqual({ list: name, preview: name.toLowerCase() });
});
Then("the preview says that its names are made up, and has no amount of money or bits", async (world: World) => {
  const [note, { words }] = await preview(world, async () => [await noteUnderIt(here(world)), await creditsSeen(here(world))] as const);
  expect(note).toContain("made-up names");
  for (const { name } of END_CREDITS_SAMPLE.supporters) expect(words).toContain(name);
  expect(words.match(/[£$€]\s?\d|\d[\d.,]*\s?(?:bits|GBP|EUR|USD)/gi)).toBeNull();
});
const starts = async (world: World, first: string): Promise<CreditsSeen> => {
  const now = await creditsSeen(here(world));
  expect({ isRolling: now.isRolling, first: now.shows.slice(0, first.length) }).toEqual({ isRolling: true, first });
  return now;
};
/** Until all of it has rolled, which is this long from now: one that was part of the way through is over before. */
async function rollsFor(world: World, seconds: number): Promise<void> {
  await world.time.advance((seconds - 1.5) * SECOND);
  expect((await creditsSeen(here(world))).isRolling, `still rolling after ${seconds - 1.5} seconds`).toBe(true);
  await world.time.advance(2 * SECOND);
  expect((await creditsSeen(here(world))).isRolling, `still rolling after ${seconds + 0.5} seconds`).toBe(false);
}
Then("the preview rolls from {string}, and has {string} after {int} seconds", async (world: World, first: string, last: string, seconds: number) => {
  await preview(world, async () => {
    await starts(world, first);
    await rollsFor(world, seconds);
    expect((await creditsSeen(here(world))).shows).toContain(last);
  });
});
Then("the preview rolls again from {string}", async (world: World, first: string) => {
  const { length } = await starts(world, first);
  await rollsFor(world, length);
});

// ------------------------------------------------------------ how long they take

const TAKES = /^By itself is (.+) for this many names$/m;
shape("names", /no names|[\d,]+ names/, (said) => (said === "no names" ? 0 : Number(said.replace(/\D/g, ""))));
/** As ShowSteward has them after a stream with this many new followers and subscribers. */
When("the credits have {names}", async (world: World, count: number) => {
  const people = Array.from({ length: count }, (_, i) => ({ name: `viewer_${i + 1}`, detail: "" }));
  const credits: EndCreditsOnStream = {
    ...NO_CREDITS,
    followers: people.slice(0, END_CREDITS_LIMITS.perGroup),
    subscribers: people.slice(END_CREDITS_LIMITS.perGroup),
  };
  world.service.instead.set("recaps.credits", () => Promise.resolve({ credits }));
  await openIt(world);
});
const itTakes = async (world: World): Promise<string> => {
  await world.time.settle();
  const said = TAKES.exec(await here(world).page.locator("main").innerText())?.[1];
  if (!said) throw new Error("The page doesn't say how long they take by themselves");
  return said;
};
const seconds = (said: string): number =>
  [...said.matchAll(/(\d+) (minute|second)/g)].reduce((all, [, count, what]) => all + Number(count) * (what === "minute" ? 60 : 1), 0);
shape("soLong", /\d+ (?:seconds|minutes)/, (said) => said);
Then("they take {soLong}", async (world: World, time: string) => {
  expect({ page: await itTakes(world), preview: (await seen(world)).length }).toEqual({ page: time, preview: seconds(time) });
});
Then("{string} is longer than {int} seconds", async (world: World, _: string, least: number) => expect(seconds(await itTakes(world))).toBeGreaterThan(least));
Then("its songs are in the preview", async (world: World) => {
  const { words } = await seen(world);
  for (const { name } of END_CREDITS_SAMPLE.music) expect(words).toContain(name);
});

const screenfuls = new WeakMap<World, CreditsSeen[]>();
Then("it shows a screenful at a time from the top, and then the last card", async (world: World) => {
  await world.time.sees(async () => expect(await areDrawn(here(world))).toBe(true), 100, 5 * SECOND);
  const looks = [await creditsSeen(here(world))];
  for (let i = 0; i <= looks[0]!.length && looks.at(-1)!.isRolling; i++) {
    await world.time.advance(SECOND);
    looks.push(await creditsSeen(here(world)));
  }
  screenfuls.set(world, looks);
  expect(looks.at(-1)).toMatchObject({ isRolling: false, shows: expect.stringMatching(/^See you /) as string });
  // Where the names stood, and for how many seconds.
  const stood = new Map<string, number>();
  for (const { up } of looks.slice(0, -1)) stood.set(up.toFixed(2), (stood.get(up.toFixed(2)) ?? 0) + 1);
  const places = [...stood.keys()].map(Number);
  expect(places[0]).toBe(0);
  expect(places.length, "screenfuls").toBeGreaterThan(1);
  // Each is the next one down, never more than a boxful, and there is time to read it.
  for (const [i, place] of places.slice(1).entries()) expect(place - places[i]!).toBeCloseTo(0.85, 1);
  for (const [place, time] of stood) expect(time, `seconds at ${place}`).toBeGreaterThanOrEqual(3);
});
Then("nothing in it rolls", (world: World) => {
  const looks = screenfuls.get(world) ?? [];
  expect(looks.length).toBeGreaterThan(0);
  expect(looks.filter(({ moves }) => moves)).toEqual([]);
});
