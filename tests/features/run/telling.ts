/**
 * What ShowSteward tells the streamer, where there is no page to read it on: "I am told", "I am warned" and "I am asked" at @core. A part adds
 * where else its words come from.
 */
import type { World } from "./world.js";

/** Something that waits for my answer, and what each of its answers does. */
export interface Question {
  asks: string;
  /** What it says under that. */
  why?: string;
  answers: Record<string, () => Promise<unknown>>;
  /** Asked by Windows' own message, over everything else: the background service may be gone. */
  overAll?: boolean;
}
type Words = (world: World) => Promise<(string | null | undefined)[]>;
const told: Words[] = [(world) => Promise.resolve([...world.answered, ...world.tray.messages])];
const warned: Words[] = [
  // Diagnostics, the title bar and the dashboard say these.
  async (world) =>
    (await (await world.client()).request("diagnostics.getHealth", {})).checks
      .filter(({ state }) => state === "degraded" || state === "failed")
      .map(({ reason }) => reason),
];
const asking: ((world: World) => Promise<Question[]>)[] = [(world) => Promise.resolve(world.question ? [world.question] : [])];
export const alsoAsked = (questions: (world: World) => Promise<Question[]>): void => void asking.push(questions);
/** What I am asked now. */
export async function isAsked(world: World): Promise<Question[]> {
  if (world.program.question) return [world.program.question];
  const disk = await world.disk();
  const all = (await Promise.all(asking.map((questions) => questions(world)))).flat();
  return all.map((one) => ({ ...one, asks: disk.said(one.asks), ...(one.why === undefined ? {} : { why: disk.said(one.why) }) }));
}
export const alsoTold = (words: Words): void => void told.push(words);
/** Some of it is told a moment after what it is about. */
const waits: ((world: World) => Promise<void>)[] = [];
export const toldAfter = (wait: (world: World) => Promise<void>): void => void waits.push(wait);
export const alsoWarned = (words: Words): void => void warned.push(words);

/** What something says that goes by a name, where there is no page: by the name, or by a kind of thing a part knows by it. */
type Says = (world: World, name: string) => Promise<(string | null | undefined)[] | undefined>;
const saying: Says[] = [];
/** A part's own: it gives nothing for a name it doesn't know. */
export const alsoSays = (says: Says): void => void saying.push(says);
export async function whatSays(world: World, name: string): Promise<string[]> {
  const disk = await world.disk();
  for (const says of saying) {
    const words = await says(world, name);
    if (words) return words.flatMap((one) => (one ? [disk.said(one)] : []));
  }
  throw new Error(`Say what "${name}" says, in steps/<part> (alsoSays, run/telling.ts)`);
}

const all = async (from: Words[], world: World): Promise<string[]> => {
  const disk = await world.disk();
  return (await Promise.all(from.map((words) => words(world)))).flat().flatMap((one) => (one ? [disk.said(one)] : []));
};
/** `words`: what is looked for. Once it is there no time passes, as a story may count the seconds: "119 seconds pass". */
export async function isTold(world: World, words?: string): Promise<string[]> {
  if (words !== undefined) {
    await world.time.settle();
    const now = await all(told, world);
    if (now.some((one) => one.includes(words))) return now;
  }
  // Nor when nothing is looked for and the story goes on with how much more time passes: it says itself when it is told.
  if (words !== undefined || !/ pass(es)?$/.test(world.nextWhen)) for (const wait of waits) await wait(world);
  return all(told, world);
}
export const isWarned = (world: World): Promise<string[]> => all(warned, world);
/** True of every ShowSteward here, whatever the story: parts it goes without, and an overlay nothing has spoken of. */
const ALWAYS = [/kinds can't be received/, /converter \(FFmpeg\) is missing/];
export const isWarnedOfMore = async (world: World): Promise<string[]> => {
  const usual = world.overlay.isSetUp ? ALWAYS : [...ALWAYS, /^The ShowSteward Overlay is not in OBS yet/];
  return (await isWarned(world)).filter((words) => !usual.some((one) => one.test(words)));
};
