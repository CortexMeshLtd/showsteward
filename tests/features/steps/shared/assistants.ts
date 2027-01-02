/**
 * My AI assistant: what it asks ShowSteward for and is told (run/assistant-world.ts), what I am asked about it, and what its page
 * lists of all it did. What each request is to ShowSteward is in assistant-asks.ts, and in steps/<part> for a part's own.
 */
import { expect } from "vitest";
import { openHref, outcomeChip } from "../../../../apps/desktop/src/renderer/assistants/assistants-format.js";
import { ASSISTANT_GROUPS, type AssistantActivity } from "../../../../packages/protocol/src/index.js";
import { askCalled } from "../../run/assistant-asks.js";
import { groupCalled } from "../../run/assistant-world.js";
import { aSwitch } from "../../run/by-name.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoAsked, isAsked } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { undoes } from "./undo.js";

const Core = at("core");
const Page = at("screen");

// ------------------------------------------------------------ connecting it, and what it may do

Given("my assistant is connected", (world: World) => world.assistant.isConnected());
/** Where the story says its name: "Claude Desktop suggests a change to Goal bar". */
Given("my assistant is connected as {string}", async (world: World, name: string) => {
  await world.assistant.isConnected();
  const { id } = await world.assistant.mine();
  await world.puts((client) => client.request("assistants.update", { id, name }));
});
Given("my assistant may do everything there is", (world: World) => world.assistant.isConnected());
Given("my assistant is connected, and may:", (world: World, { rows }: Under) => {
  const may = rows.map(({ permission = "" }) => permission).filter((one) => one !== "" && one !== "nothing else");
  return world.assistant.isConnected(may.includes("everything") ? ASSISTANT_GROUPS : may.map(groupCalled));
});
const isConnected = async (world: World): Promise<boolean> => (await world.assistant.state()).assistants.some(({ connected }) => connected);
Given("my assistant isn't connected", async (world: World) => expect(await isConnected(world)).toBe(false));
When("I open my assistant's app", (world: World) => world.assistant.reopens());
When("I close my assistant's app", (world: World) => world.assistant.closes());
Then("my assistant {is} connected", async (world: World, is: boolean) => {
  await world.time.settle();
  expect(await isConnected(world)).toBe(is);
});

aSwitch(
  "Allow assistants to connect",
  async (client) => (await client.request("assistants.get", {})).enabled,
  (client, enabled) => client.request("assistants.setEnabled", { enabled }),
);
/** A switch on my assistant's own card. */
const onItsCard = (words: string, key: "askFirst" | "onlyWhenOpen"): void =>
  aSwitch(
    words,
    async (client) => (await client.request("assistants.get", {})).assistants[0]![key],
    async (client, on) => client.request("assistants.update", { id: (await client.request("assistants.get", {})).assistants[0]!.id, [key]: on }),
  );
onItsCard("Ask me first", "askFirst");
onItsCard("Ask me first before costly actions", "askFirst");
onItsCard("Only while ShowSteward is open on screen", "onlyWhenOpen");

// ------------------------------------------------------------ what it asks for, and what it is told

When("my assistant asks to {string}", (world: World, what: string) => world.assistant.asks(what));
When("my assistant asks to {string}, with:", (world: World, what: string, { rows }: Under) => world.assistant.asks(what, rows));
Then("what my assistant asked for {is} done", async (world: World, is: boolean) => expect(await world.assistant.isDone()).toBe(is));

const isTold = async (world: World, words: string[]): Promise<void> => {
  await world.time.settle();
  const disk = await world.disk();
  const said = world.assistant.told().map((text) => disk.said(text));
  const missing = words.filter((one) => !said.some((text) => text.includes(one)));
  if (missing.length > 0) throw new Error(`My assistant isn't told "${missing.join('", "')}". It is told: ${said.join("\n  ") || "nothing"}`);
};
Then("my assistant is told {string}", (world: World, words: string) => isTold(world, [words]));
Then("my assistant is told:", (world: World, { rows }: Under) =>
  isTold(
    world,
    rows.map(({ words = "" }) => words),
  ),
);
/** What it reads, by the headings of the thing: all of it, or of "what | is" the rows named. */
Then("my assistant gets:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const got = world.assistant.getsInWords();
  const named = new Set(rows.map(({ what }) => what));
  expect("what" in rows[0]! ? got.filter(({ what }) => named.has(what)) : got).toEqual(rows);
});
/** By the names its tools have in ShowSteward: "Add a game". */
Then("my assistant {can} {string}", async (world: World, can: boolean, what: string) => {
  const all = await world.assistant.canDo();
  if (all.includes(what) !== can) throw new Error(`It can: ${all.join(" · ")}`);
});

// ------------------------------------------------------------ what I am asked about it

const question = "asks to";
alsoAsked(async (world) => {
  const { assistant } = world;
  return (await assistant.approvals()).map((one) => ({
    asks: one.title,
    // Its heading, and what is under it.
    why: `${one.assistantName} ${question}: ${one.why} Nothing happens unless you allow it.`,
    answers: { Allow: () => assistant.answer(one, true), "Not now": () => assistant.answer(one, false) },
  }));
});
/** A question that is on my screen already: it has asked for that. */
Given("I am asked:", async (world: World, { rows }: Under) => {
  if (rows.length !== 1) throw new Error("One question is in front at a time: say one");
  const [{ question: asked = "", why = "" }] = rows as [Record<string, string>];
  await world.assistant.asks(asked);
  expect(await isAsked(world)).toContainEqual(expect.objectContaining({ asks: asked, why: expect.stringContaining(why) as string }));
});
Page.Then("I am asked:", async (world: World, { rows }: Under) => {
  const page = world.windows.front();
  for (const words of rows.flatMap((row) => Object.values(row))) await page.asked(words);
});
/** Of the panic button, as nothing it does costs less than an answer. */
Given("{int} questions from my assistant are waiting", async (world: World, count: number) => {
  const ask = await askCalled(world, "Set off the panic button", []);
  for (let i = 0; i < count; i++) await world.assistant.calls(ask);
  expect(await world.assistant.approvals()).toHaveLength(count);
});
Then("{int} questions from my assistant are waiting", async (world: World, count: number) => {
  await world.time.settle();
  expect(await world.assistant.approvals()).toHaveLength(count);
});

// ------------------------------------------------------------ what its page lists

interface Line {
  line: string;
  notes: string[];
  buttons: string[];
  /** Whether it changed something, and whether I was asked first. Not drawn: the page has filters for it. */
  was?: string;
  /** Its mark, when it wasn't done. */
  wrong?: string | undefined;
}
const wasOf = ({ change, askedFirst }: AssistantActivity): string => (!change ? "Only read" : askedFirst ? "Asked, then changed" : "Changed");
const buttonsOf = (entry: AssistantActivity): string[] => [
  ...(openHref(entry) ? ["Open"] : []),
  ...(entry.suggestion === undefined ? [] : ["Look at it"]),
  ...(entry.tool === "build_in_obs" && entry.change && entry.outcome === "done" ? ["See what was made"] : []),
  ...(entry.canUndo ? ["Undo"] : []),
];
const lines = async (world: World): Promise<Line[]> => {
  const disk = await world.disk();
  return (await world.assistant.activity()).map((entry) => ({
    line: disk.said(entry.title),
    ...(entry.outcome === "failed" || entry.outcome === "refused" ? { wrong: outcomeChip(entry)?.text } : {}),
    notes: [outcomeChip(entry)?.text, entry.detail].flatMap((one) => (one ? [disk.said(one)] : [])),
    buttons: buttonsOf(entry),
    was: wasOf(entry),
  }));
};
/** What a heading says of a line. */
const says: Record<string, (line: Line, said: string) => boolean> = {
  line: ({ line }, said) => line === said,
  note: ({ notes }, said) => said === "" || notes.includes(said),
  // "Open" leads to what it made, and is there beside the others whether a scenario speaks of it or not.
  buttons: ({ buttons }, said) => {
    const named = said.split(/, | and /).filter(Boolean);
    return expectSame(named, named.includes("Open") || said === "" ? buttons : buttons.filter((one) => one !== "Open"));
  },
  "what it was": ({ was }, said) => was === said,
};
const expectSame = (one: string[], other: string[]): boolean => one.length === other.length && one.every((name) => other.includes(name));
const shown = (all: Line[]): string =>
  all.map(({ line, notes, buttons }) => `\n  ${line} | ${notes.join(" · ")} | ${buttons.join(" and ")}`).join("") || " nothing";
/** The newest first: these, and nothing newer or between them. What came before them may be there too. */
const lists = (all: Line[], rows: Under["rows"]): void => {
  rows.forEach((row, i) => {
    for (const heading of Object.keys(row)) if (!says[heading]) throw new Error(`Say what "${heading}" is of a line, in steps/shared/assistants.ts`);
    if (!all[i] || !Object.entries(row).every(([heading, said]) => says[heading]!(all[i]!, said)))
      throw new Error(`Line ${i + 1} isn't "${row.line}" as it is said to be. The page has:${shown(all)}`);
    if (all[i].wrong && !row.note) throw new Error(`Line ${i + 1}, "${row.line}", is marked "${all[i].wrong}", and the scenario has no note of it`);
  });
};
export async function listsAll(world: World, rows: Under["rows"]): Promise<void> {
  await world.time.settle();
  try {
    lists(await lines(world), rows);
  } catch (error) {
    const asked = (await world.assistant.approvals()).map(({ title, why }) => `${title} | ${why}`);
    const told = world.assistant.told();
    throw new Error(`${(error as Error).message}\nIt is told: ${told.join("\n  ") || "nothing"}\nI am asked: ${asked.join("\n  ") || "nothing"}`, {
      cause: error,
    });
  }
}
/** The words of its lines, the newest first. */
export const lineOf = async (world: World): Promise<string[]> => (await lines(world)).map(({ line }) => line);
Core.Then("the AI assistants page lists:", (world: World, { rows }: Under) => listsAll(world, rows));
/** As it is drawn there: each line with what is under it, its mark and its buttons. */
Page.Then("the AI assistants page lists:", async (world: World, { rows }: Under) => {
  const drawn = await world.windows
    .front()
    .page.getByRole("region", { name: "What assistants have done" })
    .getByRole("listitem")
    .evaluateAll((all) =>
      (
        all as unknown as { querySelector: (s: string) => { textContent: string } | null; querySelectorAll: (s: string) => Iterable<{ textContent: string }> }[]
      ).map((row) => ({
        line: row.querySelector(".t")?.textContent ?? "",
        notes: [...(row.querySelector(".s")?.textContent ?? "").split(" · "), ...[...row.querySelectorAll(".chip")].map(({ textContent }) => textContent)],
        buttons: [...row.querySelectorAll("a, button")].map(({ textContent }) => textContent),
      })),
    );
  lists(drawn, rows);
});

/** "Undo" on the newest line of its page that says this. */
undoes(async (world, words) => {
  if (!world.isRunning) return null;
  const disk = await world.disk();
  const said = (await world.assistant.activity()).filter(({ title }) => disk.said(title) === words);
  const entry = said.find(({ canUndo }) => canUndo);
  if (said.length > 0 && !entry) throw new Error(`"${words}" has no Undo`);
  if (!entry) return null;
  const undo = async (anyway: boolean): Promise<unknown> => {
    const done = await (await world.client()).request("assistants.undo", { activity: entry.id, ...(anyway ? { anyway } : {}) });
    // What was made in OBS has changed since: its page asks.
    if (!done.ok && done.changed && done.changed.length > 0)
      world.question = {
        asks: "It has changed in OBS since it was made",
        why: done.changed.join(" "),
        answers: { "Undo anyway": () => undo(true), "Keep it": () => Promise.resolve() },
      };
    return done;
  };
  return () => undo(false);
});
