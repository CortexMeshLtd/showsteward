/**
 * The sentences a scenario can say, and the code behind each. One registry: the shared ones (steps/shared) and the part's own.
 *
 * The same words can stand after Given, When and Then, and each is another thing to do: put it so, do it, see it so. What is
 * done after a When also serves a Given ("I turned off …"). What only holds at one level says which: `at("screen").When(…)`. A @journey
 * has the app's windows too, so what is for @screen serves it, unless there is one of its own: `at("journey").When(…)`.
 */
import { CucumberExpression, ParameterType, ParameterTypeRegistry } from "@cucumber/cucumber-expressions";
import type { Level, Sentence } from "./read.mjs";
import type { World } from "./world.js";

/** The name of the error that says no window has been opened yet, where a sentence is about the one in front. */
export const NONE_YET = "NoWindowYet";

/** What is under the sentence: a table's rows by their headings, or a text. */
export interface Under {
  rows: Record<string, string>[];
  words: string | null;
}
type Code = (world: World, ...args: never[]) => unknown;
type Kind = Sentence["kind"];
interface Step {
  words: string;
  kind: Kind;
  level: Level | null;
  /** Read when it is first asked for: a word it holds may be in a file that comes later. */
  expression?: CucumberExpression;
  code: Code;
}

const types = new ParameterTypeRegistry();
const steps: Step[] = [];

/** A word a sentence can hold one of: `{level}` for "off" or "low". */
export function word<T>(name: string, choices: Record<string, T>): void {
  const escaped = Object.keys(choices).map((choice) => choice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  types.defineParameterType(new ParameterType<T>(name, escaped.join("|"), null, (choice) => choices[choice] as T, false, false));
}
/** A word of a shape: `{time}` for "5 minutes". */
export function shape<T>(name: string, pattern: RegExp, read: (said: string) => T): void {
  types.defineParameterType(new ParameterType<T>(name, pattern, null, read, false, false));
}

const adding =
  (kind: Kind, level: Level | null) =>
  (words: string, code: Code): void => {
    if (steps.some((step) => step.words === words && step.kind === kind && step.level === level))
      throw new Error(`The sentence "${words}" has code twice after ${kind}`);
    steps.push({ words, kind, level, code });
  };
interface Words {
  Given: (words: string, code: Code) => void;
  When: (words: string, code: Code) => void;
  Then: (words: string, code: Code) => void;
}
export const at = (level: Level | null): Words => ({ Given: adding("Given", level), When: adding("When", level), Then: adding("Then", level) });
/**
 * Given: what is so before it, put in place directly, through the Core. When: the one thing that happens. Then: what is seen from
 * outside.
 */
export const { Given, When, Then } = at(null);

const ways: Pick<Step, "words" | "kind" | "code" | "level">[] = [];
/**
 * A page with its own way of what every page's sentence says ("I choose …" where the things are in a picture), at screen: it is
 * tried first, with the same words as the shared one, and answers false where it isn't about that. At @core too, if it says so.
 */
export const ownWay = (kind: Kind, words: string, code: (world: World, ...args: never[]) => Promise<unknown>, level: Level = "screen"): void =>
  void ways.push({ words, kind, code, level });

type Look = (world: World, ...found: string[]) => Promise<void>;
const looks: { words: RegExp; look: Look }[] = [];
/** For a sentence that says something stays as it was ("nobody's Coins change"): how it was, seen as each When begins. */
export const beforeWhen = (words: RegExp, look: Look): void => void looks.push({ words, look });
const before: { words: RegExp; look: (world: World) => unknown }[] = [];
/** For a sentence of another file's, and what has to be so as it begins: "I press", where the answer is to come late. */
export const justBefore = (words: RegExp, look: (world: World) => unknown): void => void before.push({ words, look });
export async function readyFor(world: World, text: string): Promise<void> {
  for (const { words, look } of before) if (words.test(text)) await look(world);
}
/** What has to be seen before this scenario's Whens, for the sentences that come after them. */
export const looksBefore = (sentences: readonly string[]): ((world: World) => Promise<void>)[] =>
  looks.flatMap(({ words, look }) => {
    const found = new Map(sentences.map((text) => words.exec(text)).flatMap((one) => (one ? [[one[0], one.slice(1)] as const] : [])));
    return [...found.values()].map((parts) => (world: World) => look(world, ...parts));
  });

/** Cucumber takes a "\" before a quote for part of the words, and a place on a disk may end in one ("D:\"). */
const SLASH = "\uE000";
const hide = (text: string): string => text.replace(/\\(?=")/g, SLASH);
const show = (value: unknown): unknown => (typeof value === "string" ? value.replaceAll(SLASH, "\\") : value);
/** What stands between single quotes, as it has double ones in it, may have an apostrophe too: 'the music has "stopped", as you're live'. */
const apostrophes = (text: string): string => text.replace(/(?<=^|\s)'.*'(?=\s|$)/, (quoted) => quoted.replace(/(?<=\w)'(?=\w)/g, "\\'"));

/** The code for a sentence, ready to run; or why there is none. */
export function find({ text, kind, table, words }: Sentence, level: Level): ((world: World) => unknown) | string {
  const said = steps.flatMap((step) => {
    if (step.level !== null && step.level !== level && !(level === "journey" && step.level === "screen")) return [];
    step.expression ??= new CucumberExpression(step.words, types);
    const args = step.expression.match(hide(apostrophes(text)));
    return args ? [{ step, args: args.map((arg) => show(arg.getValue<unknown>(null))) }] : [];
  });
  // The nearest: after the same word before another, and for this level before for any.
  const near = ({ step }: (typeof said)[number]): number => (step.kind === kind ? 4 : 0) + (step.level === null ? 0 : step.level === level ? 2 : 1);
  const fit = said.filter(({ step }) => step.kind === kind || (kind === "Given" && step.kind === "When"));
  const best = Math.max(...fit.map(near));
  const met = fit.filter((one) => near(one) === best);
  if (met.length === 0)
    return said.length > 0 ? `no code says this after ${kind} yet, only after ${said.map(({ step }) => step.kind).join(" and ")}` : `no code says this yet`;
  if (met.length > 1) return `more than one does: ${met.map(({ step }) => `"${step.words}"`).join(" and ")}`;
  const { step, args } = met[0]!;
  const [heads = [], ...rows] = table ?? [];
  const under: Under = { rows: rows.map((row) => Object.fromEntries(row.map((cell, i) => [heads[i] ?? "", cell]))), words };
  const given = [...args, under] as never[];
  // A shared sentence that is for every level is said at this one.
  const own = ways.filter((way) => way.level === (step.level ?? level) && way.words === step.words && way.kind === step.kind);
  if (own.length === 0) return (world) => step.code(world, ...given);
  return async (world) => {
    for (const { code } of own) if ((await code(world, ...given)) !== false) return;
    await step.code(world, ...given);
  };
}
