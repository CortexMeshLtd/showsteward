/**
 * Settings and buttons by the words on them, for a scenario with no page: what each asks of the Core, exactly as its page does.
 * A Given about a setting comes here at @screen as well. Each part names its own (steps/<part>).
 */
import type { Client, World } from "./world.js";

export interface Setting {
  /** What it says now, as its page says it: "on", "30%", "4 s", "this track". */
  get(world: World): Promise<string>;
  set(world: World, to: string): Promise<unknown>;
}
type Press = (world: World, on?: string) => Promise<unknown>;

const settings = new Map<string, Setting>();
const buttons = new Map<string, Press>();

function name<T>(all: Map<string, T>, what: string, words: string, it: T): void {
  if (all.has(words)) throw new Error(`The ${what} "${words}" has code twice`);
  all.set(words, it);
}
export const setting = (words: string, it: Setting): void => name(settings, "setting", words, it);
/** A switch: `get` gives whether it is on. */
export const aSwitch = (words: string, get: (client: Client) => Promise<boolean>, set: (client: Client, on: boolean) => Promise<unknown>): void =>
  setting(words, {
    get: async (world) => ((await get(await world.client())) ? "on" : "off"),
    set: async (world, to) => {
      if (to !== "on" && to !== "off") throw new Error(`"${words}" is on or off, and never "${to}"`);
      return set(await world.client(), to === "on");
    },
  });
/** A list of the streamer's own words: "Sites anyone can link to". What it has, and its buttons. */
export interface List {
  has(world: World): Promise<string[]>;
  add(world: World, words: string): Promise<unknown>;
  takeOff(world: World, words: string): Promise<unknown>;
}
const lists = new Map<string, List>();
export const list = (words: string, it: List): void => name(lists, "list", words, it);
export function listCalled(words: string): List {
  const found = lists.get(words);
  if (!found) throw new Error(`Say what the list "${words}" is, in steps/<part> (run/by-name.ts). There are: ${[...lists.keys()].join(" · ")}`);
  return found;
}
/** A button that is there once: "Play". */
export const button = (words: string, press: Press): void => name(buttons, "button", words, press);

/** One with a name of mine in it: "Go to Ending now". `press` is given what the brackets in `words` found. */
const named: { words: RegExp; press: (world: World, found: string) => Promise<unknown> }[] = [];
export const buttonLike = (words: RegExp, press: (world: World, found: string) => Promise<unknown>): void => void named.push({ words, press });

/** One that more than one thing has, each only while it is shown: "Try again" on the show's bar, and on a raid's welcome. */
const sometimes: { words: string; isThere: (world: World) => Promise<boolean>; press: (world: World) => Promise<unknown> }[] = [];
export const buttonWhile = (words: string, isThere: (world: World) => Promise<boolean>, press: (world: World) => Promise<unknown>): void =>
  void sometimes.push({ words, isThere, press });

export function settingCalled(words: string): Setting {
  const found = settings.get(words);
  if (!found) throw new Error(`Say what the setting "${words}" is, in steps/<part> (run/by-name.ts). There are: ${[...settings.keys()].join(" · ")}`);
  return found;
}
/** A list by its name, where there is no page: its rows as they stand there, each with what is under every heading a scenario may give. */
type Rows = (world: World) => Promise<Record<string, string>[]>;
const rowsOfLists = new Map<string, Rows>();
export const aList = (words: string, rows: Rows): void => name(rowsOfLists, "list", words, rows);
export function rowsOfList(words: string): Rows {
  const found = rowsOfLists.get(words);
  if (!found)
    throw new Error(`Say what is in the list "${words}", in steps/<part> (run/by-name.ts). There are: ${[...rowsOfLists.keys()].join(" · ") || "none"}`);
  return found;
}
/** What has buttons of its own, and is no page of ShowSteward's: "my keyboard", "my Stream Deck". */
const places = new Map<string, (world: World, name: string) => Promise<unknown>>();
export const place = (words: string, press: (world: World, name: string) => Promise<unknown>): void => name(places, "place", words, press);
export const placeCalled = (words: string): ((world: World, name: string) => Promise<unknown>) | undefined => places.get(words);

/** A window or question a person has to go somewhere for, by its name: "New theme". With pages only. */
const windows = new Map<string, (world: World) => Promise<unknown>>();
export const opens = (words: string, open: (world: World) => Promise<unknown>): void => name(windows, "window", words, open);
export const openerOf = (words: string): ((world: World) => Promise<unknown>) | undefined => windows.get(words);

/** Presses it, and keeps what it was answered with. `on`: the row or thing it is on. */
export async function press(world: World, words: string, on?: string): Promise<void> {
  const elsewhere = on === undefined ? undefined : places.get(on);
  if (elsewhere) return void (await elsewhere(world, words));
  if (on === undefined)
    for (const one of sometimes)
      if (one.words === words && (await one.isThere(world))) {
        await world.does(() => one.press(world));
        return;
      }
  const like = on === undefined && !buttons.has(words) ? named.find((one) => one.words.test(words)) : undefined;
  const it = like ? () => like.press(world, like.words.exec(words)![1]!) : buttons.get(on === undefined ? words : `${words} on …`);
  if (!it)
    throw new Error(
      `Say what the button "${words}"${on === undefined ? "" : ` on "${on}"`} does, in steps/<part> (run/by-name.ts). There are: ${[...buttons.keys()].join(" · ")}`,
    );
  await world.does(() => it(world, on));
}
