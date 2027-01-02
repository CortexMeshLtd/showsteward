/**
 * MV-19 (decision 68): how the Giveaways screen names a pretend giveaway, and the numbers its editor takes. The screen
 * itself is in tests/features/modview. The page runs in a browser; here fake-dom.ts stands in for the DOM it uses.
 */
import { MOD_TICKS, type ModAction, type ModGiveawayNow, type ModTick, type ModViewData, MOD_TICK_INFO } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import type { Child } from "../dom.js";
import { drawn, type FakeElement, useFakeDom, words, all, buttonNamed, buttons, enabled } from "../fake-dom.js";
import type { Ctl, Model } from "../types.js";
import { giveawayFromDraft, giveawaysScreen } from "./giveaways.js";

useFakeDom();

// ---------------------------------------------------------------- the mod's page

const NOW = 1_800_000_000_000;
const person = (login: string) => ({ id: `id-${login}`, login, name: login });
const TRUSTED: ModTick[] = [...MOD_TICKS];

const BASE: Omit<ModGiveawayNow, "phase" | "endsAt" | "winners" | "drawingUntil" | "drawnBy"> = {
  run: "gr-run000001",
  giveawayId: "gv-elden01",
  name: "Elden Ring key",
  prize: "Elden Ring key (Steam)",
  kind: "entries",
  openedAt: NOW - 108_000,
  ways: '!join, or the reward "Enter the giveaway"',
  whoWords: "Followers of 7 days or more",
  price: null,
  count: 214,
  lastMinute: 38,
  recent: [
    { user: person("mossy_owl"), via: "!join", at: NOW - 1000, refused: null },
    { user: person("late_larry"), via: "!join", at: NOW - 9000, refused: "follows 2 days" },
  ],
  winnersWanted: 1,
  mode: "oneByOne",
  claimSeconds: 60,
  by: "You",
  pretend: false,
  cancelled: false,
  cancelWords: 'Nobody wins. The 31 channel point redemptions are refunded on Twitch, and the line "Cancelled" is said in chat.',
};
const OPEN: ModGiveawayNow = { ...BASE, phase: "open", endsAt: NOW + 192_000, winners: [], drawingUntil: null, drawnBy: null };
const ELDEN = {
  id: "gv-elden01",
  name: "Elden Ring key",
  prize: "Elden Ring key (Steam)",
  how: "",
  enter: { command: { on: true, word: "join" }, reward: { on: false, title: "Enter the giveaway", cost: 1000 }, anywhere: { on: false, word: "giveaway" } },
  who: { who: "anyone" as const, followDays: null, mods: false, vips: false, accountDays: null, watchMinutes: null, leaveOutPastWinners: true },
  timer: { closeMinutes: 5, remindMinutes: null },
  winners: { count: 1, mode: "oneByOne" as const, inChat: true, claimSeconds: 60 },
  lineSet: "friendly" as const,
  lines: {},
};

type RaffleRunning = Extract<ModViewData, { view: "giveaways" }>["raffle"]["running"];
function giveawaysView(now: ModGiveawayNow | null, why: string | null = null, running: RaffleRunning = null): Extract<ModViewData, { view: "giveaways" }> {
  return {
    view: "giveaways",
    now,
    saved: [{ id: ELDEN.id, name: ELDEN.name, prize: ELDEN.prize, line: "!join · free · 1 winner", version: 3, edit: ELDEN }],
    raffle: { on: true, pot: 5000, seconds: 60, currency: "Coins", running, why },
    live: true,
  };
}

interface Page {
  ctl: Ctl;
  acted: ModAction[];
  sheets: (() => Child)[];
}

function page(options: { phone: boolean; ticks: ModTick[]; view: Extract<ModViewData, { view: "giveaways" }> | undefined; offline?: boolean }): Page {
  const acted: ModAction[] = [];
  const sheets: (() => Child)[] = [];
  const m = {
    phone: options.phone,
    now: NOW,
    channel: "comedymonkey",
    level: options.ticks.includes("giveaways.run") ? "trusted" : "helper",
    ticks: new Set(options.ticks),
    views: options.view ? { giveaways: options.view } : {},
    link: { status: options.offline ? "offline" : "in", unreachable: false, channelKey: null, channelId: null, appOn: !options.offline },
    offline: {
      loaded: true,
      copy: options.offline ? { at: NOW - 3_600_000, level: "trusted", ticks: options.ticks, giveaways: [{ ...ELDEN, version: 3 }], outcomes: [] } : null,
      copyMissing: false,
      held: [],
      handled: [],
      heldError: null,
    },
    banners: [],
    drafts: new Map<string, string>(),
    ui: new Map<string, unknown>(),
  } as unknown as Model;
  const ctl = {
    m,
    redraw: () => undefined,
    act: (action: ModAction) => {
      acted.push(action);
      return Promise.resolve(true);
    },
    hold: (action: ModAction) => {
      acted.push(action);
      return Promise.resolve(true);
    },
    ask: () => Promise.resolve(null),
    openSheet: (_key: string, draw: () => Child) => sheets.push(draw),
    closeSheet: () => undefined,
    toast: () => undefined,
    draft: (key: string, initial: string) => m.drafts.get(key) ?? initial,
    setDraft: (key: string, value: string) => m.drafts.set(key, value),
    dropDrafts: (prefix: string) => {
      for (const key of [...m.drafts.keys()]) if (key.startsWith(prefix)) m.drafts.delete(key);
    },
    ui: <T>(key: string, initial: T) => (m.ui.has(key) ? (m.ui.get(key) as T) : initial),
    setUi: (key: string, value: unknown) => m.ui.set(key, value),
    dismiss: () => undefined,
  } as unknown as Ctl;
  return { ctl, acted, sheets };
}

const body = (p: Page): FakeElement => drawn(giveawaysScreen.body(p.ctl));

describe("MV-19 nothing open", () => {
  it("says a pretend giveaway is one, in the words of the panel: a Try it is no rehearsal", () => {
    const pretend = words(body(page({ phone: true, ticks: TRUSTED, view: giveawaysView({ ...OPEN, pretend: true }) })));
    expect(pretend).toContain("Pretend entrants: nothing is said in chat, no Coins move and Twitch isn't asked.");
    expect(pretend).not.toContain("rehearsal");
  });

  it("says a running raffle is a rehearsal's, with pretend viewers, as a pretend giveaway does", () => {
    const real = words(
      body(page({ phone: true, ticks: TRUSTED, view: giveawaysView(null, null, { pot: 1000, endsAt: NOW + 18_000, joined: 3, pretend: false }) })),
    );
    expect(real).toContain("A raffle for 1,000 Coins is open: 3 have joined.");
    expect(real).not.toContain("pretend");
    const pretend = words(
      body(page({ phone: true, ticks: TRUSTED, view: giveawaysView(null, null, { pot: 1000, endsAt: NOW + 18_000, joined: 3, pretend: true }) })),
    );
    expect(pretend).toContain("A pretend raffle for 1,000 Coins is open: 3 have joined.");
    expect(pretend).toContain("A rehearsal: pretend viewers, no Coins move and nothing goes to Twitch chat.");
  });
});

describe("the editor's numbers", () => {
  const draft = (nums: Partial<Record<string, string>>) => ({
    g: { ...ELDEN, name: " Merch " },
    nums: { cost: "1000", followDays: "", accountDays: "", watchMinutes: "", closeMinutes: "5", remindMinutes: "", count: "1", claimSeconds: "60", ...nums },
    touched: new Set<never>(),
    lines: false,
  });

  it("reads what was typed, empty as none where none is allowed", () => {
    expect(giveawayFromDraft(draft({ closeMinutes: "", count: "3" }))).toMatchObject({ name: "Merch", timer: { closeMinutes: null }, winners: { count: 3 } });
  });

  it("says why a number can't be used", () => {
    expect(giveawayFromDraft(draft({ count: "" }))).toBe("Winners: write a number.");
    expect(giveawayFromDraft(draft({ claimSeconds: "5" }))).toBe("Seconds to answer (empty: no timer): 10 to 600.");
    expect(giveawayFromDraft({ ...draft({}), g: { ...ELDEN, name: "  " } })).toBe("Give it a name.");
  });
});

describe("MV-19 while one runs", () => {
  const WINNER: ModGiveawayNow = {
    ...BASE,
    phase: "winner",
    endsAt: null,
    winners: [
      {
        place: 1,
        user: person("kettle_kat"),
        state: "waiting",
        drawnAt: NOW - 22_000,
        inDraw: 212,
        claimUntil: NOW + 38_000,
        answeredAt: null,
        facts: "in chat · follows 9 months",
        chatSince: [{ at: NOW - 12_000, text: "wait WHAT no way!! thank you" }],
      },
    ],
    drawingUntil: null,
    drawnBy: "PixelWarden",
  };
  const names = (out: FakeElement) => buttons(out).map((each) => each.textContent.trim());
  const chip = (p: Page) => words(drawn(giveawaysScreen.top(p.ctl)!.extra));

  it("counts down and lists who entered, and keeps the reminder, more time and Cancel under More on a phone", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: giveawaysView(OPEN) });
    const out = body(p);
    const text = words(out);
    expect(chip(p)).toContain("Open");
    for (const part of ["214entered", "3:12 left", "· followers of 7 days or more", "Just entered", "mossy_owl!join · now", "late_larryfollows 2 days"])
      expect(text).toContain(part);
    // The countdown and the bar carry their times for render.ts's tick.
    expect(all(out, (each) => each.attributes.has("data-until"))[0]!.getAttribute("data-until")).toBe(String(OPEN.endsAt));
    const bar = all(out, (each) => each.attributes.has("data-bar-until"))[0]!;
    expect([bar.getAttribute("data-bar-until"), bar.style.props.get("--v")]).toEqual([String(OPEN.endsAt), "36%"]);
    buttonNamed(out, "More").click();
    const more = drawn(p.sheets.at(-1)!());
    expect(names(more)).toEqual(["Send a reminder", "Add 5 minutes", "Cancel…", "Close"]);
    buttonNamed(more, "Add 5 minutes").click();
    buttonNamed(more, "Cancel…").click();
    buttonNamed(drawn(p.sheets.at(-1)!()), "Cancel the giveaway").click();
    expect(p.acted.map((a) => a.type)).toEqual(["giveaways.addTime", "giveaways.cancel"]);
  });

  it("has all of it in view on a computer, and lets nothing else start", () => {
    const p = page({ phone: false, ticks: TRUSTED, view: giveawaysView(OPEN, "A giveaway is open. Start the raffle once it's done.") });
    const out = body(p);
    const text = words(out);
    for (const part of ["Who entered", "214entered · 38 in the last minute", "1 winner, 60 s to answer", "not let in: follows 2 days"])
      expect(text).toContain(part);
    expect(text).not.toContain("Run one of");
    const greyed = ["Send a reminder", "Add 5 minutes", "Cancel…", "Pick someone in chat now", "Coins raffle"].filter(
      (name) => !enabled(buttonNamed(out, name)),
    );
    expect(greyed).toEqual(["Pick someone in chat now", "Coins raffle"]);
    buttonNamed(out, "Add 5 minutes").click();
    expect(p.acted).toEqual([{ type: "giveaways.addTime", run: "gr-run000001" }]);
  });

  it("shows the winner, the time to answer and who drew, and draws again or accepts that one", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: giveawaysView(WINNER) });
    const out = body(p);
    const text = words(out);
    expect(chip(p)).toContain("Winner drawn");
    for (const part of ["1 of 212 · in chat · follows 9 months", "wait WHAT no way!! thank you", "Drawn by PixelWarden. Nothing is drawn again by itself"])
      expect(text).toContain(part);
    const ring = all(out, (each) => each.className.split(" ").includes("ring"))[0]!;
    expect([ring.getAttribute("data-ring-total"), ring.style.props.get("--v"), words(ring)]).toEqual(["60000", "63%", "0:38"]);
    buttonNamed(out, "Draw again").click();
    buttonNamed(out, "Accept").click();
    expect(p.acted).toEqual([
      { type: "giveaways.redraw", run: "gr-run000001", place: 1 },
      { type: "giveaways.accept", run: "gr-run000001", place: null },
    ]);
  });

  it("gives a Helper a look and no buttons, and nobody a Run while ShowSteward is closed", () => {
    const helper = MOD_TICKS.filter((tick) => MOD_TICK_INFO[tick].helper);
    const seen = [OPEN, WINNER, null].map((now) => body(page({ phone: true, ticks: helper, view: giveawaysView(now) })));
    expect(seen.map(names)).toEqual([[], [], []]);
    expect(words(seen[0]!)).toContain("As a HelperYou see the giveaway and who entered. Running it is for Trusted mods.");
    expect(words(seen[0]!)).toContain("mossy_owl");
    const closed = body(page({ phone: false, ticks: TRUSTED, view: undefined, offline: true }));
    expect([words(closed).includes("Elden Ring key!join · 1 winner"), names(closed).includes("Run"), enabled(buttonNamed(closed, "Change"))]).toEqual([
      true,
      false,
      true,
    ]);
    expect(words(body(page({ phone: true, ticks: TRUSTED, view: undefined })))).toBe("Getting the giveaways…");
  });
});
