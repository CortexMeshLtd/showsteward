/** How an alert's card with HTML of mine comes and goes: with the alert's animation, or by CSS of mine, and how long each takes. */
import { expect } from "vitest";
import {
  LOOK_OWN_WAY,
  LONG_SAMPLE,
  lookPlaceType,
  readAnimationTags,
  type LookContent,
  type LookOwnWay,
  type LookPlace,
} from "../../../../packages/protocol/src/index.js";
import { builtInAnimations } from "../../../../packages/player/src/animation-packs/index.js";
import { changeHtml, htmlCalled, lookIn, meetsHtml, placeCalled, savesIt, versionsOf } from "../../run/own-html.js";
import type { SeenWords } from "../../run/overlay-in-page.mjs";
import { heardNow } from "../../run/hearing.js";
import { previews } from "../../run/previews.js";
import { at, ownWay, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alsoInATheme } from "../shared/my-themes.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { alertCalled } from "../shared/alerts.js";
import { alsoOfPlays } from "./alert-html.js";
import { alertsIn, DRAWN_SOON } from "./alert-preview.js";
import { previewDraws } from "./theme-page.js";

// ------------------------------------------------------------ in a theme of mine

const CARD: LookPlace = { kind: "type", type: "alert" };
const ITS = /^Alert card's (movement|time to come in|time to go out)$/;
const BY_CSS = "by its own CSS";
const msIn = (is: string): number => {
  const [, seconds] = /^([\d.]+) seconds?$/.exec(is) ?? [];
  if (!seconds) throw new Error(`"${is}" is no time`);
  return Math.round(Number(seconds) * 1_000);
};
const secondsOf = (ms: number): string => `${ms / 1_000} second${ms === 1_000 ? "" : "s"}`;
/** It only comes into sight, where it stands: nothing of the alert's own animation does just that. */
const ARRIVES = ".coming-in {\n  animation: arrives var(--alert-in) both;\n}\n@keyframes arrives {\n  from {\n    opacity: 0.2;\n  }\n}\n";
const wayOf = async (world: World, theme: string): Promise<LookContent | null> => (await lookIn(world, theme, CARD))?.current ?? null;
alsoInATheme({
  async set(world, theme, what, is) {
    const [, which] = ITS.exec(what) ?? [];
    if (!which) return false;
    const now = await wayOf(world, theme.id);
    const { html, css, files } = now ?? (await htmlCalled(world, "my own HTML", "alert"));
    const before: LookOwnWay = now?.ownWay ?? { inMs: LOOK_OWN_WAY.startMs, outMs: LOOK_OWN_WAY.startMs };
    if (which === "movement" && is !== BY_CSS) throw new Error(`Say what a movement "${is}" is, in steps/looks/alert-movement.ts`);
    const ownWay = { ...before, ...(which === "time to come in" ? { inMs: msIn(is) } : which === "time to go out" ? { outMs: msIn(is) } : {}) };
    const content = { html, css: css.includes("arrives") ? css : css + ARRIVES, files, ownWay };
    meetsHtml(world, "my own HTML that moves by itself", "alert", content);
    const kept = await changeHtml(world, theme.id, CARD, content);
    if (kept !== true) throw new Error(`"${what}" can't be "${is}": ${kept}`);
    await savesIt(world, theme.id);
    return true;
  },
  async get(world, theme, what) {
    const [, which] = ITS.exec(what) ?? [];
    if (!which) return undefined;
    const way = (await wayOf(world, theme.id))?.ownWay;
    if (which === "movement") return way ? BY_CSS : "with the animation";
    return way ? secondsOf(which === "time to come in" ? way.inMs : way.outMs) : "the animation's own";
  },
});
/** Saved so many times, another one each time. The first of its versions is what it had before that. */
const SAVED = /^HTML for (.+), times saved$/;
const EACH = ["a red card", "a blue card", "a green card"];
alsoInATheme({
  async set(world, theme, what, is) {
    const [, name] = SAVED.exec(what) ?? [];
    if (!name) return false;
    const place = await placeCalled(world, name);
    for (const html of EACH.slice(0, Number(is))) {
      expect(await changeHtml(world, theme.id, place, await htmlCalled(world, html, lookPlaceType(place)))).toBe(true);
      await savesIt(world, theme.id);
    }
    return true;
  },
  get: async (world, theme, what) => {
    const [, name] = SAVED.exec(what) ?? [];
    return name && String(Math.max(0, (await versionsOf(world, theme.id, name)).length - 1));
  },
});

// ------------------------------------------------------------ on stream

/** Every line of the card's words, by where it stands and how much of it is there. */
interface Place {
  at: number;
  places: string;
  opacity: number;
}
interface Seen {
  heard: Set<string>;
  places: Place[];
}
const all = new WeakMap<World, Map<string, Seen>>();
const seenOf = (world: World, id: string): Seen => {
  const its = all.get(world) ?? new Map<string, Seen>();
  all.set(world, its);
  const one = its.get(id) ?? { heard: new Set<string>(), places: [] };
  its.set(id, one);
  return one;
};
const inPlaces = (words: readonly SeenWords[]): string =>
  JSON.stringify(words.map((one) => [one.words, one.whole.map(({ left, top }) => [left, top].map(Math.round))]));
alsoOfPlays({
  heads: ["moves", "confetti", "sound", "comes in over", "goes out over"],
  async looks(world) {
    const { play, time } = world.overlay.shows().find((one) => one.play?.lane === "alerts") ?? {};
    if (!play) return;
    const its = seenOf(world, play.id);
    for (const { name } of await heardNow(world, "viewers")) its.heard.add(name);
    if (!world.realOverlay.isUsed || !time) return;
    const words = (await world.realOverlay.wordsNow("Alerts")).filter(({ comes }) => !comes);
    if (words.length > 0) its.places.push({ at: time.at, places: inPlaces(words), opacity: Math.min(...words.map(({ opacity }) => opacity)) });
  },
  async is(world, head, { id, alert, animation, seen, wanted }) {
    const [first] = seen;
    if (!first?.time) throw new Error("The alert has no time line");
    const { inMs, outMs } = first.time.play;
    if (head === "comes in over") return secondsOf(inMs);
    if (head === "goes out over") return secondsOf(outMs);
    const own = `the ${alert}'s own`;
    const { heard, places } = seenOf(world, id);
    if (head === "sound") {
      if (wanted !== own) return [...heard].join(" and ") || "none";
      const { alerts } = await (await world.client()).request("alerts.list", {});
      const its = alerts.find((one) => one.id === STARTER_ALERT_IDS[alertCalled(alert)])?.sound?.name;
      return its !== undefined && [...heard].join() === its ? own : `${[...heard].join(" and ") || "none"}, and its own is ${its}`;
    }
    if (head === "confetti") {
      const document = builtInAnimations().find((one) => one.id === animation);
      const its = document && "html" in document ? readAnimationTags(document.html).effects.length : 0;
      return its > 0 && first.effects === its ? own : `${first.effects}, and it has ${its} of its own`;
    }
    const coming = places.filter(({ at: ms }) => ms < inMs);
    expect(coming.length, "how often it was looked at as it came in").toBeGreaterThan(2);
    if (new Set(places.filter(({ at: ms }) => ms < inMs + 1_000).map((one) => one.places)).size > 1) return "with the animation";
    // It is there bit by bit, as the CSS says, and whole once its time is over.
    const [from, then] = [coming[0]!.opacity, places.find(({ at: ms }) => ms >= inMs + 100)?.opacity];
    return from < 0.9 && then === 1 ? "by my own CSS" : `not at all: ${from} of it is there first, and then ${then}`;
  },
});

// ------------------------------------------------------------ in the preview

const LONG = "long";
/** The alert's first moments, with all of its way in, and how far a key takes its time line. */
const [SOME_MS, STEP_MS] = [800, 100];
const theDonation = (world: World) => {
  const [one] = alertsIn(world);
  if (!one) throw new Error("No alert is in the preview");
  return one;
};
/** The version that is drawn there, by its number. */
async function versionIn(world: World, number: number): Promise<ReturnType<typeof alertsIn>[number]> {
  const theme = (await (await world.client()).request("overlayThemes.list", {})).themes[0]!.id;
  const { id } = (await lookIn(world, theme, CARD))!;
  const { version } = await (await world.client()).request("widgetLooks.version", { id, number });
  const found = alertsIn(world).filter(({ drawnWith }) => drawnWith?.html === version.html && drawnWith.css === version.css);
  if (found.length !== 1) throw new Error(`Version ${number} is in ${found.length} of the ${alertsIn(world).length} previews`);
  return found[0]!;
}
previewDraws.push(async (world, part, what) => {
  const [, number] = /^Version (\d+)$/.exec(part) ?? [];
  if (number && what === "Moment") return `${((await versionIn(world, Number(number))).time.at / 1_000).toFixed(1)} seconds`;
  if (part === "Donation") {
    const { sample, words } = theDonation(world);
    expect(sample.alert).toBe("donation");
    if (what === "Name") return words.includes(LONG_SAMPLE.user) ? LONG : "short";
    if (what === "Message") return words.includes(LONG_SAMPLE.message) ? LONG : "short";
    if (what === "Amount") return /12,500/.test(words) ? "large" : "small";
    return null;
  }
  if (part !== "Alert card" || what !== "Moves") return null;
  // Until what I changed is ready the card before it stays there.
  const { page: open } = world.windows.front();
  const ready = open.locator('[data-stage][data-state="shown"]').filter({ visible: true });
  await world.time.sees(async () => expect(await ready.count(), "previews drawn with HTML of mine").toBe(1), 100, DRAWN_SOON);
  // The words come in on the card by the CSS that is in it already, so it is the page they are in that stays or moves.
  const [beside] = world.realOverlay.beside;
  const line = open.getByRole("slider", { name: "Time in the alert" });
  const places = new Set<string>();
  await line.press("Home");
  for (let at = 0; at < SOME_MS; at += STEP_MS) {
    await world.time.advance(STEP_MS);
    expect(Number(await line.getAttribute("aria-valuenow")), "the time in the alert").toBeCloseTo(at / 1_000);
    const cards = await beside!.page.looksLike("iframe", []);
    expect(cards, "the page the card is in").toHaveLength(1);
    const { left, top, right } = cards[0]!.box;
    places.add([left, top, right].map(Math.round).join());
    await line.press("ArrowRight");
  }
  return places.size > 1 ? "yes" : "not";
});
previews.push(async (world, words) => {
  const [, number] = /^version (\d+) beside the one on stream$/.exec(words) ?? [];
  if (!number) return false;
  await world.time.sees(
    async () => {
      expect(alertsIn(world), "alerts beside each other").toHaveLength(2);
      const old = await versionIn(world, Number(number));
      const [other] = alertsIn(world).filter((one) => one.widget!.id !== old.widget!.id);
      const onStream = (await (await world.client()).request("widgetLooks.list", {})).looks.find(({ id }) => id === other?.drawnWith?.look);
      expect(onStream?.usedBy ?? onStream?.alerts, "it is on stream").toBeTruthy();
      expect(other!.drawnWith!.css, "the CSS of the other").not.toBe(old.drawnWith!.css);
    },
    100,
    DRAWN_SOON,
  );
  return true;
});

ownWay("Given", "{string} is chosen", async (world: World, name: string) => {
  if (name !== "By its own CSS") return false;
  const screen = world.windows.front();
  await screen.unfold("Movement");
  await screen.choose(name);
  await world.moment();
  return true;
});
at("screen").Given('"Seconds to come in" has the words {string}', async (world: World, words: string) =>
  world.windows.front().has(words, "Seconds to come in"),
);
/** The times of the alert as the preview draws it, so they change once it has drawn what I changed: ".coming-in | The first 1.0 seconds". */
ownWay("Then", "these say:", async (world: World, { rows }: Under) => {
  if (!rows.every(({ what = "" }) => /^\.[a-z-]+$/.test(what))) return false;
  await world.time.sees(
    async () => {
      for (const { what = "", says = "" } of rows) await world.windows.front().saysOf(what, says);
    },
    500,
    DRAWN_SOON,
  );
  return true;
});
