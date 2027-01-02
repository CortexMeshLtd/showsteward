/** HTML of mine that goes wrong on stream: too slow, stuck, or never drawn; and "Try it again now". */
import { expect } from "vitest";
import { ALERT_LOOK_KINDS, lookPlaceType, type LookContent, type LookType } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { button } from "../../run/by-name.js";
import { changeHtml, htmlCalled, lookIn, meetsHtml, placeCalled, savesIt } from "../../run/own-html.js";
import { PEOPLE } from "../../run/people.js";
import { at, beforeWhen, Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertNow, allPlayed, inWords, type Alert } from "../shared/alerts.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { chatNotice, cheers } from "../shared/support.js";
import { themeOfMine } from "../shared/themes.js";
import { onMyOverlay } from "../shared/widgets.js";

/** What OBS draws of a scene that is too much for it. */
const SLOW_FPS = 14;

/** The one that is on stream there: of the theme on stream. */
async function onStream(world: World, name: string): Promise<{ theme: string; id: string }> {
  const { theme: now } = await (await world.client()).request("widgetLooks.list", {});
  const theme = now.id;
  const look = now.own ? await lookIn(world, theme, await placeCalled(world, name)) : null;
  if (!look) throw new Error(`"${name}" has no HTML of its own in ${now.name}`);
  return { theme, id: look.id };
}
export const slowFor = async (world: World, name: string, ms: number): Promise<void> => {
  const { id } = await onStream(world, name);
  world.overlay.troubles.slow.set(id, { fps: SLOW_FPS, until: world.time.now() + ms });
  await world.time.advance(ms);
};
When("the HTML of {string} slows OBS for {int} seconds", (world: World, name: string, seconds: number) => slowFor(world, name, seconds * 1_000));

// ------------------------------------------------------------ OBS itself

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
/** When OBS is slow, by the time since it began and whether HTML of mine is on show; and for how long the story goes on. */
const SPELLS: Record<string, { slow: (since: number, shows: boolean) => boolean; lasts: number }> = {
  "for 4 seconds of every minute while my goal bar shows": { slow: (since, shows) => shows && since % MINUTE < 4 * SECOND, lasts: 5 * MINUTE },
  "for 5 seconds of every 10, for some minutes, while it shows": { slow: (since, shows) => shows && since % (10 * SECOND) < 5 * SECOND, lasts: 4 * MINUTE },
  "for a minute, whether or not my goal bar shows": { slow: (since) => since < MINUTE, lasts: 2 * MINUTE },
  "on and off for a minute and a half, while a game loads": { slow: (since) => since < 1.5 * MINUTE && since % (10 * SECOND) < 5 * SECOND, lasts: 3 * MINUTE },
};
When("OBS is slow {string}", async (world: World, when: string) => {
  const spell = SPELLS[when];
  if (!spell) throw new Error(`OBS can be slow: ${Object.keys(SPELLS).join(" · ")}`);
  const from = world.time.now();
  world.overlay.troubles.inObs = (at, onShow) => (spell.slow(at - from, onShow.size > 0) ? SLOW_FPS : 60);
  await world.time.advance(spell.lasts);
});
When("a browser tab with my overlay in it is slow for 1 minute", async (world: World) => {
  world.overlay.slowInATab();
  await world.time.advance(MINUTE);
});

// ------------------------------------------------------------ the other ways

/** It has to be told something for anybody to notice that it never answers. */
const news: Record<string, (world: World) => Promise<unknown>> = {
  Chat: (world) => world.says(PEOPLE.Kettle_Kat!, "hello"),
  "Goal bar": async (world) => {
    const { layout, id } = await onMyOverlay(world, "Goal bar");
    await world.puts((client) => client.request("overlayWidgets.setProps", { layout, id, props: { current: 36 }, merge: true }));
  },
};
async function tells(world: World, name: string): Promise<void> {
  const tell = news[name];
  if (!tell) throw new Error(`Say what happens to "${name}" that it is told of, in steps/looks/html-trouble.ts`);
  await tell(world);
  await world.time.advance(10 * SECOND);
}
When("the HTML of {string} stops answering", async (world: World, name: string) => {
  world.overlay.troubles.stuck.add((await onStream(world, name)).id);
  await tells(world, name);
});
When("the HTML of {string} can't be drawn", async (world: World, name: string) => {
  world.overlay.troubles.breaks((await onStream(world, name)).id);
  await world.time.settle();
});
When("the HTML of {string} can be drawn", async (world: World, name: string) => {
  world.overlay.troubles.broken.delete((await onStream(world, name)).id);
  // The page tries again by itself, less often each time.
  await world.time.advance(MINUTE);
});
When("the HTML of {string} makes my overlay stand still for {int} seconds", async (world: World, name: string, seconds: number) => {
  await onStream(world, name);
  world.overlay.troubles.stillUntil = world.time.now() + seconds * SECOND;
  await world.time.advance(seconds * SECOND);
});

/** My overlay is opened again with it: what was loaded before is there. */
Given("the HTML of {string} isn't ready yet", async (world: World, name: string) => {
  const { id } = await onStream(world, name);
  world.overlay.troubles.loading.set(id, world.time.now() + 4 * SECOND);
  await world.overlay.opens();
});

// ------------------------------------------------------------ so before the story

/** The words of one kind of alert can't be seen in it. */
export const hides = (world: World, alert: Alert): Promise<LookContent> => hidesWhere(world, `a ${inWords(alert)}`, `.${ALERT_LOOK_KINDS[alert].className} `);
/** `where`: the start of a rule of CSS, for the alerts it is so in. */
async function hidesWhere(world: World, what: string, where: string, type: LookType = "alert"): Promise<LookContent> {
  const { html, css } = await htmlCalled(world, "my own HTML", type);
  const content = { html, css: `${css}${where}* {\n  display: none;\n}\n`, files: [] };
  meetsHtml(world, `HTML that hides ${what}`, type, content);
  return content;
}
interface Trouble {
  /** What it is, where it isn't "my own HTML". */
  html?: (world: World) => Promise<LookContent>;
  /** Before it goes on stream. */
  before?: (world: World, id: string) => void;
  /** Once it is there: until ShowSteward has found out. */
  after?: (world: World, name: string, id: string) => Promise<void>;
}
/** No alert comes in the first seconds after I save it: ShowSteward has had the time to look at it. */
const isLookedAt = (world: World): Promise<void> => world.time.advance(3 * SECOND);
const isSlow: Trouble = { after: (world, name) => slowFor(world, name, 17 * SECOND) };
const TROUBLES: Record<string, Trouble> = {
  "OBS drew about 14 frames a second": isSlow,
  "it slowed OBS": isSlow,
  "it stopped answering": { before: (world, id) => void world.overlay.troubles.stuck.add(id), after: tells },
  "it couldn't be drawn": {
    after: (world, _name, id) => {
      world.overlay.troubles.breaks(id);
      return world.time.advance(10 * SECOND);
    },
  },
  "it can't be drawn": { before: (world, id) => void world.overlay.troubles.broken.add(id), after: (world) => world.time.advance(10 * SECOND) },
  "it made my overlay stand still": {
    after: async (world) => {
      await cheers(world, PEOPLE.VipVera!, 100);
      world.overlay.troubles.stillUntil = world.time.now() + 15 * SECOND;
      await world.time.advance(15 * SECOND);
      await allPlayed(world);
    },
  },
  "a picture it uses is missing": {
    html: (world) => htmlCalled(world, "a picture I added to it", "alert"),
    before: (world, id) => void world.overlay.troubles.noFiles.add(id),
  },
  "it hides the words of a donation": { html: (world) => hides(world, "donation"), after: isLookedAt },
  "it hides the words of a raid": { html: (world) => hides(world, "raid"), after: isLookedAt },
  "it slows the overlay down": { before: (world, id) => void world.overlay.troubles.slow.set(id, { fps: SLOW_FPS, until: Infinity }) },
  "it doesn't show the words of a cheer": { html: (world) => hides(world, "cheer") },
  "it never finishes drawing a donation": {
    before: (world, id) => void world.overlay.troubles.stuckAs.set(id, ALERT_LOOK_KINDS.donation.className),
  },
  "it stopped working after 2 seconds": {
    before: (world, id) => {
      let from: number | null = null;
      const look = setInterval(() => {
        if (!world.overlay.shows().some(({ play, drawnWith }) => play && drawnWith?.look)) return;
        from ??= world.time.now();
        if (world.time.now() - from >= 2 * SECOND) world.overlay.troubles.breaks(id);
      }, 100);
      world.after(() => clearInterval(look));
    },
  },
  "it isn't ready yet": { before: (world, id) => void world.overlay.troubles.loading.set(id, Infinity) },
  "it wasn't ready, but is now": { before: (world, id) => void world.overlay.troubles.loading.set(id, world.time.now() + 3 * SECOND) },
  // The rest of the overlay is as slow without it.
  "it was slow after 3 seconds, and is still on": { before: (world) => void (world.overlay.troubles.inObs = () => SLOW_FPS) },
  "it was slow after 3 seconds, and is off": { before: (world, id) => void world.overlay.troubles.slow.set(id, { fps: SLOW_FPS, until: Infinity }) },
  // The first is slow, the next has the built-in card and isn't: that settles it.
  "switched off for slowing my stream": {
    before: (world, id) => void world.overlay.troubles.slow.set(id, { fps: SLOW_FPS, until: Infinity }),
    after: async (world, _name, id) => {
      for (let nth = 0; nth < 3; nth++) {
        await world.donations.pays("kofi", { name: "VipVera", money: { value: 5, currency: "GBP" } });
        await allPlayed(world);
      }
      world.overlay.troubles.slow.delete(id);
    },
  },
};
async function hasTrouble(world: World, name: string, it: Trouble): Promise<void> {
  await widgetsAreThere(world);
  const client = await world.client();
  const { theme: now } = await client.request("widgetLooks.list", {});
  const theme = now.own ? now.id : await themeOfMine(world, "My Marquee");
  if (!now.own) await world.puts(() => client.request("overlayTheme.use", { theme }));
  const place = await placeCalled(world, name);
  const content = it.html ? await it.html(world) : await htmlCalled(world, "my own HTML", lookPlaceType(place));
  if ((await changeHtml(world, theme, place, content)) !== true) throw new Error(`That HTML can't be kept for "${name}"`);
  const { id } = (await lookIn(world, theme, place))!;
  it.before?.(world, id);
  await savesIt(world, theme);
  await world.time.settle();
  if (it.after) {
    await world.time.advance(2 * SECOND);
    await it.after(world, name, id);
  }
}
Given("my HTML for {string} has the trouble {string}", (world: World, name: string, trouble: string) => {
  const it = TROUBLES[trouble];
  if (!it) throw new Error(`HTML can have the trouble: ${Object.keys(TROUBLES).join(" · ")}`);
  return hasTrouble(world, name, it);
});
const showsNothing = (world: World, html: (world: World) => Promise<LookContent>): Promise<void> =>
  hasTrouble(world, "Alert card", { html, after: isLookedAt });
Given("my own HTML for alerts shows nothing for a {alert}", (world: World, alert: Alert) => showsNothing(world, (world) => hides(world, alert)));
/** By a class the overlay gives it, for what is in the alert or for where it is. */
const ONLY: Record<string, string> = { "with a second line": "has-message", "at the top of the screen": "at-top" };
When("SubSam pays a gifted sub forward", async (world: World) => {
  // Its alert is off as it comes, as the gift before it has one.
  await world.puts((client) => client.request("alerts.setEnabled", { id: STARTER_ALERT_IDS["pay-it-forward"], enabled: true }));
  await chatNotice(world, PEOPLE.SubSam!, "pay_it_forward", { pay_it_forward: { gifter_is_anonymous: true } });
});
for (const [that, on] of Object.entries(ONLY))
  Given(`my own HTML for alerts shows only alerts ${that}`, (world: World) =>
    showsNothing(world, (world) => hidesWhere(world, `alerts not ${that}`, `body:not(.${on}) `)),
  );
Given("my own HTML for alerts shows nothing for any alert", (world: World) => showsNothing(world, (world) => hidesWhere(world, "every alert", "")));
Given("my own HTML for {string} shows nothing", async (world: World, name: string) => {
  const type = lookPlaceType(await placeCalled(world, name));
  await hasTrouble(world, name, { html: (world) => hidesWhere(world, "everything", "", type), after: isLookedAt });
});
Given("my own HTML for alerts shows nothing for a cheer of 1,000 bits or more", async (world: World) => {
  const { variations } = await alertNow(world, "cheer");
  const size = variations.find(({ min }) => min === 1_000);
  if (!size) throw new Error("The cheer alert has no size for 1,000 bits or more");
  await showsNothing(world, (world) => hidesWhere(world, "a big cheer", `.cheer.variation-${size.number} `));
});
When("I change my HTML so that it shows raids", async (world: World) => {
  const { theme } = await onStream(world, "Alert card");
  await changeHtml(world, theme, await placeCalled(world, "Alert card"), await htmlCalled(world, "my own HTML", "alert"));
  await savesIt(world, theme);
  await world.time.advance(3 * SECOND);
});

/** In the Alerts list. HTML of mine is painted by the page of the previews; the built-in card is part of the window itself. */
for (const [words, mine] of [
  ["the built-in card", 0],
  ["my card", 1],
] as const)
  at("screen").Then(`the picture of the {alert} alert is ${words}`, async (world: World, alert: Alert) => {
    const picture = world.windows.front().page.locator(`[data-alert="${STARTER_ALERT_IDS[alert]}"] .alert-art`);
    await picture.scrollIntoViewIfNeeded();
    await world.time.sees(
      async () => {
        expect(await picture.locator("> *").count(), "pictures there").toBe(1);
        expect(await picture.locator("[data-stage]").count(), `the ${alert} alert's picture is drawn with my HTML`).toBe(mine);
      },
      100,
      5 * SECOND,
    );
  });

/** Its page is opened once it is over. The next alert has the built-in card and isn't slow, which settles whose fault it was. */
beforeWhen(/^I open the .+ alert$/, async (world) => {
  const trouble = world.story.map((words) => /^my HTML for ".*" has the trouble "(.*)"$/.exec(words)?.[1]).find(Boolean);
  if (trouble === undefined) return;
  await allPlayed(world);
  if (!trouble.endsWith("and is off")) return;
  await cheers(world, PEOPLE.VipVera!, 100);
  await allPlayed(world);
  // OBS has room for it again, though the HTML stays off.
  world.overlay.troubles.slow.clear();
  // That was before the story.
  await world.acts();
});

for (const words of ["Try it again now", "Try it again"])
  button(words, async (world) => {
    const client = await world.client();
    const { looks } = await client.request("widgetLooks.list", {});
    const off = looks.filter(({ fault }) => fault);
    if (off.length !== 1) throw new Error(`${off.length} have something wrong with them: ${off.map(({ name }) => name).join(" · ") || "none"}`);
    return client.request("widgetLooks.tryAgain", { id: off[0]!.id });
  });

for (const [words, says] of [
  ["the health list and Diagnostics say {string}", true],
  ["the health list and Diagnostics don't say {string}", false],
] as const)
  Then(words, async (world: World, said: string) => {
    if (!says) await allPlayed(world);
    await world.time.sees(
      async () => {
        const { checks } = await (await world.client()).request("diagnostics.getHealth", {});
        const all = checks.map(({ name, reason }) => `${name}: ${reason}`);
        if (all.some((one) => one.includes(said)) !== says) throw new Error(`They say:\n  ${all.filter((one) => /HTML/i.test(one)).join("\n  ")}`);
      },
      250,
      30 * SECOND,
    );
  });
