/** My show: its parts and what they do, which of them it is in, and what it asks me. */
import { expect } from "vitest";
import {
  SHOW_TEMPLATES,
  type ActionNode,
  type Show,
  type ShowPart,
  type ShowProblem,
  type ShowQuestion,
  type ShowsState,
  type ShowThing,
} from "../../../../packages/protocol/src/index.js";
import { titleThing, newPartId, newThingId } from "../../../../apps/desktop/src/renderer/shows/show-things.js";
import { questionWords } from "../../../../apps/desktop/src/renderer/shows/shows-format.js";
import { button, buttonLike } from "../../run/by-name.js";
import { actionStep, stepOf, whole } from "../../run/rules-world.js";
import { at, Given, shape, Then, When, type Under } from "../../run/steps.js";
import { alsoAsked, alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { secondsOf } from "../../run/song-file.js";
import { msOf } from "./words.js";

const Core = at("core");

const MINUTE = 60_000;
/** As long as ShowSteward waits for Twitch (twitch-auth/http.ts). */
const GIVEN_UP = 15_000;
/** "0:10", "14:10", "1:00:00", as the panel's clock has it: in ms. */
shape("clock", /\d+:\d\d(?::\d\d)?/, (said) => secondsOf(said) * 1_000);

const state = async (world: World): Promise<ShowsState> => (await world.client()).request("shows.get", {});

// ------------------------------------------------------------ what a part does

type Makes = (world: World, is: string) => ActionNode | Promise<ActionNode>;
/** By the names the Studio's page of a part has for them. */
const DOES: Record<string, Makes> = {
  "Switch scene": async (world, scene) => {
    await inObs(world, [scene]);
    return actionStep("obs.switch-scene", { scene });
  },
  "Send a message in chat": (_world, text) => actionStep("chat.send", { text }),
  "Wait a moment": (_world, time) => ({ type: "wait", ms: msOf(time) }),
  Title: (_world, title) => titleThing({ title, category: "" }),
  Category: (_world, category) => titleThing({ title: "", category }),
  "Title and category": (_world, both) => {
    const at = both.lastIndexOf(", ");
    return titleThing({ title: both.slice(0, at), category: both.slice(at + 2) });
  },
};
/** Another thing a part can do. */
export const aPartDoes = (what: string, makes: Makes): void => void (DOES[what] = makes);
export const thing = async (world: World, what: string, is: string): Promise<ShowThing> => {
  // What nobody has said here is a step of a rule by the same words.
  const makes = DOES[what] ?? ((_world, is) => stepOf(world, is ? `${what}: "${is}"` : what));
  return { id: newThingId(), action: whole(await makes(world, is)) };
};

/** The scenes are there, with OBS open unless the story has said how it is. */
export async function inObs(world: World, scenes: string[]): Promise<void> {
  const { obs } = world;
  if (!obs.spokenOf) await obs.opens();
  const missing = scenes.filter((scene) => scene && !obs.it.scenes.some(({ name }) => name === scene));
  if (missing.length === 0) return;
  await obs.does((it) => missing.forEach((scene) => it.addScene(scene)));
  // My overlay and my music are in every scene, if they are in any.
  if (obs.it.running) await world.isInEveryScene();
}

// ------------------------------------------------------------ making it

const minutesOf = (planned: string): number | null => (planned ? msOf(planned) / MINUTE : null);
export const partOf = async (world: World, row: Record<string, string>): Promise<ShowPart> => {
  const { part = "", scene, says, planned = "" } = row;
  return {
    id: newPartId(),
    name: part,
    minutes: minutesOf(planned),
    movesOn: row["moves on by itself"] === "yes",
    things: [...(scene ? [await thing(world, "Switch scene", scene)] : []), ...(says ? [await thing(world, "Send a message in chat", says)] : [])],
  };
};
export async function showCalled(world: World, name: string): Promise<{ show: Show; rev: number }> {
  const { shows } = await state(world);
  const found = shows.find(({ show }) => show.name === name);
  if (!found) throw new Error(`I have no show "${name}". There are: ${shows.map(({ show }) => show.name).join(" · ") || "none"}`);
  return found;
}
/** The show a story speaks of without its name: the one Start show starts. */
export async function myShow(world: World): Promise<{ show: Show; rev: number }> {
  const { shows, picked } = await state(world);
  const found = shows.find(({ show }) => show.id === picked);
  if (!found) throw new Error("I have no show");
  return found;
}
/** Each show as it was last saved for me. */
type Kept = { show: Show; rev: number };
const left = new WeakMap<World, Map<string, Kept>>();
/** What the answer says of the one it is about. */
export function isLeft(world: World, { ok, id, state: { shows } }: { ok: boolean; id?: string | null; state: ShowsState }): void {
  const kept = ok ? shows.find((one) => one.show.id === id) : undefined;
  if (kept) left.set(world, (left.get(world) ?? new Map<string, Kept>()).set(kept.show.id, kept));
}
/** Changes it as the Studio does, and keeps what I am told if it can't be. */
export async function changeShow(world: World, change: (show: Show) => Show | Promise<Show>, name?: string): Promise<void> {
  const { show, rev } = await (name === undefined ? myShow(world) : showCalled(world, name));
  const changed = await change(show);
  await world.does(async (client) => {
    const answer = await client.request("shows.save", { rev, show: changed });
    isLeft(world, { ...answer, id: show.id });
    return answer;
  });
}
const mustWork = (world: World): void => {
  if (world.answered.length > 0) throw new Error(world.answered.join(" "));
};
export const withPart = (show: Show, name: string, change: (part: ShowPart) => ShowPart): Show => {
  if (!show.parts.some((part) => part.name === name))
    throw new Error(`"${show.name}" has no part "${name}": ${show.parts.map((part) => part.name).join(" · ")}`);
  return { ...show, parts: show.parts.map((part) => (part.name === name ? change(part) : part)) };
};

/** The one of this name; an empty one, when there is none yet. The one that was picked still is. */
export async function haveShow(world: World, name: string): Promise<Show> {
  const now = await state(world);
  const there = now.shows.find(({ show }) => show.name === name);
  if (there) return there.show;
  const client = await world.client();
  const made = await client.request("shows.create", { template: "empty" });
  if (!made.ok || made.id === null) throw new Error("No show was made");
  const { show, rev } = made.state.shows.find((one) => one.show.id === made.id)!;
  expect(await client.request("shows.save", { rev, show: { ...show, name } })).toMatchObject({ ok: true });
  if (now.picked !== null) await client.request("shows.pick", { id: now.picked });
  return { ...show, name };
}
export async function pickShow(world: World, name: string): Promise<void> {
  const { show } = await showCalled(world, name);
  await world.does((client) => client.request("shows.pick", { id: show.id }));
}
/** An empty one of this name, which Start show starts. */
async function make(world: World, name: string): Promise<void> {
  await haveShow(world, name);
  await pickShow(world, name);
}
/** With one part, so that it can be started: an empty one can't. */
Given("I have the show {string}", async (world: World, name: string) => {
  await make(world, name);
  const first = await partOf(world, { part: "Starting soon" });
  await changeShow(world, (show) => ({ ...show, parts: [first] }), name);
  mustWork(world);
});
Given("my show {string} has the parts:", async (world: World, name: string, { rows }: Under) => {
  if (!(await state(world)).shows.some(({ show }) => show.name === name)) await make(world, name);
  const parts: ShowPart[] = [];
  for (const row of rows) parts.push(await partOf(world, row));
  await changeShow(world, (show) => ({ ...show, parts }), name);
  mustWork(world);
});
Then("my show {string} has the parts:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  const { show } = await showCalled(world, name);
  const said = (part: ShowPart, what: string): string => {
    const text = (action: string, key: string): string =>
      part.things.flatMap(({ action: it }) => (it.type === "action" && it.action === action ? [String(it.params[key])] : [])).join(", ");
    if (what === "part") return part.name;
    if (what === "scene") return text("obs.switch-scene", "scene");
    if (what === "says") return text("chat.send", "text");
    if (what === "planned") return part.minutes === null ? "" : `${part.minutes} minutes`;
    if (what === "moves on by itself") return part.movesOn ? "yes" : "no";
    throw new Error(`Say what "${what}" of a part is`);
  };
  const wanted = rows.map((row) => ({ ...row, ...(row.planned ? { planned: `${minutesOf(row.planned)} minutes` } : {}) }));
  expect(show.parts.map((part) => Object.fromEntries(Object.keys(rows[0]!).map((what) => [what, said(part, what)])))).toEqual(wanted);
});
/** All of it, in this order. */
Given("the part {string} does:", async (world: World, name: string, { rows }: Under) => {
  const things: ShowThing[] = [];
  for (const { what = "", is = "" } of rows) things.push(await thing(world, what, is));
  if ((await state(world)).shows.length === 0) {
    // A story about one part says nothing of the show it is in.
    await make(world, "My show");
    const only = await partOf(world, { part: name });
    await changeShow(world, (show) => ({ ...show, parts: [only] }));
  }
  await changeShow(world, (show) => withPart(show, name, (part) => ({ ...part, things })));
  mustWork(world);
});
/** These, and the rest of it as it was. */
When("I change the part {string} to have:", async (world: World, name: string, { rows }: Under) => {
  let change = (part: ShowPart): ShowPart => part;
  for (const { what = "", is = "" } of rows) {
    const before = change;
    if (what === "Planned") change = (part) => ({ ...before(part), minutes: minutesOf(is) });
    else {
      const made = await thing(world, what, is);
      change = (part) => ({ ...before(part), things: [...before(part).things, made] });
    }
  }
  await changeShow(world, (show) => withPart(show, name, change));
});
Core.When("I rename the part {string} to {string}", (world: World, name: string, to: string) =>
  changeShow(world, (show) => withPart(show, name, (part) => ({ ...part, name: to }))),
);
Given("every part of the show {string} moves on by itself", async (world: World, name: string) => {
  await changeShow(world, (show) => ({ ...show, parts: show.parts.map((part) => ({ ...part, movesOn: true })) }), name);
  mustWork(world);
});
Given("I moved {string} above {string}", async (world: World, name: string, below: string) => {
  await changeShow(world, (show) => {
    const moved = show.parts.find((part) => part.name === name)!;
    const rest = show.parts.filter((part) => part !== moved);
    return { ...show, parts: rest.flatMap((part) => (part.name === below ? [moved, part] : [part])) };
  });
  mustWork(world);
});
When("I make a show from {string}", async (world: World, name: string) => {
  const template = SHOW_TEMPLATES.find((one) => one.name === name);
  if (!template) throw new Error(`There is no "${name}" to make a show from: ${SHOW_TEMPLATES.map((one) => one.name).join(" · ")}`);
  await world.does(async (client) => {
    const made = await client.request("shows.create", { template: template.id });
    if (made.ok && made.id !== null) await client.request("shows.pick", { id: made.id });
    isLeft(world, made);
    return made;
  });
});
Core.When("I delete/deleted the show {string}", async (world: World, name: string) => {
  const { shows } = await state(world);
  const { show } = await showCalled(world, name);
  const at = shows.findIndex((one) => one.show.id === show.id);
  world.undo = (client) => client.request("shows.restore", { show, at });
  await world.does((client) => client.request("shows.remove", { id: show.id }));
});

// ------------------------------------------------------------ running it

/** Until the check is over and what the part does is done, or it asks me something. No longer: a part can wait of its own accord. */
async function until(world: World, isSo: (now: ShowsState) => boolean, most: number): Promise<boolean> {
  for (let gone = 0; ; gone += 100) {
    await world.time.settle();
    if (isSo(await state(world))) return true;
    if (gone >= most) return false;
    await world.time.advance(100);
  }
}
const hasDone = (world: World): Promise<boolean> =>
  // While Twitch doesn't answer, what a part asks of it is over once ShowSteward has given up.
  until(world, ({ running }) => running?.busy !== true, world.onTwitch.isSilent ? 2 * GIVEN_UP : 2_000);
/** The check before a show waits to hear me, and I say nothing: that goes on for as long as the story lets it. */
async function isWaitingForMyVoice(world: World): Promise<boolean> {
  if (!world.obs.isSilent) return false;
  const { check } = await (await world.client()).request("preshow.get", {});
  return check?.lines.some(({ level }) => level === "listening") ?? false;
}
/** Until the check before it is over, and it runs or asks me something. */
export async function hasStarted(world: World): Promise<void> {
  for (let gone = 0; gone < 30_000 && (await state(world)).starting && !(await isWaitingForMyVoice(world)); gone += 100) {
    await world.time.advance(100);
    await world.time.settle();
  }
  await hasDone(world);
}
const start = async (world: World): Promise<void> => {
  await world.does((client) => client.request("shows.start", { from: "dashboard" }));
  await hasStarted(world);
};
const inPart = async (world: World): Promise<string> => (await runs(world)).part.id;
const move =
  (method: "shows.next" | "shows.back") =>
  async (world: World): Promise<unknown> => {
    const part = await inPart(world);
    return (await world.client()).request(method, { from: "dashboard", in: part });
  };
button("Start show", start);
/** The show's own, where a story is about the show: the music has a Next and a Back as well. */
export const next = move("shows.next");
export const back = move("shows.back");
button("End show", async (world) => (await world.client()).request("shows.end", { from: "dashboard" }));
button("Stay here", async (world) => {
  world.undo = (client) => client.request("shows.stay", { on: false });
  return (await world.client()).request("shows.stay", { on: true });
});
/** The one beside "Staying in … until you press Next". */
buttonLike(/^Go to (.+) now$/, async (world, name) => {
  const { show } = await runs(world);
  const to = show.parts.find((part) => part.name === name);
  if (!to) throw new Error(`"${show.name}" has no part "${name}"`);
  return (await world.client()).request("shows.goTo", { from: "dashboard", in: await inPart(world), to: to.id });
});

/** The show that is running, and the part it is in. */
export async function runs(world: World): Promise<{ show: Show; part: ShowPart; since: number; movesAt: number | null }> {
  const { running, shows, asking } = await state(world);
  if (!running)
    throw new Error(
      `No show is running${asking ? `. I am asked "${questionWords(asking).title}"` : ""}${world.answered.length > 0 ? `. I am told: ${world.answered.join(" ")}` : ""}`,
    );
  const show = shows.find((one) => one.show.id === running.show)!.show;
  return { show, part: show.parts.find(({ id }) => id === running.part)!, since: running.partStartedAt, movesAt: running.movesAt };
}
/** It has started, whatever it asked first, and is in this part. */
export async function getsTo(world: World, name: string): Promise<void> {
  if (!(await state(world)).running) {
    await start(world);
    const { asking } = await state(world);
    if (asking) {
      await world.does((client) => client.request("shows.answer", { id: asking.id, answer: asking.kind === "go-live" ? "show-only" : "yes" }));
      await until(world, ({ running }) => running !== null, 5_000);
      await hasDone(world);
    }
  }
  const { show, part } = await runs(world);
  if (part.name === name) return;
  const to = show.parts.find((one) => one.name === name);
  if (!to) throw new Error(`"${show.name}" has no part "${name}"`);
  await world.does((client) => client.request("shows.goTo", { from: "dashboard", in: part.id, to: to.id }));
  await hasDone(world);
}
const isIn = async (world: World, name: string): Promise<void> => {
  await hasDone(world);
  // Due this very millisecond: a timer that was set anew just now takes one.
  if ((await (await world.client()).request("shows.get", {})).running?.movesAt === world.time.now()) {
    await world.time.advance(1);
    await hasDone(world);
  }
  expect((await runs(world)).part.name).toBe(name);
};
Given("the show is in the part {string}", async (world: World, name: string) => {
  // A story that names no show has the one I start with.
  if ((await state(world)).shows.length === 0) await (await world.client()).request("shows.create", { template: "normal" });
  await getsTo(world, name);
  await isIn(world, name);
});
Then("the show is in the part {string}", isIn);
When("the show moves on to the part {string}", getsTo);
Given("the show has been in the part {string} for {clock}", async (world: World, name: string, ms: number) => {
  await getsTo(world, name);
  const { since } = await runs(world);
  await world.time.advance(since + ms - world.time.now());
  await isIn(world, name);
});
for (const Is of [Given, Then])
  Is("no show is running", async (world: World) => {
    await world.time.settle();
    const { running, shows } = await state(world);
    expect(running && shows.find((one) => one.show.id === running.show)?.show.name).toBeNull();
  });
Core.Then("I have a minute to press {string}", async (world: World, name: string) => {
  if (name !== "Stay here") throw new Error(`Say how long I have to press "${name}"`);
  await world.time.settle();
  const { movesAt } = await runs(world);
  if (movesAt === null) throw new Error("It doesn't move on by itself now");
  const left = movesAt - world.time.now();
  // To the second, as the panel counts them.
  expect({ seconds: Math.round(left / 1_000) }).toEqual({ seconds: 60 });
});
Then("the part has {time} left", async (world: World, ms: number) => {
  await world.time.settle();
  const { part, since } = await runs(world);
  expect(part.minutes! * MINUTE - (world.time.now() - since)).toBeCloseTo(ms, -4);
});

// ------------------------------------------------------------ what it asks, and what didn't work

const answers = (question: ShowQuestion): Record<string, "yes" | "no" | "show-only"> => {
  const { yes, no, only } = questionWords(question);
  return { [no]: "no", ...(only === null ? {} : { [only]: "show-only" as const }), [yes]: "yes" };
};
alsoAsked(async (world) => {
  const { asking } = await state(world);
  if (!asking) return [];
  const { title, body } = questionWords(asking);
  const client = await world.client();
  return [
    {
      asks: [title, body].filter(Boolean).join(" "),
      answers: Object.fromEntries(
        Object.entries(answers(asking)).map(([words, answer]) => [words, () => client.request("shows.answer", { id: asking.id, answer })] as const),
      ),
    },
  ];
});
alsoTold(async (world) => {
  const { asking } = await state(world);
  return [asking && "problem" in asking ? asking.problem : null];
});

/** Beside what didn't work: its one button. */
const HELPS: Record<ShowProblem["fix"], string> = { "try-again": "Try again", allow: "Allow it on Twitch", "open-part": "Open the part" };
export const saysWhatWentWrong = async (world: World, { rows }: Pick<Under, "rows">): Promise<void> => {
  await hasDone(world);
  const problems = (await state(world)).running?.problems ?? [];
  const now = problems.map(({ title, why, fix }) => ({ what: title, why, button: HELPS[fix] }));
  expect(now.map((one) => Object.fromEntries(Object.keys(rows[0]!).map((key) => [key, one[key as keyof typeof one]])))).toEqual(rows);
};
Then("the show says this didn't work:", saysWhatWentWrong);
Then("the show says nothing went wrong", async (world: World) => {
  await hasDone(world);
  await runs(world);
  expect((await state(world)).running!.problems).toEqual([]);
});
/** Of the only thing that didn't work. */
button("Try again", async (world) => {
  const { running } = await state(world);
  const [problem, ...more] = running?.problems ?? [];
  if (!problem || more.length > 0) throw new Error(`There are ${running?.problems.length ?? 0} of "Try again"`);
  if (problem.fix === "open-part") throw new Error(`"${problem.title}" has "${HELPS[problem.fix]}", and no "Try again"`);
  return (await world.client()).request("shows.retry", { thing: problem.thing });
});
Then("the part {string} switches to the scene {string}", async (world: World, name: string, scene: string) => {
  await world.time.settle();
  const { show } = await myShow(world);
  const part = show.parts.find((one) => one.name === name);
  const scenes = part?.things.flatMap(({ action }) => (action.type === "action" && action.action === "obs.switch-scene" ? [action.params.scene] : []));
  // "none": it switches to no scene.
  expect({ [name]: scenes }).toEqual({ [name]: scene === "none" ? [] : [scene] });
});
Then("the show {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  const { show } = await showCalled(world, name);
  expect(show).toEqual(left.get(world)?.get(show.id)?.show);
});
Given("I have no shows", async (world: World) => expect((await state(world)).shows.map(({ show }) => show.name)).toEqual([]));
