/**
 * What a moderator does in my mod view, as a table has it: "Time out | Kettle_Kat, 10 minutes". What is done on Twitch, her page does there
 * with her own sign-in, and then says so to ShowSteward; the rest ShowSteward does.
 */
import { expect } from "vitest";
import type { ModCall } from "../../../../apps/relay/src/modview-page/client/twitch.js";
import { deckButtonKey } from "./deck-keys.js";
import type { ModAction, ModViewData } from "../../../../packages/protocol/src/modview.js";
import { everybody, ME, personCalled, type Person } from "../../run/people.js";
import { Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { haveRole } from "../shared/roles.js";
import { becomes } from "../shared/stream.js";
import { wheelCalled } from "../shared/wheels.js";
import { puts } from "./things.js";
import { seesUndos } from "./undo.js";

type On = <View extends ModViewData["view"]>(view: View) => Promise<Extract<ModViewData, { view: View }>>;
interface Asks {
  world: World;
  who: Person;
  /** What stands in the table beside it, between its commas. */
  with: string[];
  /** What her page has now. */
  on: On;
}
type Doing = ModAction | { onTwitch: ModCall; then: ModAction };
/** "Kettle_Kat, 50, "Helped out, twice"" in its parts. */
export const partsOf = (said: string): string[] =>
  (said.match(/"[^"]*"|[^,"]+/g) ?? []).map((part) => part.trim().replace(/^"|"$/g, "")).filter((part) => part !== "");
const viewer = (name: string): { id: string; login: string } => {
  const { id, login } = personCalled(name);
  return { id, login };
};
const secondsOf = (said: string): number => {
  const [, count, unit] = /^(\d+) (minute|hour|day)s?$/.exec(said) ?? [];
  if (!count) throw new Error(`"${said}" is no time to be out for`);
  return Number(count) * { minute: 60, hour: 3_600, day: 86_400 }[unit as "minute"];
};
const mustBe = <T>(found: T | undefined, what: string, there: string[]): T => {
  if (found === undefined) throw new Error(`Her page has no ${what}. There are: ${there.join(" · ") || "none"}`);
  return found;
};

const wheelOn = async (on: On, name: string) => {
  const { wheels } = await on("wheels");
  const {
    version,
    lastSpin: _,
    ...wheel
  } = mustBe(
    wheels.find((one) => one.name === name),
    `wheel "${name}"`,
    wheels.map((one) => one.name),
  );
  return { wheel, base: version };
};
const rewardOn = async (on: On, title: string) => {
  const { rewards } = await on("rewards");
  const {
    version,
    managed: _,
    ...reward
  } = mustBe(
    rewards.find((one) => one.title === title),
    `channel reward "${title}"`,
    rewards.map((one) => one.title),
  );
  return { reward, base: version };
};
const soundCalled = async (world: World, name: string): Promise<string> => {
  const { channels } = await (await world.client()).request("mixer.get", {});
  return mustBe(
    channels.find((one) => one.name === name),
    `sound "${name}"`,
    channels.map((one) => one.name),
  ).id;
};
const redemption = async ({ with: [title = ""], on }: Asks, done: boolean): Promise<Doing> => {
  const { waiting } = await on("rewards");
  const { redemptionId, rewardId } = mustBe(
    waiting.find(({ reward }) => reward === title),
    `waiting "${title}"`,
    waiting.map(({ reward }) => reward),
  );
  return { type: "rewards.resolve", redemptionId, rewardId, done };
};
/** Numbered from 1, as in the quote book. */
const quoteOn = async (world: World, number: number) => {
  const { quotes } = await (await world.client()).request("quotes.list", { find: "", order: "number", limit: 20_000 });
  const quote = quotes.find(({ id }) => id === number);
  if (!quote) throw new Error(`I have no quote ${number}`);
  return quote;
};
const permits = ({ with: [name = "", what] }: Asks): Doing => ({
  type: "filters.permit",
  viewer: viewer(name),
  for: { "one link": "next" as const, "for 1 minute": "minute" as const }[what as "one link"],
});
const points =
  (sign: 1 | -1) =>
  ({ with: [name = "", amount, reason = ""] }: Asks): Doing => ({ type: "points.change", viewer: viewer(name), amount: sign * Number(amount), reason });
const switched =
  (on: boolean) =>
  async ({ world, on: shown, with: [name = ""] }: Asks): Promise<Doing> => {
    // With ShowSteward closed, from her copy.
    const { id } = world.wasClosed ? (await wheelOn(shown, name)).wheel : (await wheelCalled(world, name)).wheel;
    return { type: "wheels.setOn", wheelId: id, on };
  };

const DOES: Record<string, (asks: Asks) => Doing | Promise<Doing>> = {
  "Delete the message": ({ world, with: [name = ""] }) => {
    const who = personCalled(name);
    const { id, text } = world.onTwitch.lastLineOf(who);
    return { onTwitch: { call: "message.delete", messageId: id }, then: { type: "did.delete", viewer: viewer(name), messageId: id, text } };
  },
  "Time out": ({ with: [name = "", time = ""] }) => {
    const seconds = secondsOf(time);
    return { onTwitch: { call: "user.timeout", userId: viewer(name).id, seconds }, then: { type: "did.timeout", viewer: viewer(name), seconds, reason: "" } };
  },
  Warn: ({ with: [name = "", reason = ""] }) => ({
    onTwitch: { call: "user.warn", userId: viewer(name).id, text: reason },
    then: { type: "did.warn", viewer: viewer(name), reason },
  }),
  Ban: ({ with: [name = ""] }) => ({ onTwitch: { call: "user.ban", userId: viewer(name).id }, then: { type: "did.ban", viewer: viewer(name), reason: "" } }),
  "Shout out": ({ with: [name = ""] }) => ({ onTwitch: { call: "shoutout", userId: viewer(name).id }, then: { type: "did.shoutout", channel: viewer(name) } }),
  "Turn on shield mode": () => ({ onTwitch: { call: "shield", on: true }, then: { type: "did.shield", on: true } }),

  "Let the caught message through": async ({ with: [name = ""], on }) => {
    const { caught } = await on("filters");
    const { id } = mustBe(
      caught.find((one) => one.viewer.login === viewer(name).login),
      `caught message of ${name}'s`,
      caught.map((one) => one.viewer.login),
    );
    return { type: "filters.letPost", caughtId: id };
  },
  "Let them post a link": permits,
  "Add a blocked word": ({ with: [word = ""] }) => ({ type: "blockedWords.add", word }),
  "Add a note": ({ with: [name = "", note = ""] }) => ({ type: "viewers.note", viewer: viewer(name), note }),
  "Give a role": async ({ world, with: [name = "", role = ""] }) => ({
    type: "viewers.giveRole",
    viewer: viewer(name),
    roleId: await haveRole(world, role),
    give: true,
  }),

  "Add a quote": ({ with: words }) => ({ type: "quotes.add", text: words.join(", "), who: "", game: "" }),
  "Change a quote": async ({ world, with: [number, text = ""], on }) => {
    const { by, game } = await quoteOn(world, Number(number));
    return { type: "quotes.edit", number: Number(number), text, who: by, game, base: (await on("quotes")).version };
  },
  "Delete a quote": ({ with: [number] }) => ({ type: "quotes.remove", number: Number(number) }),

  "Switch off": switched(false),
  "Switch on": switched(true),
  "Spin a wheel": async ({ world, with: [name = ""] }) => ({ type: "wheels.spin", wheelId: (await wheelCalled(world, name)).wheel.id }),
  "Add a choice": async ({ with: [name = "", choice = ""], on }) => {
    const { wheel, base } = await wheelOn(on, name);
    return { type: "wheels.save", wheel: { ...wheel, choices: [...wheel.choices, { text: choice, share: 1 }] }, base };
  },
  "Make a wheel": ({ with: [name = ""] }) => ({
    type: "wheels.save",
    wheel: { name, on: true, choices: ["Crisps", "Biscuits"].map((text) => ({ text, share: 1 })) },
    base: null,
  }),
  "Change the most for Slots": async ({ with: [most], on }) => {
    const { games, version } = await on("games");
    return { type: "games.save", games: { ...games, slots: { ...games.slots, bets: { ...games.slots.bets, max: Number(most) } } }, base: version };
  },
  "Give points": points(1),
  "Take points": points(-1),

  "Pause a reward": async ({ with: [title = ""], on }) => ({ type: "rewards.setPaused", rewardId: (await rewardOn(on, title)).reward.id, paused: true }),
  "Change a reward's price": async ({ with: [title = "", cost], on }) => {
    const { reward, base } = await rewardOn(on, title);
    return { type: "rewards.save", reward: { ...reward, cost: Number(cost) }, base };
  },
  "Mark as done": (asks) => redemption(asks, true),
  Refund: (asks) => redemption(asks, false),

  "Change the title": async ({ with: words, on }) => ({ type: "stream.info", title: words.join(", "), categoryId: null, base: (await on("stream")).version }),
  "Change the category": async ({ world, with: [name = ""], on }) => {
    const { title, version } = await on("stream");
    return { type: "stream.info", title, categoryId: world.stats.categoryId(name), base: version };
  },
  "Make a clip": () => ({ type: "stream.clip" }),
  "Add a marker": ({ with: [description = ""] }) => ({ type: "stream.marker", description }),
  "Start a poll": ({ with: [title = ""] }) => ({ type: "polls.start", title, choices: ["The dragon", "The witch"], seconds: 120 }),
  "End the poll": () => ({ type: "polls.end" }),
  "Start a prediction": ({ with: [title = ""] }) => ({ type: "predictions.start", title, outcomes: ["Yes", "No"], seconds: 300 }),
  "Lock the prediction": () => ({ type: "predictions.lock" }),
  "Cancel the prediction": () => ({ type: "predictions.cancel" }),
  "Pay out": async ({ with: [title = ""], on }) => {
    const { prediction } = await on("stream");
    const outcomes = prediction?.outcomes ?? [];
    return {
      type: "predictions.payOut",
      outcomeId: mustBe(
        outcomes.find((one) => one.title === title),
        `outcome "${title}"`,
        outcomes.map((one) => one.title),
      ).id,
    };
  },
  "Suggest a raid": ({ with: [name = ""] }) => ({ type: "raids.suggest", channel: viewer(name) }),

  "Change the prize of a giveaway": async ({ on, with: [name = "", prize = ""] }) => {
    const { saved } = await on("giveaways");
    const { edit, version } = mustBe(
      saved.find((one) => one.name === name),
      `giveaway "${name}"`,
      saved.map((one) => one.name),
    );
    if (!edit) throw new Error(`She can't change "${name}"`);
    return { type: "giveaways.save", giveaway: { ...edit, prize }, base: version };
  },

  "Press the panic button": () => ({ type: "panic.press" }),
  "Undo the panic button": () => ({ type: "panic.undo" }),
  "Press a deck button": async ({ world, with: [name = ""] }) => ({ type: "deck.press", key: await deckButtonKey(world, name) }),
  Unmute: async ({ world, with: [name = ""] }) => ({ type: "mixer.mute", soundId: await soundCalled(world, name), muted: false }),
};
/** What her page would send for a row of a table. */
export async function doing(world: World, who: Person, row: Record<string, string>, on: On = (view) => world.mods.sees(who, view)): Promise<Doing> {
  const { what = "", with: said = "", ...more } = row;
  const it = DOES[what];
  if (!it) throw new Error(`Say what "${what}" is in the mod view, in steps/modview/does.ts. There are: ${Object.keys(DOES).join(" · ")}`);
  if (Object.keys(more).length > 0) throw new Error(`Say what "${Object.keys(more).join(", ")}" is of something done in the mod view`);
  return it({ world, who, with: partsOf(said), on });
}

async function does(world: World, who: Person, { rows }: Under): Promise<void> {
  // Somebody who may, and whose page the story hasn't spoken of.
  if (world.mods.pages(who).length === 0) await world.mods.opens(who);
  await world.time.settle();
  // Out of touch, she still has it before her, and presses.
  const page = world.mods.page(who).app.m.link.status === "lost" ? world.mods.page(who) : await world.mods.isIn(who);
  for (const row of rows) {
    const it = await doing(world, who, row);
    // Twitch takes one shout-out and the like as they come; ShowSteward hears of each before the next.
    await world.time.during("onTwitch" in it ? page.app.twitch(it.onTwitch, it.then, "") : page.sends(it));
    await world.time.settle();
    if ("type" in it && it.type === "wheels.save")
      puts(
        world,
        who,
        it.wheel.name,
        it.wheel.choices.map(({ text }) => text),
      );
    await seesUndos(world);
  }
}
When("{who} does this in my mod view:", does);
Given("{who} did this in my mod view:", does);
shape("timeOfDay", /\d\d:\d\d/, (said) => said);
When("{who} does this in my mod view at {timeOfDay}:", async (world: World, who: Person, time: string, table: Under) => {
  await becomes(world, time);
  await does(world, who, table);
});

/** Past her page and what it would show or refuse: something of somebody's own sends it straight to ShowSteward, with her sign-in. */
const NOT_ASKED = { title: "", version: 0 };
When("something on {who}'s computer sends this anyway:", async (world: World, who: Person, { rows }: Under) => {
  const page = await world.mods.isIn(who);
  for (const row of rows) {
    const it = await doing(world, who, row, () => Promise.resolve(NOT_ASKED as never));
    if ("onTwitch" in it) throw new Error(`"${row.what}" goes to Twitch, and not to ShowSteward`);
    expect(await world.time.during(page.sends(it)), `${row.what} was done`).toBe(false);
    await world.time.settle();
  }
});

/** How Twitch says what it was asked by her page. */
const ASKED: Record<string, (asked: { query: URLSearchParams; body: Record<string, unknown> }) => string> = {
  "DELETE /helix/moderation/chat": () => "Delete the message",
  "POST /helix/moderation/bans": ({ body }) => ("duration" in (body.data as object) ? "Time out" : "Ban"),
  "POST /helix/moderation/warnings": () => "Warn",
  "POST /helix/chat/shoutouts": () => "Shout out",
  "PUT /helix/moderation/shield_mode": ({ body }) => `Turn ${body.is_active === true ? "on" : "off"} shield mode`,
};
Then("her page asks Twitch for these, as {who}:", (world: World, who: Person, { rows }: Under) => {
  const asked = world.mods.onTwitch.map(({ who: as, request, query, body, writtenBy }) => {
    expect({ as: as.name, moderator: query.get("moderator_id") }).toEqual({ as: who.name, moderator: who.id });
    expect(query.get("broadcaster_id") ?? query.get("from_broadcaster_id")).toBe(ME.id);
    const data = (body.data ?? {}) as { user_id?: string; duration?: number; reason?: string };
    const id = data.user_id ?? query.get("to_broadcaster_id") ?? writtenBy?.id;
    const whom = id === undefined ? [] : [everybody().find((one) => one.id === id)?.name ?? id];
    const time = data.duration === undefined ? [] : [`${data.duration / 60} minutes`];
    const what = ASKED[request]?.({ query, body });
    if (!what) throw new Error(`Her page asked Twitch for "${request}"`);
    return { what, with: [...whom, ...time, ...(data.reason ? [`"${data.reason}"`] : [])].join(", ") };
  });
  expect(asked).toEqual(rows);
});
Then("on Twitch, my stream has {int} clip(s), and the marker {string}", async (world: World, clips: number, note: string) => {
  await world.time.settle();
  expect({ clips: world.onTwitch.clips.length, markers: world.recaps.markers.map((one) => one.note) }).toEqual({ clips, markers: [note] });
});
