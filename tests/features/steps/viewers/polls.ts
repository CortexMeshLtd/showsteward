/** Polls and predictions: run from the dashboard, by a rule or on Twitch's own page, and what viewers and the dashboard have of them. */
import type { Locator } from "@playwright/test";
import { expect } from "vitest";
import {
  parsePollWidgetSettings,
  parsePredictionWidgetSettings,
  secondsWords,
  type PlayerWidget,
  type PollDraft,
  type PollsResult,
  type PollsState,
  type PredictionDraft,
} from "../../../../packages/protocol/src/index.js";
import { aList, button, setting } from "../../run/by-name.js";
import { changed, reads, type Field, type Fields } from "../../run/fields.js";
import type { Person } from "../../run/people.js";
import type { Kind, TwitchPoll, TwitchPrediction } from "../../run/polls-world.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { seenNow } from "../../run/seeing.js";
import { at, Given, Then, When, word, type Under } from "../../run/steps.js";
import { canBeAsked } from "../../run/asked.js";
import { refusedAs } from "../../run/twitch-world.js";
import type { Client, World } from "../../run/world.js";
import { msOf } from "../shared/words.js";
import { goesFrom } from "./viewers-page.js";
import { alsoHasOnTwitch, alsoOnTwitch } from "./on-twitch.js";

const DAY = 86_400_000;
word<Kind>("pollKind", { poll: "poll", prediction: "prediction" });
/** The page says it where an action is answered: what was done, or why not. */
const asked = async (answer: Promise<PollsResult>): Promise<unknown> => {
  const result = await answer;
  return result.ok ? { message: result.done } : result;
};
const stateOf = async (world: World): Promise<PollsState> => {
  await world.time.settle();
  return (await world.client()).request("polls.get", {});
};

// ------------------------------------------------------------ what I fill in

/** "Castle, Dome", or "Yes, first try; No chance" where one has a comma of its own. */
const several = (said: string): string[] => said.split(said.includes(";") ? ";" : ",").map((one) => one.trim());
const joined = (all: readonly string[]): string => all.join(all.some((one) => one.includes(",")) ? "; " : ", ");
const seconds = <T extends { seconds: number }>(): Field<T> => ({
  get: (of) => secondsWords(of.seconds),
  set: (of, to) => ({ ...of, seconds: msOf(to) / 1_000 }),
});
const POLL: Fields<PollDraft> = {
  Choices: { get: ({ choices }) => joined(choices), set: (of, to) => ({ ...of, choices: several(to) }) },
  "Voting is open for": seconds<PollDraft>(),
  "Points for each extra vote": {
    get: ({ pointsPerVote }) => (pointsPerVote === null ? "off" : String(pointsPerVote)),
    set: (of, to) => ({ ...of, pointsPerVote: to === "off" ? null : Number(to) }),
  },
};
const PREDICTION: Fields<PredictionDraft> = {
  Outcomes: { get: ({ outcomes }) => joined(outcomes), set: (of, to) => ({ ...of, outcomes: several(to) }) },
  "Viewers can predict for": seconds<PredictionDraft>(),
};
/** What is filled in when a scenario doesn't say. */
const aPoll = (question: string): PollDraft => ({ question, choices: ["Yes", "No"], seconds: 120, pointsPerVote: null });
const aPrediction = (question: string): PredictionDraft => ({ question, outcomes: ["Yes", "No"], seconds: 60 });

const starts = (kind: Kind, question: string, rows: Under["rows"]) => (client: Client) =>
  asked(
    kind === "poll"
      ? client.request("polls.start", changed(POLL, aPoll(question), rows))
      : client.request("predictions.start", changed(PREDICTION, aPrediction(question), rows)),
  );
When("I start the {pollKind} {string}", (world: World, kind: Kind, question: string) => world.does(starts(kind, question, [])));
When("I start the {pollKind} {string}, with:", (world: World, kind: Kind, question: string, { rows }: Under) => world.does(starts(kind, question, rows)));
const ofFields = <T>(fields: Fields<T>, it: T): Record<string, string> =>
  Object.fromEntries(Object.entries(fields).map(([what, field]) => [what, field.get(it)]));
canBeAsked<PollDraft>("Start a poll", "polls.start", { with: (draft) => ofFields(POLL, draft) });
canBeAsked<PredictionDraft>("Start a prediction", "predictions.start", { with: (draft) => ofFields(PREDICTION, draft) });

/** One after the other, each over before the next. */
Given("I have asked the questions {string} to {string}", async (world: World, from: string, to: string) => {
  const [first, last] = [from, to].map((one) => Number(/\d+$/.exec(one)?.[0]));
  const words = from.replace(/\d+$/, "");
  for (let i = first!; i <= last!; i++) {
    await world.puts((client) => client.request("polls.start", aPoll(`${words}${i}`)));
    await world.puts((client) => client.request("polls.end", { removeFromChat: false }));
    await world.time.advance(1_000);
  }
});

aList("Recent questions", async (world) => (await stateOf(world)).recentPolls.map(({ question }) => ({ question })));
/** The first and the last of it, and every one between them by its number. */
Then("the list {string} goes from {string} to {string}", async (world: World, name: string, from: string, to: string) => {
  if (name !== "Recent questions") return goesFrom(world, name, from, to);
  const all = (await stateOf(world)).recentPolls.map(({ question }) => question);
  const numbers = all.map((one) => Number(/\d+$/.exec(one)?.[0]));
  expect([all[0], all.at(-1)]).toEqual([from, to]);
  expect(numbers).toEqual(numbers.map((_, i) => numbers[0]! - i));
});

// ------------------------------------------------------------ the panel's buttons

const running = async (world: World): Promise<Kind> => ((await stateOf(world)).poll?.status === "running" ? "poll" : "prediction");
button("End now", async (world) => asked((await world.client()).request("polls.end", { removeFromChat: false })));
button("End and take it out of chat", async (world) => asked((await world.client()).request("polls.end", { removeFromChat: true })));
button("Hide it on stream", async (world) => asked((await world.client()).request("polls.hideOnStream", { kind: await running(world), hidden: true })));
button("Show it on stream again", async (world) => asked((await world.client()).request("polls.hideOnStream", { kind: await running(world), hidden: false })));
button("Lock now", async (world) => asked((await world.client()).request("predictions.lock", {})));
button("Cancel and give points back", async (world) => asked((await world.client()).request("predictions.cancel", {})));
When("I pay out {string}", async (world: World, title: string) => {
  const { prediction } = await stateOf(world);
  const outcome = prediction?.outcomes.find((one) => one.title === title);
  if (!outcome) throw new Error(`"${title}" is none of the outcomes: ${prediction?.outcomes.map((one) => one.title).join(" · ") ?? "nothing runs"}`);
  await world.does((client) => asked(client.request("predictions.payOut", { outcomeId: outcome.id })));
});

const is = ({ poll, prediction, hiddenOnStream }: PollsState, kind: Kind, question: string): string[] => {
  const it = kind === "poll" ? poll : prediction;
  if (it?.question !== question) return [it ? `not there: "${it.question}" is` : "not there: nothing is"];
  if (kind === "poll" && poll) {
    if (poll.status === "running") return [hiddenOnStream.poll ? "hidden on stream" : "running"];
    if (poll.status === "removed") return ["taken down"];
    const most = Math.max(...poll.choices.map(({ votes }) => votes));
    const won = most > 0 ? poll.choices.filter(({ votes }) => votes === most) : [];
    return ["ended", ...(won.length > 0 ? [`won by ${won.map(({ title }) => title).join(" and ")}`] : [])];
  }
  const winner = prediction!.outcomes.find(({ id }) => id === prediction!.winnerId)?.title;
  return { open: hiddenOnStream.prediction ? ["hidden on stream"] : ["running"], locked: ["locked"], paid: [`won by ${winner}`], cancelled: ["cancelled"] }[
    prediction!.status
  ];
};
Then("the {pollKind} {string} is {string} on my dashboard", async (world: World, kind: Kind, question: string, as: string) =>
  expect(is(await stateOf(world), kind, question)).toContain(as),
);
Then("no {pollKind} is on my dashboard", async (world: World, kind: Kind) => expect((await stateOf(world))[kind]).toBeNull());

// ------------------------------------------------------------ on Twitch

/** Started in ShowSteward, and what viewers did in it by now. */
const number = (said = "0"): number => Number(said.replaceAll(",", ""));
const FILLED_IN = [...Object.keys(POLL), ...Object.keys(PREDICTION)];
async function isRunning(world: World, kind: Kind, question: string, rows: Under["rows"]): Promise<void> {
  await world.overlay.isThereForIt();
  await world.polls.isHeard();
  const options = kind === "poll" ? "Choices" : "Outcomes";
  const own = rows.flatMap((row) => row.choice ?? row.outcome ?? []);
  const said = (what: string): string[] => several(rows.find((row) => row.what === what)?.is ?? "");
  // By what its form has, or by its choices, one in each row.
  const listed =
    own.length > 0 ? [{ what: options, is: own.join(";").concat(own.length > 1 ? "" : ";") }] : rows.filter(({ what = "" }) => FILLED_IN.includes(what));
  await world.puts((client) =>
    kind === "poll"
      ? client.request("polls.start", changed(POLL, aPoll(question), listed))
      : client.request("predictions.start", changed(PREDICTION, aPrediction(question), listed)),
  );
  for (const row of rows) {
    if (row.votes) world.polls.votes(row.choice!, number(row.votes));
    if (row.points) world.polls.predicts(row.outcome!, number(row.points), number(row.people));
    if (row.what === "Votes") said(options).forEach((choice, i) => world.polls.votes(choice, number(said("Votes")[i])));
    if (row.what === "Points") said(options).forEach((outcome, i) => world.polls.predicts(outcome, number(said("Points")[i]), number(said("People")[i])));
  }
  await world.time.settle();
}
Given("the {pollKind} {string} is running", (world: World, kind: Kind, question: string) => isRunning(world, kind, question, []));
Given("the {pollKind} {string} is running, with:", (world: World, kind: Kind, question: string, { rows }: Under) => isRunning(world, kind, question, rows));
const isLocked = async (world: World, question: string, rows: Under["rows"]): Promise<void> => {
  await isRunning(world, "prediction", question, rows);
  await world.puts((client) => client.request("predictions.lock", {}));
};
Given("the prediction {string} is locked", (world: World, question: string) => isLocked(world, question, []));
Given("the prediction {string} is locked, with:", (world: World, question: string, { rows }: Under) => isLocked(world, question, rows));
Given("the poll {string} ended yesterday", (world: World, question: string) => {
  world.polls.startsPoll(question, ["Yes", "No"], { startedAt: world.time.now() - DAY });
});

When("{who} votes for {string}", async (world: World, _who: Person, choice: string) => {
  world.polls.votes(choice);
  await world.time.settle();
});
When("{who} puts {int} points on {string}", async (world: World, _who: Person, points: number, outcome: string) => {
  world.polls.predicts(outcome, points);
  await world.time.settle();
});
When("the poll {string} starts on Twitch's own page", async (world: World, question: string) => {
  await world.overlay.isThereForIt();
  await world.polls.isHeard();
  // Twitch runs one at a time, and I ended the last one there.
  if (world.polls.poll) world.polls.endsPoll(world.polls.poll, "TERMINATED");
  world.polls.startsPoll(question, ["Yes", "No"]);
  await world.time.settle();
});
When("the prediction {string} is locked on Twitch's own page", async (world: World, question: string) => {
  await world.polls.isHeard();
  world.polls.locks(world.polls.startsPrediction(question, ["Yes", "No"]));
  await world.time.settle();
});
const thePoll = (world: World): TwitchPoll => {
  const { poll } = world.polls;
  if (!poll) throw new Error("No poll runs on Twitch");
  return poll;
};
/** Whether Twitch still tells ShowSteward of it, as the next line of the story may have it. */
When("I end the poll {string} on Twitch's own page", async (world: World, question: string) => {
  const poll = thePoll(world);
  expect(poll.title).toBe(question);
  world.polls.endsPoll(poll, "TERMINATED", world.next === "Twitch doesn't tell ShowSteward");
  await world.time.settle();
});
When("the poll ends", async (world: World) => {
  const { startedAt, duration } = thePoll(world);
  await world.time.advance(startedAt + duration * 1_000 - world.time.now());
  expect(world.polls.poll).toBeUndefined();
});
When("Twitch's moderation takes the poll down", async (world: World) => {
  world.polls.endsPoll(thePoll(world), "MODERATED");
  await world.time.settle();
});

const paysOut = async (world: World, title: string): Promise<void> => {
  const { prediction } = await stateOf(world);
  const { id } = prediction!.outcomes.find((one) => one.title === title)!;
  await world.puts((client) => client.request("predictions.payOut", { outcomeId: id }));
};
const cancels = (world: World): Promise<unknown> => world.puts((client) => client.request("predictions.cancel", {}));
When("the prediction ends, as {string}", async (world: World, how: string) => {
  if (how === "I cancelled it") return cancels(world);
  const [, title, who, points] = /^(.+?) won(?:, and (\w+) won the most, ([\d,]+) points)?$/.exec(how) ?? [];
  if (!title) throw new Error(`A prediction can't end as "${how}"`);
  if (who) world.polls.mostWon = { name: who, points: number(points) };
  await paysOut(world, title);
});
/** How the last one went, by the words of the scenario. Each ends the one that runs. */
const ENDED: [RegExp, (...said: string[]) => { rows: Under["rows"]; ends: (world: World) => unknown }][] = [
  [
    /^(.+) got (\d+)% of the votes$/,
    (won, share) => ({
      rows: [
        { choice: won, votes: share },
        { choice: "Somebody else", votes: String(100 - Number(share)) },
      ],
      ends: (world) => world.polls.endsPoll(thePoll(world), "COMPLETED"),
    }),
  ],
  [
    /^(.+) and (.+) each got 50%$/,
    (one, other) => ({
      rows: [
        { choice: one, votes: "7" },
        { choice: other, votes: "7" },
      ],
      ends: (world) => world.polls.endsPoll(thePoll(world), "COMPLETED"),
    }),
  ],
  [/^nobody voted$/, () => ({ rows: [], ends: (world) => world.polls.endsPoll(thePoll(world), "COMPLETED") })],
  [/^Twitch's moderation took it down$/, () => ({ rows: [], ends: (world) => world.polls.endsPoll(thePoll(world), "MODERATED") })],
  [
    /^I paid out (.+)$/,
    (won) => ({
      rows: [
        { outcome: won, points: "500", people: "5" },
        { outcome: "Somebody else", points: "500", people: "5" },
      ],
      ends: (world) => paysOut(world, won),
    }),
  ],
  [/^I cancelled it$/, () => ({ rows: [], ends: cancels })],
];
Given("my last {pollKind} ended 1 hour ago, and {string}", async (world: World, kind: Kind, how: string) => {
  const [found] = ENDED.flatMap(([words, end]) => {
    const said = words.exec(how);
    return said ? [end(...said.slice(1))] : [];
  });
  if (!found) throw new Error(`A ${kind} can't end as "${how}"`);
  await isRunning(world, kind, "Which boss first?", found.rows);
  await found.ends(world);
  await world.time.settle();
  await world.time.leap(3_600_000);
});
Given("I have asked these questions:", async (world: World, { rows }: Under) => {
  for (const { question = "", choices = "" } of rows) {
    await world.puts((client) => client.request("polls.start", { ...aPoll(question), choices: several(choices) }));
    await world.puts((client) => client.request("polls.end", { removeFromChat: false }));
    await world.time.advance(1_000);
  }
});

const POLL_IS = { ACTIVE: "running", COMPLETED: "ended", TERMINATED: "ended", ARCHIVED: "taken out of chat", MODERATED: "taken down" } as const;
alsoOnTwitch(({ polls }, title) => {
  const poll = polls.called("poll", title) as TwitchPoll | undefined;
  if (poll) return POLL_IS[poll.status];
  const prediction = polls.called("prediction", title) as TwitchPrediction | undefined;
  if (!prediction) return null;
  const { status, winner, outcomes } = prediction;
  if (status === "RESOLVED") return `paid out to ${outcomes.find(({ id }) => id === winner)?.title}`;
  return { ACTIVE: "running", LOCKED: "locked", CANCELED: "cancelled, and the points given back" }[status];
});
/** As Twitch has it, in the words of ShowSteward's own form. */
alsoHasOnTwitch(({ polls }, title, rows) => {
  const poll = polls.called("poll", title) as TwitchPoll | undefined;
  const prediction = polls.called("prediction", title) as TwitchPrediction | undefined;
  if (poll) {
    const draft: PollDraft = { question: title, choices: poll.choices.map((one) => one.title), seconds: poll.duration, pointsPerVote: poll.points };
    return () => reads(POLL, draft, rows);
  }
  if (!prediction) return null;
  const draft: PredictionDraft = { question: title, outcomes: prediction.outcomes.map((one) => one.title), seconds: prediction.window };
  return () => reads(PREDICTION, draft, rows);
});
refusedAs("AutoMod didn't allow it", 400, "The title contains a term blocked by AutoMod.");
for (const words of ["Channel points are off", "Channel points are off, for extra votes"])
  refusedAs(words, 400, "Channel points are not enabled for this channel.");

// ------------------------------------------------------------ steps of a rule

const lasting = (words: string | undefined, usual: number): number => (words === undefined ? usual : msOf(words) / 1_000);
aStep(/^Start a poll: (.+?)(?:, for (\d+ \w+))?$/, (_world, question, time) =>
  actionStep("twitch.poll.start", { ...aPoll(question), seconds: lasting(time, 120) }),
);
aStep(/^End the poll$/, () => actionStep("twitch.poll.end", { removeFromChat: false }));
aStep(/^Start a prediction: (.+?)(?:, for (\d+ \w+))?$/, (_world, question, time) =>
  actionStep("twitch.prediction.start", { ...aPrediction(question), seconds: lasting(time, 60) }),
);
aStep(/^Lock the prediction$/, () => actionStep("twitch.prediction.lock", {}));
aStep(/^Pay out or cancel the prediction: cancel it$/, () => actionStep("twitch.prediction.resolve", { do: "cancel" }));
aStep(/^Pay out or cancel the prediction: pay out the outcome named in the command$/, () =>
  actionStep("twitch.prediction.resolve", { do: "pay-out", winner: "args" }),
);

// ------------------------------------------------------------ on stream

const WIDGETS = { Poll: "poll", Prediction: "prediction" } as const;
async function widgetOf(world: World, name: keyof typeof WIDGETS): Promise<{ layout: string; widget: PlayerWidget }> {
  await world.overlay.hasWidget(WIDGETS[name]);
  const client = await world.client();
  const layout = (await client.request("overlayLayouts.get", {})).defaultLayout;
  const { widgets } = await client.request("overlayWidgets.list", { layout });
  return { layout, widget: widgets.find(({ type }) => type === WIDGETS[name])! };
}
/** One of the settings on their pages, by what the page saves for it. */
function ofWidget(name: keyof typeof WIDGETS, get: (props: PlayerWidget["props"]) => string, set: (to: string) => PlayerWidget["props"]) {
  return {
    get: async (world: World) => get((await widgetOf(world, name)).widget.props),
    async set(world: World, to: string) {
      const { layout, widget } = await widgetOf(world, name);
      return (await world.client()).request("overlayWidgets.setProps", { layout, id: widget.id, props: set(to), merge: true });
    },
  };
}
const read = <T>(result: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const oneOf = <T extends string>(choices: Record<string, T>) => ({
  says: (is: T): string => Object.keys(choices).find((words) => choices[words] === is)!,
  is(words: string): T {
    if (!(words in choices)) throw new Error(`It can't be "${words}". It can be: ${Object.keys(choices).join(" · ")}`);
    return choices[words]!;
  },
});
const SHARES = oneOf({ Percentage: "percent", Votes: "votes", Both: "both" });
const CANCELLED = oneOf({ "Say points were returned": "say", "Just hide it": "hide" });
setting(
  "Show each choice's share",
  ofWidget(
    "Poll",
    (props) => SHARES.says(read(parsePollWidgetSettings(props)).share),
    (to) => ({ share: SHARES.is(to) }),
  ),
);
setting(
  "When it's cancelled",
  ofWidget(
    "Prediction",
    (props) => CANCELLED.says(read(parsePredictionWidgetSettings(props)).whenCancelled),
    (to) => ({ whenCancelled: CANCELLED.is(to) }),
  ),
);
const twitchToo = ofWidget(
  "Poll",
  (props) => (read(parsePollWidgetSettings(props)).twitchToo ? "on" : "off"),
  (to) => ({ twitchToo: to === "on" }),
);
setting("Polls started on Twitch too", twitchToo);
/** A row both of them have. */
const winnerFor = {
  Poll: ofWidget(
    "Poll",
    (props) => secondsWords(read(parsePollWidgetSettings(props)).winnerSeconds),
    (to) => ({ winnerSeconds: msOf(to) / 1_000 }),
  ),
  Prediction: ofWidget(
    "Prediction",
    (props) => secondsWords(read(parsePredictionWidgetSettings(props)).winnerSeconds),
    (to) => ({ winnerSeconds: msOf(to) / 1_000 }),
  ),
};
Given("{string} is set to {string} for {string}", async (world: World, name: string, to: string, of: string) => {
  const it = name === "Show the winner for" ? winnerFor[of as keyof typeof winnerFor] : undefined;
  if (!it) throw new Error(`Say what "${name}" is for "${of}", in steps/viewers/polls.ts`);
  await it.set(world, to);
  expect(await it.get(world)).toBe(to);
});

const TESTS = { ...WIDGETS, "Hype train bar": "hype-train" } as const;
/** On the page of that widget. */
at("core").When("I press {string} for {string}", async (world: World, name: string, of: string) => {
  const widget = TESTS[of as keyof typeof TESTS];
  if (name !== "Test in OBS" || !widget) throw new Error(`Say what "${name}" does for "${of}", in steps/viewers/polls.ts`);
  await world.does((client) => asked(client.request("polls.testOnStream", { widget })));
});
Then("on stream, {string} is the winner in {string}", (world: World, title: string, name: string) =>
  world.time.sees(
    async () => {
      const lines = (await seenNow(world)).filter(({ names }) => names.includes(name)).flatMap((one) => one.lines);
      const won = lines.filter(({ it }) => it.classes?.includes("won"));
      const names = won.map(({ it }) => String(it.texts.name));
      expect(names).toContain(title);
      // Of two that won, the scenario names the other as well.
      expect(names.filter((one) => !world.story.some((words) => words.includes(`"${one}" is the winner in`)))).toEqual([]);
      for (const { words } of won) expect(words).toMatch(/\b(?:winner|won)\b/i);
    },
    100,
    2_000,
  ),
);

// ------------------------------------------------------------ the panel and its form

const Page = at("screen");
const OPTION: Record<string, string> = { Choices: "Choice", Outcomes: "Outcome" };
/** With the buttons and boxes of the panel, which is on my dashboard. */
Page.Given(
  "I am writing the {pollKind} {string}, with {string} and {string}",
  async (world: World, kind: Kind, question: string, one: string, other: string) => {
    const dashboard = await world.windows.show("dashboard");
    await dashboard.press(`Start a ${kind}`);
    await dashboard.type(question, "Question");
    const option = OPTION[kind === "poll" ? "Choices" : "Outcomes"]!;
    await dashboard.type(one, `${option} 1`);
    await dashboard.type(other, `${option} 2`);
  },
);
Page.Then("the form has:", async (world: World, { rows }: Under) => {
  const form = world.windows.front();
  const now = [];
  for (const { box = "" } of rows) {
    const option = OPTION[box];
    if (!option) {
      now.push({ box, words: await form.setting(box) });
      continue;
    }
    const all = [];
    for (let i = 1; await form.sees(`${option} ${i}`); i++) all.push(await form.setting(`${option} ${i}`));
    now.push({ box, words: joined(all) });
  }
  expect(now).toEqual(rows);
});
/** The button last looked at: "that button". */
const lookedAt = new WeakMap<World, Locator>();
Page.Then("the button {string} on {string} shows {string}", async (world: World, name: string, on: string, what: string) => {
  const front = world.windows.front();
  const it = await front.button(name, await front.thingWith(on, name));
  lookedAt.set(world, it);
  const [words, pictures] = [(await it.innerText()).trim(), await it.locator("svg").filter({ visible: true }).count()];
  expect(pictures).toBe(1);
  expect(words === "" ? "its picture alone" : words === name ? "its picture and its word" : words).toBe(what);
});
Page.Then("a screen reader reads that button as {string}", async (world: World, words: string) => {
  const it = lookedAt.get(world)!;
  await expect(it.and(world.windows.front().page.getByRole("button", { name: words, exact: true })).count()).resolves.toBe(1);
});
