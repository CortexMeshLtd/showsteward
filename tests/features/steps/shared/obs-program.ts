/** OBS as a program: opened, closed, asked to close and started by ShowSteward, its version, its password and its own settings. */
import { expect } from "vitest";
import { filesWith } from "../../run/its-files.js";
import type { How } from "../../run/obs-program.js";
import { at, Given, shape, Then, When } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { becomes } from "./stream.js";

shape("version", /\d+\.\d+\.\d+/, (said) => said);

const state = async (world: World) => (await world.client()).request("obs.getState", {});

/** What the OBS page and setup say of the connection, and of what they are doing about it. */
alsoTold(async (world) => {
  if (world.part !== "obs") return [];
  const client = await world.client();
  let switching = await client.request("obs.getServerSwitch", {});
  // Under way, it looks at OBS twice a second.
  if (!["idle", "done", "failed"].includes(switching.stage)) await world.time.advance(1_500);
  switching = await client.request("obs.getServerSwitch", {});
  return [(await state(world)).problem?.message, switching.message];
});

// ------------------------------------------------------------ whether it is connected

const connected = (world: World): Promise<void> =>
  world.time.sees(
    async () => {
      const { status, problem } = await state(world);
      if (status !== "connected") throw new Error(`OBS isn't connected: ${problem?.message ?? status}`);
    },
    250,
    60_000,
  );
Then("OBS {is} connected", async (world: World, is: boolean) => {
  if (is) return connected(world);
  await world.time.settle();
  expect({ OBS: (await state(world)).status }).not.toEqual({ OBS: "connected" });
});
When("ShowSteward tries to connect", async (world: World) => {
  await world.does((client) => client.request("obs.retry", {}));
  await world.moment();
});
const since = (world: World): Promise<number | null> => state(world).then(({ connectedAt }) => connectedAt ?? null);
Given("OBS has been connected since {string}", async (world: World, when: string) => {
  await becomes(world, when);
  await world.obs.opens();
});
Then("OBS has been connected since {string}", async (world: World, when: string) => {
  await connected(world);
  const at = await since(world);
  expect(at === null ? null : new Date(at).toTimeString().slice(0, 5)).toBe(when);
});
When("I remove ShowSteward from OBS's list of connected programs", (world: World) => world.obs.does((obs) => obs.kick()));

// ------------------------------------------------------------ how it is

/** It is open before ShowSteward is, or has been seen to be. */
const isMute = async (world: World): Promise<void> => {
  world.obs.spokenOf = true;
  world.obs.program.isOpenAndMute();
  if (world.isRunning) await world.time.advance(2_000);
};
Given("OBS is open with its WebSocket server off", (world: World) => {
  world.obs.program.saves({ server_enabled: false });
  return isMute(world);
});
Given("OBS opened before its WebSocket server was on", isMute);
Given("OBS is closed with its WebSocket server off", (world: World) => {
  world.obs.spokenOf = true;
  world.obs.program.saves({ server_enabled: false });
});
Given("OBS isn't on this PC", (world: World) => {
  world.obs.spokenOf = true;
  world.obs.program.isInstalled = false;
  world.obs.program.forgetsSettings();
});
Given("another program has taken OBS's port {int}", (world: World, port: number) => {
  expect(world.obs.it.port).toBe(port);
  world.obs.it.portHeldBy = "other";
  return isMute(world);
});
Given("OBS no longer loads ShowSteward's pages", async (world: World) => {
  await world.overlay.ready();
  world.obs.program.closesWhenAsked = true;
  await world.overlay.goesBlank();
});
Given("OBS is open with {int} scenes", async (world: World, count: number) => {
  await world.obs.scenes(Array.from({ length: count }, (_, i) => ({ scene: `Scene ${i + 1}`, sources: [] })));
});
Given("OBS has no microphone", async (world: World) => {
  // It was never there.
  await world.obs.closes();
  const { it } = world.obs;
  it.inputs = it.inputs.filter(({ name }) => !it.micNames.includes(name));
  it.micNames = [];
  await world.obs.opens();
});
Given("the source {string} isn't in the scene on air", (world: World, source: string) => world.obs.isOnlyIn(source, "Elsewhere"));
When("I put OBS on this PC and open it", async (world: World) => {
  const { program } = world.obs;
  program.isInstalled = true;
  // A new OBS has its server off.
  program.saves({ server_enabled: false });
  program.isOpenAndMute();
  await world.time.advance(5_000);
});
Given("OBS {version} is open", async (world: World, version: string) => {
  if (world.obs.it.running) await world.obs.closes();
  world.obs.it.obsVersion = version;
  await world.obs.opens();
  // One that is too old is never connected to.
  if (parseInt(version) < 32) await world.time.sees(async () => expect((await state(world)).problem?.code).toBe("too-old"));
});
When("OBS is updated to {version}", async (world: World, version: string) => {
  const { program, it } = world.obs;
  // Its installer has me close it, and opens it again.
  await world.obs.closes();
  it.obsVersion = version;
  await world.obs.does(() => program.opens());
  await world.time.advance(10_000);
});
const HOW: Record<string, How> = {
  "running as administrator": "administrator",
  "in the notification area by the clock": "tray",
  "open with its Settings window": "settings window",
};
for (const [words, how] of Object.entries(HOW)) Given(`OBS is ${words}`, (world: World) => void (world.obs.program.how = how));
Given("OBS has a projector open on top", (world: World) => void (world.obs.program.how = "projector"));
When("only the projector closes", (world: World) => void (world.obs.program.how = "usual"));
Given("two OBS are open", (world: World) => void (world.obs.program.areTwo = true));

const profileIs = async (world: World, name: string): Promise<void> => {
  const { program, it } = world.obs;
  if (!program.isOpen) await world.obs.opens();
  program.args = ["--profile", name];
  it.profile = name;
};
Given("OBS has the profile {string} open", profileIs);
Then("OBS has the profile {string} open", (world: World, name: string) =>
  world.time.sees(() => expect({ open: world.obs.program.isOpen, profile: world.obs.it.profile }).toEqual({ open: true, profile: name }), 250, 30_000),
);

// ------------------------------------------------------------ closing and starting

Then("OBS closes", async (world: World) => {
  const { program } = world.obs;
  await world.time.sees(() => expect(program.asked).toBeGreaterThan(0), 250, 5_000);
  // Nothing in it has to be saved first.
  if (program.isOpen && program.started.length === 0) await world.obs.closes();
});
Then("OBS isn't asked to close", async (world: World) => {
  await world.time.settle();
  expect(world.obs.program.asked).toBe(0);
});
Then("OBS was asked to close {int} times", (world: World, times: number) => expect(world.obs.program.asked).toBe(times));
Then("OBS opens", (world: World) =>
  world.time.sees(() => expect({ started: world.obs.program.started.length, open: world.obs.program.isOpen }).toEqual({ started: 1, open: true }), 250, 30_000),
);
Then("OBS stays open", async (world: World) => {
  await world.time.advance(5_000);
  expect({ started: world.obs.program.started.length, open: world.obs.program.isOpen }).toEqual({ started: 0, open: true });
});
Given("OBS will be started, but never open", (world: World) => void (world.obs.program.willBe = "not open"));
Given("OBS will open again, but not answer ShowSteward", (world: World) => void (world.obs.program.willBe = "open and mute"));
When("OBS opens and answers", async (world: World) => {
  const { program } = world.obs;
  if (program.isOpen) await world.obs.closes();
  await world.obs.opens();
});

// ------------------------------------------------------------ its own settings

for (const Does of [Given, When])
  Does("OBS's own settings have the password {string}", (world: World, password: string) =>
    world.obs.program.saves({ auth_required: true, server_password: password }),
  );
Given("OBS's password {string} isn't in its own settings", (world: World, password: string) => {
  world.obs.program.forgetsSettings();
  world.obs.it.password = password;
});
When("OBS's password changes to {string}", (world: World, password: string) =>
  world.obs.does((obs) => {
    obs.password = password;
    obs.drop();
  }),
);
When("I type the OBS password {string}", async (world: World, password: string) => {
  await world.does((client) => client.request("obs.configure", { password }));
  await world.moment();
});
Given("OBS has no password for its WebSocket server", (world: World) => world.obs.program.saves({ auth_required: false, server_password: "" }));
Then("OBS has a new password of 24 letters and numbers", (world: World) => {
  const settings = world.obs.program.settings();
  expect(settings).toMatchObject({ auth_required: true, server_password: expect.stringMatching(/^[A-Za-z0-9]{24}$/) as unknown });
});
Given("OBS's WebSocket settings can't be read", (world: World) => world.obs.program.damagesSettings());
Given("OBS's settings can't be saved", (world: World) => void (world.obs.program.cannotSave = true));
Then("OBS's WebSocket server is {switch}", (world: World, on: boolean) =>
  world.time.sees(() => expect({ on: world.obs.program.settings()?.server_enabled }).toEqual({ on }), 250, 30_000),
);
Then("OBS's settings are as they were", async (world: World) => {
  await world.time.advance(5_000);
  expect(world.obs.program.changed()).toEqual([]);
});
Then("nothing has changed in OBS's settings", async (world: World) => {
  await world.time.settle();
  expect(world.obs.program.changed()).toEqual([]);
});
Then("only the WebSocket server has changed in OBS's settings", async (world: World) => {
  await world.time.settle();
  const changed = world.obs.program.changed();
  expect(changed).toContain("server_enabled");
  expect(changed.filter((one) => !["server_enabled", "auth_required", "server_password"].includes(one))).toEqual([]);
});

// ------------------------------------------------------------ what ShowSteward keeps to itself

/** All that it answers a page about OBS, Diagnostics and what has happened. */
const showsMe = async (world: World): Promise<string> => {
  const client = await world.client();
  const said = await Promise.all([
    client.request("obs.getState", {}),
    client.request("obs.getInstall", {}),
    client.request("obs.getServerSwitch", {}),
    client.request("obs.getServerGuide", {}),
    client.request("diagnostics.getHealth", {}),
    client.request("activity.get", {}),
  ]);
  return JSON.stringify([said, world.answered]);
};
Then("ShowSteward never shows me {string}", async (world: World, words: string) => expect(await showsMe(world)).not.toContain(words));
Then("ShowSteward never shows me OBS's password, nor writes it in its log", async (world: World) => {
  const password = world.obs.program.settings()?.server_password ?? "";
  expect(password).not.toBe("");
  expect(await showsMe(world)).not.toContain(password);
  expect(await filesWith(world, password)).toEqual([]);
});

// ------------------------------------------------------------ Diagnostics, where there is no page

const reasons = async (world: World): Promise<string[]> => {
  await world.time.settle();
  return (await (await world.client()).request("diagnostics.getHealth", {})).checks.map(({ name, state, reason }) =>
    reason === "Working" ? `${name}: ${state}` : reason,
  );
};
const Core = at("core");
Then("Diagnostics says {string}", async (world: World, words: string) => {
  const said = await reasons(world);
  if (!said.some((one) => one.includes(words))) throw new Error(`Diagnostics says:\n  ${said.join("\n  ")}`);
});
Core.Then("Diagnostics says nothing about my version of OBS", async (world: World) => {
  expect((await reasons(world)).filter((one) => /You (?:are on|have) OBS|[Uu]pdating/.test(one))).toEqual([]);
});
