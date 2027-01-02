/** The web player: its sites, what they do, and what they are kept from (run/sites-world.ts). */
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS } from "../../../../packages/protocol/src/index.js";
import { aSwitch, place, press } from "../../run/by-name.js";
import { heardNow } from "../../run/hearing.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import { alsoWarned } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { putOn } from "../shared/music.js";

const Core = at("core");
const Page = at("screen");
type Table = Record<string, string>;
/** A table of "what" and "is". */
const said = ({ rows }: Under): Table => Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));

aSwitch(
  "Web player",
  async (client) => (await client.request("webPlayer.get", {})).on,
  (client, on) => client.request("webPlayer.setOn", { on }),
);
place("the dashboard", async (world, name) => (world.onPages ? (await world.windows.show("dashboard")).press(name) : press(world, name)));
place("its own page", (world, name) => world.sites.press(name, world.sites.openNow()));

// ------------------------------------------------------------ having them

When("I add the site {string}, with:", (world: World, name: string, under: Under) => {
  const { address = "" } = said(under);
  return world.does((client) => client.request("webPlayer.addSite", { name, url: address, label: "stream" }));
});
Given("I have the site {string}, with:", (world: World, name: string, under: Under) => {
  world.sites.at(name, said(under).address!);
  return world.sites.have(name);
});
Given("the web player has {int} sites", async (world: World, count: number) => {
  for (let i = (await world.sites.state()).sites.length; i < count; i++) await world.sites.have(`Site ${i + 1}`);
});
const siteCount = async (world: World, count: number): Promise<void> => expect((await world.sites.state()).sites).toHaveLength(count);
Then("the web player has {int} sites", siteCount);
Then("there is a site {string}", async (world: World, name: string) => expect(await world.sites.listed(name)).toBeDefined());
Then("there is no site {string}", async (world: World, name: string) => expect(await world.sites.listed(name)).toBeUndefined());
When("I remove the site {string} from ShowSteward", async (world: World, name: string) => {
  const { id } = (await world.sites.listed(name))!;
  await world.does((client) => client.request("webPlayer.removeSite", { id }));
});
When("ShowSteward hears that {string} is not offered any more, as {string}", (world: World, name: string, why: string) => world.sites.isWithdrawn(name, why));
Then("the site {string} has:", async (world: World, name: string, under: Under) => {
  const why = await world.sites.open(name);
  const now: Table = { "can be opened": why === null ? "yes" : "no", why: why ?? "" };
  expect(Object.fromEntries(Object.keys(said(under)).map((what) => [what, now[what] ?? `no code says "${what}" yet`]))).toEqual(said(under));
});

// ------------------------------------------------------------ playing

const play = (world: World, name: string): Promise<void> => world.sites.play(name);
Given("{string} is playing in the web player", play);
When("I play {string} in the web player", play);
Given("{string} was playing until I played {string} in the web player", async (world: World, song: string, site: string) => {
  await putOn(world, song);
  await play(world, site);
  await world.time.settle();
  expect((await heardNow(world, "viewers")).map(({ name }) => name)).toEqual([site]);
});
When("the site {string} plays {string} by {string}", (world: World, name: string, title: string, artist: string) => world.sites.playsSong(name, title, artist));
Given("{string} doesn't share its songs", (world: World, name: string) => void (world.sites.site(name).shares = false));
When("{string} is silent for {time}", (world: World, name: string, ms: number) => world.sites.silentFor(name, ms));
Then("the site {string} is told {string}", async (world: World, name: string, what: string) => {
  await world.time.settle();
  expect(world.sites.site(name).told.at(-1)).toBe(what);
});
Then("the site {string} is closed", (world: World, name: string) =>
  // Whether it is to go is looked at every five seconds.
  world.time.sees(
    async () => expect({ page: world.sites.pageOf(name) !== null, open: (await world.sites.state()).open }).toEqual({ page: false, open: null }),
    1_000,
    5_000,
  ),
);
Then("{string} is paused", async (world: World, name: string) => {
  await world.time.settle();
  if (world.sites.isSite(name)) return expect(world.sites.pageOf(name)?.isCurrentlyAudible()).toBe(false);
  const { track, status } = await world.music.state();
  expect({ song: track?.title, status }).toEqual({ song: name, status: "paused" });
});
Core.When("I close the Studio", (world: World) => world.sites.closeStudio());
When("I listen to the sound {string} in the Studio", async (world: World, sound: string) => {
  world.sites.tryOut(sound);
  await world.time.settle();
});

// ------------------------------------------------------------ what the web player says

/** What it says of the site that is open: why its buttons can't be reached, and what is wrong. */
Core.Then("the web player says {string}", async (world: World, words: string) => {
  await world.time.settle();
  const { noControls, problem } = await world.sites.state();
  const says = [noControls, problem].filter((one) => one !== null);
  if (!says.some((one) => one.includes(words))) throw new Error(`The web player says: ${says.join(" · ") || "nothing"}`);
});
alsoWarned(async (world) => [(await world.sites.state()).problem]);
Then("its own title is {string}, not {string}", async (world: World, title: string, song: string) => {
  // What the site calls itself, and what ShowSteward has of it.
  const titles = [world.sites.pageOf(world.sites.openNow())!.getTitle(), (await world.music.state()).track?.title];
  expect(titles).toEqual([title, title]);
  expect(titles).not.toContain(song);
});
Page.When("the media keys are pressed inside the site's page", async (world: World) => {
  const { sites } = world;
  for (const key of ["MediaPlayPause", "MediaTrackNext", "MediaTrackPrevious"]) sites.key(sites.openNow(), key);
  await world.moment();
});
Page.Then("the list {string} has {string}", async (world: World, name: string, words: string) => {
  const has = await world.windows.front().below(name);
  if (!has.includes(words)) throw new Error(`Under "${name}" is: ${has}`);
});

// ------------------------------------------------------------ on its page

Given("I have the site {string} open", async (world: World, name: string) => {
  await world.sites.choose(name);
  await showing(world, name);
});
async function showing(world: World, name: string): Promise<void> {
  await world.time.settle();
  if (!world.sites.isShown(name)) throw new Error(`The site "${name}" can't be seen${world.sites.pageOf(name) ? ", and is open" : ", and isn't open"}`);
}
Then("the site {string} is showing", showing);
Page.Then("the site {string} isn't in front of {string}", async (world: World, name: string, front: string) => {
  const box = await world.windows.front().boxOf(front);
  const site = world.sites.seen(name);
  const over = site && site.x < box.x + box.width && box.x < site.x + site.width && site.y < box.y + box.height && box.y < site.y + site.height;
  if (over) throw new Error(`"${name}" lies over it, at ${JSON.stringify(site)}`);
});
/** The most the page keeps free round what is on it, in pixels. */
const MARGIN = 40;
Page.Then("the site fills the page, and covers neither the menu nor the player", async (world: World) => {
  const screen = world.windows.front();
  const site = world.sites.seen(world.sites.openNow());
  if (!site) throw new Error("Nothing of the site can be seen");
  const [menu, player] = [await screen.boxOf("Studio"), await screen.boxOf("Player")];
  const { width } = screen.page.viewportSize()!;
  // Down to the player and out to both sides, but for the page's own margins: over none of them, and no gap either.
  const room = {
    "from the menu": site.x - menu.x - menu.width,
    "from the window's side": width - site.x - site.width,
    "from the player": player.y - site.y - site.height,
  };
  for (const [what, gap] of Object.entries(room)) {
    expect(gap, what).toBeGreaterThanOrEqual(-1);
    expect(gap, what).toBeLessThanOrEqual(MARGIN);
  }
  expect(site.height, "high enough to use").toBeGreaterThan(100);
});
/** Under Sources, where each site has its label; then I am back on the page I was on. */
Page.When("I label {string} {string}", async (world: World, name: string, words: string) => {
  if (!world.sites.isSite(name)) throw new Error(`"${name}" is no site: say how it is labelled on a page`);
  const { hash } = new URL(world.windows.front().page.url());
  await world.windows.goTo("Sources");
  await world.windows.front().press(`${name}: `);
  await world.windows.front().press(words);
  await world.windows.show("studio", hash);
});

// ------------------------------------------------------------ how the site answers

const answers = (how: "refuses" | "never answers" | "is slow") => (world: World, name: string) =>
  void world.sites.internet.trouble.set(world.sites.site(name).host, how);
When("the site {string} can't be reached", answers("refuses"));
When("the site {string} doesn't answer", answers("never answers"));
When("the site {string} answers slowly", answers("is slow"));
When("the site {string} answers again", (world: World, name: string) => void world.sites.internet.trouble.delete(world.sites.site(name).host));
When("the site {string} stops answering", (world: World, name: string) => void (world.sites.pageOf(name)!.stuck = true));
Given("its page is {string}", async (world: World, address: string) => {
  world.sites.pageOf(world.sites.openNow())!.movesTo(address);
  await world.moment();
});

// ------------------------------------------------------------ what a site tries

When("the site {string} asks {string} for something", (world: World, name: string, what: string) => world.sites.asksFor(name, what));
When("the site {string} asks for {string}", (world: World, name: string, what: string) => world.sites.asksPermission(name, what));
Then("the site {string} gets nothing", (world: World, name: string) => {
  const { tried } = world.sites.site(name);
  expect(tried.length).toBeGreaterThan(0);
  expect(tried.filter(({ got }) => got)).toEqual([]);
});
Then("{string} was never asked", (world: World, what: string) => expect(world.sites.reached(what)).toEqual([]));
Given("the site {string} has these to press:", (world: World, name: string, { rows }: Under) => {
  const site = world.sites.site(name);
  for (const { what = "", "it opens": opens = "" } of rows) {
    if (opens === "a small window") site.toPress.set(what, { opens: `${site.address}/sign-in`, how: "window" });
    else if (opens.endsWith(", in a new tab")) site.toPress.set(what, { opens: opens.replace(", in a new tab", ""), how: "tab" });
    else {
      const address = new URL(opens, `${site.address}/`).href;
      if (address !== opens && !opens.startsWith("http")) world.sites.internet.files.add(address);
      site.toPress.set(what, { opens: address, how: "here" });
    }
  }
});
Page.When("I press {string} on {string} {int} times, quickly", async (world: World, what: string, name: string, times: number) => {
  for (let i = 0; i < times; i++) await world.sites.press(what, name, 100);
});
When("the site {string} tries to open {int} tabs and a window", (world: World, name: string, tabs: number) => world.sites.triesToOpen(name, tabs));
const tabs = (world: World): string[] => world.computer.opened.filter((one) => one.startsWith("http"));
Then("nothing has opened", (world: World) => expect({ tabs: tabs(world), windows: world.sites.windows.length }).toEqual({ tabs: [], windows: 0 }));
const opened = (world: World, count: number): void => expect(tabs(world)).toHaveLength(count);
Then("{int} tab(s) has/have opened in my browser", (world: World, count: number) => {
  opened(world, count);
  expect(world.sites.windows).toHaveLength(0);
});

// ------------------------------------------------------------ signing in

Given("I am signed in to the site {string}", (world: World, name: string) => world.sites.signIn(name));
When("I sign in to the site {string}", (world: World, name: string) => world.sites.signIn(name));
Then("I am signed in to the site {string}", async (world: World, name: string) => expect((await world.sites.signedIn(name)).known).toBe(true));
Then("I am not signed in to the site {string}", async (world: World, name: string) =>
  // Nor is anything left of it, for a site of another name at the same address.
  expect(await world.sites.signedIn(name)).toEqual({ known: false, kept: false }),
);
When("I sign in, in the small window that opens", (world: World) => world.sites.signInInSmallWindow());
Then("the small window closes", (world: World) => expect(world.sites.windows).toHaveLength(0));

export const siteLabel = async (world: World, name: string): Promise<string> => MUSIC_LABEL_WORDS[(await world.sites.have(name)).label];
