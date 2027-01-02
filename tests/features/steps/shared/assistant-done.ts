/**
 * What my assistant has done before a story begins, by the lines its page has for it: it is asked for each of them in turn, and
 * what came of it is as the scenario says. A line a part has of its own goes in with doneBy, in steps/<part>.
 */
import { expect } from "vitest";
import { assistantTool } from "../../../../packages/protocol/src/index.js";
import { askCalled } from "../../run/assistant-asks.js";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { lineOf, listsAll } from "./assistants.js";
import { undoesLine } from "./undo.js";

/** One thing it is asked, with what is under it. */
export type Request = readonly [words: string, rows?: Record<string, string>[]];
type Does = (world: World, ...found: string[]) => Request[] | Promise<Request[]>;
const all: { line: RegExp; does: Does }[] = [];
/** `line`: what the page says of it once it is done. */
export const doneBy = (line: RegExp, does: Does): void => void all.push({ line, does });

const named = (Name: string, more: Record<string, string> = {}): Record<string, string>[] =>
  Object.entries({ Name, ...more }).map(([what, is]) => ({ what, is }));
doneBy(/^Panic is on$/, () => [["Set off the panic button"]]);
doneBy(/^Added the counter "(.+)"$/, (_world, name) => [["Save a counter", named(name)]]);
doneBy(/^Added the (!\w+) command$/, (_world, name) => [[`Add the ${name} command`]]);
doneBy(/^(?:Deleted|Asked to delete) the (!\w+) command$/, async (world, name) => {
  await world.commands.have(name);
  return [[`Delete the ${name} command`]];
});
/** Anything else it was not let do: by what that is called. */
doneBy(/^Asked to (\w)(.*)$/, (_world, first, rest) => [[first.toUpperCase() + rest]]);
doneBy(/^Changed the quote book's settings$/, () => [["Change the quote book's settings", [{ what: "Wait between quotes", is: "30" }]]]);

/** Anything else is what a tool or an action of ShowSteward's is called ("Read recent chat"). */
const requestsFor = async (world: World, line: string): Promise<Request[]> => {
  for (const { line: shape, does } of all) {
    const found = shape.exec(line);
    if (found) return does(world, ...found.slice(1));
  }
  return [[line]];
};

type Became = "is done" | "is done, whatever I was asked" | "I allowed it" | "I said no" | "was refused" | "I undid it";
/** `asked`: what it is asked for that, where its line alone doesn't say it. */
export async function hasDone(world: World, line: string, became: Became, asked?: Request[]): Promise<void> {
  const { assistant } = world;
  // It has done things, so it is there.
  if (!assistant.isOpen) await assistant.isConnected();
  const requests = asked ?? (await requestsFor(world, line));
  for (const [words, rows = []] of requests) {
    const ask = await askCalled(world, words, rows);
    if (became === "was refused") await assistant.without(assistantTool(ask.tool)!.group, () => assistant.calls(ask));
    else await assistant.calls(ask);
    const [waits, ...others] = await assistant.approvals();
    expect(others, "what I am asked besides").toEqual([]);
    const isAsked = became === "I allowed it" || became === "I said no";
    if (became !== "is done, whatever I was asked" && isAsked !== (waits !== undefined)) throw new Error(`I am ${isAsked ? "not " : ""}asked about "${words}"`);
    if (waits) await assistant.answer(waits, became !== "I said no");
  }
  if (became === "I undid it") await undoesLine(world, line);
  await world.time.settle();
  const newest = (await lineOf(world))[0];
  if (newest !== line) throw new Error(`The newest line should be "${line}", and it is "${newest}". My assistant is told: ${assistant.told().join("\n  ")}`);
}

Given("my assistant has done:", async (world: World, { rows }: Under) => {
  for (const { what = "", "became of it": became = "is done" } of rows) await hasDone(world, what, became as Became);
});
/** The newest is at the top there, so the last of them was first. */
Given("the AI assistants page lists:", async (world: World, { rows }: Under) => {
  for (const { line = "" } of [...rows].reverse()) await hasDone(world, line, "is done, whatever I was asked");
  // Its note says whether I was.
  await listsAll(world, rows);
});
