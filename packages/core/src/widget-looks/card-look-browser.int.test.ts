/**
 * The looks of cards that come and go as they are on stream (decision 72): a poll, a prediction, a hype train, a chat
 * highlight, a giveaway and a heist, in a real Chromium with the checker switched off. What a viewer writes stays words, who
 * a draw lands on isn't in the frame before the built-in card shows it, what goes leaves nothing behind, and the built-in
 * card can take over half-way with nothing drawn twice, lost or started again.
 */
import { GIVEAWAY_DRAW_MS, isLookCardType, LOOK_MADE_UP, LOOK_TYPES, type LookCardType, type LookStepId, type MadeUpAt } from "@showsteward/protocol";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { until } from "../ports/testing.js";
import { builtInLook, emptyLook } from "./built-in.js";
import { chatServer, HASH, png, type ChatPage, type ChatServer } from "./testing/chat-page.js";
import { HOSTILE_NAMES } from "./testing/hostile.js";

let server: ChatServer;
let c: ChatPage;

beforeAll(async () => {
  server = await chatServer();
}, 120_000);
afterAll(() => server?.stop());
beforeEach(async () => {
  await c?.page.context().close();
  server.pictures.clear();
  c = await server.open();
});

/** Another page, whose clock the test may stop. */
const withClock = async (): Promise<void> => {
  await c.page.context().close();
  c = await server.open({ clock: true });
};

const TYPES = LOOK_TYPES.filter(isLookCardType);
/** Each in the box it is given when it is added, in two rows on the canvas. */
const BOX: Readonly<Record<LookCardType, { width: number; height: number }>> = {
  poll: { width: 690, height: 780 },
  prediction: { width: 690, height: 780 },
  "hype-train": { width: 860, height: 330 },
  "chat-highlight": { width: 640, height: 240 },
  "giveaway-card": { width: 706, height: 720 },
  "heist-card": { width: 668, height: 760 },
};
const inLook = <T>(code: string, id = "card"): Promise<T> => c.frame(id).evaluate<T>(code);
const put = (type: LookCardType, live: Record<string, unknown>, more: { turn?: number; look?: string } = {}): void =>
  c.show({
    ...{ id: "card", type, x: 40, y: 40, ...BOX[type], props: {}, live },
    lookFrame: { look: more.look ?? "card", hash: HASH, at: 1, turn: more.turn ?? 0 },
  });
/** Each kind's stages beside the usual one, as the Studio's test buttons have them. */
const STAGES: Readonly<Record<LookCardType, readonly LookStepId[]>> = {
  poll: ["more", "ended", "long", "away"],
  prediction: ["more", "locked", "ended", "cancelled", "long", "away"],
  "hype-train": ["more", "level", "golden", "shared", "away"],
  "chat-highlight": ["more", "mod", "long", "away"],
  "giveaway-card": ["more", "last", "draw", "wheel", "accepted", "long", "away"],
  "heist-card": ["more", "last", "ended", "nobody", "away"],
};
/** A made-up stage's last scene, as the Core would send it now. */
const stage = (type: LookCardType, id: LookStepId | null): Record<string, unknown> => {
  const made = LOOK_MADE_UP[type]!;
  const now = Date.now();
  const at = (since: number): MadeUpAt => ({
    ...{ props: {}, steps: id ? [{ n: 1, id }] : [], since, now },
    card: { artwork: true, artist: true, requestText: "" },
  });
  let since = now;
  for (let next = made.next!(at(since)); next !== null && next < 10_000 && now - since < 7_000; next = made.next!(at(since))) since -= next;
  return made.live(at(since))!;
};
const ofFrames = () => c.asked.filter((r) => r.from.includes("/look/")).map((r) => new URL(r.url).pathname);

describe("the looks of cards that come and go, in a real browser", () => {
  it.each(TYPES)("draws every stage of a %s in its box, from the copy of the built-in look, and asks for nothing", async (type) => {
    const { html, css } = builtInLook(type);
    server.give("card", html, css, type);
    for (const name of [null, ...STAGES[type]]) {
      put(type, stage(type, name));
      await c.until("shown", "card");
      // Its comings and goings and its bars have settled.
      await c.still("card");
      const drawn = await inLook<{ words: string; card: number[]; room: number[]; more: number }>(`(() => {
        const { top, left, right, bottom } = document.querySelector(".card").getBoundingClientRect();
        return {
          words: document.body.innerText.trim(),
          card: [Math.round(left), Math.round(top), Math.round(right), Math.round(bottom)],
          room: [innerWidth, innerHeight],
          more: document.documentElement.scrollHeight - innerHeight,
        };
      })()`);
      const [left, top, right, bottom] = drawn.card as [number, number, number, number];
      expect(drawn.words.length, `${type} ${name}`).toBeGreaterThan(5);
      expect([left >= 0, top >= 0, right <= drawn.room[0]!, bottom <= drawn.room[1]!, drawn.more <= 0], `${type} ${name} ${JSON.stringify(drawn)}`).toEqual(
        Array.from({ length: 5 }, () => true),
      );
    }
    expect(ofFrames()).toEqual(["/overlay/look.js"]);
  });

  it("writes names, questions, choices, prizes and messages as those very letters, whatever they hold", async () => {
    const at = Date.now();
    // A question or a prize has its ends trimmed and its length kept by the Core; nothing else is done to it.
    const words = HOSTILE_NAMES.map((w) => w.trim().slice(0, 60));
    const short = words.map((w) => w.slice(0, 25).trim());
    const user = (name: string, i: number) => ({ id: `u${i}`, login: `user${i}`, displayName: name });
    const five = short.slice(0, 5);
    const LIVE: Record<LookCardType, { live: Record<string, unknown>; found: readonly string[] }> = {
      poll: {
        live: { poll: { id: "p", question: words[1], choices: five.map((title) => ({ title, votes: 3 })), endsAt: at + 90_000, phase: "live" } },
        found: [words[1]!, ...five],
      },
      prediction: {
        live: {
          prediction: {
            ...{ id: "r", question: words[2], locksAt: at + 90_000, phase: "open", winner: null },
            outcomes: five.map((title) => ({ title, points: 5, people: 1 })),
          },
        },
        found: [words[2]!, ...five],
      },
      "hype-train": {
        live: {
          train: {
            ...{ id: "t", level: 2, progress: 5, goal: 10, endsAt: at + 90_000, topBits: short[0], topSubs: short[1] },
            ...{ sharedWith: [], kind: "regular", levelUpAt: null },
          },
        },
        found: [short[0]!, short[1]!],
      },
      "chat-highlight": {
        live: {
          message: { id: "m", userId: "1", name: HOSTILE_NAMES[1], color: "#ffffff", badges: [], action: false, fragments: [{ text: HOSTILE_NAMES[0]! }] },
        },
        found: [HOSTILE_NAMES[1]!, HOSTILE_NAMES[0]!],
      },
      "giveaway-card": {
        live: {
          giveaway: {
            ...{ id: "g", phase: "open", prize: words[0], openedAt: at, endsAt: at + 90_000, count: 3, who: words[3], test: false },
            last: five.slice(0, 3).map((name, i) => ({ name, at: at - i * 1_000 })),
            enter: { command: "!join", reward: words[1]!.slice(0, 45), word: null },
          },
        },
        found: [words[0]!, words[3]!, ...five.slice(0, 3)],
      },
      "heist-card": {
        live: {
          heist: {
            ...{ id: "h", phase: "gathering", currency: "Coins", startedAt: at, endsAt: at + 90_000, joinLine: "!heist" },
            crew: five.map((name, i) => ({ user: user(name, i), bet: 5 })),
          },
        },
        found: five,
      },
    };
    for (const type of TYPES) {
      const { html, css } = type === "hype-train" ? { html: "<p>{bits}</p><p>{subs}</p>", css: "" } : emptyLook(type);
      server.give(type, type === "giveaway-card" ? `${html}<p>{who}</p><p each="entry">{name}</p>` : html, css, type);
      put(type, LIVE[type].live, { look: type });
      await c.until("shown", type);
      const got = await inLook<{ text: string; elements: string[]; attributes: string[]; ran: boolean }>(
        `({
        text: document.body.textContent,
        elements: [...new Set([...document.body.querySelectorAll("*")].map((e) => e.localName))],
        attributes: [...new Set([...document.body.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()))].filter((a) => a !== "class" && a !== "style"),
        ran: "__ran" in window,
      })`,
        type,
      );
      for (const word of LIVE[type].found) expect(got.text, type).toContain(word);
      expect({ ...got, text: "" }, type).toEqual({ text: "", elements: ["p"], attributes: [], ran: false });
    }
    expect(new Set(ofFrames())).toEqual(new Set(["/overlay/look.js"]));
    expect(await c.page.evaluate('"__ran" in window')).toBe(false);
  });

  const WINNER = "TheOneWhoWon";
  const NAMES = ["Ann1", "Bob2", "Cat3", "Dan4", "Eve5", WINNER];
  const draw = (startedAt: number, over: Record<string, unknown> = {}) => ({
    giveaway: {
      ...{ id: "g", phase: "drawing", prize: "A key", count: 9, winner: WINNER, startedAt, onWheel: false, test: false },
      shuffle: NAMES,
      ...over,
    },
  });
  /** The theme's own card, which is in a shadow root on the overlay page itself. */
  const THEMES_BODY = 'document.querySelector(".ss-drawn").shadowRoot.querySelector("body")';
  /** The names that are anywhere in the look now, and those on the built-in card under it. */
  const namesNow = async (): Promise<{ look: string[]; builtIn: string[] }> => {
    const [look, builtIn] = await Promise.all([inLook<string>("document.documentElement.outerHTML"), c.page.evaluate<string>(`${THEMES_BODY}.innerHTML`)]);
    const among = (html: string) => NAMES.filter((name) => html.includes(name));
    return { look: among(look), builtIn: among(builtIn) };
  };

  it("never has a name of the draw anywhere in it before the built-in card shows it, says who won only once it has landed, and has nothing of a draw that is on the Wheel", async () => {
    const { html, css } = builtInLook("giveaway-card");
    // Every value there is, so a name that came early in any of them would be seen. Dan4 does, being in the look itself: the control.
    server.give("card", `${html}<p>Dan4 {name} {before} {after} {heading} {status} {label} {how} {who}</p>`, css, "giveaway-card");
    await withClock();
    put("giveaway-card", { giveaway: { id: "g", phase: "closed", prize: "A key", count: 9, test: false } });
    await c.until("shown", "card");
    const from = (await c.hold()) + 300;
    const shown = new Set<string>();
    const early = new Set<string>();
    const note = async (): Promise<void> => {
      const now = await namesNow();
      now.builtIn.forEach((name) => shown.add(name));
      now.look.filter((name) => !shown.has(name)).forEach((name) => early.add(name));
    };
    await note();
    put("giveaway-card", draw(from));
    const isLanded = async (): Promise<boolean> => (await inLook<string>("document.body.className")).includes("landed");
    let passed = -300;
    for (; !(await isLanded()); passed += 20) {
      expect(passed).toBeLessThan(GIVEAWAY_DRAW_MS);
      await c.pass(20);
      await note();
    }
    expect(passed).toBeGreaterThanOrEqual(GIVEAWAY_DRAW_MS);
    expect([...shown].sort()).toEqual([...NAMES].sort());
    expect([...early]).toEqual(["Dan4"]);

    // The names on the Wheel: the card steps aside, and so does what it knows.
    put("giveaway-card", { giveaway: { id: "g2", phase: "closed", prize: "A key", count: 9, test: false } });
    await c.sees(async () => expect((await namesNow()).look).toEqual(["Dan4"]));
    put("giveaway-card", draw(await c.page.evaluate<number>("Date.now()"), { id: "g2", onWheel: true }));
    await c.sees(async () => expect(await inLook("document.body.className")).toMatch(/on-wheel/));
    for (let i = 0; i < 20; i++) {
      await c.pass(50);
      expect((await namesNow()).look).toEqual(["Dan4"]);
    }
  });

  it("lets the built-in card take over half-way through a draw, and gives it back, with one card on show in every frame and nothing started again", async () => {
    const { html, css } = builtInLook("giveaway-card");
    server.give("card", html, css, "giveaway-card");
    await withClock();
    put("giveaway-card", { giveaway: { id: "g", phase: "closed", prize: "A key", count: 9, test: false } });
    await c.until("shown", "card");
    const from = (await c.hold()) + 1_500;
    // It has come in.
    await c.pass(1_200);
    await c.still("card");
    await c.page.evaluate(`(() => {
      const seen = (window.seen = new Set());
      window.came = 0;
      ${THEMES_BODY}.addEventListener("animationstart", (e) => (window.came += e.target.closest("body").matches(".coming") ? 1 : 0), true);
      const look = () => {
        const card = document.querySelector(".ss-drawn");
        const built = getComputedStyle(card).visibility === "visible" && ${THEMES_BODY}.getBoundingClientRect().height > 0;
        const frame = document.querySelector(".ss-look");
        const own = frame !== null && getComputedStyle(frame).opacity !== "0" && getComputedStyle(frame).display !== "none";
        seen.add([built && "built-in", own && "look"].filter(Boolean).join(" and "));
        window.__drawn(look);
      };
      look();
    })()`);
    const drawing = draw(from);
    put("giveaway-card", drawing);
    await c.pass(1_300);
    expect(await inLook("document.body.className")).toMatch(/drawing/);
    // It goes somewhere, which is one way for it to fail.
    await c.page.evaluate('document.querySelector("iframe.ss-look").src += "?again"');
    await until(async () => expect(await c.page.locator("iframe.ss-look").count()).toBe(0));
    const builtIn = () => c.page.evaluate<string>(`${THEMES_BODY}.textContent`);
    expect(await builtIn()).toContain("Drawing a winner");
    put("giveaway-card", drawing, { turn: 1 });
    await until(async () => expect(await c.page.locator("iframe.ss-look.is-shown").count()).toBe(1));
    await c.caughtUp();
    const classes = await inLook<string>("document.body.className");
    expect(classes).toMatch(/drawing/);
    expect(classes).not.toMatch(/coming|landed/);
    await c.pass(GIVEAWAY_DRAW_MS);
    expect(await inLook("document.body.className")).toMatch(/landed/);
    expect(await inLook("document.body.innerText")).toContain(WINNER);
    expect(await c.page.evaluate("[...window.seen].sort()")).toEqual(["built-in", "look"]);
    expect(await c.page.evaluate("window.came")).toBe(0);
  });

  it("shows a highlighted message with its pictures as bytes, and leaves nothing of it once a mod has removed it", async () => {
    server.pictures.set("e.25", png(56));
    const { html, css } = builtInLook("chat-highlight");
    server.give("card", html, css, "chat-highlight");
    const message = {
      ...{ id: "m1", userId: "4242", name: "mossy_owl", badges: [], action: false },
      fragments: [{ text: "well played " }, { emote: "25", text: "Kappa" }],
    };
    await withClock();
    put("chat-highlight", { message });
    await c.until("shown", "card");
    const images = () => inLook("[...document.images].map((i) => [i.alt, new URL(i.src).protocol])");
    await until(async () => expect(await images()).toEqual([["Kappa", "blob:"]]));
    expect(ofFrames()).toEqual(["/overlay/look.js"]);
    // Its way out, and in, are only on the clock's say.
    await c.hold();
    put("chat-highlight", { message: null });
    await c.caughtUp();
    expect(await inLook("document.body.className")).toMatch(/going/);
    await c.sees(async () => expect(await inLook<string>("document.body.outerHTML")).not.toMatch(/mossy_owl|well played|Kappa|4242/), 1_000);
    expect(
      await c.page.evaluate<boolean>("(() => { const f = document.querySelector('iframe.ss-look'); return f.offsetHeight > 0 && f.matches('.is-shown'); })()"),
    ).toBe(false);
    // Another one comes in as a new card.
    put("chat-highlight", { message: { ...message, id: "m2", fragments: [{ text: "again" }] } });
    await c.caughtUp();
    expect(await inLook("document.body.className")).toMatch(/coming/);
    expect(await inLook("document.body.innerText")).toContain("again");
  });
});
