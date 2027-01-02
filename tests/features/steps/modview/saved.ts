/** What a moderator prepares while ShowSteward is closed: from her copy, saved for later, made at the next start or not. */
import { expect } from "vitest";
import type { ModAction, ModCopy, ModView, ModViewData, ModViewState } from "../../../../packages/protocol/src/modview.js";
import { clashToAsk, clashWords } from "../../../../apps/desktop/src/renderer/modview-dash/dash-format.js";
import type { Page } from "../../run/mod-browser.js";
import { PEOPLE, type Person } from "../../run/people.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoAsked, isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { giveawayCalled } from "../shared/giveaways.js";
import { rewardCalled } from "../shared/rewards.js";
import { wheelCalled } from "../shared/wheels.js";
import { leavesWheel } from "../viewers/wheels.js";
import { doing } from "./does.js";
import { choicesOf, leaves, myWheels, puts } from "./things.js";

const Core = at("core");

// ------------------------------------------------------------ her copy, and saving

/** Her page with ShowSteward closed, once it has her copy. */
export async function closedPage(world: World, who: Person): Promise<Page> {
  await world.time.settle();
  const page = world.mods.page(who);
  // Out of touch is a minute at most: then the page asks whether ShowSteward is closed.
  await world.time.sees(
    () => expect({ link: page.app.m.link.status, loaded: page.app.m.offline.loaded }, page.words).toEqual({ link: "offline", loaded: true }),
    1_000,
    60_000,
  );
  return page;
}
const copyOf = async (world: World, who: Person): Promise<ModCopy> => {
  const { copy } = (await closedPage(world, who)).app.m.offline;
  if (!copy) throw new Error(`${who.name} has no copy: ${world.mods.page(who).words}`);
  return copy;
};
/** What a page of hers has to go on, out of the copy: the same as ShowSteward shows it, as far as a change is made from it. */
const from = (copy: ModCopy) => (view: ModViewData["view"]) => {
  const has: Record<string, unknown> = {
    wheels: { wheels: copy.wheels ?? [] },
    rewards: { rewards: copy.rewards ?? [], waiting: [] },
    games: copy.games ?? {},
    giveaways: { saved: (copy.giveaways ?? []).map(({ version, ...edit }) => ({ name: edit.name, edit, version })) },
  };
  if (!has[view]) throw new Error(`Her copy has no "${view}"`);
  return Promise.resolve(has[view] as never);
};
/** Copies a browser of hers still has from before I changed something. */
const old = new WeakMap<World, ModCopy>();

/** Hers is what a wheel has in it once her change is made. */
const remembers = (world: World, who: Person, action: ModAction): void => {
  if (action.type === "wheels.save")
    puts(
      world,
      who,
      action.wheel.name,
      action.wheel.choices.map(({ text }) => text),
    );
};
async function saves(world: World, who: Person, rows: Under["rows"], before?: ModCopy): Promise<void> {
  const page = await closedPage(world, who);
  for (const row of rows) {
    const copy = before ?? (await copyOf(world, who));
    const it = await doing(world, who, row, from(copy));
    if ("onTwitch" in it) throw new Error(`"${row.what}" can't be saved for later`);
    remembers(world, who, it);
    // Her browser never heard of a newer one.
    if (before) page.app.m.offline = { ...page.app.m.offline, copy: before };
    expect(await world.time.during(page.app.hold(it)), page.words).toBe(true);
    await world.time.settle();
  }
}
/** She has used the mod view, so her browser has a copy, before any of the story. */
async function hasACopy(world: World, who: Person): Promise<void> {
  if (world.mods.pages(who).length > 0) return;
  if (world.wasClosed) {
    await world.startShowSteward();
    await world.mods.opens(who);
    await world.mods.isIn(who);
    await world.closeShowSteward();
  } else {
    await world.mods.opens(who);
    await world.mods.isIn(who);
  }
}
const savesForLater = async (world: World, who: Person, { rows }: Under): Promise<void> => {
  await hasACopy(world, who);
  await saves(world, who, rows, old.get(world));
};
When("{who} saves this for later:", savesForLater);
Given("{who} saved this for later:", savesForLater);

/** The copy of now, from a stop and a start, stays in her browser: it was asleep while I went on. */
async function keepsHerCopy(world: World, who: Person): Promise<void> {
  await hasACopy(world, who);
  await world.closeShowSteward();
  old.set(world, await copyOf(world, who));
  await world.startShowSteward();
  // Later than the copy by the clock, too.
  await world.time.advance(60_000);
}
const MINA = PEOPLE.ModMina!;
/** Said before what I did, and only later that her copy is from before it. */
const takesAway =
  (change: (world: World) => Promise<unknown>) =>
  async (world: World): Promise<void> => {
    await keepsHerCopy(world, MINA);
    await change(world);
    await world.time.settle();
    leaves(world, "my wheels", await myWheels(world));
  };
Given("I deleted the wheel {string}", (world: World, name: string) =>
  takesAway(async () => {
    const { id } = (await wheelCalled(world, name)).wheel;
    return world.puts((client) => client.request("wheels.remove", { id }));
  })(world),
);
Given("I turned off {string} for {who}", (world: World, name: string, who: Person) =>
  takesAway(async () => {
    const { tickCalled } = await import("./mods.js");
    const { MOD_TICKS, ticksOf } = await import("../../../../packages/protocol/src/modview.js");
    const client = await world.client();
    const mod = (await client.request("modView.get", {})).mods.find(({ userId }) => userId === who.id)!;
    const ticks = MOD_TICKS.filter((tick) => ticksOf(mod).has(tick) && tick !== tickCalled(name));
    return world.puts((asks) => asks.request("modView.setMod", { userId: who.id, level: "custom", ticks }));
  })(world),
);
Given("{who}, whose browser still had the copy from before that, saved this for later:", async (world: World, who: Person, { rows }: Under) => {
  const before = old.get(world);
  if (!before) throw new Error("Nothing was changed after her copy was made");
  await saves(world, who, rows, before);
});
Given(
  "I changed the choices of the wheel {string} and the price of the channel reward {string} after {who}'s copy was made",
  async (world: World, wheel: string, title: string, who: Person) => {
    const { haveReward } = await import("../shared/rewards.js");
    await haveReward(world, title);
    await keepsHerCopy(world, who);
    await changesWheel(world, wheel);
    const {
      happens: _,
      madeHere: __,
      usedThisStream: ___,
      ...reward
    } = (await rewardCalled(world, title)) as Awaited<ReturnType<typeof rewardCalled>> & { usedThisStream?: number };
    const { id, cost, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue } = reward;
    const its = { title, cost: cost + 50, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue };
    await world.puts((client) => client.request("rewards.save", { id, reward: its, happens: { animation: null, chat: null } }));
  },
);
async function changesWheel(world: World, name: string): Promise<void> {
  const { wheel, rev } = await wheelCalled(world, name);
  const mine = { id: "wc-choicemine", label: "Mine", shares: 1, off: false };
  await world.puts((client) => client.request("wheels.save", { rev, wheel: { ...wheel, choices: [...wheel.choices, mine] } }));
}
Given(
  "while ShowSteward was closed, {who} saved a choice for {string} for later, from a copy made before I last changed it",
  async (world: World, who: Person, name: string) => {
    await keepsHerCopy(world, who);
    await changesWheel(world, name);
    leavesWheel(world, (await wheelCalled(world, name)).wheel);
    await world.closeShowSteward();
    await saves(world, who, [{ what: "Add a choice", with: `${name}, "Dance"` }], old.get(world));
  },
);

Given(
  "while ShowSteward was closed, {who} saved the prize {string} for {string} for later, from a copy made before I made it {string}",
  async (world: World, who: Person, hers: string, name: string, mine: string) => {
    await keepsHerCopy(world, who);
    const its = await giveawayCalled(world, name);
    await world.puts((client) => client.request("giveaways.save", { giveaway: { ...its, prize: mine }, base: its.version }));
    await world.closeShowSteward();
    await saves(world, who, [{ what: "Change the prize of a giveaway", with: `"${name}", "${hers}"` }], old.get(world));
  },
);

// ------------------------------------------------------------ what waits, and what became of it

When("{who} withdraws it", async (world: World, who: Person) => {
  const page = await closedPage(world, who);
  page.app.go("waiting");
  await world.time.settle();
  page.press("Withdraw");
  await world.time.settle();
  expect(page.app.m.offline.held).toEqual([]);
});
/** By its name in the menu, wherever they are. */
const AREAS: Record<string, ModView | "waiting"> = {
  ...{ Waiting: "waiting", "Blocked words": "filters", Wheels: "wheels", Games: "games", Points: "points", "Channel rewards": "rewards" },
  ...{ Chat: "chat", Live: "live", Giveaways: "giveaways", Viewers: "viewers", Quotes: "quotes", Activity: "activity" },
};
When("{who} opens {string} in my mod view", async (world: World, who: Person, name: string) => {
  const area = AREAS[name];
  if (!area) throw new Error(`Say what "${name}" is in the mod view's menu. There are: ${Object.keys(AREAS).join(" · ")}`);
  await hasACopy(world, who);
  await world.time.settle();
  // A sign-in lasts 12 hours.
  if (world.mods.page(who).app.m.stage.kind === "sign-in") await world.mods.signsIn(who);
  const page = world.wasClosed ? await closedPage(world, who) : world.mods.page(who);
  page.app.go(area);
  await world.time.settle();
});
/** Each page of it, by its name in the menu: what its button says there, or its tile on the home page. */
const OPENS: Record<string, string> = { Wheels: "Change", Giveaways: "New giveaway", "Channel rewards": "New reward" };
async function pagesSay(world: World, rows: Under["rows"]): Promise<void> {
  const page = await closedPage(world, MINA);
  const now: Record<string, string>[] = [];
  for (const { page: name = "", says = "" } of rows) {
    page.app.go("home");
    await world.time.settle();
    const tile = page.tile(name);
    if (tile.includes("Needs ShowSteward")) {
      now.push({ page: name, says: "Needs ShowSteward" });
      continue;
    }
    page.app.go(AREAS[name] ?? "home");
    await world.time.settle();
    // A wheel, a giveaway and a reward are opened to be changed.
    const opens = OPENS[name];
    if (opens) page.press(opens);
    await world.time.settle();
    now.push({ page: name, says: page.canSee(says) ? says : page.words });
  }
  expect(now).toEqual(rows);
}
Then("in my mod view, these say:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  if (rows[0]?.page !== undefined) return pagesSay(world, rows);
  const page = world.mods.page(MINA);
  const said = page.rows();
  expect(
    rows.map(({ change = "" }) => {
      const row = said.find((one) => one.startsWith(change));
      return { change, says: row === undefined ? `isn't there: ${said.join(" | ")}` : row.slice(change.length).trim() };
    }),
  ).toEqual(rows);
});

/** As she does it by hand: a choice more, not saved yet. */
When("{who} changes the wheel {string} in my mod view", async (world: World, who: Person, name: string) => {
  const page = await closedPage(world, who);
  page.app.go("wheels");
  await world.time.settle();
  page.opens(name);
  await world.time.settle();
  await page.types("Add a choice", "Dance");
  page.press("Add");
  await world.time.settle();
});
Then("{who} can use {string} and {string} again, without opening my mod view again", async (world: World, who: Person, one: string, other: string) => {
  await world.time.settle();
  // The very page that she had open all along.
  const page = await world.mods.isIn(who);
  expect(world.mods.pages(who)).toEqual([page]);
  for (const name of [one, other]) {
    page.app.go(AREAS[name]!);
    await world.time.settle();
    expect(page.app.m.views[AREAS[name] as "chat"], name).toBeDefined();
    expect(page.words).not.toContain("Needs ShowSteward");
  }
});
Then("{who} can see my wheels in my mod view, and when they were copied", async (world: World, who: Person) => {
  const page = await closedPage(world, who);
  const { at: copied, ...copy } = page.app.m.offline.copy!;
  const wheels = copy.wheels ?? [];
  expect(wheels.length).toBeGreaterThan(0);
  page.app.go("home");
  await world.time.settle();
  const time = new Date(copied).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  expect(page.words).toMatch(new RegExp(`Your copy is from [^.]*${time}, when ShowSteward closed`));
  page.app.go("wheels");
  await world.time.settle();
  for (const { name } of wheels) expect(page.words).toContain(name);
});
When("{who} saves {int} changes for later, and then one more", async (world: World, who: Person, most: number) => {
  const page = await closedPage(world, who);
  const give = (amount: number): Promise<boolean> => {
    const { id, login } = PEOPLE.Rookwood!;
    return world.time.during(page.app.hold({ type: "points.change", viewer: { id, login }, amount, reason: "" }));
  };
  for (let i = 1; i <= most; i++) expect(await give(i), page.words).toBe(true);
  expect(await give(most + 1)).toBe(false);
  await world.time.settle();
});
Given("{who} prepared 2 changes while ShowSteward was closed, and both have just been made", async (world: World, who: Person) => {
  await hasACopy(world, who);
  await world.closeShowSteward();
  await saves(world, who, [
    { what: "Switch off", with: "Forfeits" },
    { what: "Give points", with: "Kettle_Kat, 50" },
  ]);
  await world.startShowSteward();
  await world.time.sees(async () => expect(await choicesOf(world, "Forfeits")).toBeDefined(), 1_000, 60_000);
  await world.time.sees(async () => expect((await wheelCalled(world, "Forfeits")).wheel.on).toBe(false), 1_000, 60_000);
});

/** One that somebody in between made up, in the form of hers. */
let madeUp = 0;
Given("a change that says it is from {who}, but wasn't made on a device of hers, is waiting too", async (world: World, who: Person) => {
  const page = await closedPage(world, who);
  const { sealHeld } = await import("../../../../apps/relay/src/modview-page/client/held.js");
  const { newKeyPair } = await import("../../../../packages/protocol/src/modview-crypto.js");
  const { copy } = page.app.m.offline;
  const { channelKey, channel } = { ...page.app.m.link, channel: page.app.m.channel! };
  const device = await newKeyPair(false);
  const { version: _, ...wheel } = copy!.wheels![0]!;
  const id = `00000000-0000-4000-8000-${String(++madeUp).padStart(12, "0")}`;
  const action: ModAction = {
    type: "wheels.save",
    wheel: { ...wheel, choices: [...wheel.choices, { text: "Made up", share: 1 }] },
    base: copy!.wheels![0]!.version,
  };
  const body = await sealHeld({ id, channel, userId: who.id, channelPublicKey: channelKey!, device, action, copy: copy!, now: Date.now() });
  (await world.mods.relay()).channels.puts(channel, "held", {
    ...{ id, user_id: who.id, login: who.login, name: who.name, stored_at: world.time.now(), sealed: body.sealed, mine: body.mine },
  });
});
Then("the other change isn't made", async (world: World) => {
  await world.time.advance(5_000);
  const { wheels } = await (await world.client()).request("wheels.get", {});
  expect(wheels.flatMap(({ wheel }) => wheel.choices.map(({ label }) => label))).not.toContain("Made up");
});

// ------------------------------------------------------------ when we both changed it

const stateOf = async (world: World): Promise<ModViewState> => (await world.client()).request("modView.get", {});
/** The dashboard's question, as it asks it: one at a time. */
alsoAsked(async (world) => {
  if (!world.isRunning) return [];
  const clash = clashToAsk(await stateOf(world), world.time.now());
  if (!clash) return [];
  const { title, what, use } = clashWords(clash, world.time.now());
  const answers = (answer: "keep" | "theirs" | "later") => async () => (await world.client()).request("modView.answerClash", { clashId: clash.id, answer });
  return [{ asks: `${title}: ${what}`, answers: { "Keep yours": answers("keep"), [use]: answers("theirs"), "Not now": answers("later") } }];
});
Core.Then("I am asked which {string} to keep", async (world: World, name: string) => {
  // Asked once the start-up checks are done.
  await world.time.sees(
    async () => expect((await isAsked(world)).map(({ asks }) => asks)).toEqual([expect.stringMatching(new RegExp(`: the (wheel|giveaway) ${name}`))]),
    1_000,
    60_000,
  );
});
