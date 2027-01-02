/** Setup's own pages: the Twitch code, the looks, the packs, how OBS and my music are, what I have set up, and what is still to do. */
import { expect } from "vitest";
import type { Locator } from "@playwright/test";
import { OVERLAY_THEMES, STARTER_MUSIC_TRACKS } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { canBeAsked } from "../../run/asked.js";
import { MUSIC } from "../../run/obs-world.js";
import { goInSetup } from "../../run/setup-pages.js";
import type { Screen } from "../../run/screen.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { packCalled, packs } from "./in-setup.js";

const Page = at("screen");
const here = (world: World): Screen => world.windows.front();
const squash = (words: string): string => words.replace(/\s+/g, " ").trim();
const TWITCH = "Connect your Twitch channel";

// ------------------------------------------------------------ the Twitch code

/** Those I have been shown, oldest first. */
const seen = new WeakMap<World, string[]>();
const shownCode = async (world: World): Promise<string> => {
  const [code] = await here(world).page.locator(".setup-code").allInnerTexts();
  if (code === undefined) throw new Error("Setup shows no code");
  return squash(code);
};
async function showsACode(world: World, is: "a new one" | "the same"): Promise<void> {
  const all = seen.get(world) ?? [];
  const code = await shownCode(world);
  const { signIn } = (await (await world.client()).request("twitch.getAuth", {})).broadcaster;
  // The one that Twitch has now, and not one it has forgotten.
  expect(code).toBe(signIn?.userCode);
  if (is === "the same") expect(code).toBe(all.at(-1));
  else expect(all).not.toContain(code);
  seen.set(world, [...all, code]);
}
Page.Given("Twitch's codes last {time}", (world: World, ms: number) => void (world.twitch.codesLast = ms / 1_000));
Page.Given("setup shows a Twitch code", async (world: World) => {
  await world.onTwitch.isSignedOut();
  await goInSetup(world, TWITCH);
  await here(world).press("Connect Twitch");
  await showsACode(world, "a new one");
});
Page.Then("setup shows a Twitch code", (world: World) => showsACode(world, "a new one"));
Page.Then("setup shows another Twitch code", (world: World) => showsACode(world, "a new one"));
Page.Then("setup shows the same Twitch code", (world: World) => showsACode(world, "the same"));
Page.Then("I have copied the code", async (world: World) => expect(await here(world).copied()).toBe(await shownCode(world)));
Page.Then("ShowSteward stops waiting for the code", async (world: World) => {
  const client = await world.client();
  await world.time.sees(async () => expect((await client.request("twitch.getAuth", {})).broadcaster.signIn).toBeNull());
  // Twitch is asked every five seconds while it does.
  const asked = world.twitch.count("/oauth2/token");
  await world.time.advance(20_000);
  expect(world.twitch.count("/oauth2/token")).toBe(asked);
});
Page.When("I approve the code on Twitch", async (world: World) => {
  const { id, login, name } = world.onTwitch.me;
  world.twitch.approve(await shownCode(world), { id, login, displayName: name, broadcasterType: world.onTwitch.type });
  await world.time.advance(10_000);
});
const FAILS: Record<string, (world: World) => Promise<unknown>> = {
  "Twitch can't be reached": async (world) => {
    await world.onTwitch.isAway();
    await here(world).press("Get a new code");
  },
  "I refuse the code on Twitch": async (world) => {
    world.twitch.deny(await shownCode(world));
    await world.time.advance(10_000);
  },
  "the code runs out": (world) => world.time.advance((world.twitch.codesLast + 60) * 1_000),
};
Page.When("the sign-in fails, as {string}", async (world: World, why: string) => {
  const fails = FAILS[why];
  if (!fails) throw new Error(`Say how it fails, as "${why}". There are: ${Object.keys(FAILS).join(" · ")}`);
  await fails(world);
});
Page.Then("what I copied has no code or key in it", async (world: World) => {
  const copied = await here(world).copied();
  expect(copied).toContain("Twitch");
  for (const secret of [world.twitch.clientId, ...(seen.get(world) ?? [])]) expect(copied).not.toContain(secret);
  expect(copied).not.toMatch(/https?:|\b[A-Za-z0-9_-]{24,}\b/);
});
Given("my channel has {int} followers", (world: World, count: number) => void (world.stats.state.followers = count));
Given("this copy of ShowSteward was made without a Twitch sign-in", async (world: World) => {
  if (world.isRunning) throw new Error("ShowSteward has started already: say this first");
  await world.onTwitch.isSignedOut();
  world.options.twitchClientId = null;
});

// ------------------------------------------------------------ the looks, and the alerts in them

const cards = (world: World) => here(world).page.locator(".setup-themes > button");
const cardNames = async (world: World): Promise<string[]> => (await cards(world).locator("b[id$=-name]").allInnerTexts()).map(squash);
/** What the page has drawn itself in a part of it: each thing of a theme's, with whose look it has and what it says. */
const drawnIn = (where: Locator): Promise<{ kind: string; look: string; words: string }[]> =>
  where.locator(".ovs-themed").evaluateAll((all) =>
    (all as unknown as { dataset: { kind: string; look: string }; firstElementChild: { shadowRoot: Drawn | null; children: Iterable<Drawn> } }[]).map((one) => {
      const inside = [one.firstElementChild, ...one.firstElementChild.children].map(({ shadowRoot }) => shadowRoot).find(Boolean);
      const words = [...(inside?.children ?? [])].filter(({ tagName }) => tagName !== "STYLE").map(({ textContent }) => textContent);
      return { kind: one.dataset.kind, look: one.dataset.look, words: words.join(" ").replace(/\s+/g, " ").trim() };
    }),
  );
interface Drawn {
  tagName: string;
  textContent: string;
  shadowRoot: Drawn | null;
  children: Iterable<Drawn>;
}
Page.Then("these looks are drawn, each with an alert and a chat line:", async (world: World, { rows }: Under) => {
  const names = rows.map(({ look }) => look);
  expect(await cardNames(world)).toEqual(names);
  const all = await cards(world).all();
  for (const [i, card] of all.entries()) {
    const look = OVERLAY_THEMES.find(({ name }) => name === names[i])!.id;
    const drawn = await drawnIn(card);
    expect(drawn.map((one) => ({ kind: one.kind, look: one.look }))).toEqual([
      { kind: "alert", look },
      { kind: "chat", look },
    ]);
    expect(drawn[0]!.words).toMatch(/New follower/i);
    expect(drawn[0]!.words).toContain("mossy_owl");
    expect(drawn[1]!.words).not.toBe("");
  }
});
Page.Then("{string} is the first card", async (world: World, name: string) => expect((await cardNames(world))[0]).toBe(name));
/** One is only drawn once it is come to. */
Page.Then("every alert is drawn as the theme {string} has it", async (world: World, name: string) => {
  const { id } = OVERLAY_THEMES.find((one) => one.name === name)!;
  const rows = await here(world).page.locator("[data-alert]").all();
  expect(rows).toHaveLength((await (await world.client()).request("alerts.list", {})).alerts.length);
  for (const row of rows) {
    await here(world).comeTo(row);
    const alert = squash(await row.locator("b").first().innerText());
    const [drawn, ...more] = await drawnIn(row);
    expect({ alert, look: drawn?.look, kind: drawn?.kind, more: more.length }).toEqual({ alert, look: id, kind: "alert", more: 0 });
    expect(drawn!.words, `what the ${alert} alert says`).not.toBe("");
  }
});
canBeAsked("Use this theme", "overlayTheme.use");
canBeAsked("Add these commands", "commands.addPacks");

/** On the Studio's Features page. */
Page.Then("the cards are one under another", async (world: World) => {
  const boxes = await Promise.all((await here(world).page.locator(".features > .card").all()).map((card) => here(world).box(card)));
  expect(boxes.length).toBeGreaterThan(2);
  boxes.slice(1).forEach((box, i) => expect(box.y, `card ${i + 2}`).toBeGreaterThanOrEqual(boxes[i]!.y + boxes[i]!.height));
});

// ------------------------------------------------------------ the packs

const packCards = (world: World) => here(world).page.locator("button.pack-card[aria-pressed]");
const packsNow = (world: World): Promise<{ pack: string; is: string }[]> =>
  packCards(world).evaluateAll((all) =>
    (all as unknown as { querySelector(of: string): { innerText: string }; getAttribute(name: string): string }[]).map((card) => ({
      pack: card.querySelector("b").innerText.trim(),
      is: card.getAttribute("aria-pressed") === "true" ? "on" : "off",
    })),
  );
Page.Then("the packs are:", async (world: World, { rows }: Under) => expect(await packsNow(world)).toEqual(rows));
Page.Then("the packs say:", async (world: World, { rows }: Under) => {
  for (const { pack = "", says = "" } of rows) await here(world).says(says, packCards(world).filter({ has: here(world).page.locator("b", { hasText: pack }) }));
});
Page.Then("no pack is on", async (world: World) => {
  const all = await packsNow(world);
  expect(all).toHaveLength(3);
  expect(all.filter(({ is }) => is === "on")).toEqual([]);
});
Given("I added the pack {string}", async (world: World, name: string) => {
  const { id } = await packCalled(world, name);
  const { problem, added } = await world.puts((client) => client.request("commands.addPacks", { packs: [id], discord: "", socials: "" }));
  expect({ problem, some: added.length > 0 }).toEqual({ problem: null, some: true });
});
/** The list of commands that ShowSteward has by itself isn't one of them. */
const hasOwn = async (world: World, count: number, first: readonly string[] = []): Promise<void> => {
  const client = await world.client();
  const names = [...first, ...Array.from({ length: count - first.length }, (_, i) => `mine${i + 1}`)];
  for (const name of names) await client.request("commands.save", { command: { name, reply: "Hi" } });
};
Given("I have {int} commands of my own", (world: World, count: number) => hasOwn(world, count));
Given("I have {int} commands of my own, with no link yet for {string}", async (world: World, count: number, name: string) => {
  const { commands } = await packCalled(world, "Useful replies");
  if (!commands.some((one) => `!${one.name}` === name && one.link)) throw new Error(`"${name}" has no link to fill in`);
  await world.puts((client) => client.request("commands.addPacks", { packs: ["replies"], discord: "discord.gg/cosy", socials: "" }));
  const own = (await world.commands.all()).filter(({ builtIn }) => !builtIn).length;
  await hasOwn(world, count - own);
});
Page.Then("the page names {int} of my commands", async (world: World, count: number) => {
  const card = here(world).page.locator(".card").filter({ hasText: "You already have these." });
  const names = (await card.locator(".mono").allInnerTexts()).map(squash);
  expect(names).toHaveLength(count);
  // Those of a pack are said with their pack.
  const inPacks = (await packs(world)).flatMap(({ commands }) => commands.map(({ name }) => name));
  const mine = (await world.commands.all()).filter(({ builtIn, name }) => !builtIn && !inPacks.includes(name)).map(({ name }) => `!${name}`);
  expect(names.filter((name) => !mine.includes(name))).toEqual([]);
});

// ------------------------------------------------------------ how OBS is, and my music

/** Both of ShowSteward's sources are in these scenes of mine, and their pages run. */
async function haveSources(world: World, scenes: readonly string[]): Promise<void> {
  const { obs, overlay, time } = world;
  if (!obs.it.running) await obs.opens();
  obs.isLaidOut = true;
  for (const scene of scenes) await obs.hasScene(scene);
  await world.music.isIn([...scenes]);
  const client = await world.client();
  expect(await time.during(client.request("obs.ensureSources", { scenes: scenes.map((sceneName) => ({ sceneName })) }))).toMatchObject({ ok: true });
  overlay.isSetUp = true;
  await obs.does(() => undefined);
  await overlay.isLoaded();
}
const allScenes = async (world: World): Promise<string[]> => {
  if (!world.obs.it.running) await world.obs.opens();
  return world.obs.it.scenes.map(({ name }) => name);
};
const bothRun = async (world: World): Promise<void> => haveSources(world, await allScenes(world));
const OBS_IS: Record<string, (world: World) => Promise<unknown>> = {
  "the scene on air has the overlay": bothRun,
  "the scene on air has both of ShowSteward's sources, and they are running": bothRun,
  "3 scenes have both of ShowSteward's sources, and they are running": async (world) => haveSources(world, (await allScenes(world)).slice(0, 3)),
  "no scene has ShowSteward's sources": async (world) => {
    world.obs.isLaidOut = true;
    await world.obs.opens();
  },
  "the scene on air has no overlay": (world) => OBS_IS["no scene has ShowSteward's sources"]!(world),
  "no scene has ShowSteward's sources, and my browser has my overlay open": async (world) => {
    await OBS_IS["no scene has ShowSteward's sources"]!(world);
    await world.overlay.opensInABrowser();
  },
  "the overlay is in OBS but its page isn't running": async (world) => {
    await bothRun(world);
    world.overlay.stopsRunning();
    await world.time.advance(2_000);
  },
  "the scene on air, Just talking, has no overlay": async (world) => {
    await bothRun(world);
    await world.obs.hasScene("Just talking");
    await world.obs.does((obs) => obs.switchScene("Just talking"));
  },
  "I deleted ShowSteward Music from OBS": async (world) => {
    await bothRun(world);
    await world.obs.does((obs) => {
      for (const { name, items } of [...obs.scenes]) if (items.some(({ sourceName }) => sourceName === MUSIC)) obs.removeSceneItem(name, MUSIC);
    });
  },
  "OBS is closed": async (world) => {
    await bothRun(world);
    await world.obs.closes();
    await world.time.advance(2_000);
  },
  "OBS isn't on this PC": ({ obs }) => {
    obs.spokenOf = true;
    obs.program.isInstalled = false;
    obs.program.forgetsSettings();
    return Promise.resolve();
  },
  "OBS is on this PC but closed": async ({ obs }) => {
    obs.program.saves({ server_enabled: true });
    await obs.closes();
  },
  "OBS is open, but its remote control is switched off": ({ obs }) => {
    obs.spokenOf = true;
    obs.program.saves({ server_enabled: false });
    obs.program.isOpenAndMute();
    return Promise.resolve();
  },
};
Page.Given("OBS is like this: {string}", async (world: World, how: string) => {
  const is = OBS_IS[how];
  if (!is) throw new Error(`Say how OBS is, as "${how}". There are: ${Object.keys(OBS_IS).join(" · ")}`);
  await is(world);
});
Page.Given("{int} scenes in OBS have ShowSteward's sources", async (world: World, count: number) => {
  const all = await allScenes(world);
  expect(all.length).toBeGreaterThanOrEqual(count);
  await haveSources(world, all.slice(0, count));
});
Page.Given("the scenes {string} and {string} in OBS have ShowSteward's sources", (world: World, one: string, other: string) =>
  haveSources(world, [one, other]),
);

const SONG = "Paperweight Waltz";
const MY_MUSIC: Record<string, (world: World) => Promise<unknown>> = {
  "there is a song to play": (world) => world.music.have([{ title: SONG }]),
  "there is none at all, starter music included": async (world) => {
    const client = await world.client();
    expect((await client.request("musicLibrary.sources", {})).sources.filter(({ tracks }) => tracks > 0)).toEqual([]);
    expect(STARTER_MUSIC_TRACKS.length).toBeGreaterThan(0);
  },
  "every song I have is on a drive that is unplugged": async (world) => {
    await world.music.have([{ title: SONG, folder: "E:\\Music" }]);
    const disk = await world.disk();
    disk.goes(disk.real("E:\\Music"), "unplugged");
    const client = await world.client();
    await world.time.sees(
      async () => expect((await client.request("musicLibrary.sources", {})).sources.map(({ status }) => status.state)).toContain("unreachable"),
      1_000,
      120_000,
    );
  },
};
Page.Given("my music is in {int} folders and on my Plex server {string}", async (world: World, folders: number, server: string) => {
  await world.music.have(Array.from({ length: folders }, (_, i) => ({ title: `Song ${i + 1}`, folder: `D:\\Music ${i + 1}` })));
  await world.plex.have([{ title: SONG, server }]);
});
Page.Given("ShowSteward shows what {word} and {word} are playing", async (world: World, one: string, other: string) => {
  const client = await world.client();
  for (const name of [one, other]) world.sites.otherApp(name);
  await client.request("otherApps.set", {
    on: true,
    follow: [one, other].map((name) => ({ id: world.sites.idOf(name), name, exe: world.sites.idOf(name).toLowerCase() })),
  });
});
Page.Given("my music is like this: {string}", async (world: World, how: string) => {
  const is = MY_MUSIC[how];
  if (!is) throw new Error(`Say how my music is, as "${how}". There are: ${Object.keys(MY_MUSIC).join(" · ")}`);
  await is(world);
});

// ------------------------------------------------------------ what I have set up, and what is left

Page.Given("{int} of my {int} alerts are on", async (world: World, on: number, all: number) => {
  const client = await world.client();
  const { alerts } = await client.request("alerts.list", {});
  expect(alerts).toHaveLength(all);
  for (const [i, { id }] of alerts.entries()) await client.request("alerts.setEnabled", { id, enabled: i < on });
  expect((await client.request("alerts.list", {})).enabledCount).toBe(on);
  expect(alerts.map(({ id }) => id)).toContain(STARTER_ALERT_IDS.follow);
});
Page.Given("there is no other app to bring settings from", async (world: World) => {
  const { firebotOpen, v1 } = await (await world.client()).request("settingsImport.detect", {});
  expect({ firebotOpen, v1: v1.found }).toEqual({ firebotOpen: false, v1: false });
});
Page.Then("the time left is {string}", async (world: World, time: string) => {
  const last = here(world).page.locator(".setup-resume .setup-list > div > .small.dim");
  expect((await last.allInnerTexts()).map(squash)).toEqual(time === "not shown" ? [] : [time]);
});
Given("I answered {string} to {string}", async (world: World, answer: string, _question: string) => {
  const on = answer.startsWith("Yes");
  await world.puts(async (client) => {
    await client.request("chatFilters.setFamily", { on });
    return client.request("setup.mark", { step: "family", as: "done" });
  });
});
Page.Then("the page has {int} cards, and only these are on:", async (world: World, count: number, { rows }: Under) => {
  const all = here(world).page.locator(".setup-likes input");
  expect(await all.count()).toBe(count);
  const on = here(world)
    .page.locator(".setup-likes label")
    .filter({ has: here(world).page.locator("input:checked") });
  expect((await on.locator("b").allInnerTexts()).map(squash)).toEqual(rows.map(({ card }) => card));
});
Page.Given("{string} is up next", async (world: World, song: string) => {
  const track = await world.music.key(song);
  await world.puts((client) => client.request("music.queueAdd", { selection: { kind: "tracks", tracks: [track] }, next: true }));
});
Page.Then("the row {string} names Firebot and Intermission V1, and what came from each", async (world: World, name: string) => {
  const { last, earlier = [] } = await (await world.client()).request("settingsImport.last", {});
  const [firebot, v1] = [...earlier, last!].sort((a, b) => a.source.localeCompare(b.source));
  expect(firebot!.summary).toMatch(/1 command\b/);
  expect(v1!.summary).toMatch(/\d+ commands\b/);
  await here(world).saysOf(name, `Firebot: ${firebot!.summary}`);
  await here(world).saysOf(name, `Intermission V1: ${v1!.summary}`);
});
Page.Then("the dots at the foot are at {int} of {int}", async (world: World, at: number, count: number) => {
  const dots = await here(world)
    .page.locator(".wz-mid .steps > i")
    .evaluateAll((all) => all.map((one) => (one as unknown as { className: string }).className));
  expect(dots).toEqual(Array.from({ length: count }, (_, i) => (i + 1 < at ? "done" : i + 1 === at ? "now" : "")));
});
