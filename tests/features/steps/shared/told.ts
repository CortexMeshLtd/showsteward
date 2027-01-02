/** What ShowSteward tells me, where there is no page: the answer to what I did, and what it warns me of (run/telling.ts). */
import { expect } from "vitest";
import {
  ACTIVITY_TABS,
  entryLook,
  entryText,
  eventPlays,
  filterActivity,
  mergeActivity,
  offerLabel,
} from "../../../../apps/desktop/src/renderer/status/activity-format.js";
import { modLineLook } from "../../../../apps/desktop/src/renderer/modview-dash/dash-format.js";
import { offerFor as raidOffer } from "../../../../apps/desktop/src/renderer/raid-welcome/raid-welcome-format.js";
import type { ActivityEntry } from "../../../../packages/protocol/src/index.js";
import { at, type Under } from "../../run/steps.js";
import { onDashboard } from "../../run/dashboard-words.js";
import { isAsked, isTold, isWarned, isWarnedOfMore, whatSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";

const { Then } = at("core");
const Both = at(null);

const among = (words: string, said: string[], how: string): void => {
  if (!said.some((one) => one.includes(words))) throw new Error(`I am ${how}: ${said.join("\n  ") || "nothing"}`);
};
Then("I am told {string}", async (world: World, words: string) => among(words, await isTold(world, words), "told"));
Then("I am told:", async (world: World, { rows }: Under) => {
  for (const { words = "" } of rows) among(words, await isTold(world, words), "told");
});
Then("I am told nothing", async (world: World) => {
  const said = await isTold(world);
  if (said.length > 0) throw new Error(`I am told: ${said.join(" · ")}`);
});
Then("I am not told {string}", async (world: World, words: string) => {
  await world.time.settle();
  const said = await isTold(world);
  if (said.some((one) => one.includes(words))) throw new Error(`I am told: ${said.join(" · ")}`);
});
Then("I am warned {string}", async (world: World, words: string) => {
  // A warning isn't the answer to anything: what looks for it does so every few seconds.
  await world.time.sees(async () => among(words, await isWarned(world), "warned"), 1_000, 10_000);
});
Then("I am not warned {string}", async (world: World, words: string) => {
  await world.time.advance(10_000);
  if ((await isWarned(world)).some((one) => one.includes(words))) throw new Error(`I am still warned "${words}"`);
});
Then("I am warned of nothing", async (world: World) => {
  await world.time.advance(10_000);
  const said = await isWarnedOfMore(world);
  if (said.length > 0) throw new Error(`I am warned: ${said.join("\n  ")}`);
});

/** Less than a question waits for my answer: past that, all there is to say is that nothing is asked. */
const SOON = 10_000;
Then("I am asked {string}", async (world: World, words: string) => {
  await world.time.sees(
    async () =>
      among(
        words,
        (await isAsked(world)).map(({ asks }) => asks),
        "asked",
      ),
    250,
    SOON,
  );
});
/** One of the answers to what I am asked. */
Then("I can press {string}", async (world: World, words: string) => {
  await world.time.settle();
  const answers = (await isAsked(world)).flatMap(({ answers }) => Object.keys(answers));
  if (!answers.includes(words)) throw new Error(`I can press: ${answers.join(" · ") || "nothing"}`);
});
/** Everything I am asked, by any of what it says: "why" may be part of its words. */
Then("I am asked:", async (world: World, { rows }: Under) => {
  await world.time.sees(
    async () => {
      const asked = await isAsked(world);
      const told = world.assistant.isOpen ? `\nMy assistant is told: ${world.assistant.told().join("\n  ") || "nothing"}` : "";
      for (const { question = "", why = "" } of rows)
        if (!asked.some((one) => one.asks.includes(question) && (one.why ?? "").includes(why)))
          throw new Error(`I am asked: ${asked.map((one) => `${one.asks} | ${one.why ?? "(it doesn't say why)"}`).join("\n  ") || "nothing"}${told}`);
    },
    250,
    SOON,
  );
});
at("core").Then("I can answer:", async (world: World, { rows }: Under) => {
  const [question, ...more] = await isAsked(world);
  if (!question || more.length > 0) throw new Error(`I am asked ${question ? "more than one thing" : "nothing"}`);
  expect(Object.keys(question.answers)).toEqual(rows.map(({ answer }) => answer));
});
/** A question that was there, and is answered by what happened. */
Then("{string} closes", async (world: World, words: string) => {
  await world.time.settle();
  const asked = await isAsked(world);
  if (asked.some(({ asks }) => asks.includes(words))) throw new Error(`I am asked: ${asked.map(({ asks }) => asks).join("\n  ")}`);
});
Then("I am not asked anything", async (world: World) => {
  await world.time.advance(10_000);
  const asked = await isAsked(world);
  if (asked.length > 0) throw new Error(`I am asked: ${asked.map(({ asks }) => asks).join("\n  ")}`);
});

// ------------------------------------------------------------ the dashboard, and whatever goes by a name

Then("the dashboard says {string}", async (world: World, words: string) => {
  await world.time.settle();
  among(words, await onDashboard(world), "shown on the dashboard");
});
Then("the dashboard doesn't say {string}", async (world: World, words: string) => {
  await world.time.settle();
  const said = await onDashboard(world);
  if (said.some((one) => one.includes(words))) throw new Error(`The dashboard says: ${said.join("\n  ")}`);
});
Then("{string} says {string}", async (world: World, name: string, words: string) => {
  await world.time.settle();
  const said = await whatSays(world, name);
  if (!said.some((one) => one.includes(words))) throw new Error(`"${name}" says: ${said.join("\n  ") || "nothing"}`);
});
Then("these say:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  for (const { what = "", says = "" } of rows) among(says, await whatSays(world, what), `beside "${what}"`);
});
Then("{string} doesn't say {string}", async (world: World, name: string, words: string) => {
  await world.time.settle();
  const said = await whatSays(world, name);
  if (said.some((one) => one.includes(words))) throw new Error(`"${name}" says: ${said.join("\n  ")}`);
});

/** A button that is only there sometimes, where there is no page to look at. */
const offered = new Map<string, (world: World) => Promise<boolean>>();
export const offers = (button: string, isThere: (world: World) => Promise<boolean>): void => void offered.set(button, isThere);
for (const [words, there] of [
  ["{string} is offered", true],
  ["{string} isn't offered", false],
] as const)
  Both.Then(words, async (world: World, button: string) => {
    const isThere = offered.get(button);
    if (!isThere) throw new Error(`Say when "${button}" is offered, with offers (steps/shared/told.ts)`);
    await world.time.settle();
    expect({ [button]: await isThere(world) }).toEqual({ [button]: there });
  });

// ------------------------------------------------------------ Activity

interface Line {
  entry: ActivityEntry;
  line: string;
  /** Beside or under the line, each in a place of its own: "Test", "Skipped", why a folder can't be reached. */
  notes: string[];
  buttons: string[];
}
/** What Activity has, newest first, with what the dashboard shows on each line. */
export const linesNow = async (world: World): Promise<Line[]> => {
  await world.time.settle();
  const disk = await world.disk();
  const client = await world.client();
  const { entries } = await client.request("activity.get", {});
  const raids = await client.request("raidWelcome.get", {});
  const plays = eventPlays(await client.request("queues.getState", {}));
  // What a moderator prepared while ShowSteward was closed is one line, with each of the changes under it.
  const under = ({ mod, ...entry }: ActivityEntry): ActivityEntry[] =>
    mod?.items?.map(({ words, undoId, undone }) => ({ ...entry, words, mod: { ...mod, items: undefined, undoId, undone } })) ?? [];
  const all = mergeActivity([], { replace: true, entries }).flatMap((entry) => [entry, ...under(entry)]);
  return all.map((entry) => {
    const { chip, note, replay } = entryLook(entry, plays);
    const mod = modLineLook(entry);
    const modButton = mod?.button && (mod.button.kind === "undo" ? "Undo" : mod.button.label);
    return {
      entry,
      line: disk.said(entryText(entry)),
      notes: [chip?.text, note, entry.detail, mod?.how, mod?.undone && "undone"].flatMap((one) => (one ? [disk.said(one)] : [])),
      buttons: [offerLabel(entry.offer), raidOffer(raids, entry.eventId, world.time.now()) && "Welcome them", replay && "Replay", modButton].flatMap(
        (one) => one || [],
      ),
    };
  });
};
export const activity = async (world: World): Promise<string[]> => (await linesNow(world)).map(({ line }) => line);
const shown = (all: Line[]): string =>
  all.map(({ line, notes, buttons }) => `\n  ${[line, ...notes, ...buttons.map((one) => `[${one}]`)].join(" | ")}`).join("") || " nothing";
/** These lines, the newest first, with whatever else has happened between them. */
const has: Record<string, (line: Line, said: string) => boolean> = {
  time: ({ entry }, said) => new Date(entry.at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) === said,
  line: ({ line }, said) => line === said,
  note: ({ notes }, said) => (said === "" ? notes.length === 0 : notes.includes(said)),
  /** "All": under none of the others. */
  tab: ({ entry }, said) =>
    said === "All"
      ? ACTIVITY_TABS.every(({ id }) => id === "all" || filterActivity([entry], id).length === 0)
      : ACTIVITY_TABS.some(({ id, label }) => label === said && filterActivity([entry], id).length > 0),
  button: ({ buttons }, said) => (said === "" ? buttons.length === 0 : buttons.includes(said)),
};
/** The last line a scenario spoke of: "it". */
const it = new WeakMap<World, Line>();
Both.Then("Activity has:", async (world: World, { rows }: Under) => {
  const all = await linesNow(world);
  let from = 0;
  for (const row of rows) {
    const at = all.findIndex((line, i) => i >= from && Object.entries(row).every(([heading, said]) => has[heading]?.(line, said) ?? false));
    if (at < 0) throw new Error(`"${row.line}" isn't there${from > 0 ? ", after the ones before it" : ""}, as it should be. Activity has:${shown(all)}`);
    it.set(world, all[at]!);
    from = at + 1;
  }
});
/** Beside a line of Activity, where there is no page to press it on. */
Then("I {can} press {string} on {string}", async (world: World, can: boolean, button: string, words: string) => {
  const all = await linesNow(world);
  const about = all.filter(({ line }) => line.includes(words));
  if (about.length === 0) throw new Error(`Activity has no "${words}". It has:${shown(all)}`);
  expect({ line: about[0]!.line, can: about[0]!.buttons.includes(button) }).toEqual({ line: about[0]!.line, can });
});
/** The newest line. */
Both.Then("Activity marks it {string}", async (world: World, mark: string) => {
  const all = await linesNow(world);
  if (!all[0]?.notes.includes(mark)) throw new Error(`Activity has:${shown(all)}`);
});
Both.Then("Activity has it under {string} and {string}, and not under {string}", (world: World, one: string, other: string, not: string) => {
  const under = (name: string): boolean => {
    const tab = ACTIVITY_TABS.find(({ label }) => label === name);
    if (!tab) throw new Error(`Activity has no "${name}"`);
    return filterActivity([it.get(world)!.entry], tab.id).length > 0;
  };
  expect({ [one]: under(one), [other]: under(other), [not]: under(not) }).toEqual({ [one]: true, [other]: true, [not]: false });
});
Both.Then("nothing in Activity has {string}", async (world: World, button: string) => {
  const all = (await linesNow(world)).filter(({ buttons }) => buttons.includes(button));
  if (all.length > 0) throw new Error(`Activity has:${shown(all)}`);
});
// The line of the page, by any words in it.
const Page = at("screen");
/** A folder is on the page by where it really is on this computer. */
const onPage = async (world: World, about: string): Promise<string> => (/^([A-Z]:)?\\/.test(about) ? (await world.disk()).real(about) : about);
Page.When("I press {string} on the line about {string}", async (world: World, name: string, about: string) =>
  world.windows.at("dashboard")!.press(name, await onPage(world, about)),
);
Page.Then("the line about {string} is red", async (world: World, about: string) =>
  expect(await world.windows.at("dashboard")!.isRed(await onPage(world, about))).toBe(true),
);
Both.Then("Activity says {string}", async (world: World, words: string) => {
  const all = await linesNow(world);
  if (!all.some(({ line, notes }) => [line, ...notes, notes.length > 0 ? `${line} ${notes.join(" ")}` : ""].some((one) => one.includes(words))))
    throw new Error(`Activity has:${shown(all)}`);
});
Both.Then("Activity says {string} {int} time(s)", async (world: World, words: string, times: number) => {
  const all = await activity(world);
  const said = all.filter((one) => one.includes(words)).length;
  if (said !== times) throw new Error(`It says so ${said} times. Activity has:\n  ${all.join("\n  ") || "nothing"}`);
});
Both.Then("Activity doesn't say {string}", async (world: World, words: string) => {
  const all = await activity(world);
  if (all.some((one) => one.includes(words))) throw new Error(`Activity has:\n  ${all.join("\n  ")}`);
});
