/**
 * What an assistant can be asked to do, in the words a scenario has for it, and the tool of ShowSteward's it uses for that. An
 * action of the deck and a tool of ours need no code to be asked for by the name they have in ShowSteward ("Lock the prediction",
 * "Read recent chat"). A part adds what it says of its own things, in steps/<part> (steps/shared/assistant-asks.ts has the rest).
 */
import { ASSISTANT_ACTIONS, ASSISTANT_TOOLS, type AssistantToolName } from "../../../packages/protocol/src/index.js";
import type { World } from "./world.js";

type Rows = Record<string, string>[];
export interface Ask {
  tool: AssistantToolName;
  args: Record<string, unknown>;
  /** Whether it is done, by the thing itself and not by the answer. */
  isDone?: () => boolean | Promise<boolean>;
  /** What it asks for next, with what the first has made. */
  next?: () => Promise<Ask>;
}
/** `found`: what the brackets in the words found. */
type Makes = (world: World, rows: Rows, ...found: string[]) => Omit<Ask, "tool"> | Promise<Omit<Ask, "tool">>;
const all: { words: string | RegExp; tool: AssistantToolName; make: Makes }[] = [];
/** `words`: all of what it is asked, or the shape of it. */
export function asksTo(words: string | RegExp, tool: AssistantToolName, make: Makes = () => ({ args: {} })): void {
  if (all.some((one) => String(one.words) === String(words))) throw new Error(`What "${String(words)}" asks of an assistant has code twice`);
  all.push({ words, tool, make });
}

/** One of the deck's actions, as the tool for it takes it. */
export const actionAsk = (id: string, input: Record<string, unknown> = {}): Ask => {
  const action = ASSISTANT_ACTIONS.find((one) => one.id === id);
  if (!action) throw new Error(`An assistant has no action "${id}"`);
  return { tool: action.scope === "moderate" ? "run_moderation_action" : "run_action", args: { action: id, ...input } };
};

/** What it gets back for reading something, in the words of "my assistant gets:". */
type Gives = (got: never) => Record<string, string>[];
const given = new Map<string, Gives>();
/** `rows`: of what the tool gives back. The scenario's rows are to be all of them; of "what | is", those it names. */
export function gives<T>(tool: AssistantToolName, rows: (got: T) => Record<string, string>[]): void {
  if (given.has(tool)) throw new Error(`What "${tool}" gives an assistant has code twice`);
  given.set(tool, rows);
}
export function givenBy(tool: AssistantToolName, got: unknown): Record<string, string>[] {
  const rows = given.get(tool);
  if (!rows) throw new Error(`Say what an assistant gets from "${tool}", with gives in steps/<part> (run/assistant-asks.ts)`);
  return rows(got as never);
}

export async function askCalled(world: World, words: string, rows: Rows): Promise<Ask> {
  for (const { words: said, tool, make } of all) {
    const found = typeof said === "string" ? (said === words ? [] : null) : (said.exec(words)?.slice(1) ?? null);
    if (found) return { tool, ...(await make(world, rows, ...found)) };
  }
  if (rows.length === 0) {
    const action = ASSISTANT_ACTIONS.find(({ label }) => label === words);
    if (action) return actionAsk(action.id);
    const tool = ASSISTANT_TOOLS.find(({ title }) => title === words);
    if (tool) return { tool: tool.name, args: {} };
  }
  throw new Error(
    `Say what an assistant does when it is asked to "${words}", with asksTo in steps/<part> (run/assistant-asks.ts). There are:\n  ${all.map((one) => String(one.words)).join("\n  ")}`,
  );
}
