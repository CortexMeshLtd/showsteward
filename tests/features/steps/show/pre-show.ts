/** The pre-show check, seen from my show: what it looks at, my microphone in OBS, my reminders, and its lines' own buttons. */
import { expect } from "vitest";
import { PRESHOW_KINDS, type PreshowKind, type PreshowLine, type PreshowSettings, type PreshowState } from "../../../../packages/protocol/src/index.js";
import { checkLook } from "../../../../apps/desktop/src/renderer/preshow/preshow-format.js";
import { aSwitch, buttonWhile, setting } from "../../run/by-name.js";
import { heardNow } from "../../run/hearing.js";
import { actionStep } from "../../run/rules-world.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { aPartDoes, changeShow, haveShow, pickShow, thing } from "../shared/my-show.js";
import { says } from "../shared/pre-show.js";

const Core = at("core");
const MINUTE = 60_000;

const state = async (world: World): Promise<PreshowState> => (await world.client()).request("preshow.get", {});
const lines = async (world: World): Promise<PreshowLine[]> => (await state(world)).check?.lines ?? [];
const save = async (world: World, change: (settings: PreshowSettings) => PreshowSettings): Promise<unknown> =>
  (await world.client()).request("preshow.saveSettings", { settings: change((await state(world)).settings) });

// ------------------------------------------------------------ its buttons, and what it looks at

/** The button beside one of its lines, for those that ShowSteward does itself. */
for (const label of [
  "Check it",
  "Try again",
  "Listen",
  "Listen again",
  "Unmute",
  "Resume",
  "Let them play",
  "Turn on",
  "Show it",
  "Put it there",
  "Put it in them",
  "Look again",
]) {
  const its = async (world: World): Promise<PreshowLine[]> => (await lines(world)).filter(({ fix }) => fix?.label === label && fix.do === "core");
  buttonWhile(
    label,
    // While a show runs, "Try again" is what the show says of its own problem.
    async (world) => (await its(world)).length > 0 && ((await (await world.client()).request("shows.get", {})).running?.problems.length ?? 0) === 0,
    async (world) => {
      const [line, ...more] = await its(world);
      if (more.length > 0) throw new Error(`"${label}" is beside: ${[line!, ...more].map(({ title }) => title).join(" · ")}`);
      return (await world.client()).request("preshow.fix", { line: line!.id });
    },
  );
}
buttonWhile(
  "Stop",
  async (world) => (await lines(world)).some(({ level }) => level === "waiting" || level === "listening"),
  async (world) => (await world.client()).request("preshow.stop", {}),
);

/** On its page in the Studio. */
const LOOKS_AT: Record<PreshowKind, string> = {
  obs: "OBS and your scenes",
  microphone: "Microphone",
  "stream-info": "Title and category",
  alerts: "Alerts and overlay",
  music: "Music",
  donations: "Donations",
};
// The microphone has a menu of that name as well: which one it is.
for (const kind of PRESHOW_KINDS.filter((one) => one !== "microphone"))
  aSwitch(
    LOOKS_AT[kind],
    async (client) => (await client.request("preshow.get", {})).settings.looksAt[kind],
    async (client, on) => {
      const { settings } = await client.request("preshow.get", {});
      return client.request("preshow.saveSettings", { settings: { ...settings, looksAt: { ...settings.looksAt, [kind]: on } } });
    },
  );
setting("Microphone", {
  get: async (world) => {
    const { settings, found } = await state(world);
    return settings.microphone ?? found ?? "";
  },
  set: (world, name) => save(world, (settings) => ({ ...settings, microphone: name })),
});

Core.Then("no other line is still waiting", async (world: World) =>
  expect((await lines(world)).filter(({ level }) => level === "waiting" || level === "listening").map(({ title }) => title)).toEqual([]),
);
Core.Then("the pre-show check asks to be done again", async (world: World) => {
  await world.time.settle();
  const { check, settings } = await state(world);
  const { kind, title } = checkLook(check, settings, world.time.now());
  expect({ kind, title }).toEqual({ kind: "idle", title: check ? "Check again?" : "Ready to check?" });
});
Core.Then("the pre-show check is listening to my microphone", async (world: World) => {
  await world.time.settle();
  expect((await lines(world)).filter(({ level }) => level === "listening").map(({ kind }) => kind)).toEqual(["microphone"]);
});
Core.Then("the pre-show check says nothing about {string}", async (world: World, what: string) => {
  const said = await says(world);
  expect(said.length).toBeGreaterThan(0);
  expect(said.filter((one) => one.toLowerCase().includes(what.toLowerCase()))).toEqual([]);
});
Core.Then("the pre-show check has no other line about OBS", async (world: World) => {
  await world.time.settle();
  const about = (await lines(world)).filter(({ title, detail }) => /\bOBS\b/.test(`${title} ${detail ?? ""}`)).map(({ title }) => title);
  expect(about).toHaveLength(1);
});
Core.Then("the pre-show check names {string} among what is fine", async (world: World, name: string) => {
  await world.time.settle();
  const fine = (await lines(world)).filter(({ level, title }) => level === "ok" && title.includes(name));
  if (fine.length !== 1) throw new Error(`It says:\n  ${(await says(world)).join("\n  ")}`);
});

// ------------------------------------------------------------ my microphone in OBS

const MIC = "Mic/Aux";
const IN_OBS: Record<string, (world: World) => unknown> = {
  "turned right down": (world) => world.obs.does((obs) => obs.setVolume(MIC, -50)),
  "set to Monitor Only": (world) => void (world.obs.source(MIC).monitorType = "OBS_MONITORING_TYPE_MONITOR_ONLY"),
  "not there at all": (world) => gone(world, MIC),
  "not the one I chose any more": async (world) => {
    another(world, "Headset");
    await save(world, (settings) => ({ ...settings, microphone: "Headset" }));
    gone(world, "Headset");
  },
  // A source of a scene of mine, and none of OBS's own.
  "only in another scene": (world) => {
    world.obs.it.micNames = [];
    world.obs.source(MIC).active = false;
  },
};
function gone(world: World, name: string): void {
  const { it } = world.obs;
  // Its camera has a sound of its own, and could be meant.
  it.inputs = it.inputs.filter((input) => input.name !== name && (name !== MIC || input.kind !== "dshow_input"));
  it.micNames = it.micNames.filter((one) => one !== name);
}
function another(world: World, name: string): void {
  world.obs.it.inputs.push({ ...world.obs.source(MIC), name, uuid: `${name}-in-obs` });
}
Given("my microphone in OBS is {string}", async (world: World, how: string) => {
  const is = IN_OBS[how];
  if (!is) throw new Error(`Say how a microphone in OBS is "${how}", in steps/show/pre-show.ts`);
  if (!world.obs.it.running) await world.obs.opens();
  world.obs.picksUp(() => 0.2);
  await is(world);
  await world.time.settle();
});
When("OBS gets a second microphone {string}, and neither is its own default", async (world: World, name: string) => {
  another(world, name);
  world.obs.it.micNames = [];
  await world.time.settle();
});

// ------------------------------------------------------------ my scenes, and the overlay in them

Given("OBS has stopped the page of {string}", async (world: World, source: string) => world.overlay.stopsPage(world.obs.named(source)));
Given("I have hidden the whole overlay", (world: World) => world.decks.phone.press("Hide or show the whole overlay"));
Given("alert sounds are muted", async (world: World) => {
  await world.overlay.ready();
  await (await world.client()).request("alertAudio.set", { muted: true });
});
Given("OBS also has the scene {string}, where the overlay is {string}", async (world: World, name: string, how: string) => {
  if (how !== "not there" && how !== "hidden") throw new Error(`Say how an overlay is "${how}" in a scene`);
  await world.obs.does((obs) => obs.addScene(name));
  if (how === "hidden") {
    await world.overlay.isInScenes([name]);
    await world.obs.does((obs) => obs.setItemShown(name, world.obs.named("ShowSteward Overlay"), false));
  }
  await world.time.advance(3_000);
});

aPartDoes("Unmute", (_world, input) => actionStep("obs.set-muted", { input, muted: false }));
/** The one that plays now, or is about to. */
Then("viewers can hear the alert", (world: World) =>
  world.time.sees(
    async () => {
      expect(world.overlay.plays.some(({ card }) => card)).toBe(true);
      expect((await heardNow(world, "viewers")).map(({ loud }) => loud > 0)).toEqual([true]);
    },
    100,
    3_000,
  ),
);

// ------------------------------------------------------------ my title

/** I was live with it, and that stream is over: a dropped one could come back for 10 minutes. */
export async function wasLiveWith(world: World, title: string): Promise<void> {
  const now = { ...world.stats.state };
  await world.changeChannel({ title });
  await world.goLive(60 * MINUTE);
  await world.time.advance(1_000);
  await world.goOffline();
  await world.time.leap(11 * MINUTE);
  await world.changeChannel({ title: now.title });
  // Its recap has been read since: "Your recap is ready" is about a stream that ended just now.
  const client = await world.client();
  const { ready } = await client.request("recaps.get", {});
  if (ready) await client.request("recaps.seen", { id: ready.id });
}
Given("my title on my last stream was {string}", wasLiveWith);
Given("my title is the same as on my last stream", (world: World) => wasLiveWith(world, world.stats.state.title));
Given("the first part of my show sets the title {string}", async (world: World, title: string) => {
  if (title === "") return;
  await haveShow(world, "Friday");
  await pickShow(world, "Friday");
  const sets = await thing(world, "Title", title);
  await changeShow(world, (show) => ({ ...show, parts: [{ id: "pt-first1", name: "Starting soon", minutes: null, movesOn: false, things: [sets] }] }));
  expect(world.answered).toEqual([]);
});

// ------------------------------------------------------------ the services I use

Given("Ko-fi wants me to connect it again", async (world: World) => {
  await world.donations.connect("kofi");
  const { relay } = await world.donations.fakes();
  relay.forgetReadKey(/\/k\/([a-f0-9]+)\./.exec(world.donations.kofi.link)![1]!);
  relay.drop();
  await world.time.sees(async () => expect((await world.donations.state("kofi")).status).toBe("needs-you"), 1_000, 5 * MINUTE);
});
Given("Twitch sends ShowSteward no events", async (world: World) => {
  await world.core();
  world.events.offline = true;
  world.events.drop();
  await world.time.advance(1_000);
});

// ------------------------------------------------------------ my reminders

const mine = async (world: World): Promise<{ reminder: string; ticked: string }[]> => {
  await world.time.settle();
  const { settings, ticked } = await state(world);
  return settings.reminders.map(({ id, text }) => ({ reminder: text, ticked: ticked.includes(id) ? "yes" : "no" }));
};
async function tick(world: World, wanted: (text: string) => boolean): Promise<void> {
  const { settings, ticked } = await state(world);
  for (const { id, text } of settings.reminders)
    if (ticked.includes(id) !== wanted(text)) await world.does((client) => client.request("preshow.tick", { id, on: wanted(text) }));
}
Given("my reminders are:", async (world: World, { rows }: Under) => {
  await save(world, (settings) => ({ ...settings, reminders: rows.map(({ reminder = "" }, i) => ({ id: `rm-remind${i}`, text: reminder })) }));
  await tick(world, (text) => rows.some((row) => row.reminder === text && row.ticked === "yes"));
});
const are = async (world: World, { rows }: Under): Promise<void> =>
  expect((await mine(world)).map((one) => Object.fromEntries(Object.keys(rows[0]!).map((key) => [key, one[key as keyof typeof one]])))).toEqual(rows);
Then("my reminders are:", are);
Core.Then("the dashboard's reminders are:", are);
When("I change the reminder {string} to {string}", async (world: World, from: string, to: string) => {
  expect((await mine(world)).map(({ reminder }) => reminder)).toContain(from);
  await world.does(() =>
    save(world, (settings) => ({ ...settings, reminders: settings.reminders.map((one) => (one.text === from ? { ...one, text: to } : one)) })),
  );
});
When("the reminder {string} is added in another window", async (world: World, text: string) => {
  await save(world, (settings) => ({ ...settings, reminders: [...settings.reminders, { id: "rm-another1", text }] }));
  await world.time.settle();
});
Given("every reminder is ticked", async (world: World) => {
  if ((await mine(world)).length === 0)
    await save(world, (settings) => ({
      ...settings,
      reminders: ["Feed the cat", "Fill the kettle"].map((text, i) => ({ id: `rm-remind${i}`, text })),
    }));
  await tick(world, () => true);
});
When("I tick every reminder", (world: World) => tick(world, () => true));
for (const [words, ticked] of [
  ["every reminder is ticked", "yes"],
  ["no reminder is ticked", "no"],
] as const)
  Then(words, async (world: World) => {
    // They go a moment after the 10 minutes in which a stream can come back.
    await world.time.advance(1_000);
    const all = await mine(world);
    expect(all.length).toBeGreaterThan(0);
    expect(all.map((one) => one.ticked)).toEqual(all.map(() => ticked));
  });
