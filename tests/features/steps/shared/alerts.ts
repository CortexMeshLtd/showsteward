/** Alerts: how each is set up, and when it plays and is over. What viewers hear of one is among what they hear. */
import { expect } from "vitest";
import {
  ALERT_TYPES,
  TEST_ALERT_KINDS,
  BUILT_IN_SOUNDS,
  builtInAnimation,
  type ActionNode,
  type Alert as AlertForm,
  type AlertInput,
  type AlertTypeInfo,
  type Condition,
  type QueueLaneState,
  ALERT_WORDINGS,
} from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { alsoHeard, type Sound } from "../../run/hearing.js";
import type { Playing } from "../../run/overlay-page.js";
import type { Play } from "../../run/overlay-world.js";
import { PEOPLE, shownAs, type Person } from "../../run/people.js";
import { checkOf, whole } from "../../run/rules-world.js";
import { songFile } from "../../run/song-file.js";
import { Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { animationCalled } from "./rewards.js";
import { reads } from "./rule-parts.js";
import { cheers, gifts, raids, resubscribes, watches } from "./support.js";
import { msOf } from "./words.js";

/** An alert by the word a scenario has for it, and by what ShowSteward calls it. */
export type Alert = AlertTypeInfo["key"];
const SHORTER: Partial<Record<Alert, string>> = { subscription: "sub", gift: "gift", reward: "reward" };
const ALERTS = new Map(ALERT_TYPES.map(({ key, label }) => [SHORTER[key] ?? label.toLowerCase(), key]));
word<Alert>("alert", Object.fromEntries(ALERTS));
/** In a table. */
export function alertCalled(name: string): Alert {
  const key = ALERTS.get(name);
  if (!key) throw new Error(`There is no ${name} alert. There are: ${[...ALERTS.keys()].join(" · ")}`);
  return key;
}
export const inWords = (alert: Alert | null | undefined): string => [...ALERTS].find(([, key]) => key === alert)?.[0] ?? String(alert);

/** One of ShowSteward's own sounds of that name, or else a file of the streamer's. */
export async function soundCalled(world: World, name: string): Promise<AlertInput["sound"]> {
  if (name === "None" || name === "No sound") return { source: "none" };
  if (name === "The theme's sound" || name.endsWith(" (comes with the animation)")) return { source: "animation" };
  const ours = BUILT_IN_SOUNDS.find((sound) => sound.name === name);
  if (ours) return { source: "library", id: ours.id };
  // One that has gone since keeps its place on a page that was open.
  const asset = (await mySound(world, name)) ?? myFiles.get(world)?.get(name) ?? (await addsSound(world, name));
  return { source: "file", asset };
}
const myFiles = new WeakMap<World, Map<string, string>>();
export async function addsSound(world: World, name: string): Promise<string> {
  const file = await (await world.disk()).write(`D:\\Sounds\\${name}.mp3`, songFile(2, { title: name }));
  const added = await world.time.during((await world.client()).request("assets.import", { path: file, name }));
  expect(added).toMatchObject({ added: true });
  const { id } = (added as { asset: { id: string } }).asset;
  myFiles.set(world, (myFiles.get(world) ?? new Map<string, string>()).set(name, id));
  return id;
}
/** One that I have deleted since is still in a copy made before. */
export const onceMySound = (world: World, name: string): string | undefined => myFiles.get(world)?.get(name);
/** In Your files now, by the name it has there. */
export async function mySound(world: World, name: string): Promise<string | undefined> {
  const { assets } = await (await world.client()).request("assets.list", { kind: "sound", origin: "mine" });
  return assets.find((one) => one.name === name)?.id;
}
async function named(world: World, sounds: readonly Playing[]): Promise<Sound[]> {
  // To ask for a name starts ShowSteward, and it may be closed.
  if (sounds.length === 0) return [];
  const client = await world.client();
  const nameOf = async (asset: string): Promise<string> =>
    world.overlay.inTurn.findLast((one) => one.asset === asset)?.name ??
    BUILT_IN_SOUNDS.find((sound) => sound.asset === asset)?.name ??
    (await client.request("assets.get", { id: asset }).then(
      ({ name }) => name,
      () => asset,
    ));
  return Promise.all(sounds.map(async ({ asset, loud, at }) => ({ name: await nameOf(asset), loud: Math.round(loud * 100), position: at })));
}
alsoHeard((world, who) => (who === "I" ? [] : named(world, world.overlay.sounds())));
/** It is over by now: a test tells what came of it once it has played. */
Then("viewers heard {string}", async (world: World, name: string) => {
  const all = (await named(world, world.overlay.soundsBefore())).filter(({ loud }) => loud > 0);
  if (!all.some((sound) => sound.name === name)) throw new Error(`Viewers heard: ${all.map((sound) => `"${sound.name}"`).join(" and ") || "nothing"}`);
});
/** An alert's own is read once the alert is over. */
const READ_AFTER = 30_000;
const isRead = (world: World, words: string): Promise<void> =>
  world.time.sees(
    () => {
      const now = world.overlay.sounds().flatMap(({ asset }) => world.overlay.readings.get(asset) ?? []);
      if (!now.some((one) => one.includes(words)))
        throw new Error(`Read aloud now: ${now.join(" / ") || "nothing"}. Before: ${[...world.overlay.readings.values()].join(" / ") || "nothing"}`);
    },
    100,
    READ_AFTER,
  );
Given("viewers can hear {string} read aloud", async (world: World, words: string) => {
  await world.overlay.ready();
  const said = { text: words, voice: null, speed: null, where: "obs" as const };
  await world.does((client) => client.request("readAloud.say", said));
  await isRead(world, words);
});
Then("viewers can hear {string} read aloud", isRead);

/** "2 viewers", "100 bits", "£2.50", "1,000". */
export const amountOf = (words: string): number => {
  const amount = Number(/[\d,]*\.?\d+/.exec(words)?.[0].replaceAll(",", ""));
  if (Number.isNaN(amount)) throw new Error(`"${words}" has no amount in it`);
  return amount;
};
/** "1,000 or more", "100 to 999", "Tier 2". */
export function sizeOf(words: string): { min: number; max: number | null } {
  if (words.endsWith(" or more")) return { min: amountOf(words), max: null };
  const [min = "", max = min] = words.split(" to ");
  return { min: amountOf(min), max: amountOf(max) };
}
export const sizesIn = (words: string): { min: number; max: number | null }[] => (words === "none" ? [] : words.split(", ").map(sizeOf));
Given("the {alert} alert has the sizes {string}", async (world: World, alert: Alert, sizes: string) => {
  await (await world.client()).request("alerts.saveVariations", { id: STARTER_ALERT_IDS[alert], variations: sizesIn(sizes) });
  await world.overlay.ready();
});
/** What the page of an alert calls each part of it, and what that is for the Core. */
type Part = (world: World, is: string) => Promise<Partial<AlertInput>> | Partial<AlertInput>;
const PARTS: Record<string, Part> = {
  "First line": (_world, mainLine) => ({ mainLine }),
  "Second line": (_world, secondLine) => ({ secondLine }),
  "Show what the viewer wrote": (_world, is) => ({ showMessage: is === "on" }),
  Sound: async (world, is) => ({ sound: await soundCalled(world, is) }),
  Volume: (_world, is) => ({ volume: Number(is) / 100 }),
  "How long it stays": (_world, is) => ({ duration: is === "its usual time" || is === "not set" ? { mode: "animation" } : { mode: "fixed", ms: msOf(is) } }),
  "Only from": (_world, is) => ({ onlyFor: is === "any" ? null : amountOf(is) }),
  "Read the message aloud": (_world, is) => ({ readAloud: is.toLowerCase() === "on" ? { ...reads("the message"), minAmount: null } : null }),
  /** Under that: smaller ones play without it. */
  "Only for": (_world, is) => ({ readAloud: { ...reads("the message"), minAmount: amountOf(is) } }),
  Sizes: (_world, is) => ({ variations: sizesIn(is) }),
  ...Object.fromEntries(
    Object.entries(ALERT_WORDINGS).map(([wording, { label }]) => [label, (_world: World, is: string) => ({ wordings: { [wording]: is } })]),
  ),
};
interface Said {
  form: Partial<AlertInput>;
  steps: ActionNode[];
  checks: Condition[];
}
async function formOf(world: World, rows: Under["rows"]): Promise<Said> {
  let form: Partial<AlertInput> = {};
  const steps: ActionNode[] = [];
  const checks: Condition[] = [];
  for (const { what = "", is = "" } of rows) {
    const part = PARTS[what];
    if (part) {
      const its = await part(world, is);
      form = { ...form, ...its, ...(its.wordings ? { wordings: { ...form.wordings, ...its.wordings } } : {}) };
      continue;
    }
    if (what === "Only while I'm live") {
      if (is === "on") checks.push(await checkOf(world, "The stream is live"));
      continue;
    }
    // Its page has no other: a check, or a step after the alert, which the rule editor gives it.
    const { steps: does = [], checks: only = [], ...more } = await world.rules.part(what, is);
    if (Object.keys(more).length > 0) throw new Error(`An alert can't be given "${what}" here`);
    steps.push(...does);
    checks.push(...only);
  }
  return { form, steps, checks };
}
/** What its page alone can't change. */
const onItsPage = ({ form, steps, checks }: Said): Partial<AlertInput> => {
  if (steps.length + checks.length > 0) throw new Error("The alert's page has no checks and no other steps: say it of its rule");
  return form;
};
export const alertNow = async (world: World, alert: Alert): Promise<AlertForm> =>
  (await world.client()).request("alerts.get", { id: STARTER_ALERT_IDS[alert] });
/** They come with ShowSteward. */
Given("I have the alert {string}", async (world: World, name: string) => void (await alertNow(world, alertCalled(name))));
/** How each was before the story changed it: "as it came". */
const came = new WeakMap<World, Map<Alert, AlertForm>>();
export const asItCame = (world: World, alert: Alert): AlertForm => {
  const it = came.get(world)?.get(alert);
  if (!it) throw new Error(`Nothing before this changes the ${inWords(alert)} alert`);
  return it;
};
/** A step of its own after the alert, which its page can't show, or a check of its own. */
export async function addSteps(world: World, alert: Alert, steps: readonly ActionNode[], checks: readonly Condition[] = []): Promise<void> {
  const client = await world.client();
  const { rule } = await client.request("rules.get", { id: STARTER_ALERT_IDS[alert] });
  const actions: ActionNode = steps.length === 0 ? rule.actions : { type: "sequence", stopOnError: false, steps: [rule.actions, ...steps.map(whole)] };
  await client.request("rules.save", { rule: { ...rule, conditions: [...rule.conditions, ...checks], actions } });
}
Given("the {alert} alert has:", async (world: World, alert: Alert, { rows }: Under) => {
  const all = came.get(world) ?? new Map<Alert, AlertForm>();
  came.set(world, all.has(alert) ? all : all.set(alert, await alertNow(world, alert)));
  const { form, steps, checks } = await formOf(world, rows);
  if (Object.keys(form).length > 0) await (await world.client()).request("alerts.save", { alert: { id: STARTER_ALERT_IDS[alert], ...form } });
  if (steps.length + checks.length > 0) await addSteps(world, alert, steps, checks);
  await world.overlay.ready();
});
When("I change the {alert} alert to have:", async (world: World, alert: Alert, { rows }: Under) => {
  const form = onItsPage(await formOf(world, rows));
  await world.does((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS[alert], ...form } }));
});
Then("the {alert} alert has:", async (world: World, alert: Alert, { rows }: Under) => {
  const form = onItsPage(await formOf(world, rows));
  expect(await alertNow(world, alert)).toMatchObject(form);
});
Given("alerts have a sound, and may play together", async (world: World) => {
  // Each has one, as it comes: its theme's own.
  await (await world.client()).request("queues.saveSettings", { settings: { modes: { alerts: "together" } } });
  await world.overlay.ready();
});

for (const Is of [Given, Then])
  Is("the {alert} alert is {switch}", async (world: World, alert: Alert, on: boolean) => {
    const client = await world.client();
    if (Is === Given) await client.request("alerts.setEnabled", { id: STARTER_ALERT_IDS[alert], enabled: on });
    expect((await client.request("alerts.get", { id: STARTER_ALERT_IDS[alert] })).enabled).toBe(on);
  });

// ------------------------------------------------------------ an alert happens

/** How a viewer sets each off, when the story doesn't say more. Another part says its own: a donation. */
type SetsOff = (world: World, who: Person) => Promise<void>;
const byWhat = new Map<Alert, SetsOff>([
  ["follow", (world, who) => world.happens("channel.follow", { ...account(who), followed_at: new Date(world.time.now()).toISOString() })],
  ["subscription", (world, who) => world.happens("channel.subscribe", { ...account(who), tier: "1000", is_gift: false, is_free_trial: false })],
  ["resub", (world, who) => resubscribes(world, who, 6)],
  ["gift", (world, who) => gifts(world, who, 1)],
  ["cheer", (world, who) => cheers(world, who, 100)],
  ["raid", (world, who) => raids(world, who, 42)],
  ["watch-streak", (world, who) => watches(world, who, 10)],
]);
const account = (who: Person): Record<string, string> => ({ user_id: who.id, user_login: who.login, user_name: who.name });
export const setsOff = (alert: Alert, by: SetsOff): void => void byWhat.set(alert, by);
export async function setOff(world: World, who: Person, alert: Alert): Promise<void> {
  const by = byWhat.get(alert);
  if (!by) throw new Error(`Say what sets off a ${inWords(alert)} alert, with setsOff (steps/shared/alerts.ts)`);
  await world.overlay.ready();
  await by(world, who);
}

// ------------------------------------------------------------ on stream, and waiting

export const lane = async (world: World): Promise<QueueLaneState> => {
  const { lanes } = await (await world.client()).request("queues.getState", {});
  return lanes.find(({ id }) => id === "alerts")!;
};
export const isAbout = (play: Play, who: Person | null, alert: Alert): boolean =>
  play.lane === "alerts" &&
  play.card?.alert === alert &&
  (who === null || shownAs(who).some((name) => [play.card?.values.user, play.variables.user].includes(name)));
/** One that plays an animation of mine has no card, and goes by its name. */
export const said = (plays: readonly Play[]): string =>
  some(
    plays.map((play) => {
      const { card, variables } = play;
      return `${card ? inWords(card.alert) : `"${nameOf(play)}"`}${variables.user ? ` (${variables.user})` : ""}`;
    }),
  );
export const alertsIn = (world: World): Play[] => world.overlay.since().filter(({ lane: of }) => of === "alerts");
const isWaiting = ({ queued }: QueueLaneState, who: Person | null, alert: Alert): boolean =>
  queued.some((one) => one.ruleId === STARTER_ALERT_IDS[alert] && (who === null || one.label.includes(who.name)));
/** Hundreds of them are no help to anybody. */
const some = (all: readonly string[]): string => [...all.slice(0, 20), ...(all.length > 20 ? [`and ${all.length - 20} more`] : [])].join(", ") || "none";
const waitingIn = ({ queued }: QueueLaneState): string => some(queued.map(({ label }) => label));
/** On stream at this moment. */
export const isShown = (world: World, who: Person | null, alert: Alert): boolean =>
  world.overlay.shows().some(({ play }) => play !== null && isAbout({ ...play, from: 0 }, who, alert));

/** An alert may have to wait for the gap after the one before it. */
const ITS_TURN = 5_000;
const plays = (world: World, who: Person | null, alert: Alert): Promise<void> =>
  world.time.sees(
    () => {
      const since = alertsIn(world);
      if (!since.some((play) => isAbout(play, who, alert)))
        throw new Error(
          `${who ? `${who.name}'s` : "The"} ${inWords(alert)} alert hasn't played. What has: ${said(since)}\n  On stream now:\n  ${world.overlay.inWords()}`,
        );
    },
    100,
    ITS_TURN,
  );
Then("{who}'s {alert} alert plays", plays);
Then("the test {alert} alert plays", async (world: World, alert: Alert) => {
  await plays(world, null, alert);
  expect(alertsIn(world).map(({ test }) => test)).toEqual([true]);
});
Then("the {alert} alert plays", (world: World, alert: Alert) => plays(world, null, alert));
/** Nor does it wait to: one behind another comes when that is over. What is paused or held says of itself what waits. */
async function doesntPlay(world: World, who: Person | null, alert: Alert): Promise<void> {
  await world.time.advance(1_000);
  expect(said(alertsIn(world).filter((play) => isAbout(play, who, alert)))).toBe("none");
  const now = await lane(world);
  if (now.paused || now.held) return;
  if (isWaiting(now, who, alert) || (who && (await before.get(alert)?.(world, who))))
    throw new Error(`${who ? `${who.name}'s` : "The"} ${inWords(alert)} alert hasn't played yet, but it waits for its turn. What waits: ${waitingIn(now)}`);
}
Then("{who}'s {alert} alert doesn't play", doesntPlay);
/** Half as long as it is: "Play a short version". */
for (const [words, short] of [
  ["{who}'s {alert} alert plays in its short version", true],
  ["{who}'s {alert} alert plays at its full length", false],
] as const)
  Then(words, async (world: World, who: Person, alert: Alert) => {
    await plays(world, who, alert);
    const play = alertsIn(world).find((one) => isAbout(one, who, alert))!;
    const own = (play.document ?? builtInAnimation(play.animation))!.durationMs;
    expect({ seconds: Math.round((play.durationMs ?? own) / 100) / 10 }).toEqual({ seconds: Math.round(own / (short ? 200 : 100)) / 10 });
  });
Then("no alert plays", async (world: World) => {
  // Longer than any takes to come.
  await world.time.advance(1_000);
  expect(said(alertsIn(world))).toBe("none");
});
/** What a row says of an alert besides whose and which: its words on stream, and what it was sent. */
const ALSO: Record<string, (said: string, play: Play, words: string) => boolean> = {
  says: (said, _play, words) => words.includes(said),
  message: (said, _play, words) => words.includes(said),
  /** Who got a gifted sub. */
  to: (said, { variables }) => {
    const to = variables.recipient === "the community" ? "" : (variables.recipient ?? "");
    return said.split(" or ").some((one) => to === (one === "nobody" ? "" : one));
  },
  subs: (said, { variables }) => variables.count === said,
};
Then("the alerts play in this order:", async (world: World, { rows }: Under) => {
  const words = new Map<string, string>();
  const looks = (): Play[] => {
    for (const { play, words: said } of world.overlay.shows()) if (play) words.set(play.id, `${words.get(play.id) ?? ""}\n${said}`);
    return alertsIn(world);
  };
  const [first = {}] = rows;
  // A story of tests names nobody.
  const named = "who" in first;
  for (const heading of Object.keys(first))
    if (!["who", "alert", ...Object.keys(ALSO)].includes(heading)) throw new Error(`Say what "${heading}" of an alert is, in steps/shared/alerts.ts`);
  await world.time.sees(() => expect(looks().length).toBeGreaterThanOrEqual(rows.length), 250, rows.length * 30_000);
  // What the last of them says is there once it has come in.
  if ("says" in first || "message" in first)
    for (let i = 0; i < 8; i++) {
      await world.time.advance(250);
      looks();
    }
  const all = alertsIn(world);
  const inOrder = (all: readonly Play[]): { who: string; alert: string }[] =>
    all.map(({ card, variables }) => ({ who: named ? (card?.values.user ?? variables.user ?? "") : "", alert: inWords(card?.alert) }));
  const wanted = rows.map(({ who, alert = "" }) => ({ who: who ?? "", alert: inWords(alertCalled(alert)) }));
  expect(inOrder(all)).toEqual(wanted);
  for (const [i, row] of rows.entries())
    for (const [heading, said] of Object.entries(row)) {
      const play = all[i]!;
      if (ALSO[heading] && !ALSO[heading](said, play, words.get(play.id) ?? ""))
        throw new Error(
          `"${heading}" of ${row.who}'s ${row.alert} alert isn't "${said}". It has: ${JSON.stringify(play.variables)}\nIt says: ${words.get(play.id) ?? "nothing"}`,
        );
    }
  // And no more of them, once the last has had its time. What is paused or held doesn't come by itself.
  const { paused, held } = await lane(world);
  if (paused || held) return;
  await allPlayed(world);
  expect(inOrder(alertsIn(world))).toEqual(wanted);
});

const isPlaying = (world: World, who: Person | null, alert: Alert): Promise<void> =>
  world.time.sees(
    () => {
      if (!isShown(world, who, alert)) throw new Error(`On stream now:\n  ${world.overlay.inWords()}`);
    },
    100,
    1_000,
  );
Given("{who}'s {alert} alert is playing", async (world: World, who: Person, alert: Alert) => {
  await setOff(world, who, alert);
  await isPlaying(world, who, alert);
});
Then("{who}'s {alert} alert is playing", isPlaying);
Then("the {alert} alert is playing", (world: World, alert: Alert) => isPlaying(world, null, alert));
Given("{who}'s {alert} alert is waiting", async (world: World, who: Person, alert: Alert) => {
  await setOff(world, who, alert);
  await waits(world, who, alert);
});
/** One of another part's that waits before it is in the queue: a donation that came late. */
type Waits = (world: World, who: Person) => Promise<boolean>;
const before = new Map<Alert, Waits>();
export const alsoWaits = (alert: Alert, waits: Waits): void => void before.set(alert, waits);
async function waits(world: World, who: Person | null, alert: Alert): Promise<void> {
  await world.time.settle();
  const now = await lane(world);
  if (!isWaiting(now, who, alert) && !(who && (await before.get(alert)?.(world, who))))
    throw new Error(`${who ? `${who.name}'s` : "The"} ${inWords(alert)} alert isn't waiting. What is: ${waitingIn(now)}`);
}
Then("{who}'s {alert} alert is waiting", waits);
Then("{who}'s {alert} alert isn't waiting", async (world: World, who: Person, alert: Alert) => {
  await world.time.settle();
  expect(isWaiting(await lane(world), who, alert)).toBe(false);
});
Then("the {alert} alert is waiting", (world: World, alert: Alert) => waits(world, null, alert));
Given("{int} alert(s) is/are waiting", async (world: World, count: number) => {
  await world.overlay.ready();
  const { running, paused, held } = await lane(world);
  // One that has its turn, for them to wait behind.
  if (running.length === 0 && !paused && !held) await cheers(world, PEOPLE.VipVera!, 100);
  for (let i = 0; i < count; i++) await cheers(world, PEOPLE.VipVera!, 100 + i);
  expect((await lane(world)).queued).toHaveLength(count);
});
Then("{int} alert(s) is/are waiting", async (world: World, count: number) => {
  await world.time.settle();
  const now = await lane(world);
  if (now.queued.length !== count) throw new Error(`${now.queued.length} are waiting: ${waitingIn(now)}`);
});

/** The gap after the last one is over as well, so that the next has nothing to wait for. */
export async function allPlayed(world: World): Promise<void> {
  const settings = await (await world.client()).request("queues.getSettings", {});
  let last = world.time.now();
  await world.time.sees(
    async () => {
      const { running, queued, paused, held } = await lane(world);
      if ((paused || held) && running.length === 0 && queued.length > 0) throw new Error(`They never play: alerts are ${paused ? "paused" : "held"}`);
      if (running.length > 0 || queued.length > 0) last = world.time.now();
      expect({ playing: running.map(({ label }) => label), waiting: waitingIn({ queued } as QueueLaneState) }).toEqual({ playing: [], waiting: "none" });
      expect(world.time.now() - last).toBeGreaterThanOrEqual(settings.alertGapMs);
    },
    500,
    10 * 60_000,
  );
}
When("all the alerts have played", allPlayed);

// ------------------------------------------------------------ held, paused and let go

type Doing = "playing" | "paused" | "held";
word<Doing>("doing", { playing: "playing", paused: "paused", held: "held" });
Given("alerts are {doing}", async (world: World, doing: Doing) => {
  await world.overlay.ready();
  const client = await world.client();
  if (doing === "playing") {
    await client.request("queues.resume", { lane: "alerts" });
    await client.request("queues.release", { lane: "alerts", mode: "play" });
  } else await client.request(doing === "paused" ? "queues.pause" : "queues.hold", { lane: "alerts" });
  await world.time.settle();
});
Then("alerts are {doing}", async (world: World, doing: Doing) => {
  await world.time.settle();
  const { paused, held } = await lane(world);
  expect(held ? "held" : paused ? "paused" : "playing").toBe(doing);
});
/** However they were stopped. Held ones come back one by one: catching up is said in its own words. */
When("I let alerts play again", async (world: World) => {
  const { held, paused } = await lane(world);
  if (!held && !paused) throw new Error("Alerts play already");
  await world.does(async (client) => {
    if (paused) await client.request("queues.resume", { lane: "alerts" });
    return held ? client.request("queues.release", { lane: "alerts", mode: "play" }) : undefined;
  });
});

// ------------------------------------------------------------ animations, an alert's or any other

export const nameOf = ({ document, animation }: Play): string => (document ?? builtInAnimation(animation))?.name ?? animation;
type Plays = readonly Play[];
/** A theme's own says whose it is, before its name: "Marquee · Big win". */
const isCalled = (is: string, name: string): boolean => is === name || is.endsWith(` · ${name}`);
const timesPlayed = (plays: Plays, name: string): number => plays.filter((play) => isCalled(nameOf(play), name)).length;
const whatPlayed = (plays: Plays): string => plays.map(nameOf).join(", ") || "none";
Given("I have the animation {string}", async (world: World, name: string) => {
  await animationCalled(world, name);
  // The next one I have is newer.
  await world.time.advance(1_000);
});
When("I make the animation {string}", (world: World, name: string) => animationCalled(world, name));
When("the animation {string} finishes", async (world: World, name: string) => {
  const isOn = (): boolean => world.overlay.shows().some(({ play }) => play !== null && isCalled(nameOf({ ...play, from: 0 }), name));
  if (!isOn()) throw new Error(`"${name}" isn't playing. On stream now:\n  ${world.overlay.inWords()}`);
  await world.time.sees(() => expect(isOn()).toBe(false), 100, 60_000);
});
Then("the animation {string} plays", (world: World, name: string) =>
  world.time.sees(
    () => {
      const now = world.overlay.since();
      if (timesPlayed(now, name) === 0) throw new Error(`"${name}" hasn't played. What has: ${whatPlayed(now)}`);
    },
    100,
    ITS_TURN,
  ),
);
/** In the whole story. By what I did last is "plays". */
Then("the animation {string} plays {int} time(s)", async (world: World, name: string, count: number) => {
  const is = (): void => {
    const { plays } = world.overlay;
    if (timesPlayed(plays, name) !== count) throw new Error(`"${name}" has played ${timesPlayed(plays, name)} times. What has: ${whatPlayed(plays)}`);
  };
  await world.time.sees(is, 100, count > 0 ? ITS_TURN * count : 100);
  // And not once more.
  await world.time.advance(1_000);
  is();
});
Then("the animation {string} doesn't play", async (world: World, name: string) => {
  await world.time.advance(1_000);
  const now = world.overlay.since();
  if (timesPlayed(now, name) > 0) throw new Error(`"${name}" has played. What has: ${whatPlayed(now)}`);
});

// ------------------------------------------------------------ tests and replays

/** From another list than the dashboard's: a service's own page has its donations. False: not from there. */
type Replays = (world: World, who: Person) => Promise<boolean>;
const fromElsewhere = new Map<Alert, Replays>();
export const alsoReplays = (alert: Alert, replays: Replays): void => void fromElsewhere.set(alert, replays);
/** "Replay" beside it. Without a name, the last one there was. */
async function replays(world: World, who: Person | null, alert: Alert): Promise<void> {
  if (who && (await fromElsewhere.get(alert)?.(world, who))) return;
  const { recent } = await lane(world);
  const it = recent.find((one) => one.ruleId === STARTER_ALERT_IDS[alert] && (who === null || one.label.includes(who.name)));
  if (!it)
    throw new Error(
      `${who ? `${who.name}'s` : "The"} ${inWords(alert)} alert can't be replayed. What can: ${recent.map(({ label }) => label).join(", ") || "none"}`,
    );
  await world.does((client) => client.request("queues.replay", { jobId: it.jobId }));
}
When("I replay {who}'s {alert} alert", replays);
When("I replay the {alert} alert", (world: World, alert: Alert) => replays(world, null, alert));

/** A test of one, as "Test" beside it does. */
export const tests = (world: World, alert: Alert): Promise<void> => world.does((client) => client.request("alerts.test", { id: STARTER_ALERT_IDS[alert] }));
/** From the dashboard's Test menu, or the page of whatever needs one: it is an event, and an alert that is off doesn't play for it. */
When("I send/sent a test {alert}", (world: World, alert: Alert) => {
  const kind = TEST_ALERT_KINDS.find((one) => one === inWords(alert).replaceAll(" ", "-"));
  return kind ? world.does((client) => client.request("alerts.test", { kind })) : tests(world, alert);
});
When("I test the {alert} alert", tests);
When("I turn {switch} the {alert} alert", (world: World, on: boolean, alert: Alert) =>
  world.does((client) => client.request("alerts.setEnabled", { id: STARTER_ALERT_IDS[alert], enabled: on })),
);

/** Is this person's alert having its turn now? */
async function isRunning(world: World, who: Person, alert: Alert): Promise<boolean> {
  const { lanes } = await (await world.client()).request("queues.getState", {});
  const { label } = ALERT_TYPES.find(({ key }) => key === alert)!;
  const running = lanes.flatMap((lane) => lane.running);
  return running.some((one) => one.ruleId === STARTER_ALERT_IDS[alert] && one.label === `${label} alert · ${who.name}`);
}
Then("the {alert} alert doesn't play", (world: World, alert: Alert) => doesntPlay(world, null, alert));
When("the {alert} alert finishes", async (world: World, alert: Alert) => {
  if (!isShown(world, null, alert)) throw new Error(`No ${inWords(alert)} alert is playing. On stream now:\n  ${world.overlay.inWords()}`);
  await world.time.sees(() => expect(isShown(world, null, alert)).toBe(false), 100, 60_000);
});
const finishes = async (world: World, who: Person, alert: Alert): Promise<void> => {
  // It may have others before it.
  await world.time.sees(
    async () => {
      if (!(await isRunning(world, who, alert))) throw new Error(`No ${alert} alert of ${who.name}'s is playing`);
    },
    100,
    60_000,
  );
  // Alerts are a few seconds long; the music comes back within one more, which is for what comes after to say.
  await world.time.sees(async () => expect(await isRunning(world, who, alert)).toBe(false), 100, 60_000);
};
When("{who}'s {alert} alert finishes", finishes);

/** One by the name it has on the Alerts page: "Power-up", "Twitch's own reward". */
export const byItsName = (name: string): Alert => {
  const found = ALERT_TYPES.find(({ label }) => label === name);
  if (!found) throw new Error(`There is no alert "${name}". There are: ${ALERT_TYPES.map(({ label }) => label).join(" · ")}`);
  return found.key;
};
When("I test the alert {string}", (world: World, name: string) => tests(world, byItsName(name)));
When("I test the alert {string} with a streak of {int}", (world: World, name: string, streak: number) =>
  world.does((client) => client.request("alerts.test", { id: STARTER_ALERT_IDS[byItsName(name)], sample: { streak } })),
);
When("I set {string} of the alert {string} to {string}", async (world: World, what: string, name: string, words: string) => {
  if (what !== "First line") throw new Error(`Say what "${what}" of an alert is, in steps/shared/alerts.ts`);
  await world.does((client) => client.request("alerts.save", { alert: { id: STARTER_ALERT_IDS[byItsName(name)], mainLine: words } }));
});
Given("the alert {string} is {switch}", async (world: World, name: string, on: boolean) => {
  await (await world.client()).request("alerts.setEnabled", { id: STARTER_ALERT_IDS[byItsName(name)], enabled: on });
});
When("{who}'s {string} alert finishes", (world: World, who: Person, name: string) => finishes(world, who, byItsName(name)));
Then("{who}'s {string} alert plays", (world: World, who: Person, name: string) => plays(world, who, byItsName(name)));
Then("{who}'s {string} alert plays, with:", async (world: World, who: Person, name: string, { rows }: Under) => {
  const alert = byItsName(name);
  await isPlaying(world, who, alert);
  const says = world.overlay.shows().flatMap(({ play, words }) => (play !== null && isAbout({ ...play, from: 0 }, who, alert) ? words : []));
  for (const { words = "" } of rows) expect(says.join(" ")).toContain(words);
});

Then("the size that plays is {string}", async (world: World, size: string) => {
  if (size === "nothing") {
    await world.time.advance(1_000);
    expect(said(alertsIn(world))).toBe("none");
    return;
  }
  await world.time.sees(() => expect(alertsIn(world)).toHaveLength(1), 100, 5_000);
  const { alert, variation } = alertsIn(world)[0]!.card!;
  const key = ALERT_TYPES.find(({ key }) => key === alert)!.key;
  const { variations } = await alertNow(world, key);
  const it = variations.find(({ number }) => number === variation);
  const played = variation === null ? "the main alert" : it;
  if (variation !== null && !it) throw new Error(`The ${inWords(key)} alert has no size ${variation}`);
  expect(played).toEqual(size === "the main alert" ? size : expect.objectContaining(sizeOf(size)));
});
