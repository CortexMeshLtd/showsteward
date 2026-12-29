/**
 * The looks of the event list, the leaderboard, Top of the stream, now playing, next stream, the countdown, text and the end
 * credits (decision 72), in a real Chromium with the checker switched off. The built-in widget is underneath, from the same
 * settings, so what a look says is held against it, whatever it is set to.
 */
import { END_CREDITS_SAMPLE, LOOK_MADE_UP, NEW_LOOK_WIDGETS, type LookStepId, type LookType, type PlayerStateWidget } from "@showsteward/protocol";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { until } from "../ports/testing.js";
import { builtInLook } from "./built-in.js";
import { chatServer, HASH, png, type ChatPage, type ChatServer } from "./testing/chat-page.js";
import { HOSTILE_NAMES } from "./testing/hostile.js";

let served: ChatServer;
let c: ChatPage;
const COVER = "music-art/sample-cover";
const CARD = { artwork: true, artist: true, requestText: "Requested by {name}" };

beforeAll(async () => {
  served = await chatServer();
}, 120_000);
afterAll(() => served?.stop());
beforeEach(async () => {
  await c?.page.context().close();
  served.pictures.clear();
  served.pictures.set(COVER, png(400));
  c = await served.open();
});

/** Another page, whose clock the test may stop. */
const withClock = async (): Promise<void> => {
  await c.page.context().close();
  c = await served.open({ clock: true });
};

type Set = readonly [what: string, props: Record<string, unknown>, steps?: readonly LookStepId[]];
/** The settings each has, and what can happen to it. The first is what is new on an overlay. */
const KINDS: Readonly<Partial<Record<LookType, readonly Set[]>>> = {
  "event-list": [
    ["as it is new", {}],
    ["newest at the bottom, three of them", { newest: "bottom", count: 3, title: "Lately" }, ["more", "donation"]],
    ["no amounts, no title and only some kinds", { amounts: false, title: "", kinds: ["follow", "raid"], fontSize: 40 }],
  ],
  leaderboard: [
    ["as it is new", {}],
    ["three of them with no amounts", { howMany: 3, showAmounts: false, title: "Rich list" }, ["more"]],
    ["nobody yet", { title: "" }, ["none"]],
  ],
  "stream-tops": [
    ["as it is new", {}],
    [
      "rows of their own, with nobody yet",
      { rows: [{ kind: "biggest-raid", label: "Raiders" }, { kind: "top-donor" }], emptyText: "Is it you?", title: "" },
      ["none"],
    ],
    ["no amounts", { amounts: false }, ["more", "long"]],
  ],
  "now-playing": [
    ["as it is new", {}],
    ["bigger, and no cover", { textSize: 150 }, ["more"]],
  ],
  "next-stream": [
    ["as it is new", {}],
    ["no category, with the time zone", { category: false, timeZone: true, label: "", fontSize: 60, align: "left" }],
    ["on holiday", {}, ["holiday"]],
  ],
  countdown: [
    ["as it is new", { label: "Back in" }],
    ["over, with words for it", { label: "", doneText: "Here we go", fontSize: 90, align: "right" }, ["over"]],
  ],
  "text-label": [
    ["as it is new", { text: "Building a hat shop\nand a roof" }],
    ["on a card", { text: "Building a hat shop", card: true, label: "Tonight", size: 60, align: "center" }],
  ],
  "end-credits": [
    ["as it is new", {}],
    ["some groups, in another order", { order: ["mods", "followers"], groups: ["mods", "followers", "raids"], firstLine: "", speed: 30 }],
    ["the last card", { lastCard: "Bye until {next_stream}" }, ["over"]],
  ],
};
const TYPES = Object.keys(KINDS) as LookType[];

function widget(type: LookType, props: Record<string, unknown> = {}, steps: readonly LookStepId[] = [], more: Partial<PlayerStateWidget> = {}) {
  const now = Date.now();
  const { width, height } = NEW_LOOK_WIDGETS[type];
  const live = LOOK_MADE_UP[type]!.live({ props, steps: steps.map((id, i) => ({ n: i + 1, id })), since: now, now, card: CARD }) ?? {};
  return {
    ...{ id: type, type, x: 0, y: 0, width, height, props, live: { look: "marquee", ...live } },
    lookFrame: { look: type, hash: HASH, at: 1, turn: 0 },
    ...more,
  } as Partial<PlayerStateWidget> & { live: Record<string, unknown> };
}
const give = (type: LookType, html = builtInLook(type).html, css = builtInLook(type).css) => served.give(type, html, css, type);

/** Every word drawn under an element, in order, as a reader has them, without what is on its way out. */
const WORDS = `(root) => {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const words = [];
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    let seen = true;
    for (let e = node.parentElement; e; e = e.parentElement) {
      if (e.classList.contains("is-going") || e.classList.contains("leaving") || getComputedStyle(e).display === "none") seen = false;
      if (e === root) break;
    }
    if (seen) words.push(node.data);
  }
  return words.join(" ").replace(/\\s+/g, " ").trim();
}`;
const inLook = <T>(type: LookType, code: string): Promise<T> => c.frame(type).evaluate<T>(code);
const says = (type: LookType): Promise<string> => inLook(type, `(${WORDS})(document.body)`);
/** The theme's own HTML of a widget, which is in a shadow root on the overlay page itself. */
const BUILT_IN = (type: LookType) =>
  `((w) => w.querySelector(".ss-drawn")?.shadowRoot.querySelector("html") ?? w)(document.querySelector('[data-type="${type}"]'))`;
const builtInSays = (type: LookType): Promise<string> => c.page.evaluate<string>(`(${WORDS})(${BUILT_IN(type)})`);
const fromFrames = () => c.asked.filter((r) => r.from.includes("/look/")).map((r) => new URL(r.url).pathname);
const outside = () => c.asked.filter((r) => !r.url.startsWith(`http://127.0.0.1:${c.port}/`));

describe("the looks of widgets that tell of the stream, in a real browser", () => {
  it.each(TYPES)("%s says what the built-in one says, however it is set, and as it changes", async (type) => {
    give(type);
    // A clock ticks while the last words are still there.
    const noNumbers = (words: string) => words.replace(/\d+/g, "0");
    let last = "";
    for (const [what, props, steps] of KINDS[type]!) {
      c.show(widget(type, props, steps));
      await c.until("shown", type);
      let said = "";
      await until(async () => {
        const [own, builtIn] = await Promise.all([says(type), builtInSays(type)]);
        // Until the new settings arrive, both still say what they said at the last ones, and so say the same.
        expect(noNumbers(own), what).not.toBe(last);
        expect(own, what).not.toBe("");
        expect(own, what).toBe(builtIn);
        said = own;
      });
      last = noNumbers(said);
    }
    expect(outside()).toEqual([]);
    expect([...new Set(fromFrames())]).toEqual(["/overlay/look.js"]);
  });

  /** Where a viewer's or the streamer's words can come from in each, as long as each may be. */
  const to = (most: number, words: string) => words.slice(0, most);
  const WORDS_IN: Readonly<Partial<Record<LookType, (words: string, i: number) => Record<string, unknown>>>> = {
    "event-list": (w, i) => ({ title: to(60, w), events: [{ id: String(i), kind: "donation", name: to(64, w), amount: to(40, w) }] }),
    leaderboard: (w) => ({
      title: to(40, w),
      board: { rows: [{ place: 1, user: { id: "1", login: "a", displayName: to(64, w) }, balance: 5 }], currency: "Coins", movedUp: null },
    }),
    "stream-tops": (w) => ({
      title: to(60, w),
      rows: [{ kind: "top-cheerer", label: to(30, w) }],
      leaders: { "top-cheerer": { name: to(64, w), amount: to(40, w) } },
    }),
    "now-playing": (w, i) => ({ playing: { id: String(i), title: w, artist: w, art: true, artwork: null, requested: w, until: null } }),
    "next-stream": (w) => ({
      label: to(60, w),
      next: { startsAt: Date.UTC(2030, 0, 4, 19), zone: "Europe/London", title: w, category: w, holidayUntil: null },
    }),
    countdown: (w) => ({ label: to(60, w), doneText: to(60, w), endsAt: 1 }),
    "text-label": (w) => ({ label: to(60, w), text: w }),
    "end-credits": (w) => ({
      ...{ firstLine: to(80, w), lastCard: to(120, w) },
      credits: { ...END_CREDITS_SAMPLE, followers: [{ name: to(64, w), detail: to(100, w) }], music: [{ name: to(64, w), detail: w }] },
    }),
  };

  it.each(TYPES)("%s writes names, titles and labels as those very letters, whatever they hold", async (type) => {
    give(type);
    const elements = () => inLook<string>(type, '[...new Set([...document.querySelectorAll("*")].map((e) => e.localName))].sort().join()');
    const all = () => inLook<{ styles: number; ran: boolean }>(type, '({ styles: document.querySelectorAll("style").length, ran: "__ran" in window })');
    const show = (words: string, i: number) => c.show(widget(type, {}, [], { live: { look: "marquee", ...WORDS_IN[type]!(words, i) } }));
    show("Plain words", 99);
    await c.until("shown", type);
    await until(async () => expect((await says(type)).toLowerCase()).toContain("plain words"));
    const [before, plain] = [await elements(), await all()];
    expect(plain.ran).toBe(false);
    for (const [i, words] of HOSTILE_NAMES.entries()) {
      show(words, i);
      // A marker of each that has to be there as letters. Waited for first: until the new words arrive, both still say the last ones.
      await until(async () => expect(await says(type), words).toContain(["<script>", "<img", "</div>", "{amount}", "';}body", "&lt;b"][i]));
      await until(async () => expect(await says(type), words).toBe(await builtInSays(type)));
      expect(await all(), words).toEqual(plain);
      expect(await elements(), words).toBe(before);
    }
    expect(outside()).toEqual([]);
    expect(await c.page.evaluate<boolean>('"__ran" in window')).toBe(false);
  });

  it.each([
    ["event-list", ".row", 4, 1],
    ["leaderboard", ".row", 5, 0],
    ["stream-tops", ".row", 3, 0],
  ] as const)("%s keeps the lines it has when one comes or they change places, and starts none of them again", async (type, line, kept, fresh) => {
    const css = `${builtInLook(type).css}\n${line} { animation: arrives 200ms both } @keyframes arrives { from { opacity: 0 } }`;
    give(type, builtInLook(type).html, css);
    await withClock();
    c.show(widget(type));
    await c.until("shown", type);
    const LINES = `[...document.querySelectorAll("${line}")].filter((l) => !l.classList.contains("leaving"))`;
    await c.still(type);
    await inLook(
      type,
      // Every line that is ever seen part way in, in each frame drawn.
      `(() => {
        for (const l of ${LINES}) l.mine = true;
        const half = (window.half = { mine: 0, fresh: 0 });
        const look = () => {
          for (const l of ${LINES}) if (getComputedStyle(l).opacity !== "1") l.mine ? half.mine++ : (half.fresh = 1);
          window.__drawn(look);
        };
        look();
      })()`,
    );
    const before = await says(type);
    await c.hold();
    c.show(widget(type, {}, ["more"]));
    // The leaderboard changes once in three seconds at most.
    await c.sees(async () => expect(await says(type)).not.toBe(before), 5_000);
    await c.sees(async () => expect(await says(type)).toBe(await builtInSays(type)));
    await c.still(type);
    expect(await inLook(type, `({ kept: ${LINES}.filter((l) => l.mine).length, half: window.half })`)).toEqual({ kept, half: { mine: 0, fresh } });
    // Taken away: nothing of it is left in the frame at all.
    c.show(widget(type, {}, ["none"], type === "event-list" ? { live: { look: "marquee", events: [] } } : {}));
    await c.sees(async () => expect(await inLook<string>(type, "document.body.textContent")).not.toMatch(/mossy_owl|Rookwood|alexplays/));
  });

  it("keeps the names that are still in the credits where they are, and takes the others out", async () => {
    give("end-credits");
    c.show(widget("end-credits"));
    await c.until("shown", "end-credits");
    await inLook("end-credits", 'document.querySelector(".group").mine = true');
    c.show(widget("end-credits", { showFollowers: true, groups: ["followers"] }));
    await until(async () => expect(await inLook<string>("end-credits", "document.body.textContent")).not.toContain("Kettle_Kat"));
    expect(await inLook("end-credits", '[...document.querySelectorAll(".group")].map((g) => g.mine)')).toEqual([true]);
  });

  it("counts down on its own, and says when it is over at the same moment as the built-in one", async () => {
    give("countdown", '<div class="time">{time}</div><i class="bar"></i>', ".bar { display: block; height: 10px; width: calc(var(--percent) * 1px) }");
    await withClock();
    const counts = (now: number) => c.show(widget("countdown", {}, [], { live: { startedAt: now - 2_000, endsAt: now + 3_000, doneText: "Now" } }));
    counts(await c.page.evaluate<number>("Date.now()"));
    await c.until("shown", "countdown");
    counts(await c.hold());
    await c.caughtUp();
    const bar = () => inLook<number>("countdown", 'document.querySelector(".bar").getBoundingClientRect().width');
    const first = await bar();
    expect(first).toBeGreaterThan(5);
    expect(first).toBeLessThan(65);
    const over = async () => [
      (await says("countdown")) === "Now",
      await inLook("countdown", 'document.querySelector(".over") !== null || document.body.classList.contains("over")'),
      (await builtInSays("countdown")) === "Now",
    ];
    for (let left = 3_000; left > 0; left -= 100) {
      expect(await over()).toEqual([false, false, false]);
      await c.pass(100);
    }
    expect([await bar(), ...(await over())]).toEqual([0, true, true, true]);
  });

  it("rolls the credits level with the built-in ones, also from part-way, and ends when they do", async () => {
    give("end-credits");
    c.show(widget("end-credits"));
    await c.until("shown", "end-credits");
    interface Roll {
      /** When it was at its top, by the computer's clock, and how long it takes: the same whenever it is asked. */
      readonly began: number;
      readonly lengthMs: number;
      readonly share: number;
    }
    // The page itself and the shadow root each know only their own animations.
    const roll = (root: string) => `(() => {
      const [{ timing, at }] = ${root}.getAnimations()
        .map((a) => ({ timing: a.effect.getComputedTiming(), at: Number(a.currentTime) }))
        .sort((a, b) => b.timing.duration - a.timing.duration);
      return { began: Date.now() - (at - timing.delay), lengthMs: timing.duration, share: timing.progress ?? 0 };
    })()`;
    const own = () => inLook<Roll>("end-credits", roll("document"));
    const builtIn = () => c.page.evaluate<Roll>(roll(`${BUILT_IN("end-credits")}.getRootNode()`));
    const level = async (): Promise<Roll> => {
      const [a, b] = [await own(), await builtIn()];
      expect(a.lengthMs).toBe(b.lengthMs);
      expect(Math.abs(a.began - b.began)).toBeLessThan(a.lengthMs * 0.03);
      expect(b.share).toBeLessThan(1);
      return a;
    };
    const first = await level();
    // From part-way.
    expect(first.share).toBeGreaterThan(0.3);
    // Taken off and put back: it goes on from where the credits have got to.
    c.show({ ...widget("end-credits"), lookFrame: undefined });
    await until(async () => expect((await builtIn()).share).toBeGreaterThan(first.share + 0.06));
    c.show(widget("end-credits"));
    await c.until("shown", "end-credits");
    await level();
    // "From the top" starts both again.
    c.show(widget("end-credits", {}, ["start"]));
    await until(async () => expect((await own()).began).toBeGreaterThan(first.began + first.lengthMs * 0.3));
    c.show(widget("end-credits", {}, ["start", "over"]));
    await until(async () => {
      expect(await says("end-credits")).toBe(await builtInSays("end-credits"));
      expect(await inLook("end-credits", 'document.querySelector(".over") !== null || document.body.classList.contains("over")')).toBe(true);
    });
  });

  it("rolls the credits whatever this PC is set to, and in ShowSteward's own windows turns them in steps on one set to less movement", async () => {
    await withClock();
    await c.page.emulateMedia({ reducedMotion: "reduce" });
    try {
      give("end-credits");
      const isStill = () => inLook("end-credits", 'document.querySelector(".still") !== null || document.body.classList.contains("still")');
      // On stream, what viewers see is the streamer's choice.
      c.show(widget("end-credits"));
      await c.until("shown", "end-credits");
      expect(await isStill()).toBe(false);
      c.show([]);
      await until(async () => expect(await c.page.locator('[data-type="end-credits"]').count()).toBe(0));
      // As the Studio's own previews have it (preview-player.ts).
      await c.page.evaluate('document.documentElement.style.setProperty("--ss-calm", "1")');
      c.show(widget("end-credits"));
      // How many boxfuls of 85% have gone up.
      const boxfuls = () =>
        inLook<number>("end-credits", "-new DOMMatrix(getComputedStyle(document.querySelector('.roll')).transform).f / (innerHeight * 0.85)");
      await until(async () => expect(await isStill()).toBe(true));
      expect(await inLook("end-credits", "document.getAnimations().length")).toBe(0);
      const seen = new Set<number>();
      await c.hold();
      await c.sees(async () => expect(seen.add(await boxfuls()).size).toBeGreaterThan(1));
      expect([...seen].map((n) => Math.abs(n - Math.round(n)) < 0.01)).toEqual([...seen].map(() => true));
    } finally {
      await c.page.evaluate('document.documentElement.style.removeProperty("--ss-calm")');
      await c.page.emulateMedia({ reducedMotion: null });
    }
  });

  it("hands the frame the track's cover as bytes, made smaller, and does without one that is missing or never comes", async () => {
    // But for the last card's, on its way out.
    const images = () =>
      inLook<{ from: string; px: number }[]>(
        "now-playing",
        "[...document.images].filter((i) => !i.closest('.leaving')).map((i) => ({ from: new URL(i.src).protocol, px: i.naturalWidth }))",
      );
    give("now-playing");
    served.pictures.set(COVER, png(2000));
    c.show(widget("now-playing"));
    await c.until("shown", "now-playing");
    await until(async () => expect(await images()).toEqual([{ from: "blob:", px: 512 }]));
    for (const [what, found] of [
      ["missing", null],
      ["slow", "never"],
      ["not a picture", Buffer.from("<svg onload='1'>")],
    ] as const) {
      served.pictures.delete(`music-art/${what[0]}`);
      if (found) served.pictures.set(`music-art/${what[0]}`, found);
      const { playing } = widget("now-playing", {}, ["more"]).live as { playing: Record<string, unknown> };
      c.show(widget("now-playing", {}, [], { live: { playing: { ...playing, id: what, title: what, artwork: `/music-art/${what[0]}` } } }));
      await until(async () => expect(await says("now-playing")).toContain(what));
      // Asked for, and answered but for the one that never is.
      await until(() => c.asked.some((r) => r.url.endsWith(`/music-art/${what[0]}`)));
      if (found !== "never")
        await until(async () =>
          expect(await c.page.evaluate("window.__handed")).toContainEqual(["no-picture", expect.stringContaining(`/music-art/${what[0]}`)]),
        );
      expect(await images(), what).toEqual([]);
    }
    expect([...new Set(fromFrames())]).toEqual(["/overlay/look.js"]);
  });

  it("lets a look have pictures from bytes only where its kind shows some, and from an outside server never", async () => {
    for (const type of TYPES) {
      give(type);
      const policy = (await c.page.request.get(`http://127.0.0.1:${c.port}/look/${type}/${HASH}/`)).headers()["content-security-policy"]!;
      expect([type, /img-src[^;]*blob:/.test(policy)]).toEqual([type, type === "now-playing"]);
      expect(policy, type).not.toMatch(/https?:\/\/(?!(127\.0\.0\.1|localhost):)|\*/);
    }
  });
});
