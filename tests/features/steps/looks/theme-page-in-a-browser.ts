/** A theme page in anybody's browser: what is on its telly and its stickers, and what is changed on it there. */
import { expect } from "vitest";
import type { LookType } from "../../../../packages/protocol/src/index.js";
import { BrowsedPage, type Seen } from "../../run/browsed-page.js";
import { at, type Under } from "../../run/steps.js";
import { alsoInItsFile } from "../../run/theme-files.js";
import type { World } from "../../run/world.js";
import { alsoInAThemesFile } from "../shared/theme-files.js";
import { fileOfMine, isToWriteIn } from "./files.js";

const { Given, When, Then } = at("screen");

// ------------------------------------------------------------ HTML of somebody's in the file

interface Theirs {
  readonly type: LookType;
  readonly html: string;
  readonly css: string;
}
const LOOK: Theirs = { type: "goal", html: "<b>{name} {amount}</b>", css: "b { color: red }" };
/** By what a scenario calls it: its name comes before the comma. */
const HTML: Readonly<Record<string, Theirs>> = {
  "My look, red words": LOOK,
  "My look, blue words": { ...LOOK, css: LOOK.css.replace("red", "blue") },
  "My look, spinning": {
    ...LOOK,
    css: "b { display: inline-block; animation: round 1s linear infinite }\n@keyframes round { to { transform: rotate(1turn) } }",
  },
  "My chat, coloured names, moderators on green": {
    type: "chat",
    html: '<div class="line" each="message"><b>{name}</b> <i>{message}</i></div>',
    css: "b { color: var(--name-colour) }\n.line { color: #fff }\n.mod { background: green }",
  },
  "My events, donations in gold": { type: "event-list", html: '<p each="event"><b>{name}</b> {amount}</p>', css: ".donation { color: gold }" },
  "My credits": { type: "end-credits", html: '<h1>{first}</h1>\n<div each="group"><h2>{label}</h2>{names}</div>', css: "" },
  Departures: {
    type: "alert",
    html: '<div class="card"><b>{title}</b><p>{main}</p></div>',
    css: ".card { width: 900px; padding: 40px; font-size: 60px; color: #ffd23f; background: #101014 }",
  },
};
const FOR = /^HTML for (.+)$/;
alsoInItsFile((what, is, now) => {
  if (!FOR.test(what)) return null;
  if (is === "the built-in") return now;
  const it = HTML[is];
  return it ? { ...now, looks: [...(now.looks ?? []), { ...it, name: is.split(",")[0]!, files: [] }] } : null;
});
alsoInAThemesFile(({ looks }, what, is) => {
  const like = FOR.test(what) ? HTML[is] : undefined;
  if (!like) return undefined;
  const found = looks.find(({ type }) => type === like.type);
  const same = ([, it]: [string, Theirs]): boolean => it.html === found?.html.trim() && it.css === found.css.trim();
  return Object.entries(HTML).find(same)?.[0] ?? `${found?.html ?? "none"}\n${found?.css ?? ""}`;
});

// ------------------------------------------------------------ the page

const open = new WeakMap<World, BrowsedPage>();
const page = (world: World): BrowsedPage => {
  const it = open.get(world);
  if (!it) throw new Error("No theme page is open in my browser");
  return it;
};
When("I open the file {string} in my browser", async (world: World, name: string) => {
  if (isToWriteIn(world, name)) return void open.set(world, await BrowsedPage.openWritten(world, name));
  await fileOfMine(world, name);
  open.set(world, await BrowsedPage.open(world, name));
});
When("I refresh the page in my browser", (world: World) => page(world).refresh());
// The browser here never has any: whatever a theme page asks of it goes wrong at once (windows.ts, browse).
Given("my PC has no internet", () => undefined);
Given("my PC is set to show less motion", (world: World) => void (world.windows.lessMotion = true));
When("I change {string} to {string} in {string}", (world: World, words: string, to: string, box: string) => world.windows.front().change(words, to, box));

// ------------------------------------------------------------ its telly

const COLOURS: Readonly<Record<string, string>> = {
  "rgb(255, 0, 0)": "red",
  "rgb(0, 0, 255)": "blue",
  "rgb(255, 215, 0)": "gold",
  "rgb(0, 128, 0)": "green",
  "rgb(47, 168, 79)": "green",
  "rgb(255, 255, 255)": "white",
};
const colour = (is: string): string => COLOURS[is] ?? is;
/** Words of the card that ShowSteward has for each alert: a person knows it by them. */
const ALERTS: Readonly<Record<string, RegExp>> = { follow: /new follower/i, sub: /new subscriber/i, donation: /£10 donation/i, raid: /raid/i };
const has = (words: string, said: string): boolean => words.toLowerCase().includes(said.toLowerCase());

const lines = ({ pieces }: Seen, name: string): Seen["pieces"][number][] => pieces.filter(({ className }) => className.split(" ").includes(name));
type Looks = (seen: Seen, like: string, world: World) => string | Promise<string>;
/** Words that viewers typed stand there as they were typed, and are no HTML. */
const asTyped: Looks = ({ words, pieces }, like) => {
  const [typed = ""] = like.split(", ");
  if (!has(words, typed)) return `not "${typed}": ${words}`;
  return pieces.some(({ tag }) => tag === "u") ? `${typed}, underlined` : `${typed}, not underlined`;
};
const DRAWN: Readonly<Record<string, Looks>> = {
  Words: ({ pieces }) => colour(pieces.find(({ tag }) => tag === "b")?.colour ?? "none"),
  Lines: (seen) => {
    const plain = lines(seen, "line").filter(({ className }) => !className.includes("mod"));
    const names = new Set(seen.pieces.filter(({ tag }) => tag === "b").map((one) => one.colour));
    const [own] = plain;
    const isPlain = plain.length > 0 && plain.every(({ behind }) => behind === "rgba(0, 0, 0, 0)");
    return `${isPlain ? "plain" : "not plain"}, with ${names.size > 1 && !names.has(own?.colour ?? "") ? "coloured" : "plain"} names`;
  },
  "A moderator's line": (seen) => `on ${colour(lines(seen, "mod")[0]?.behind ?? "nothing")}`,
  "The last line": (seen, like, world) => {
    const last = lines(seen, "line").at(-1);
    return asTyped({ ...seen, words: last?.words ?? "" }, like, world);
  },
  "Made-up events": (seen) => {
    const events = seen.pieces.filter(({ tag }) => tag === "p");
    return events.length >= 4 && events.every(({ behind }) => behind === "rgba(0, 0, 0, 0)") ? "plain lines" : `${events.length} lines`;
  },
  "The donation": (seen) => {
    const [donation] = lines(seen, "donation");
    return donation && has(donation.words, "£") ? colour(donation.colour) : "not there";
  },
  Text: (seen) => colour(lines(seen, "name")[0]?.colour ?? "none"),
  Alert: ({ words }) => Object.entries(ALERTS).find(([, said]) => said.test(words))?.[0] ?? words,
  HTML: ({ theirs, pieces }) => (!theirs ? "the built-in" : pieces.some(({ className }) => className === "card") ? "Departures" : "something else"),
  Name: asTyped,
};

Then("the telly draws:", async (world: World, { rows }: Under) => {
  const on = page(world);
  const is = [];
  for (const { part = "", what = "", is: like = "" } of rows) is.push({ part, what, is: await drawn(world, on, part, what, like) });
  expect(is).toEqual(rows);
});
const ONLY_THERE: Readonly<Record<string, readonly string[]>> = { "End credits": ["New followers", "Subscribers"] };
async function drawn(world: World, on: BrowsedPage, part: string, what: string, like: string): Promise<string> {
  if (what === "Moves" && like === "not") return (await on.movesByItself(part)) ? "by itself" : "not";
  if (what === "Shown") {
    // By words that only its sticker has besides.
    const says = await on.saidOnTelly();
    return ONLY_THERE[part]!.some((words) => has(says, words)) ? "yes" : "no";
  }
  const seen = await on.seen(part, "telly");
  if (!seen) return "not on the telly";
  if (what === "Moves") {
    // The page has one way in and one way out, for every alert that has none in its own HTML.
    const comes = seen.moves;
    await world.time.advance(5_000);
    const goes = (await on.seen(part, "telly"))?.moves ?? "gone";
    return comes === "alertin" && goes === "alertout" ? "in and out as the built-in" : `${comes}, then ${goes}`;
  }
  const looks = DRAWN[what];
  if (!looks) throw new Error(`Say what "${what}" on a theme page's telly is, in steps/looks/theme-page-in-a-browser.ts`);
  return looks(seen, like, world);
}

// ------------------------------------------------------------ its stickers

/** What is on each that shows a widget or an alert: words that are only on that one. */
const SHOWS: Readonly<Record<string, readonly string[]>> = {
  "the goal bar": ["A new hat"],
  "the chat": ["PixelWarden", "alexplays", "mind the crate"],
  "made-up events": ["mossy_owl", "£5.00"],
  "made-up names under their headings": ["New followers", "mossy_owl", "Subscribers", "alexplays"],
  "an alert": ["mossy_owl", "New follower"],
};
Then("the page has these stickers:", async (world: World, { rows }: Under) => {
  const on = page(world);
  const all = await on.stickers();
  const is = [];
  for (const { sticker = "", shows = "" } of rows) {
    const found = all.find((one) => one.sticker === sticker);
    if (!found) is.push({ sticker, shows: `not there. There are: ${all.map((one) => one.sticker).join(" · ")}` });
    else if (sticker === "Alerts") is.push({ sticker, shows: await pictureAndFont(on, shows) });
    else is.push({ sticker, shows: (SHOWS[shows] ?? []).every((words) => has(found.words, words)) && shows in SHOWS ? shows : found.words });
  }
  expect(is).toEqual(rows);
});
/** "Pink card.png and BlockyCraft": the theme's own, on its alert. */
async function pictureAndFont(on: BrowsedPage, like: string): Promise<string> {
  const [picture = "", font = ""] = like.split(" and ");
  const seen = await on.seen("Alert card", "stickers");
  if (!seen) return "nothing";
  const [first] = seen.pictures;
  const size = first ? await on.sizeOf(first) : "no picture";
  return [size === "640 × 360" ? picture : size, (await on.inOwnFont(seen)) ? font : "another font"].join(" and ");
}
