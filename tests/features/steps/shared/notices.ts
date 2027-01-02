/** What ShowSteward tells me by itself: in the app, by Windows and with a sound (run/notices-world.ts), and which of it I have chosen. */
import { expect } from "vitest";
import { NOTICE_EVENTS, type NotificationPrefs } from "../../../../packages/protocol/src/index.js";
import type { Money } from "../../run/donations-world.js";
import { aSwitch } from "../../run/by-name.js";
import { at, Given, Then, When } from "../../run/steps.js";
import { alsoTold, isTold, toldAfter } from "../../run/telling.js";
import { noticeCalled } from "../../run/notices-world.js";
import type { World } from "../../run/world.js";
import { isLost } from "./connections.js";

const Core = at("core");
const Page = at("screen");

/** A raid's message waits this long, to say what its alert is doing; and that of an alert held for me, for others held with it. What OBS does is told once a second. */
const RAID_WAITS = 250;
const OBS_WAITS = 1_000;
/** Everything the app has told me by itself since I last did something. */
const aMoment = async (world: World): Promise<void> => {
  if (world.isRunning) await world.time.advance(world.obs.spokenOf ? OBS_WAITS : RAID_WAITS);
};
const inTheApp = async (world: World): Promise<{ title: string; text: string }[]> => {
  await aMoment(world);
  return world.isRunning ? world.notices.inTheApp() : [];
};
toldAfter(aMoment);
alsoTold((world) => Promise.resolve(world.isRunning ? world.notices.inTheApp().flatMap(({ title, text }) => [title, text]) : []));

/** The same one can come in the app and by Windows: that is still once. */
Core.Then("I am told {string} {int} time(s)", async (world: World, words: string, times: number) => {
  await world.time.settle();
  const said = await isTold(world);
  const ways = [(await inTheApp(world)).flatMap(({ title, text }) => [title, text]), world.tray.messages].map(
    (all) => all.filter((one) => one.includes(words)).length,
  );
  const often = Math.max(...ways) || said.filter((one) => one.includes(words)).length;
  expect({ [words]: often, said }).toEqual({ [words]: times, said });
});
Page.Then("I am told {string} {int} time(s)", async (world: World, words: string, times: number) => {
  await world.time.settle();
  const all = await (world.windows.at("dashboard") ?? world.windows.front()).toasts();
  expect({ [words]: all.filter((one) => one.includes(words)).length, all }).toEqual({ [words]: times, all });
});
Core.Then("I am told only {string}", async (world: World, words: string) => expect((await inTheApp(world)).map(({ title }) => title)).toEqual([words]));

// ------------------------------------------------------------ by Windows, while no window of ShowSteward is open

Then("Windows tells me {string}", async (world: World, words: string) => {
  await world.time.settle();
  expect(world.tray.messages).toContain(words);
  world.tray.theMessage = words;
});
Then("no sound plays on any device", async (world: World) => {
  await world.time.settle();
  expect(world.notices.voice).toBeNull();
});
const theMessage = ({ tray }: World): string => {
  if (tray.theMessage === null) throw new Error('Say which message it is first, with "Windows tells me"');
  return tray.theMessage;
};
Then("the message is gone from Windows' notification centre", async (world: World) => {
  await world.time.settle();
  expect(world.tray.centre).not.toContain(theMessage(world));
});
Then("the message is still in Windows' notification centre", async (world: World) => {
  await world.time.settle();
  expect(world.tray.centre).toContain(theMessage(world));
});
Then("Windows tells me nothing", async (world: World) => {
  await world.time.settle();
  expect(world.tray.messages).toEqual([]);
});
/**
 * What the window code says of its windows, where there is none. With none open it stays for the hotkeys: ShowSteward ends
 * one that has nothing to stay for, and here that would be this very program.
 */
Core.Given("the dashboard is open", async (world: World) =>
  (await world.client()).request("app.reportWindows", { pid: process.pid, dashboard: true, studio: false, hotkeys: false }),
);
Core.When("I close every window of ShowSteward", async (world: World) => {
  await (await world.client()).request("app.reportWindows", { pid: process.pid, dashboard: false, studio: false, hotkeys: true });
  await world.time.settle();
});

// ------------------------------------------------------------ with a sound, on this computer

Page.Then("I hear the sound of {string}", async (world: World, name: string) => {
  await world.time.advance(RAID_WAITS);
  const event = noticeCalled(name);
  expect(world.notices.now.filter((notice) => notice.sound).map((notice) => notice.event)).toContain(event);
  expect(await world.windows.chimes(), "how often it sounded").toBe(1);
});
Page.Then("I am told nothing", async (world: World) => {
  await world.time.settle();
  expect(await (world.windows.at("dashboard") ?? world.windows.front()).toasts()).toEqual([]);
});
/** One in the corner: Activity goes on saying what happened. */
for (const [words, there] of [
  ["the message {string} is there", true],
  ["the message {string} is gone", false],
] as const)
  Page.Then(words, async (world: World, title: string) => {
    await world.time.settle();
    expect({ [title]: (await world.windows.at("dashboard")!.toasts()).some((one) => one.includes(title)) }).toEqual({ [title]: there });
  });
Page.Then("nothing in the corner says {string}", async (world: World, words: string) =>
  expect((await world.windows.front().toasts()).filter((one) => one.includes(words))).toEqual([]),
);
Page.Then("I am not told {string}", async (world: World, words: string) => {
  await world.time.settle();
  expect((await world.windows.at("dashboard")!.everTold()).filter((one) => one.includes(words))).toEqual([]);
});
Page.Given("the dashboard says {string}", async (world: World, words: string) => {
  const dashboard = await world.windows.show("dashboard");
  for (const [of, title] of [
    ["Twitch", "Lost the connection to Twitch"],
    ["OBS", "Lost the connection to OBS"],
  ] as const)
    if (title === words) await isLost(world, of);
  await dashboard.says(words);
});
Page.When("I take/took the {panel} panel off my dashboard", async (world: World, name: string) => {
  const dashboard = await world.windows.show("dashboard");
  await dashboard.press("Edit layout");
  await dashboard.press(`${name} panel options`);
  await dashboard.press("Remove from the dashboard");
  await dashboard.press("Done");
});

// ------------------------------------------------------------ which of it I want

const prefs = async (world: World): Promise<NotificationPrefs> =>
  (await (await world.client()).request("settings.get", { area: "notifications" })).value as NotificationPrefs;
const setAll = (world: World, to: (prefs: NotificationPrefs) => NotificationPrefs): Promise<void> => world.notices.change(to);
aSwitch(
  "Quiet while live",
  async (client) => ((await client.request("settings.get", { area: "notifications" })).value as NotificationPrefs).quietWhileLive,
  async (client, quietWhileLive) => {
    const { value } = await client.request("settings.get", { area: "notifications" });
    return client.request("settings.set", { area: "notifications", value: { ...(value as NotificationPrefs), quietWhileLive } });
  },
);
aSwitch(
  "Update ready",
  async (client) => ((await client.request("settings.get", { area: "notifications" })).value as NotificationPrefs).events.update.app,
  async (client, app) => {
    const value = (await client.request("settings.get", { area: "notifications" })).value as NotificationPrefs;
    return client.request("settings.set", { area: "notifications", value: { ...value, events: { ...value.events, update: { ...value.events.update, app } } } });
  },
);
Given("every kind of message is on", async (world: World) => {
  await setAll(world, (all) => ({
    ...all,
    events: Object.fromEntries(NOTICE_EVENTS.map((event) => [event, { ...all.events[event], app: true }])) as NotificationPrefs["events"],
  }));
  expect(Object.values((await prefs(world)).events).every(({ app }) => app)).toBe(true);
});

// ------------------------------------------------------------ money that comes to me

When("{donor} commissions/commissioned me for {money} on Ko-fi", async (world: World, { name }: { name: string }, money: Money) => {
  // Somebody without a name: Ko-fi says it is private.
  world.donations.asksPrivacy("kofi", name);
  await world.donations.pays("kofi", { name, money, buys: { kind: "commission" } });
});
