/** Pictures, effects and movement in HTML of mine on stream: an emote's picture that is late, a track's cover, hearts my HTML asks for. */
import "../donations/campaigns.js";
import { expect } from "vitest";
import { setting } from "../../run/by-name.js";
import { LONG } from "../../run/music-world.js";
import { fileCalled } from "../../run/my-files.js";
import type { LooksLike, SeenWords } from "../../run/overlay-in-page.mjs";
import type { OnShow } from "../../run/overlay-page.js";
import { personCalled } from "../../run/people.js";
import { alsoSeen } from "../../run/seeing.js";
import { songFile } from "../../run/song-file.js";
import { at, beforeWhen, Given, Then, When, type Under } from "../../run/steps.js";
import { aPngOf } from "../../run/theme-files.js";
import { emoteNumber, isMoving } from "../../run/twitch-pictures.js";
import type { World } from "../../run/world.js";
import { onMyOverlay, widgetsOf } from "../shared/widgets.js";

const Page = at("screen");
const SOON = 5_000;
/** The real page: nothing else has pictures in it. */
const inHtml = async (world: World, selector: string, style: readonly string[] = []): Promise<LooksLike[]> => world.realOverlay.looksLike(selector, style);
const wordsIn = async (world: World, name: string): Promise<string> => (await world.realOverlay.wordsNow(name)).map(({ words }) => words).join(" ");
const theOne = (world: World, name: string): OnShow => {
  const [one] = world.overlay.called(name);
  if (!one) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  return one;
};

/** A widget of my overlay, as it is set. */
const props = async (world: World, name: string): Promise<Record<string, unknown>> => {
  const { layout, id } = await onMyOverlay(world, name);
  return (await widgetsOf(world, layout)).find((one) => one.id === id)!.props;
};
const sets = async (world: World, name: string, change: Record<string, unknown>): Promise<void> => {
  const { layout, id } = await onMyOverlay(world, name);
  await world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props: change, merge: true }));
};

// ------------------------------------------------------------ an emote's picture

const KAPPA = "Kappa";
const LATE = "hasn't arrived yet";
Given("the picture of the emote {string} {string}", (world: World, emote: string, is: string) => {
  const { pictures } = world.onTwitch;
  const number = emoteNumber(emote);
  if (is === LATE) world.realOverlay.holdsBack(new RegExp(`/chat-pictures/e\\.${number}$`));
  else if (is !== "arrives") pictures.isSo(number, is);
});
/** Its pictures by themselves, whichever way they come into HTML of mine. */
const KINDS: Readonly<Record<string, string>> = { Chat: ".ss-emote", "Emote wall": ".ss-picture" };
const picturesOf = async (world: World, name: string): Promise<string[]> =>
  (await inHtml(world, KINDS[name]!)).flatMap(({ parts }) => parts.flatMap(({ picture }) => (picture === undefined ? [] : [picture])));
const seesPicture = (world: World, name: string, moving: boolean): Promise<void> =>
  world.time.sees(
    async () => {
      const [picture, ...more] = await picturesOf(world, name);
      expect(more, "more than one picture").toEqual([]);
      if (picture === undefined) throw new Error(`"${name}" has no picture of it. It says: ${await wordsIn(world, name)}`);
      const bytes = Buffer.from(picture, "base64");
      expect(bytes.toString("latin1"), "which picture it is").toContain(`/emoticons/v2/${emoteNumber(KAPPA)}/`);
      expect(isMoving(bytes), "it moves").toBe(moving);
      expect(await wordsIn(world, name), "its name isn't there as well").not.toContain(KAPPA);
    },
    250,
    SOON,
  );
const seesWord = async (world: World, name: string): Promise<void> => {
  expect(await picturesOf(world, name), "a picture, or a broken one").toEqual([]);
  expect(await wordsIn(world, name)).toContain(KAPPA);
};
/** Once the picture has been asked for, and what came of that is over. */
async function keepsWord(world: World, name: string): Promise<void> {
  const asked = (): boolean => world.onTwitch.pictures.asked.some((url) => url.includes(`/emoticons/v2/${emoteNumber(KAPPA)}/`));
  await world.time.sees(() => expect(asked(), `the picture of ${KAPPA} was asked for`).toBe(true), 250, SOON);
  await world.time.advance(1_000);
  await seesWord(world, name);
}
for (const name of ["Chat", "Emote wall"]) {
  Then(`on stream, "${name}" has "the picture"`, (world: World) => seesPicture(world, name, false));
  Then(`on stream, "${name}" has "the picture, moving"`, (world: World) => seesPicture(world, name, true));
  Then(`on stream, "${name}" has "the word ${KAPPA}"`, (world: World) => keepsWord(world, name));
  Then(`on stream, "${name}" has "the word ${KAPPA}, until the picture comes"`, async (world: World) => {
    await world.time.sees(() => seesWord(world, name), 250, SOON);
    world.realOverlay.letsGo();
    await seesPicture(world, name, false);
  });
}

// ------------------------------------------------------------ where the newest message is

setting("Direction", {
  get: async (world) => ((await props(world, "Chat")).newest === "top" ? "Newest at the top" : "Newest at the bottom"),
  async set(world, to) {
    const newest = { "Newest at the bottom": "bottom", "Newest at the top": "top" }[to];
    if (!newest) throw new Error(`"Direction" is "Newest at the bottom" or "Newest at the top"`);
    await sets(world, "Chat", { newest });
  },
});
const MANY = 30;
const lineOf = (i: number): string => `line ${i} of many`;
When("more messages come than fit in the chat box", async (world: World) => {
  for (let i = 1; i <= MANY; i++) await world.says(personCalled(`viewer_${i}`), lineOf(i));
  await world.time.advance(1_000);
});
/** Those of the messages that can be seen, the highest first. */
async function messages(world: World): Promise<{ nth: number; seen: SeenWords }[]> {
  const all = (await world.realOverlay.wordsNow("Chat")).flatMap((seen) => {
    const [, nth] = /line (\d+) of many/.exec(seen.words) ?? [];
    return nth && seen.boxes.length > 0 ? [{ nth: Number(nth), seen }] : [];
  });
  return all.sort((a, b) => a.seen.boxes[0]!.top - b.seen.boxes[0]!.top);
}
const isWhole = ({ boxes, whole }: SeenWords): boolean => JSON.stringify(boxes) === JSON.stringify(whole);
const atEnd = async (world: World, end: string): Promise<{ nth: number; seen: SeenWords }> => {
  if (end !== "top" && end !== "bottom") throw new Error(`"${end}" is no end of a chat box`);
  const all = await messages(world);
  if (all.length < 2) throw new Error(`${all.length} messages can be seen in the chat box`);
  return all.at(end === "top" ? 0 : -1)!;
};
Page.Then("on stream, the newest message is whole at the {string}", (world: World, end: string) =>
  world.time.sees(
    async () => {
      const { nth, seen } = await atEnd(world, end);
      expect({ [`at the ${end}`]: lineOf(nth), whole: isWhole(seen) }).toEqual({ [`at the ${end}`]: lineOf(MANY), whole: true });
    },
    250,
    SOON,
  ),
);
/** The one there is cut in two, or the one before it is out of the box altogether. */
Page.Then("on stream, older messages are cut off at the {string}", async (world: World, end: string) => {
  const { nth } = await atEnd(world, end);
  const { lines } = theOne(world, "Chat");
  const oldest = Math.min(...lines.map(({ it }) => Number(/^line (\d+) /.exec(String(it.texts.message))?.[1])));
  const { seen } = await atEnd(world, end);
  expect(nth, "an older one than the newest").toBeLessThan(MANY);
  expect({ cutOff: !isWhole(seen) || nth > oldest }).toEqual({ cutOff: true });
});

// ------------------------------------------------------------ a track's cover

/** "is there", "is missing": its file has none. "never arrives": it has one, and the overlay is never given it. */
Given("I have the song {string}, with:", async (world: World, title: string, { rows }: Under) => {
  const said = new Map(rows.map(({ what = "", is = "" }) => [what, is]));
  const cover = said.get("Cover") ?? "is missing";
  if (!["is there", "is missing", "never arrives"].includes(cover))
    throw new Error(`Say what a cover that "${cover}" is, in steps/looks/pictures-and-effects.ts`);
  if (cover === "never arrives") world.realOverlay.holdsBack(/^\/music-art\//);
  const picture = cover === "is missing" ? {} : { picture: aPngOf(title) };
  const artist = said.get("Artist");
  await world.music.have([{ title, content: songFile(LONG, { title, ...(artist ? { artist } : {}), ...picture }) }]);
});
setting("For how long", {
  get: async (world) => `${(await (await world.client()).request("music.getSettings", {})).card.seconds} seconds`,
  set: async (world, to) => (await world.client()).request("music.setSettings", { card: { always: false, seconds: Number(/^(\d+) seconds$/.exec(to)?.[1]) } }),
});
/** In HTML of mine, which has its words in a <p> right after the picture. The built-in card has one as well, and is there until mine is. */
const MINE = ":has(+ p)";
const coverNow = async (world: World): Promise<(string | undefined)[]> =>
  (await inHtml(world, `.ss-cover${MINE}`)).flatMap(({ parts }) => parts.map(({ picture }) => picture));
Then('on stream, "Now playing" has "the cover"', (world: World) =>
  world.time.sees(
    async () => {
      const [picture, ...more] = await coverNow(world);
      expect({ pictures: more.length + 1, drawn: Boolean(picture) }).toEqual({ pictures: 1, drawn: true });
    },
    250,
    SOON,
  ),
);
/** Nothing is in its place, however long it is waited for. */
Then('on stream, "Now playing" has "no broken picture"', async (world: World) => {
  await world.time.advance(1_000);
  expect(await wordsIn(world, "Now playing"), "the card is on show").toContain("Tidewater");
  expect(await coverNow(world), "pictures where the cover would be").toEqual([]);
});

// ------------------------------------------------------------ what moves

/** When each card was seen to go out, and how long after it came. */
interface Going {
  came: number;
  goes: number | null;
}
const goings = new WeakMap<World, Map<string, Going>>();
const MOVES = /^on stream, "(Now playing)" moves the way my CSS says$/;
/** It goes in less than a second, while the time a story says passes: looked at four times in one. */
beforeWhen(MOVES, async (world, name) => {
  if (goings.get(world)?.has(name)) return;
  await world.overlay.ready();
  const it: Going = { came: world.time.now(), goes: null };
  goings.set(world, new Map(goings.get(world)).set(name, it));
  const looks = setInterval(() => {
    const [one] = world.overlay.called(name);
    if (one?.drawnWith?.look && one.now?.classes?.includes("leaving")) it.goes ??= world.time.now();
  }, 250);
  world.after(() => clearInterval(looks));
});
/** What my CSS does with it on its way out is what the class it is given then stands for. */
Then('on stream, "Now playing" moves the way my CSS says', async (world: World) => {
  const it = goings.get(world)?.get("Now playing");
  await world.time.settle();
  expect(it?.goes, "when it was on its way out, in HTML of mine").toEqual(expect.any(Number));
});
/** Each rises for as long as the app says, by CSS of mine alone. */
Then('on stream, "Emote wall" moves the way my CSS says', async (world: World) => {
  // Each has a speed of its own, by chance: what this page has given this one.
  const [emote] = await inHtml(world, ".rises", ["--seconds"]);
  const wanted = Number(emote?.style["--seconds"]) * 1_000;
  expect(wanted, "for how long it floats").toBeGreaterThan(1_000);
  const all = await world.realOverlay.moving("Emote wall");
  expect(all.map((ms) => Math.round(ms / 10) * 10)).toContain(Math.round(wanted / 10) * 10);
});

// ------------------------------------------------------------ pictures, emoji and a wheel

Then('on stream, "Image" has "Village.png where my HTML puts it"', (world: World) =>
  world.time.sees(
    async () => {
      const { drawnWith, now } = theOne(world, "Image");
      expect(drawnWith?.look, "HTML of mine draws it").toBeTruthy();
      expect(JSON.stringify(now?.pieces?.picture ?? null), "the picture it is given").toContain((await fileCalled(world, "Village.png")).id);
      const all = (await inHtml(world, `img.ss-picture${MINE}`)).flatMap(({ parts }) => parts.map(({ picture }) => Boolean(picture)));
      expect(all, "pictures that are drawn").toContain(true);
    },
    250,
    SOON,
  ),
);
Then('on stream, "Emote wall" has "🎉"', (world: World) =>
  world.time.sees(
    async () => {
      const all = (await inHtml(world, ".rises .ss-picture")).map(({ parts }) => parts.map(({ words }) => words).join(""));
      expect(all).toEqual(["🎉"]);
    },
    250,
    SOON,
  ),
);
interface Bar {
  words: string;
  turned: string;
  won: boolean;
}
const bars = async (world: World): Promise<Bar[]> => {
  const [all, won] = [await inHtml(world, ".bar", ["transform"]), await inHtml(world, ".bar.won")];
  const wordsOf = ({ parts }: LooksLike): string => parts.map(({ words }) => words).join("");
  return all.map((bar) => ({ words: wordsOf(bar), turned: bar.style.transform!, won: won.some((one) => wordsOf(one) === wordsOf(bar)) }));
};
const turns = async (world: World): Promise<boolean> => {
  const before = await bars(world);
  await world.time.advance(300);
  const now = await bars(world);
  return before.length > 0 && before.some(({ turned }, i) => turned !== now[i]?.turned);
};
Then('on stream, "Wheel" has "bars going round"', async (world: World) => {
  await world.time.sees(async () => expect((await bars(world)).map(({ words }) => words)).toEqual(expect.arrayContaining(["Hydrate", "Stretch"])), 250, SOON);
  // It comes in before it turns.
  await world.time.sees(async () => expect(await turns(world), "the bars go round").toBe(true), 100, SOON);
  expect(
    (await bars(world)).filter(({ won }) => won),
    "what it lands on, before it has",
  ).toEqual([]);
});
Then('on stream, "Wheel" has "the bar Hydrate, stopped"', async (world: World) => {
  await world.time.sees(async () => expect((await bars(world)).filter(({ won }) => won).map(({ words }) => words)).toEqual(["Hydrate"]), 100, SOON);
  expect(await turns(world), "the bars go round").toBe(false);
});

// ------------------------------------------------------------ confetti and hearts

/** Round an alert, by what is drawn on its canvas: neither has words. */
alsoSeen((world) =>
  world.overlay.shows().flatMap(({ play, falls = [] }) => (play?.lane === "alerts" ? falls.map((name) => ({ names: [name], words: "", lines: [] })) : [])),
);

// ------------------------------------------------------------ a goal bar that follows a campaign

setting("Which campaign", {
  get: async (world) => ((await props(world, "Goal bar")).service === "tiltify" ? "Tiltify" : "another"),
  async set(world, to) {
    if (to !== "Tiltify") throw new Error(`Say which "${to}" is, in steps/looks/pictures-and-effects.ts`);
    await sets(world, "Goal bar", { follows: "charity", service: "tiltify" });
  },
});
