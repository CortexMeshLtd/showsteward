/**
 * A chat highlight in a real Chromium (O-11), most of all one with more to say than its box has room for: the built-in card
 * in every theme and a copy of it in its closed frame, one above the other from the same settings, at the size the widget is when
 * it is added.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { until } from "../ports/testing.js";
import { builtInLook } from "./built-in.js";
import { chatServer, HASH, png, type ChatPage, type ChatServer } from "./testing/chat-page.js";

let server: ChatServer;
let c: ChatPage;

beforeAll(async () => {
  server = await chatServer();
}, 120_000);
afterAll(() => server?.stop());
beforeEach(async () => {
  await c?.page.context().close();
  server.pictures.clear();
  server.pictures.set("e.25", png(56));
  for (const theme of THEMES) {
    const { html, css } = builtInLook("chat-highlight", theme);
    server.give(theme, html, css, "chat-highlight");
  }
  c = await server.open();
  // Twitch's emotes for the built-in card; the look has its own from the Core.
  await c.page.route("https://static-cdn.jtvnw.net/**", (route) => route.fulfill({ contentType: "image/png", body: png(56) }));
});

const THEMES = ["marquee", "clean", "neon", "cosy"] as const;
const BOX = { width: 640, height: 240 };
/** Twitch's longest message is 500 characters. */
const WORDS = "the lighthouse on the hill needs a much taller roof and a door that a horse could walk through without ducking, "
  .repeat(5)
  .slice(0, 499)
  .concat("Z");
const WIDEST_NAME = "W".repeat(25);
const EVERY_BADGE = ["broadcaster", "subscriber"];

interface Said {
  readonly fragments: readonly Record<string, unknown>[];
  readonly name?: string;
  readonly badges?: readonly string[];
  readonly test?: boolean;
}
interface Case extends Said {
  readonly fontSize?: number;
  /** Too long to be read whole even at the smallest size: it ends in "…". */
  readonly ends?: boolean;
}
const LONG: Readonly<Record<string, Case>> = {
  "500 characters of ordinary words": { fragments: [{ text: WORDS }] },
  "500 characters with no space, all of them wide": { fragments: [{ text: "W".repeat(500) }], ends: true },
  "more emotes than there is room for": { fragments: Array.from({ length: 100 }, () => [{ emote: "25", text: "LUL" }, { text: " " }]).flat() },
  "the longest name, with badges and the Test tag": { fragments: [{ text: WORDS }], name: WIDEST_NAME, badges: EVERY_BADGE, test: true },
  "a short message from the longest name": { fragments: [{ text: "hello" }], name: WIDEST_NAME, badges: EVERY_BADGE },
  "the largest text": { fragments: [{ text: WORDS }], name: WIDEST_NAME, fontSize: 80 },
  "words just under a long message, at the largest text": { fragments: [{ text: WORDS.slice(0, 119) }], fontSize: 80 },
};

let turn = 0;
/** The theme of the two on show; the look is a copy of its card. */
let worn: (typeof THEMES)[number] = "marquee";
function show(said: Case, theme: typeof worn, box = BOX): void {
  worn = theme;
  const { fontSize = 44, fragments, name = "mossy_owl", badges = [], test } = said;
  const message = { id: `m${++turn}`, userId: "4242", name, badges, action: false, fragments, ...(test ? { test } : {}) };
  const widget = { type: "chat-highlight", x: 40, ...box, props: { fontSize }, live: { look: theme, message } };
  c.show([
    { ...widget, id: "built-in", y: 40, lookFrame: undefined },
    { ...widget, id: "look", y: 540, lookFrame: { look: theme, hash: HASH, at: 1, turn: 0 } },
  ]);
}

interface Drawn {
  readonly text: string;
  readonly tight: boolean;
  readonly size: number;
  readonly nameSize: number;
  /** How many lines of the message are seen. */
  readonly lines: number;
  /** Something a line of the message, or the name, goes half in and half out of. */
  readonly cut: boolean;
  readonly inBox: boolean;
  /** There is more of the message than is seen. */
  readonly more: boolean;
}
const measure = (card: string, who: string, message: string, box: string): string => `(() => {
  const card = ${card};
  if (!card) return null;
  const [who, message] = [${JSON.stringify(who)}, ${JSON.stringify(message)}].map((s) => card.querySelector(s));
  const box = ${box};
  const size = parseFloat(getComputedStyle(message).fontSize);
  const inner = card.getBoundingClientRect();
  const end = message.getBoundingClientRect();
  const range = document.createRange();
  const rects = [];
  const walk = document.createTreeWalker(message, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.localName === "img") rects.push(node.getBoundingClientRect());
    else if (node.nodeType === 3 && node.data.trim() !== "") {
      range.selectNodeContents(node);
      rects.push(...range.getClientRects());
    }
  }
  const middle = (r) => (r.top + r.bottom) / 2;
  const floor = Math.min(end.bottom, inner.bottom);
  const seen = rects.filter((r) => r.height > 0 && middle(r) < floor);
  const tops = [...seen].map(middle).sort((a, b) => a - b).filter((at, i, all) => i === 0 || at - all[i - 1] > size * 0.6);
  return {
    text: message.textContent,
    tight: card.closest('.tight') !== null,
    size: Math.round(size * 100) / 100,
    nameSize: Math.round(parseFloat(getComputedStyle(who).fontSize) * 100) / 100,
    lines: tops.length,
    // A letter's own box is a little taller than a tight line, with nothing drawn in the rest of it.
    cut: seen.some((r) => r.bottom > floor + size * 0.2) || who.getBoundingClientRect().bottom > inner.bottom || who.scrollWidth > who.clientWidth + 1,
    inBox: inner.left >= box.left - 1 && inner.top >= box.top - 1 && inner.right <= box.right + 1 && inner.bottom <= box.bottom + 1,
    // By at least half a line: the last one's letters reach a little past it.
    more: message.scrollHeight > message.clientHeight + size * 0.6,
  };
})()`;
/** The theme's card, which is in a shadow root on the overlay page itself. The one before it may still be going out under it. */
const BUILT_IN = `document.querySelector('[data-widget="built-in"] .ss-drawn').shadowRoot.querySelector('body:not(.going) .card')`;
const builtIn = (): Promise<Drawn | null> =>
  c.page.evaluate<Drawn | null>(measure(BUILT_IN, ".who", ".message", "document.querySelector('[data-widget=\"built-in\"]').getBoundingClientRect()"));
const look = (): Promise<Drawn | null> =>
  c
    .frame(worn)
    .evaluate<Drawn | null>(measure("document.querySelector('.card')", ".who", ".message", "{ left: 0, top: 0, right: innerWidth, bottom: innerHeight }"));

/** Both, once they have come in and have stopped changing. */
async function settled(): Promise<{ builtIn: Drawn; look: Drawn }> {
  await c.until("shown", worn);
  let drawn: { builtIn: Drawn | null; look: Drawn | null } | null = null;
  await until(async () => {
    // Its pictures come one at a time, and the words are fitted again: once both have them all, and that has been drawn.
    await c.still(worn);
    const before = drawn;
    drawn = { builtIn: await builtIn(), look: await look() };
    expect(drawn.builtIn).not.toBeNull();
    expect(drawn.look?.text).toBe(drawn.builtIn?.text);
    expect(drawn).toEqual(before);
  });
  return drawn! as { builtIn: Drawn; look: Drawn };
}

it("the word Host, in place of Twitch's picture, can be read on the built-in card in every theme", async () => {
  for (const theme of THEMES) {
    show({ fragments: [{ text: "hello" }], badges: ["broadcaster"] }, theme);
    await settled();
    const { said, words, behind } = await c.page.evaluate<Record<"said" | "words" | "behind", string>>(`(() => {
      const pill = ${BUILT_IN}.querySelector('.ss-badge');
      const { color, backgroundColor } = getComputedStyle(pill);
      return { said: pill.textContent, words: color, behind: backgroundColor };
    })()`);
    expect(said, theme).toBe("Host");
    // No colour at all is black, which its dark letters don't stand out on.
    const light = (colour: string): number => {
      const [r, g, b] = colour
        .match(/[\d.]+/g)!
        .map((n) => (Number(n) / 255 <= 0.04045 ? Number(n) / 255 / 12.92 : ((Number(n) / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const [less, more] = [light(words), light(behind)].sort((a, b) => a - b);
    expect((more! + 0.05) / (less! + 0.05), `${theme}: ${words} on ${behind}`).toBeGreaterThan(4.5);
  }
}, 30_000);

describe("a chat highlight too long for its box, in a real browser", () => {
  it.each(Object.entries(LONG))(
    "%s: every line whole, the same in the built-in card and a look, in every theme",
    async (_name, said) => {
      for (const theme of THEMES) {
        show(said, theme);
        const drawn = await settled();
        for (const [which, it] of Object.entries(drawn)) {
          const what = `${theme}, ${which}: ${JSON.stringify({ ...it, text: "" })}`;
          expect({ cut: it.cut, inBox: it.inBox, more: it.more }, what).toEqual({ cut: false, inBox: true, more: said.ends === true });
          expect(it.size, what).toBeGreaterThanOrEqual(16);
          expect(it.nameSize, what).toBeGreaterThanOrEqual(16);
          // Nothing is left out while it could still be drawn smaller.
          if (it.more) expect(it.size, what).toBe(16);
        }
        expect(drawn.look.tight, theme).toBe(true);
        if (drawn.builtIn.tight) expect([drawn.builtIn.size, drawn.builtIn.nameSize], theme).toEqual([drawn.look.size, drawn.look.nameSize]);
      }
    },
    60_000,
  );

  it("a message that fits is drawn as it always was, and one after a long one is too", async () => {
    for (const theme of THEMES) {
      show(LONG["500 characters of ordinary words"]!, theme);
      expect((await settled()).builtIn.tight, theme).toBe(true);
      show({ fragments: [{ text: "well played, that was close" }] }, theme);
      const drawn = await settled();
      for (const it of [drawn.builtIn, drawn.look]) expect(it, theme).toMatchObject({ tight: false, size: 30.8, nameSize: 23.72, cut: false, more: false });
    }
  }, 60_000);

  it("is fitted again when its box changes, with no new card", async () => {
    show(LONG["500 characters of ordinary words"]!, "marquee");
    const small = await settled();
    turn--;
    show(LONG["500 characters of ordinary words"]!, "marquee", { width: 1100, height: 330 });
    await until(async () => expect((await look())?.size).toBeGreaterThan(small.look.size));
    const { builtIn: card, look: own } = await settled();
    expect(card).toMatchObject({ cut: false, inBox: true, more: false });
    expect(own).toMatchObject({ cut: false, inBox: true, more: false });
    expect(await c.frame(worn).evaluate<string>("document.body.className")).not.toMatch(/coming/);
  }, 30_000);
});
