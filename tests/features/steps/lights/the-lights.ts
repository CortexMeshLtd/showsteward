/** My lights themselves: how they are, what my bridge and my Home Assistant are sent, and what my rules can use of them. */
import path from "node:path";
import { expect } from "vitest";
import { createMemorySecretStore } from "../../../../packages/core/src/secrets/index.js";
import { bridgeLine, haCardLine, haChip, hueCardLine, hueChip } from "../../../../apps/desktop/src/renderer/lights/lights-format.js";
import { LIGHT_SWATCHES, type HueState } from "../../../../packages/protocol/src/index.js";
import { hexToRgb, hexToXy } from "../../../../packages/core/src/lights/index.js";
import { PRETEND_HA_CERTS, type FakeHaCall } from "../../../../packages/core/src/home-assistant/testing.js";
import { colourOf } from "../../run/lights-world.js";
import { OWN_CERTS } from "../../run/sites-cert.js";
import { secretsAre } from "../../run/secrets.js";
import { at, Given, justBefore, Then, When, word, type Under } from "../../run/steps.js";
import { alsoSays } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { standsFor } from "../shared/a-file.js";
import { backsUp, restoreBackup } from "../shared/backups.js";
import { becomes } from "../shared/stream.js";
import { lastSpokenOf } from "./rule-steps.js";

const Core = at("core");
type Home = "Philips Hue" | "Home Assistant";
word<Home>("home", { "Philips Hue": "Philips Hue", "Home Assistant": "Home Assistant" });

// ------------------------------------------------------------ how they are

/** A light as either service has it: a white by its warmth in kelvin, or one of the colours there are. */
interface Is {
  on: boolean;
  brightness: number;
  colour: string;
}
const WHITES: Record<string, number> = { "warm white": 2700, daylight: 5500 };
const HALF: Record<string, string> = { "warm white at half brightness": "warm white at 50%" };
/** With nothing said of it, a light is as bright as it usually is. */
const USUAL = 60;
/** "pink at 80%", "warm white", "off", or "the scene Relax". */
function meant(words: string): { scene: string } | { on: false } | { on: true; colour: string; brightness: number | null } {
  const [, scene] = /^the scene (.+)$/.exec(words) ?? [];
  if (scene) return { scene };
  if (words === "off") return { on: false };
  const [, colour = "", percent] = /^([a-z ]+?)(?: at (\d+)%)?$/.exec(HALF[words] ?? words) ?? [];
  if (!(colour in WHITES) && !LIGHT_SWATCHES.some(({ name }) => name.toLowerCase() === colour)) throw new Error(`Lights can't be "${words}"`);
  return { on: true, colour, brightness: percent === undefined ? null : Number(percent) };
}
/** The room of that name, said as a person does: "Hall" is the Hallway. */
const lightsIn = (groups: { name: string; lights: string[] }[] | undefined, room: string): { name: string; lights: string[] } | undefined =>
  groups?.find(({ name }) => name.startsWith(room));
const warmth = (kelvin: number): string => Object.entries(WHITES).find(([, is]) => Math.abs(is - kelvin) < 60)?.[0] ?? `${Math.round(kelvin)} K`;
/** Each light of that room, by the service whose step the story spoke of last. */
function now({ lights }: World, by: Home, room: string): Is[] {
  if (by === "Philips Hue") {
    const { lights: ids } = lightsIn(lights.bridge?.groups(), room) ?? { lights: [] };
    return ids
      .map((id) => lights.bridge!.light(id))
      .map(({ on, brightness, xy, mirek }) => ({ on, brightness, colour: mirek !== null ? warmth(1e6 / mirek) : xy ? colourOf(xy) : "?" }));
  }
  const { lights: ids } = lightsIn(lights.home?.areas(), room) ?? { lights: [] };
  return ids
    .map((id) => lights.home!.light(id))
    .map(({ on, brightness, rgb, kelvin }) => ({
      on,
      brightness,
      colour:
        kelvin !== null ? warmth(kelvin) : (LIGHT_SWATCHES.find(({ colour }) => String(hexToRgb(colour)) === String(rgb))?.name.toLowerCase() ?? String(rgb)),
    }));
}
/** I set them so, in every app of mine that has the room. */
const setBefore = new WeakMap<World, Set<string>>();
When("the lights in {string} are {string}", (world: World, room: string, words: string) => {
  const { bridge, home } = world.lights;
  const is = meant(words);
  setBefore.set(world, (setBefore.get(world) ?? new Set()).add(`${room} ${words}`));
  const [hue, area] = [lightsIn(bridge?.groups(), room), lightsIn(home?.areas(), room)];
  if (!hue && !area) throw new Error(`There is no room "${room}"`);
  if ("scene" in is) return bridge!.putsOn(is.scene, hue!.name);
  const swatch = "colour" in is ? LIGHT_SWATCHES.find(({ name }) => name.toLowerCase() === is.colour)!.colour : null;
  const white = "colour" in is ? WHITES[is.colour] : undefined;
  const brightness = "colour" in is ? (is.brightness ?? USUAL) : USUAL;
  for (const id of hue?.lights ?? []) {
    // One that shows only whites has no colour to be set to.
    const look =
      !is.on || !swatch ? {} : white ? { mirek: Math.round(1e6 / white), xy: null } : bridge!.light(id).colour ? { xy: hexToXy(swatch), mirek: null } : {};
    bridge!.sets(id, { on: is.on, ...(is.on ? { brightness } : {}), ...look });
  }
  for (const id of area?.lights ?? []) {
    const look = !is.on || !swatch ? {} : white ? { kelvin: white, rgb: null } : { rgb: hexToRgb(swatch), kelvin: null };
    home!.sets(id, { on: is.on, ...(is.on ? { brightness } : {}), ...look });
  }
});
Then("the lights in {string} are {string}", async (world: World, room: string, words: string) => {
  const by = lastSpokenOf(world);
  const is = meant(words);
  // A change waits its turn for a second at most, and one that is to come wrongly has come by then too.
  await world.time.advance(1_100);
  const wants: Partial<Is> =
    "scene" in is
      ? {}
      : !is.on
        ? { on: false }
        : { on: true, colour: is.colour, ...brightnessOf(is.brightness, setBefore.get(world)?.has(`${room} ${words}`) === true) };
  await world.time.sees(
    () => {
      if ("scene" in is) {
        const { bridge } = world.lights;
        const active = bridge!.sceneOn(lightsIn(bridge!.groups(), room)!.name);
        return expect({ scene: active }).toEqual({ scene: is.scene });
      }
      const all = now(world, by, room);
      expect(all.map((one) => Object.fromEntries(Object.keys(wants).map((key) => [key, one[key as keyof Is]])))).toEqual(all.map(() => wants));
      expect(all).not.toEqual([]);
    },
    100,
    3_000,
  );
});
/** As bright as said; or as it was set, when the same words set it so. */
const brightnessOf = (said: number | null, wasSo: boolean): Partial<Is> => (said !== null ? { brightness: said } : wasSo ? { brightness: USUAL } : {});

// ------------------------------------------------------------ what they are sent

/** 0.4 seconds is how fast a step's change goes when nobody says. */
const over = (ms: unknown): string => (typeof ms === "number" && ms !== 400 ? `, over ${ms / 1000} seconds` : "");
interface Body {
  on?: { on: boolean };
  dimming?: { brightness: number };
  color?: { xy: { x: number; y: number } };
  dynamics?: { duration: number };
  recall?: { duration: number };
  signaling?: { signal: string; duration: number; colors?: { xy: { x: number; y: number } }[] };
  alert?: { action: string };
}
const inWords = (body: Body, scene: string | undefined): string => {
  if (body.recall) return `Scene ${scene}${over(body.recall.duration)}`;
  const { signaling, alert, on } = body;
  if (signaling?.signal === "on_off_color") return `Blink in ${colourOf(signaling.colors![0]!.xy)} for ${signaling.duration / 1000} seconds`;
  if (alert?.action === "breathe") return "Breathe once";
  if (on && !on.on) return `Off${over(body.dynamics?.duration)}`;
  if (on && body.color) return `${colourOf(body.color.xy)} at ${body.dimming?.brightness}%${over(body.dynamics?.duration)}`;
  return JSON.stringify(body);
};
const FLASH: Record<string, string> = { short: "Flash once", long: "Flash" };
const asSent = ({ service, data }: FakeHaCall): string => {
  if (data.flash !== undefined) return FLASH[data.flash as string] ?? JSON.stringify(data);
  // 1 of 255 is the dimmest there is: 0 turns them off.
  if (service === "light.turn_on" && data.brightness === 1) return "On, as dim as they go";
  if (service === "fan.turn_on" && data.percentage !== undefined) return `On, at ${data.percentage as number}%`;
  // This starts it and answers at once. By its own name Home Assistant would answer when it has ended.
  if (service === "script.turn_on") return "Started";
  if (service === "scene.turn_on" || service === "fan.turn_on") return "On";
  return `${service} ${JSON.stringify(data)}`;
};
async function sentTo(world: World, home: Home): Promise<{ what: string; is: string }[]> {
  const { lights } = world;
  if (home === "Philips Hue") {
    const { lists } = await lights.hue();
    const sent = await lights.commands();
    return Promise.all(
      sent.map(async ({ path, body }) => ({
        what: await lights.named(path),
        is: inWords(body, lists?.scenes.find(({ id }) => path === `scene/${id}`)?.name),
      })),
    );
  }
  // A change waits a moment at most.
  await world.time.advance(1_000);
  const { lists } = await (await world.client()).request("homeAssistant.get", {});
  const all = [
    ...(lists?.areas ?? []),
    ...(lists?.lights ?? []),
    ...(lists?.scenes ?? []),
    ...(lists?.scripts ?? []),
    { id: "fan.desk_fan", name: "Desk fan" },
  ];
  const named = (target: FakeHaCall["target"]): string => {
    const [id] = [target?.area_id ?? target?.entity_id].flat() as string[];
    return all.find((one) => one.id === id)?.name ?? String(id);
  };
  return (await lights.calls()).flatMap((call) => {
    // How things were is kept in a scene of Home Assistant's own until they go back.
    if (call.service === "scene.create") {
      kept.set(world, call.data.snapshot_entities as string[]);
      return [];
    }
    if (call.service === "scene.delete") return [];
    const isBack = call.service === "scene.turn_on" && !lists?.scenes.some(({ id }) => [call.target?.entity_id].flat().includes(id));
    if (!isBack) return [{ what: named(call.target), is: asSent(call) }];
    const fan = lights.home!.fan();
    return (kept.get(world) ?? []).map((id) => ({
      what: named({ entity_id: id }),
      is: id === "fan.desk_fan" ? (fan.on ? `On, at ${fan.percentage}%` : "Off") : "Back as it was",
    }));
  });
}
const kept = new WeakMap<World, string[]>();
Core.Then("{home} is sent:", async (world: World, home: Home, { rows }: Under) => {
  const sent = await sentTo(world, home);
  // "Hall" is said for the Hallway.
  expect(sent.map(({ what, is }, i) => ({ what: what.startsWith(rows[i]?.what ?? what) ? (rows[i]?.what ?? what) : what, is }))).toEqual(rows);
});
Core.Then("nothing is sent to {home}", async (world: World, home: Home) => {
  expect(await sentTo(world, home)).toEqual([]);
  // One that isn't mine hears nothing at all, the key least of all.
  const strange = strangeSince.get(world);
  if (home === "Philips Hue" && strange !== undefined) expect(world.lights.bridge!.received().slice(strange)).toEqual([]);
});
Then("Philips Hue is sent no more than 1 change a second for {string}", async (world: World, room: string) => {
  // All ten would have gone out by then, one a second.
  await world.time.advance(12_000);
  const sent = (await world.lights.commands()).filter(({ path }) => path.startsWith("grouped_light/"));
  expect(sent.length).toBeGreaterThan(1);
  expect(new Set(await Promise.all(sent.map(({ path }) => world.lights.named(path))))).toEqual(new Set([room]));
  const apart = sent.slice(1).map(({ at: when }, i) => when - sent[i]!.at);
  if (Math.min(...apart) < 1_000) throw new Error(`Two changes came ${Math.min(...apart)} ms apart`);
});

// ------------------------------------------------------------ what there is

const HAS: Record<Home, (world: World) => Promise<void>> = {
  "Philips Hue": async (world) => {
    if (!(await world.lights.hue()).bridge) await world.lights.pairs();
  },
  "Home Assistant": async (world) => {
    if (!(await (await world.client()).request("homeAssistant.get", {})).auth) await world.lights.signsIn();
  },
};
/** What my rules can use of both, or of one. */
const usable = async (world: World, home?: Home): Promise<Record<string, string[]>> => {
  const lists = home === "Home Assistant" ? null : (await world.lights.hue()).lists;
  const ha = home === "Philips Hue" ? null : (await (await world.client()).request("homeAssistant.get", {})).lists;
  const names = (all: readonly { name: string }[] | null | undefined): string[] => (all ?? []).map(({ name }) => name);
  return {
    Rooms: names(lists?.rooms),
    Zones: names(lists?.zones),
    Areas: names(ha?.areas),
    Lights: [...names(lists?.lights), ...names(ha?.lights)],
    Scenes: [...names(lists?.scenes), ...names(ha?.scenes)],
    Scripts: names(ha?.scripts),
    // There is one, and no list of them.
    Fans: ha ? ["Desk fan"] : [],
  };
};
/** One more of these, whatever it is called. */
const MORE: Record<Home, Record<string, (world: World, name: string) => void>> = {
  "Philips Hue": { Scenes: ({ lights }, name) => lights.bridge!.addScene(name, "Office") },
  "Home Assistant": {
    Areas: ({ lights }, name) => lights.home!.addArea(name),
    Lights: ({ lights }, name) => lights.home!.addLight(name),
  },
};
const readsAgain = async (world: World, home: Home): Promise<void> => {
  const client = await world.client();
  await world.time.during<unknown>(home === "Philips Hue" ? client.request("hue.refresh", {}) : client.request("homeAssistant.refresh", {}));
};
/** What isn't a list of names: put so before it is connected, or looked at after. */
const BEFORE: Record<string, (world: World, is: string) => Promise<void> | void> = {
  Connected: (world, day) => becomes(world, `${day} 12:00`),
  "Own certificate": ({ lights }) => void (lights.ownCertificate = OWN_CERTS["AB:12"]),
};
const ITSELF: Record<string, (world: World, home: Home) => Promise<string | undefined>> = {
  Name: async (world, home) =>
    home === "Philips Hue" ? (await world.lights.hue()).bridge?.name : ((await (await world.client()).request("homeAssistant.get", {})).name ?? undefined),
  Address: async ({ lights }) => (await lights.hue()).bridge?.address,
  Actions: async (world) => String((await (await world.client()).request("homeAssistant.actions", {})).actions.length),
};
/** "Office (4 lights), and 2 more": these, and so many in all. "14" is all of them, and with no number at all there may be others. */
Given("{home} has:", async (world: World, home: Home, { rows }: Under) => {
  for (const { what = "", is = "" } of rows) await BEFORE[what]?.(world, is);
  await HAS[home](world);
  let has = await usable(world, home);
  let grew = false;
  for (const { what = "", is = "" } of rows) {
    if (BEFORE[what]) continue;
    if (ITSELF[what]) {
      expect({ what, is: await world.time.during(ITSELF[what](world, home)) }).toEqual({ what, is });
      continue;
    }
    const parts = is.split(", ");
    const [, more] = /^and (\d+) more$/.exec(parts.at(-1)!) ?? [];
    const names = (more ? parts.slice(0, -1) : parts).filter((part) => !/^\d+$/.test(part)).map((part) => part.replace(/ \(.*$/, ""));
    const total = more ? names.length + Number(more) : /^\d+$/.test(is) ? Number(is) : null;
    const there = [...(has[what] ?? [])];
    const adds = MORE[home][what];
    const add = (name: string): void => {
      if (!adds) throw new Error(`${home} has these ${what}: ${there.join(" · ") || "none"}. It can't be given "${name}"`);
      adds(world, name);
      there.push(name);
      grew = true;
    };
    for (const name of names) if (!there.includes(name)) add(name);
    while (total !== null && there.length < total) add(`${what.replace(/s$/, "")} ${there.length + 1}`);
    if (total !== null) expect({ what, all: there.length }).toEqual({ what, all: total });
  }
  if (!grew) return;
  await readsAgain(world, home);
  has = await usable(world, home);
  for (const { what = "", is = "" } of rows) if (has[what]) expect(has[what]).toContain(is.split(/,| \(/)[0]!.replace(/^\d+$/, has[what][0]!));
});
When("{string} is added in {home}", (world: World, name: string, home: Home) =>
  home === "Philips Hue" ? world.lights.bridge!.addRoom(name) : world.lights.home!.addLight(name),
);
Then("my rules can use {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(Object.values(await usable(world)).flat()).toContain(name);
});

// ------------------------------------------------------------ how it is with each, as its card has it

/** What scenarios have other words for than the card. */
const SAID: Record<string, string> = { "Another bridge answers": "A different bridge answers" };
const GOES: Record<string, Partial<Record<Home, (world: World) => Promise<unknown> | void>>> = {
  "Not answering": {
    "Philips Hue": ({ lights }) => void (lights.bridge!.down = true),
    "Home Assistant": ({ lights }) => void (lights.home!.down = true),
  },
  "Signed out": { "Home Assistant": ({ lights }) => lights.home!.endSignIns() },
  "Another bridge answers": { "Philips Hue": ({ lights }) => lights.bridge!.swapCertificate() },
  "Needs pairing again": { "Philips Hue": ({ lights }) => lights.bridge!.forgetKeys() },
  "Its certificate has changed": {
    "Home Assistant": ({ lights }) => lights.home!.useCertificate(lights.ownCertificate!),
  },
};
const strangeSince = new WeakMap<World, number>();
async function cardOf(world: World, home: Home): Promise<string[]> {
  const client = await world.client();
  if (home === "Philips Hue") {
    const state = await client.request("hue.get", {});
    return [hueChip(state)?.text ?? "Not connected", hueCardLine(state, null)];
  }
  const state = await client.request("homeAssistant.get", {});
  return [haChip(state)?.text ?? "Not connected", haCardLine(state, null)];
}
async function isAs(world: World, home: Home, words: string, most = 10_000): Promise<void> {
  await world.time.sees(
    async () => {
      const said = await cardOf(world, home);
      if (!said.some((one) => one.includes(SAID[words] ?? words))) throw new Error(`Integrations has ${home} as "${said.join(" · ")}"`);
    },
    250,
    most,
  );
}
Given("Integrations has {home} as {string}", async (world: World, home: Home, words: string) => {
  if (words === "Not connected") return isAs(world, home, words);
  const { lights } = world;
  // It had another one when I signed in.
  const has = lights.ownCertificate ?? OWN_CERTS["CD:34"];
  if (words === "Its certificate has changed") {
    lights.ownCertificate = has === OWN_CERTS["CD:34"] ? OWN_CERTS["AB:12"] : OWN_CERTS["CD:34"];
    (await lights.homeAt(await lights.myHomeAt())).useCertificate(lights.ownCertificate);
  }
  await HAS[home](world);
  if (words === "Its certificate has changed") lights.ownCertificate = has;
  const goes = GOES[words]?.[home];
  if (!goes && words !== "Connected") throw new Error(`${home} can be: ${Object.keys(GOES).join(" · ")}`);
  await goes?.(world);
  // ShowSteward notices when it next wants something of it.
  await readsAgain(world, home);
  // It tries its way in again after a few seconds, and then after a few more.
  await isAs(world, home, words, 30_000);
  strangeSince.set(world, world.lights.bridge?.received().length ?? 0);
});
Core.Then("Integrations has {home} as {string}", (world: World, home: Home, words: string) => isAs(world, home, words));
/** Taken out in the Hue app. */
When("Philips Hue no longer accepts ShowSteward", (world: World) => world.lights.bridge!.forgetKeys());
/** The line of my bridge on its page. */
alsoSays(async (world, name) => {
  if (world.part !== "lights") return undefined;
  const { bridge }: HueState = await world.lights.hue();
  return bridge?.name === name ? [bridgeLine(bridge, world.time.now())] : undefined;
});

// ------------------------------------------------------------ the way in to each

const SECRETS: Record<string, { name: string; key: string }> = {
  "my bridge's key": { name: "hue.application-key", key: "key" },
  "my home assistant sign-in": { name: "home-assistant.refresh-token", key: "refresh" },
};
/** The thing itself, from the store: and still what it was once it has gone from there. */
const waysIn = new WeakMap<World, Record<string, string>>();
async function wayIn(world: World, words: string): Promise<string[] | null> {
  const secret = SECRETS[words.toLowerCase()];
  if (!secret) return null;
  const now = await world.secrets.get(secret.name);
  const known = waysIn.get(world) ?? {};
  waysIn.set(world, known);
  if (now !== null) known[secret.name] = (JSON.parse(now) as Record<string, string>)[secret.key]!;
  return [known[secret.name] ?? ""];
}
justBefore(/^(I disconnect|I put my backup|.* no longer accepts)/, async (world) => {
  for (const words of Object.keys(SECRETS)) await wayIn(world, words);
});
secretsAre(wayIn);
for (const words of ["My bridge's key", "My Home Assistant sign-in"]) standsFor(words, async (world) => (await wayIn(world, words))!);

// ------------------------------------------------------------ another computer, and a wrong clock

When("I put my backup back on a new computer", async (world: World) => {
  await backsUp(world, await world.client());
  await world.closeShowSteward();
  // Nothing of this one's is there but the backup: not its files, and not what is in its password store.
  Object.assign(world.options, { dataRoot: path.join(await world.dir(), "another computer"), secrets: createMemorySecretStore() });
  await restoreBackup(world);
});
/** What happens to the certificates by it: those of the bridge and of the pairing have ended. */
When("my PC's clock is {int} years ahead", async (world: World, _years: number) => {
  const { bridge } = world.lights;
  const { cert, key } = PRETEND_HA_CERTS.ended;
  const { fingerprint } = PRETEND_HA_CERTS.ended;
  await world.closeShowSteward();
  await world.rewrite("hue", (area) => {
    const { bridge: known } = area as { bridge: Record<string, unknown> };
    return { ...area, bridge: { ...known, certPem: cert, fingerprint } };
  });
  const held = JSON.parse((await world.secrets.get("hue.application-key"))!) as Record<string, string>;
  await world.secrets.set("hue.application-key", JSON.stringify({ ...held, fingerprint }));
  bridge!.useCertificate({ cert, key });
  await world.startShowSteward();
});
