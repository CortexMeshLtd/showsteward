/** What a widget's preview shows, for what is more than its words: how many lines, which is first, and what goes on with it. */
import { expect } from "vitest";
import { previewed, sheetOf } from "../../run/look-previews.js";
import type { Line, OnShow } from "../../run/overlay-page.js";
import { previews } from "../../run/previews.js";
import { plain } from "../../run/seeing.js";
import type { World } from "../../run/world.js";

const theOne = (world: World): OnShow => {
  const all = previewed(world);
  // Beside what is there now: the one an assistant suggests.
  const one = all.find(({ drawnWith }) => drawnWith?.look?.startsWith("sug-")) ?? all[0];
  if (!one) throw new Error("The preview shows nothing");
  return one;
};
const its = (one: OnShow, list: string): Line[] => one.lines.filter((line) => line.list === list);
/** Each of these is said in it, one after another. */
function says(one: OnShow, ...parts: string[]): void {
  const all = plain(one.words);
  let from = 0;
  for (const part of parts) {
    const at = all.indexOf(plain(part), from);
    if (at < 0) throw new Error(`It doesn't say "${part}"${from > 0 ? " after that" : ""}. It says: ${all}`);
    from = at + plain(part).length;
  }
}
const has = (one: OnShow, ...classes: string[]): void => expect(one.now?.classes ?? [], "what goes on with it").toEqual(expect.arrayContaining(classes));
const text = (one: OnShow, name: string): string => one.now?.texts[name] ?? "";
const numberIn = (words: string): number => Number(words.replace(/[^\d]/g, ""));
const percent = (one: OnShow): number => Number(one.now?.vars?.["--percent"]);
/** The made-up picture or video stands where the HTML puts it. */
const holds = (one: OnShow, what: "picture" | "video" | "emote"): void => expect(one.drawnWith?.html, `where its ${what} goes`).toContain(`{${what}}`);
/** `look`, now and again a little later: it isn't the same. */
async function changes(world: World, look: (one: OnShow) => string, ms = 1_200): Promise<void> {
  const before = look(theOne(world));
  await world.time.advance(ms);
  expect(look(theOne(world)), "what it shows a moment later").not.toBe(before);
}

type Shows = (one: OnShow, found: string[], world: World) => unknown;
/** By the kind of widget where another kind has the same words. */
const SHOWS: [RegExp, Shows][] = [
  // As its page opens.
  [
    /^(\d+) made-up events, the newest (.+): (.+)$/,
    (one, [count, who = "", what = ""]) => {
      const lines = its(one, "event");
      expect(lines.map(({ words }) => plain(words))).toHaveLength(Number(count));
      expect(plain(lines[0]!.words)).toBe(plain(`${who} ${what}`));
    },
  ],
  [
    /^(\d+) made-up viewers, (\S+) at the top$/,
    (one, [count, who]) => {
      const lines = its(one, "viewer");
      expect(lines).toHaveLength(Number(count));
      expect(lines[0]!.it.texts.name).toBe(who);
    },
  ],
  [/^a made-up track, (.+) by (.+)$/, (one, [title = "", artist = ""]) => says(one, title, artist)],
  [
    /^counting down$/,
    async (one, _found, world) => {
      const time = text(one, "time");
      expect(time).toMatch(/^\d\d:\d\d$/);
      await changes(world, (now) => text(now, "time"));
    },
  ],
  [
    /^made-up names, rolling$/,
    (one) => {
      has(one, "rolling");
      says(one, "New followers", "mossy_owl");
    },
  ],
  [/^(\S+): (.+)$/, (one, [who = "", words = ""]) => says(one, who, words)],
  [/^(.+), (Final result|Locked)$/, (one, [question = "", stage = ""]) => (has(one, stage === "Locked" ? "locked" : "ended"), says(one, question, stage))],
  [
    /^(.+), under the picture$/,
    (one, [words = ""]) => {
      holds(one, "picture");
      says(one, words);
      expect(one.drawnWith!.html.indexOf("{picture}"), "where the picture is, before the words").toBeLessThan(one.drawnWith!.html.indexOf("{label}"));
    },
  ],
  [/^the replay coming in$/, (one) => (has(one, "coming-in"), holds(one, "video"))],
  [/^it again$/, (one) => expect(one.words.trim()).not.toBe("")],
  [/^a made-up picture$/, (one) => holds(one, "picture")],
  [
    /^a made-up wheel with (\d+) choices(?:, it landed on (.+))?$/,
    (one, [count, landed]) => {
      expect(one.now?.lists?.slice).toHaveLength(Number(count));
      if (!landed) return;
      has(one, "landed");
      expect(text(one, "result")).toBe(landed);
    },
  ],
  [/^made-up emotes floating up$/, (one) => expect(one.now?.lists?.emote?.length).toBeGreaterThan(1)],
  [/^a made-up replay, (\S+) of (\S+)$/, (one, [at = "", length = ""]) => (holds(one, "video"), says(one, at, length))],
  [/^(.+), open$/, (one, [question = ""]) => (says(one, question), has(one, "open"))],

  // The event list, the leaderboard and the tops.
  [/^the newest (.+): (.+)$/, (one, [who = "", what = ""]) => expect(plain(its(one, "event")[0]!.words)).toBe(plain(`${who} ${what}`))],
  [/^(\S+) at the top$/, (one, [who]) => expect(its(one, "viewer")[0]!.it.texts.name).toBe(who)],
  [
    /^what it says before anybody has points$/,
    (one) => {
      expect(its(one, "viewer")).toEqual([]);
      expect(text(one, "nobody")).toMatch(/^Nobody has any \S+ yet$/);
      says(one, text(one, "nobody"));
    },
  ],
  // What is on its way, or over.
  [/^the card on its way off$/, (one) => has(one, "leaving")],
  [/^On holiday until the day I am back$/, (one) => (has(one, "holiday"), says(one, "On holiday until"), expect(plain(one.words)).toMatch(/\d{1,2} \w+/))],
  [/^what it says at zero$/, (one) => (has(one, "over"), expect(text(one, "time") || text(one, "text")).not.toBe(""))],
  [
    /^the credits from their start$/,
    async (one, _found, world) => {
      has(one, "rolling");
      says(one, "Thank you for watching", "New followers");
      // Another start than the page's own.
      expect(one.now?.start?.run).toBeGreaterThan(1);
      await world.time.settle();
    },
  ],
  [/^the last card$/, (one) => (has(one, "over"), says(one, "See you"))],
  [/^a lot of names rolling up$/, (one) => (has(one, "rolling"), expect(one.words.match(/\w+_\w+?\d*/g)?.length ?? 0).toBeGreaterThan(20))],

  // The poll and the prediction.
  [
    /^the answers with more votes$/,
    (one) => {
      expect(its(one, "choice")).toHaveLength(3);
      expect(numberIn(text(one, "votes")), "votes in all").toBeGreaterThan(126);
    },
  ],
  [
    /^(\w+) long answers$/,
    (one, [many]) => expect(its(one, "choice").map(({ it }) => it.texts.name!.length > 15)).toEqual(Array(many === "five" ? 5 : 0).fill(true)),
  ],
  [/^more points on it$/, (one) => expect(numberIn(text(one, "total") || text(one, "points")), "points in all").toBeGreaterThan(19_300)],
  [
    /^(.+) has won$/,
    (one, [what]) => {
      has(one, "ended");
      expect(its(one, "outcome").flatMap(({ it }) => (it.classes.includes("won") ? [plain(it.texts.name!)] : []))).toEqual([plain(what!)]);
    },
  ],
  [/^that it was cancelled$/, (one) => (has(one, "cancelled"), says(one, "Cancelled", "points returned"))],

  // The hype train. The line under its bar says which level is next as well.
  [/^the train at level (\d+)$/, (one, [level]) => expect(text(one, "level"), "the level it is at").toBe(level)],
  [/^the bar fuller$/, (one) => expect(percent(one), "how full the bar is").toBeGreaterThan(62)],
  [/^Golden Kappa Train$/, (one) => (has(one, "golden"), says(one, "Golden Kappa"))],
  [/^that it is shared with other channels$/, (one) => (has(one, "shared"), says(one, "Shared", "With"))],

  // The giveaway and the heist.
  [/^(\d+) entries, one more than before$/, (one, [count]) => (has(one, "open"), says(one, `${count} entered`))],
  [/^the last call to (?:enter|join)$/, (one) => (has(one, "last-call"), says(one, "Last call"))],
  [
    /^the names going by$/,
    async (one, _found, world) => {
      has(one, "drawing");
      await changes(world, (now) => text(now, "name"), 400);
    },
  ],
  [
    /^that the names are on the wheel$/,
    (one) => {
      has(one, "on-wheel");
      expect([text(one, "name"), text(one, "before"), text(one, "after")]).toEqual(["", "", ""]);
    },
  ],
  [/^that (\S+) has claimed$/, (one, [who]) => (has(one, "won", "accepted"), expect(text(one, "name")).toBe(who))],
  [/^(\S+) in the crew$/, (one, [who]) => expect(its(one, "person").map(({ it }) => it.texts.name)).toContain(who)],
  [
    /^(.+), (.+) and (.+) in the crew$/,
    (one, who) =>
      expect(
        its(one, "person")
          .map(({ it }) => it.texts.name)
          .sort(),
      ).toEqual([...who].sort()),
  ],
  [/^(\d+) got away, with (.+)$/, (one, [count, sum = ""]) => (has(one, "ended"), says(one, `${count} got away`, sum))],
  [
    /^that nobody got away$/,
    (one) => {
      says(one, "Nobody got away");
      expect(its(one, "person").every(({ words }) => plain(words).includes("caught"))).toBe(true);
    },
  ],

  // What moves, or holds a picture or a video.
  [/^the picture alone$/, (one) => (holds(one, "picture"), expect(one.words.trim()).toBe(""))],
  [/^(#\S+), played by (\S+)$/, (one, [sound = "", who = ""]) => (holds(one, "video"), says(one, sound, who))],
  [
    /^it turning, then landed on (.+)$/,
    async (one, [choice], world) => {
      has(one, "spinning");
      expect(text(one, "result"), "what it lands on, before it has").toBe("");
      await changes(world, (now) => String(now.now?.vars?.["--turn"]), 300);
      await world.time.sees(() => (has(theOne(world), "landed"), expect(text(theOne(world), "result")).toBe(choice)), 250, 7_000);
    },
  ],
  [/^and a combo, ×(\d+)$/, (one, [times]) => (expect(one.now?.lists?.combo).toHaveLength(1), says(one, `×${times}`))],
  [
    /^the combo gone$/,
    (one) => {
      expect((one.now?.lists?.combo ?? []).filter(({ leaving }) => !leaving)).toEqual([]);
      expect(one.now?.lists?.emote?.length).toBeGreaterThan(0);
    },
  ],
];

// ------------------------------------------------------------ nothing at all, and coming and going

/** The CSS on the page, for what it says of a card that comes or goes. */
const cssOnPage = (world: World): Promise<string> => world.windows.front().page.locator('textarea[aria-label="CSS"]').inputValue();
const NOTHING: readonly [RegExp, (world: World) => Promise<void> | void][] = [
  // As on stream, where such a widget waits for its first.
  [/^nothing, until /, (world) => void expect(sheetOf(world).widgets.length, "what the page asked to be drawn").toBe(1)],
  [/^it going the way my CSS says$/, async (world) => expect(await cssOnPage(world)).toMatch(/\.(going|leaving)\b/)],
];
/** Once it is back: on it for as long as its way in takes. */
SHOWS.push([
  /^it coming in the way my CSS says$/,
  async (one, _found, world) => {
    // A wheel and a replay say so for as long as they come in.
    if (!one.now?.classes?.some((name) => name === "coming" || name === "coming-in"))
      expect(one.came ?? 0, "when it came on").toBeGreaterThan(world.overlay.acted);
    expect(await cssOnPage(world)).toMatch(/\.coming\b/);
  },
]);

const SOON = 5_000;
// Before what looks for these words themselves (html-editor.ts).
previews.unshift(async (world, words) => {
  for (const [called, check] of NOTHING) {
    if (!called.test(words)) continue;
    await world.time.sees(
      () =>
        expect(
          previewed(world).map((one) => plain(one.words)),
          "what the preview shows",
        ).toEqual([]),
      100,
      SOON,
    );
    await check(world);
    return true;
  }
  for (const [called, check] of SHOWS) {
    const found = called.exec(words);
    if (!found || (previewed(world).length === 0 && !words.startsWith("it "))) continue;
    await world.time.sees(() => check(theOne(world), found.slice(1), world), 100, SOON);
    return true;
  }
  return false;
});
