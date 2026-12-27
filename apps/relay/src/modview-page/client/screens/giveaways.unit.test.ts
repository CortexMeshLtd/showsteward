/**
 * MV-19 (decision 68): the Giveaways screen drawn for each state, on a phone and a computer: open, a winner drawn,
 * nothing open, and as a Helper. The page runs in a browser; here
 * fake-dom.ts stands in for the DOM it uses, so what is drawn can be read as text and pressed.
 */
import { MOD_TICK_INFO, MOD_TICKS, type ModAction, type ModGiveawayNow, type ModTick, type ModViewData } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import type { Child } from "../dom.js";
import { all, buttonNamed, buttons, drawn, enabled, type FakeElement, useFakeDom, words } from "../fake-dom.js";
import type { Ctl, Model } from "../types.js";
import { giveawayFromDraft, giveawaysScreen } from "./giveaways.js";

useFakeDom();

// ---------------------------------------------------------------- the mod's page

const NOW = 1_800_000_000_000;
const person = (login: string) => ({ id: `id-${login}`, login, name: login });
const TRUSTED: ModTick[] = [...MOD_TICKS];
const HELPER: ModTick[] = MOD_TICKS.filter((tick) => MOD_TICK_INFO[tick].helper);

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

// ---------------------------------------------------------------- the states

describe("MV-19 a giveaway open", () => {
  it("shows the count, the time left, who entered and Close entries on a phone (MV-19-p1)", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: giveawaysView(OPEN) });
    const top = giveawaysScreen.top(p.ctl)!;
    expect(top.title).toBe("Giveaways");
    expect(top.sub).toBe("Elden Ring key (Steam)");
    expect(words(drawn(top.extra))).toContain("Open");
    const out = body(p);
    const text = words(out);
    expect(text).toContain("214entered");
    expect(text).toContain("3:12 left");
    expect(text).toContain('!join, or the reward "Enter the giveaway" · followers of 7 days or more');
    expect(text).toContain("Just entered");
    expect(text).toContain("mossy_owl!join · now");
    expect(text).toContain("late_larryfollows 2 days");
    // The countdown and the bar carry their times for render.ts's tick.
    expect(all(out, (each) => each.attributes.has("data-until"))[0]!.getAttribute("data-until")).toBe(String(OPEN.endsAt));
    expect(all(out, (each) => each.attributes.has("data-bar-until"))[0]!.style.props.get("--v")).toBe("36%");
    buttonNamed(out, "Close entries").click();
    expect(p.acted).toEqual([{ type: "giveaways.close", run: "gr-run000001" }]);
    // More: a reminder, five more minutes, and Cancel with everything given back.
    buttonNamed(out, "More").click();
    const more = drawn(p.sheets.at(-1)!());
    expect(buttons(more).map((each) => each.textContent.trim())).toEqual(["Send a reminder", "Add 5 minutes", "Cancel…", "Close"]);
    buttonNamed(more, "Cancel…").click();
    const confirm = drawn(p.sheets.at(-1)!());
    // The words the Core sends, with how much goes back (giveawayCancelWords), not a sentence of its own.
    expect(words(confirm)).toContain("The 31 channel point redemptions are refunded on Twitch");
    buttonNamed(confirm, "Cancel the giveaway").click();
    expect(p.acted.at(-1)).toEqual({ type: "giveaways.cancel", run: "gr-run000001" });
  });

  it("puts the buttons in a row and who entered beside it on a computer (MV-19-c)", () => {
    const p = page({ phone: false, ticks: TRUSTED, view: giveawaysView(OPEN, "A giveaway is open. Start the raffle once it's done.") });
    const out = body(p);
    const text = words(out);
    expect(text).toContain("Who entered");
    expect(text).toContain("214entered · 38 in the last minute");
    expect(text).toContain("1 winner, 60 s to answer");
    expect(text).toContain("not let in: follows 2 days");
    for (const name of ["Close entries", "Send a reminder", "Add 5 minutes", "Cancel…"]) expect(enabled(buttonNamed(out, name))).toBe(true);
    // Nothing else can start while it runs.
    expect(enabled(buttonNamed(out, "Pick someone in chat now"))).toBe(false);
    expect(enabled(buttonNamed(out, "Coins raffle"))).toBe(false);
    // While it runs the screen is about it: the saved ones come back once it is done.
    expect(text).not.toContain("Run one of");
    buttonNamed(out, "Send a reminder").click();
    buttonNamed(out, "Add 5 minutes").click();
    expect(p.acted).toEqual([
      { type: "giveaways.remind", run: "gr-run000001" },
      { type: "giveaways.addTime", run: "gr-run000001" },
    ]);
  });
});

describe("MV-19 a winner drawn", () => {
  it("shows the winner, their chat since the draw, the countdown ring, Draw again and Accept (MV-19-p2)", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: giveawaysView(WINNER) });
    expect(words(drawn(giveawaysScreen.top(p.ctl)!.extra))).toContain("Winner drawn");
    const out = body(p);
    const text = words(out);
    expect(text).toContain("kettle_kat");
    expect(text).toContain("1 of 212 · in chat · follows 9 months");
    expect(text).toContain("Their chat since the draw");
    expect(text).toContain("wait WHAT no way!! thank you");
    expect(text).toContain("Drawn by PixelWarden. Nothing is drawn again by itself when the time runs out.");
    const ring = all(out, (each) => each.className.split(" ").includes("ring"))[0]!;
    expect(ring.getAttribute("data-ring-total")).toBe("60000");
    expect(ring.style.props.get("--v")).toBe("63%");
    expect(words(ring)).toBe("0:38");
    buttonNamed(out, "Draw again").click();
    buttonNamed(out, "Accept").click();
    expect(p.acted).toEqual([
      { type: "giveaways.redraw", run: "gr-run000001", place: 1 },
      { type: "giveaways.accept", run: "gr-run000001", place: null },
    ]);
  });
});

describe("MV-19 nothing open", () => {
  it("lists the saved giveaways with Run and Change, Pick someone and the Coins raffle (MV-19-p3)", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: giveawaysView(null) });
    const top = giveawaysScreen.top(p.ctl)!;
    expect(top.sub).toBe("Nothing open");
    expect(top.live).toBe(true);
    const out = body(p);
    const text = words(out);
    expect(text).toContain("Run one of comedymonkey's");
    expect(text).toContain("Elden Ring key!join · free · 1 winner");
    buttonNamed(out, "Run").click();
    expect(p.acted).toEqual([{ type: "giveaways.run", giveawayId: "gv-elden01" }]);
    buttonNamed(out, "Pick someone in chat now").click();
    buttonNamed(drawn(p.sheets.at(-1)!()), "Pick someone").click();
    expect(p.acted.at(-1)).toEqual({ type: "giveaways.pick", prize: "" });
    buttonNamed(out, "Start a Coins raffle").click();
    const raffle = drawn(p.sheets.at(-1)!());
    expect(words(raffle)).toContain("A raffle for 5,000 Coins, open for 60 seconds.");
    buttonNamed(raffle, "Start the raffle").click();
    expect(p.acted.at(-1)).toEqual({ type: "giveaways.raffle" });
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

  it("changes a saved giveaway in the editor and saves it against the version it started from", async () => {
    const p = page({ phone: false, ticks: TRUSTED, view: giveawaysView(null) });
    buttonNamed(body(p), "Change").click();
    const out = body(p);
    expect(words(out)).toContain("How the winner gets it (said after Accept)");
    const prize = all(out, (each) => each.getAttribute("aria-label") === "Prize, as chat sees it")[0]!;
    for (const listener of prize.listeners.get("input")!) listener({ target: { value: "Two keys" } });
    buttonNamed(out, "Save").click();
    await Promise.resolve();
    expect(p.acted).toEqual([{ type: "giveaways.save", giveaway: { ...ELDEN, prize: "Two keys" }, base: 3 }]);
  });

  it("says it is getting them until the view comes, and refuses nothing it can't check", () => {
    const p = page({ phone: true, ticks: TRUSTED, view: undefined });
    expect(words(body(p))).toBe("Getting the giveaways…");
  });

  it("prepares a saved giveaway from the copy while ShowSteward is closed (MV-09), with no Run", () => {
    const p = page({ phone: false, ticks: TRUSTED, view: undefined, offline: true });
    const out = body(p);
    const text = words(out);
    expect(text).toContain("Nobody can open or draw a giveaway until ShowSteward starts.");
    expect(text).toContain("Elden Ring key!join · 1 winner");
    expect(buttons(out).some((each) => each.textContent.trim() === "Run")).toBe(false);
    expect(enabled(buttonNamed(out, "Change"))).toBe(true);
  });
});

describe("MV-19 as a Helper", () => {
  it("sees the giveaway and who entered, without the buttons (MV-19-p4)", () => {
    const p = page({ phone: true, ticks: HELPER, view: giveawaysView(OPEN) });
    const out = body(p);
    const text = words(out);
    expect(text).toContain("214entered");
    expect(text).toContain("mossy_owl");
    expect(text).toContain("As a HelperYou see the giveaway and who entered. Running it is for Trusted mods.");
    expect(buttons(out).map((each) => each.textContent.trim())).toEqual([]);
    const none = body(page({ phone: true, ticks: HELPER, view: giveawaysView(null) }));
    expect(buttons(none).map((each) => each.textContent.trim())).toEqual([]);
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
