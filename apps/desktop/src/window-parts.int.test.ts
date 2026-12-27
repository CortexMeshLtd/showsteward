/**
 * Parts of the windows used as a person would, in a real page (renderer/testing/parts-page.tsx):
 * where the keyboard goes when a menu closes, what is kept when a panel comes and goes, and what is
 * shown while the background service is away. A browser is opened unseen; the page has no network.
 */
import type { Locator } from "@playwright/test";
import { describe, expect, it } from "vitest";
import { broken, focusedOn, page, parts, usePartsPage } from "./window-parts-page.test.js";

// Every page of the Studio is in studio-pages.int.test.ts, a file of its own so the two halves run side by side.
usePartsPage();

const COUNTER = {
  id: "deaths",
  name: "Deaths",
  label: "Deaths",
  value: 5,
  step: 1,
  min: 0,
  startAt: null,
  chat: { on: false, name: "deaths", who: "mods" },
  last: null,
  onStream: null,
  inCompact: true,
};
const POLLS = {
  poll: null,
  prediction: null,
  recentPolls: [],
  recentPredictions: [],
  ready: { signedIn: true, permission: true, channel: "affiliate" },
  hiddenOnStream: { poll: false, prediction: false },
};
const RUNNING = {
  id: "p1",
  question: "Which boss first?",
  choices: [
    { id: "a", title: "Wither", votes: 3, pointsVotes: 0 },
    { id: "b", title: "Warden", votes: 1, pointsVotes: 0 },
  ],
  status: "running",
  archived: false,
  pointsPerVote: null,
  startedAt: 0,
  endsAt: 4_000_000_000_000,
  endedAt: null,
  startedHere: true,
};

describe("menus", () => {
  it("leave the keyboard where a click elsewhere put it, and give it back on Esc", async () => {
    await parts("topic", "counters.state", { counters: [COUNTER], max: 50, prefix: "!" });
    await parts("topic", "polls.state", { ...POLLS, poll: RUNNING });
    await parts("show", "menus");
    const elsewhere = page.locator("#elsewhere");
    const openers: [string, Locator][] = [
      ["a top bar panel", page.locator("#plain-popover")],
      ["a menu button", page.getByRole("button", { name: "Plain menu" })],
      ["a counter's menu", page.getByRole("button", { name: "More for Deaths" })],
      ["a poll's menu", page.getByRole("button", { name: "More", exact: true })],
    ];
    for (const [name, opener] of openers) {
      await opener.click();
      expect(await opener.getAttribute("aria-expanded"), name).toBe("true");
      await elsewhere.click();
      await page.keyboard.type("x");
      expect(await opener.getAttribute("aria-expanded"), name).toBe("false");
      expect(await focusedOn(elsewhere), name).toBe(true);
      await opener.click();
      await page.keyboard.press("Escape");
      expect(await opener.getAttribute("aria-expanded"), name).toBe("false");
      expect(await focusedOn(opener), name).toBe(true);
    }
    expect(await elsewhere.inputValue()).toBe("xxxx");
  });
});

describe("a row of choices", () => {
  it("is one stop for Tab, and the arrow keys move and choose", async () => {
    await parts("show", "rows");
    await page.locator("#elsewhere").focus();
    await page.keyboard.press("Tab");
    expect(await focusedOn(page.getByRole("radio", { name: "pink" }))).toBe(true);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    const plain = page.getByRole("radio", { name: "plain" });
    expect(await focusedOn(plain)).toBe(true);
    expect(await plain.getAttribute("aria-checked")).toBe("true");
  });
});

describe("the font menu", () => {
  it("keeps its place on the same font when the PC's fonts arrive while it is open", async () => {
    await parts("show", "fonts");
    await page.getByRole("button", { name: /BlockyCraft/ }).click();
    const here = (): Promise<string | undefined> =>
      page
        .locator(".tx-font-opt.active")
        .textContent()
        .then((t) => t?.trim());
    expect(await here()).toContain("BlockyCraft");
    await parts("fontsIn");
    await page.getByRole("option", { name: "Georgia" }).waitFor();
    expect(await here()).toContain("BlockyCraft");
    await page.keyboard.press("ArrowUp");
    expect(await here()).toContain("Segoe UI");
    await page.getByRole("combobox", { name: "Find a font" }).fill("geo");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: /Georgia \(this computer\)/ }).waitFor();
  });
});

const CANVAS = { width: 1920, height: 1080 };
const box = (id: string, type: string, props: object = {}, more: object = {}): Record<string, unknown> => ({
  ...{ id, type, x: 100, y: 500, width: 300, height: 80, layer: 1, visible: true, props },
  ...more,
});
const GAMEPLAY = [
  box("effects", "animation-stage", { lane: "effects" }, { layer: 9 }),
  box("alerts", "animation-stage", { lane: "alerts" }, { layer: 8 }),
  box("chat", "chat", {}, { layer: 2 }),
  box("goal", "goal", { label: "Nether fund" }, { x: 680 }),
];
const CONTENTS: Record<string, unknown[]> = {
  main: GAMEPLAY,
  chatting: [box("chat", "chat", {}, { x: 900 }), box("chat2", "chat", {}, { x: 1200 })],
  brb: [box("label", "text-label", { text: "Back soon" })],
};
const obsScene = (name: string, layout: string | null, more: object = {}): object => ({
  ...{
    name,
    uuid: `u-${name}`,
    layout,
    inObs: true,
    hasOverlay: true,
    onAir: false,
    holds: layout ? [layout] : [],
    through: null,
    leftOut: false,
    bothKept: false,
  },
  ...more,
});
const SCENES = [
  obsScene("Gameplay", "main", { onAir: true }),
  obsScene("Starting Soon", null),
  obsScene("Just Chatting", "chatting"),
  obsScene("BRB", "brb"),
  obsScene("Guests", null, { hasOverlay: false }),
];
const LAYOUTS = {
  layouts: [
    { id: "main", name: "Gameplay", number: 1, address: null, obs: null, widgets: 2, alerts: true, effects: true },
    { id: "chatting", name: "Just Chatting", number: 2, address: null, obs: null, widgets: 2, alerts: false, effects: false },
    { id: "brb", name: "Breaks", number: 3, address: null, obs: null, widgets: 1, alerts: false, effects: false },
  ],
  ...{
    defaultLayout: "main",
    showing: "main",
    scenes: SCENES,
    obsOpen: true,
    address: "http://127.0.0.1:1/overlay",
    perLayout: false,
    swap: null as object | null,
  },
};
/** S-O22 before the swap: the one shared source in each scene. */
const SWAP = {
  rows: [{ name: "Just Chatting", uuid: "u-Just Chatting", has: "shared", names: [], layout: "chatting", byDefault: false, joined: false, first: true }],
  ...{ views: false, viewSources: 0, seen: false, waiting: false, lineHidden: false, failed: [] },
};

/** Opens a page of the Studio with three layouts. */
async function openLayouts(state: object = LAYOUTS, hash = "overlay-layout"): Promise<void> {
  await parts("topic", "overlayLayouts.state", state);
  await parts("answer", "overlayLayouts.get", state);
  for (const [id, widgets] of Object.entries(CONTENTS))
    await parts("answerFor", "overlayLayout.get", "layout", id, { layout: { id, canvas: CANVAS, widgets } });
  await page.evaluate((to) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = to;
  }, hash);
  await parts("show", "studio");
}
const tab = (name: RegExp): Locator => page.getByRole("tab", { name });
/** Each tick box of the open dialog: "x BRB: Moves here from Breaks…". */
const ticks = (): Promise<string[]> =>
  page
    .locator("dialog .ol-tick-row")
    .evaluateAll((rows: unknown[]) =>
      (rows as { querySelector(s: string): { checked: boolean; textContent: string } | null }[]).map(
        (r) =>
          `${r.querySelector("input") ? (r.querySelector("input")!.checked ? "x" : "-") : "!"} ${r.querySelector("b")!.textContent}: ${r.querySelector(".ol-tick-words")!.textContent}`,
      ),
    );

describe("a layout for each scene", () => {
  it("has a tab for each, a dot on the one viewers see, and the arrow keys, Home and End move between them", async () => {
    await openLayouts();
    await tab(/Gameplay/).waitFor();
    expect(await page.getByRole("tab").allInnerTexts()).toHaveLength(3);
    expect(await page.getByRole("tab", { selected: true }).innerText()).toContain("Default · Gameplay and 2 more scenes");
    expect(await page.locator('[role="tab"]:has(.dot)').allInnerTexts()).toEqual([expect.stringContaining("Gameplay")]);
    await tab(/Gameplay/).focus();
    await page.keyboard.press("ArrowRight");
    await page.locator('.ol-stage [data-widget="chat2"]').waitFor();
    expect(await focusedOn(tab(/Just Chatting/))).toBe(true);
    await page.keyboard.press("End");
    await page.locator('.ol-stage [data-widget="label"]').waitFor();
    await page.keyboard.press("ArrowRight");
    expect(await focusedOn(tab(/Gameplay/))).toBe(true);
    await page.keyboard.press("End");
    // The scene changes in OBS: the dot moves, and the layout being edited does not.
    await parts("topic", "overlayLayouts.state", {
      ...LAYOUTS,
      showing: "chatting",
      scenes: SCENES.map((s) => ({ ...s, onAir: (s as { name: string }).name === "Just Chatting" })),
    });
    await page.locator('[role="tab"]:has(.dot)', { hasText: "Just Chatting" }).waitFor();
    expect(await page.getByRole("tab", { selected: true }).innerText()).toContain("Breaks");
    // Another window deletes it: the default opens.
    await parts("topic", "overlayLayouts.state", { ...LAYOUTS, layouts: LAYOUTS.layouts.slice(0, 2), scenes: SCENES.slice(0, 3) });
    await page.locator('.ol-stage [data-widget="goal"]').waitFor();
    expect(await page.getByRole("tab", { selected: true }).innerText()).toContain("Gameplay");
  });

  it("lands an old link to Views here", async () => {
    await openLayouts(LAYOUTS, "views");
    await tab(/Gameplay/).waitFor();
    expect(broken).toEqual([]);
  });

  it("makes a new one with just Alerts on the first scene that has none, unless told otherwise", async () => {
    await openLayouts();
    await page.getByRole("button", { name: "New layout" }).click();
    const dialog = page.getByRole("dialog", { name: "New layout" });
    expect(await dialog.getByLabel("Name").inputValue()).toBe("Starting Soon");
    expect(await dialog.getByRole("radio", { name: "Just Alerts" }).isChecked()).toBe(true);
    expect((await ticks()).filter((t) => t.startsWith("x"))).toEqual(["x Starting Soon: Has no layout of its own yet"]);
    await dialog.getByLabel("Name").fill("breaks");
    await dialog.getByText('There is already a layout called "Breaks".').waitFor();
    await dialog.getByRole("button", { name: "Create layout" }).click();
    expect(await parts<unknown[]>("calls", "overlayLayouts.create")).toEqual([]);
    await dialog.getByLabel("Name").fill("Intro");
    await dialog.getByRole("button", { name: "Create layout" }).click();
    const made = { ...LAYOUTS, layouts: [...LAYOUTS.layouts, { ...LAYOUTS.layouts[2], id: "intro", name: "Intro" }] };
    await parts("answerFor", "overlayLayout.get", "layout", "intro", { layout: { id: "intro", canvas: CANVAS, widgets: GAMEPLAY } });
    await parts("answer", "overlayLayouts.create", { state: made, added: [], later: [], problem: null, id: "intro" });
    await dialog.waitFor({ state: "detached" });
    expect(await parts("calls", "overlayLayouts.create")).toEqual([{ name: "Intro", start: { kind: "alerts" }, scenes: [{ sceneUuid: "u-Starting Soon" }] }]);
    await expect.poll(() => page.getByRole("tab", { selected: true }).innerText()).toContain("Intro");
  });

  it("keeps what is ticked when the scenes change while they are being chosen, and sends it all", async () => {
    await openLayouts();
    await tab(/Just Chatting/).click();
    await page.getByRole("button", { name: "Choose scenes…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("checkbox", { name: "BRB" }).check();
    await dialog.getByRole("checkbox", { name: "Guests" }).check();
    // OBS adds a scene and goes to another, and the other window gives Starting Soon to this layout.
    const moved = SCENES.map((s) => ((s as { name: string }).name === "Starting Soon" ? { ...s, layout: "chatting" } : s));
    await parts("topic", "overlayLayouts.state", { ...LAYOUTS, showing: "brb", scenes: [...moved, obsScene("Credits", null)] });
    await dialog.getByRole("checkbox", { name: "Credits" }).waitFor();
    expect(await ticks()).toEqual([
      "x Starting Soon: Shows this layout",
      "x Just Chatting: Shows this layout",
      "- Gameplay: Shows Gameplay, the default",
      "x BRB: Moves here from Breaks, which will then have no scenes",
      "x Guests: The overlay isn't in this scene yet. ShowSteward adds it on top.",
      "- Credits: Shows Gameplay, the default",
    ]);
    await dialog.getByRole("button", { name: "Save and add to 1 scene" }).click();
    await parts("answer", "overlayLayouts.setScenes", { state: LAYOUTS, added: ["Guests"], later: [], problem: null });
    await dialog.waitFor({ state: "detached" });
    const sent = await parts<{ layout: string; scenes: { name: string }[] }[]>("calls", "overlayLayouts.setScenes");
    expect(sent.map((c) => [c.layout, c.scenes.map((s) => s.name)])).toEqual([["chatting", ["Starting Soon", "Just Chatting", "BRB", "Guests"]]]);
  });

  it("chooses scenes for the default layout, with OBS closed, and with a scene gone from OBS", async () => {
    const gone = SCENES.map((s) => ((s as { name: string }).name === "BRB" ? { ...s, inObs: false } : s));
    await openLayouts({ ...LAYOUTS, scenes: gone });
    await page.getByRole("button", { name: "Choose scenes…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("This is the default layout").waitFor();
    expect((await ticks()).slice(0, 2)).toEqual(["x Gameplay: Always shows this layout", "- Starting Soon: Shows this layout, because it has none of its own"]);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await tab(/Breaks/).click();
    await page.getByRole("button", { name: "Choose scenes…" }).click();
    expect((await ticks())[0]).toMatch(/^! BRB: Not in this OBS scene collection/);
    await dialog.getByRole("checkbox", { name: "Guests" }).check();
    await parts("answer", "overlayLayouts.setScenes", {
      state: { ...LAYOUTS, scenes: SCENES.filter((s) => (s as { name: string }).name !== "BRB") },
      added: [],
      later: [],
      problem: null,
    });
    await dialog.getByRole("button", { name: "Forget it: BRB" }).click();
    await page.getByText("BRB removed from this layout", { exact: true }).waitFor();
    // Only the missing scene went; the tick that is not saved yet was neither sent nor lost.
    expect(await parts("calls", "overlayLayouts.setScenes")).toEqual([{ layout: "brb", scenes: [] }]);
    expect(await dialog.getByRole("checkbox", { name: "Guests" }).isChecked()).toBe(true);

    await parts("topic", "overlayLayouts.state", { ...LAYOUTS, obsOpen: false });
    await dialog.getByText("OBS isn't open").waitFor();
    expect(await ticks()).toContain("x Guests: The overlay isn't in this scene yet. It is added when OBS next connects.");
    await dialog.getByRole("button", { name: "Save", exact: true }).waitFor();
  });

  it("copies an element into the layouts ticked, the one picked where there are two, and Undo there puts it back", async () => {
    await openLayouts();
    await page.getByRole("button", { name: "Copy to other layouts…" }).click();
    const dialog = page.getByRole("dialog", { name: "Copy Chat to other layouts" });
    await dialog.getByRole("checkbox", { name: "Breaks" }).waitFor();
    expect(await dialog.getByRole("button", { name: "Copy", exact: true }).isEnabled()).toBe(false);
    expect((await ticks()).map((t) => t[0])).toEqual(["-", "-"]);
    await dialog.getByLabel("Which one to change in Just Chatting").selectOption("chat2");
    await dialog.getByRole("button", { name: "Copy to 1 layout" }).click();
    const before = CONTENTS.chatting![1];
    await parts("answer", "overlayLayouts.copyWidget", {
      changed: [{ layout: "chatting", before, after: { ...(before as object), props: { showBadges: false } } }],
    });
    await dialog.waitFor({ state: "detached" });
    expect(await parts("calls", "overlayLayouts.copyWidget")).toEqual([
      { from: "main", widget: "chat", to: [{ layout: "chatting", widget: "chat2" }], settings: true, place: false },
    ]);
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    expect(await undo.isEnabled()).toBe(false);
    await tab(/Just Chatting/).click();
    await undo.click();
    await expect.poll(() => parts("calls", "overlayLayouts.putWidget")).toEqual([{ layout: "chatting", id: "chat2", widget: before }]);
  });

  it("undoes in each layout only what was done there", async () => {
    await openLayouts();
    const undo = page.getByRole("button", { name: "Undo", exact: true });
    await parts("answerFor", "overlayLayout.place", "layout", "main", { layout: { id: "main", canvas: CANVAS, widgets: GAMEPLAY } });
    await parts("answerFor", "overlayLayout.place", "layout", "brb", { layout: { id: "brb", canvas: CANVAS, widgets: CONTENTS.brb } });
    await page.getByRole("button", { name: "Show Effects in this layout" }).click();
    await expect.poll(() => undo.isEnabled()).toBe(true);
    await tab(/Breaks/).click();
    await page.locator('.ol-stage [data-widget="label"]').waitFor();
    expect(await undo.isEnabled()).toBe(false);
    await page.locator('.ol-stage [data-widget="label"]').focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => undo.isEnabled()).toBe(true);
    await tab(/Gameplay/).click();
    await undo.click();
    await expect.poll(() => undo.isEnabled()).toBe(false);
    const sent = await parts<{ layout: string; widgets: object[] }[]>("calls", "overlayLayout.place");
    expect(sent.map((c) => [c.layout, c.widgets[0]])).toEqual([
      ["main", { id: "effects", visible: false }],
      ["brb", expect.objectContaining({ id: "label", x: 101 })],
      ["main", { id: "effects", visible: true }],
    ]);
  });

  it("asks once about giving each layout its own source, and keeps a line after Not now", async () => {
    await openLayouts({ ...LAYOUTS, swap: SWAP });
    const dialog = page.getByRole("dialog", { name: "Give each layout its own source in OBS" });
    await dialog.getByRole("button", { name: "Swap them in OBS" }).waitFor();
    // The scene changes in OBS meanwhile.
    await parts("topic", "overlayLayouts.state", { ...LAYOUTS, showing: "brb", swap: { ...SWAP } });
    await dialog.getByRole("button", { name: "Not now" }).click();
    const seen = { ...LAYOUTS, swap: { ...SWAP, seen: true } };
    await parts("answer", "overlayLayouts.laterSwap", { state: seen });
    await page.getByText(/^Your scenes still share the one "ShowSteward Overlay" source\./).waitFor();
    expect(await parts<unknown[]>("calls", "overlayLayouts.laterSwap")).toHaveLength(1);
    expect(await dialog.count()).toBe(0);
    await parts("topic", "overlayLayouts.state", { ...seen, obsOpen: false });
    await page.getByTestId("ol-swap-line-ask").click();
    await dialog.getByRole("button", { name: "Swap when OBS opens" }).click();
    const waiting = { ...seen, obsOpen: false, swap: { ...SWAP, seen: true, waiting: true } };
    const result = { layouts: [], removedShared: false, removedViews: 0, failed: [], problem: null };
    await parts("answer", "overlayLayouts.swapSources", { ...result, state: waiting, waiting: true });
    await dialog.waitFor({ state: "detached" });
    await page.getByText(/^Each layout gets its own source when OBS opens\./).waitFor();
  });

  it("opens a widget's settings in a layout that has it, and saves to the layout picked", async () => {
    // The layout showing now has no chat, so a link that names no layout opens the first that has.
    for (const [id, widgets] of Object.entries(CONTENTS))
      await parts("answerFor", "overlayWidgets.list", "layout", id, { canvas: CANVAS, widgets, theme: { theme: "marquee", tweaks: {} }, now: 0 });
    await openLayouts({ ...LAYOUTS, showing: "brb" }, "widgets/chat");
    const layouts = page.getByRole("combobox", { name: "Layout" });
    await expect.poll(() => layouts.locator("option").allInnerTexts()).toEqual(["In Gameplay", "In Just Chatting", "In Breaks (no chat)"]);
    expect(await layouts.inputValue()).toBe("main");
    expect(await layouts.locator("option:disabled").count()).toBe(1);
    await layouts.selectOption("chatting");
    await page.getByText(/^These settings are for .* in the Just Chatting layout$/).waitFor();
    await page.getByRole("switch", { name: "Show badges" }).click();
    expect(await parts("calls", "overlayWidgets.setProps")).toEqual([
      expect.objectContaining({ layout: "chatting", id: "chat", props: { showBadges: false } }),
    ]);
  });
});

/** Decision 77: Default's layouts, and Minecraft's one, which isn't on stream. */
const GROUPS = {
  groups: [
    { id: null, name: "Default", layouts: [{ id: "main", name: "Gameplay", scenes: ["Gameplay"] }], defaultLayout: "main", inUse: true },
    { id: "minecraft", name: "Minecraft", layouts: [{ id: "building", name: "Building", scenes: ["Gameplay"] }], defaultLayout: "building", inUse: false },
  ],
  games: [{ id: "g-mc", name: "Minecraft", group: "minecraft", theme: "own-gone", wrong: ["theme-gone"] }],
  ...{ group: null, game: null, themeWithoutGame: "marquee", crowded: [] },
};
const MINECRAFT = {
  ...LAYOUTS,
  group: "minecraft",
  layouts: [{ ...LAYOUTS.layouts[0], id: "building", name: "Building", number: 4 }],
  ...{ defaultLayout: "building", showing: "building", scenes: [obsScene("Gameplay", "building", { onAir: true })] },
};
/** The Studio with those groups, at one of its pages. */
async function openGroups(hash: string): Promise<void> {
  await parts("topic", "gameLayouts.state", GROUPS);
  await parts("answerFor", "overlayLayouts.get", "group", "minecraft", MINECRAFT);
  await parts("answerFor", "overlayLayout.get", "layout", "building", { layout: { id: "building", canvas: CANVAS, widgets: GAMEPLAY } });
  await openLayouts({ ...LAYOUTS, group: null }, hash);
}

describe("groups of layouts and the games that use them (decision 77)", () => {
  const pick = (): Locator => page.getByRole("button", { name: /^Which layouts you are editing/ });

  it("opens another group for editing without putting it on stream, and deletes it with an Undo", async () => {
    await openGroups("overlay-layout");
    await tab(/Gameplay/).waitFor();
    await pick().click();
    expect(await page.getByRole("menuitemradio").allInnerTexts()).toEqual([
      expect.stringContaining("On stream · 1 layout"),
      expect.stringContaining("Minecraft"),
    ]);
    // Default can only be duplicated.
    expect((await page.getByRole("menuitem").allInnerTexts()).map((t) => t.trim())).toEqual(["Duplicate Default"]);
    await page.getByRole("menuitemradio", { name: /Minecraft/ }).click();
    await tab(/Building/).waitFor();
    expect(await page.getByRole("tab").count()).toBe(1);
    expect(await page.locator('[role="tab"] .dot').count()).toBe(0);
    await page.getByText("Not on stream.").waitFor();
    expect(await parts<unknown[]>("calls", "gameLayouts.use")).toEqual([]);

    await pick().click();
    await page.getByRole("menuitem", { name: "Delete Minecraft…" }).click();
    const dialog = page.getByRole("dialog", { name: "Delete Minecraft?" });
    await dialog.getByText("This deletes 1 layout: Building. You can undo it.").waitFor();
    const removed = { group: { id: "minecraft", name: "Minecraft", layouts: [], defaultLayout: "building", scenes: [] }, game: null };
    await parts("answer", "layoutGroups.remove", { removed, state: { ...GROUPS, groups: GROUPS.groups.slice(0, 1) }, later: false, problem: null });
    await parts("answer", "layoutGroups.restore", { state: GROUPS });
    await dialog.getByRole("button", { name: "Delete", exact: true }).click();
    await tab(/Just Chatting/).waitFor();
    // The message's, once it is there: the one in the toolbar has nothing to undo.
    await page.getByRole("button", { name: "Undo", exact: true, disabled: false }).last().click();
    await tab(/Building/).waitFor();
    expect(await parts("calls", "layoutGroups.restore")).toEqual([{ removed }]);
  });

  it("follows a link to a layout of a group that isn't on stream", async () => {
    await openGroups("overlay-layout/building/goal");
    await tab(/Building/).waitFor();
    expect(await pick().getAttribute("aria-label")).toBe("Which layouts you are editing: Minecraft");
  });

  it("says on Game layouts that a game's theme has gone, and takes another at once", async () => {
    await openGroups("game-layouts");
    const theme = page.getByRole("combobox", { name: "Theme for Minecraft" });
    await page.getByText("Its theme was deleted, so it uses Default's. Choose another.").waitFor();
    expect(await theme.locator("option:checked").innerText()).toBe("Choose a theme");
    const fixed = { ...GROUPS, game: "g-mc", games: [{ ...GROUPS.games[0], theme: "neon", wrong: [] }] };
    await parts("answer", "gameLayouts.update", { state: fixed, note: null });
    await theme.selectOption("neon");
    // The game is the one on stream, so it says so.
    await page.getByText("Changed on stream", { exact: true }).waitFor();
    expect(await parts("calls", "gameLayouts.update")).toEqual([{ id: "g-mc", theme: "neon" }]);
    expect(await page.getByText("Choose another.").count()).toBe(0);
    // A name is needed, and not one that is there.
    await page.getByRole("button", { name: "Add a game" }).click();
    const dialog = page.getByRole("dialog", { name: "Add a game" });
    await dialog.getByRole("button", { name: "Add game" }).click();
    await dialog.getByText("Give the game a name.").waitFor();
    await dialog.getByLabel("Game").fill("minecraft");
    await dialog.getByText("Minecraft is in the list already.").waitFor();
    expect(await parts<unknown[]>("calls", "gameLayouts.add")).toEqual([]);
  });
});

describe("the overlay layout editor", () => {
  it("counts an arrow key pressed after a move was saved but before it was drawn", async () => {
    const goal = (x: number): unknown => ({
      id: "main",
      canvas: { width: 1920, height: 1080 },
      widgets: [{ id: "goal", type: "goal-bar", x, y: 500, width: 560, height: 80, layer: 1, visible: true, props: {} }],
    });
    await parts("answerFor", "overlayLayout.get", "layout", "main", { layout: goal(680) });
    await openLayouts({ ...LAYOUTS, layouts: LAYOUTS.layouts.slice(0, 1), scenes: [] });
    const element = page.locator('.ol-stage [data-widget="goal"]');
    await element.focus();
    await page.keyboard.press("ArrowRight");
    // The answer comes and the next press follows it with no time to draw in between.
    await element.evaluate(async (el: unknown, saved) => {
      const page = globalThis as unknown as {
        parts: { answer(method: string, value: unknown): void };
        KeyboardEvent: new (type: string, init: object) => unknown;
      };
      page.parts.answer("overlayLayout.place", { layout: saved });
      for (let i = 0; i < 20; i++) await Promise.resolve();
      (el as { dispatchEvent(event: unknown): void }).dispatchEvent(new page.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }));
    }, goal(681));
    const asked = await parts<{ widgets: { x: number }[] }[]>("calls", "overlayLayout.place");
    expect(asked.map((c) => c.widgets[0]?.x)).toEqual([681, 682]);
  });
});

describe("chat", () => {
  it("never answers a held message with words typed after clicking away from its menu", async () => {
    await parts("show", "chat");
    await parts("heldLine", 1);
    await page.locator(".chat-line.amod").focus();
    await page.keyboard.press("Enter");
    const menu = page.locator("#part .menu");
    await menu.waitFor();
    await page.locator("#elsewhere").click();
    await menu.waitFor({ state: "detached" });
    // A frame or two, in which the old menu took the keyboard back.
    await page.waitForTimeout(100);
    await page.keyboard.type("bad idea");
    expect(await page.locator("#elsewhere").inputValue()).toBe("bad idea");
    expect(await parts<unknown[]>("calls", "automod.answer")).toEqual([]);
    expect(await menu.count()).toBe(0);
  });

  it("draws only the new line, and keeps following after a message's menu is closed from the keyboard", async () => {
    await parts("show", "chat");
    await parts("chatLines", 0, 60);
    const log = page.locator(".chat-scroller");
    await page.locator(".chat-line").nth(59).waitFor();
    const before = await parts<number>("reads");
    await parts("chatLines", 60, 1);
    await page.locator(".chat-line").nth(60).waitFor();
    // One line's worth of reading (a line may read its words more than once), not sixty.
    expect((await parts<number>("reads")) - before).toBeLessThan(20);

    // The menu of the newest line, then enough new lines to push that line out of view.
    await page.locator(".chat-line.has-menu").last().focus();
    await page.keyboard.press("Enter");
    const menu = page.locator("#part .menu");
    await menu.waitFor();
    await parts("chatLines", 61, 40);
    await page.locator(".chat-line").nth(100).waitFor();
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    // Scrolling is noticed a frame later.
    await page.waitForTimeout(100);
    await parts("chatLines", 101, 5);
    await page.locator(".chat-line").nth(105).waitFor();
    const fromBottom = await log.evaluate((el: unknown) => {
      const list = el as { scrollHeight: number; scrollTop: number; clientHeight: number };
      return list.scrollHeight - list.scrollTop - list.clientHeight;
    });
    expect(fromBottom).toBeLessThan(4);
  });

  const caught = (n: number, over: object = {}) => ({
    key: `m:c${n}`,
    messageIds: [`c${n}`],
    user: { id: `u${n}`, login: `spam${n}`, displayName: `spam${n}`, roles: [] },
    text: `imgur.com/${n}`,
    at: 1_000_000 + n * 1000,
    fromShowSteward: false,
    typedInApp: false,
    status: "delivered",
    failure: null,
    deleted: false,
    test: false,
    display: null,
    caught: {
      messageId: `c${n}`,
      at: 1_000_000 + n * 1000,
      userId: `u${n}`,
      name: `spam${n}`,
      filter: "links",
      site: "imgur.com",
      status: "deleted",
      reason: null,
      feature: null,
      timeoutSeconds: 0,
      timeoutUndone: false,
      letThrough: false,
      ...over,
    },
  });
  const focused = () =>
    page.evaluate(() => (globalThis as unknown as { document: { activeElement: { textContent: string } } }).document.activeElement.textContent);

  it("keeps the keyboard on a caught message's line when the button pressed goes, and when the line is folded (D-40)", async () => {
    await parts("show", "chat");
    await parts("answer", "chatFilters.answer", { ok: true, done: "spam1 can post one link in the next minute" });
    await parts("chatEntries", [caught(1)]);
    await page.getByRole("button", { name: "Let them post it" }).focus();
    await page.keyboard.press("Enter");
    await parts("chatEntries", [caught(1, { letThrough: true })]);
    await page.getByText("You let them post it.").waitFor();
    expect(await parts<unknown[]>("calls", "chatFilters.answer")).toEqual([{ messageId: "c1", answer: "let-through" }]);
    expect(await focused()).toBe("Show it");
    await parts(
      "chatEntries",
      [2, 3, 4, 5, 6].map((n) => caught(n)),
    );
    await page.locator(".chat-fold").waitFor();
    expect(await page.locator(".chat-line").count()).toBe(1);
    expect(await focused()).toBe("Show it");
    // Left by the person: later changes do not take the keyboard back.
    await page.locator("#elsewhere").focus();
    await parts("chatEntries", [caught(7)]);
    await page.getByText("7 messages").waitFor();
    expect(await focusedOn(page.locator("#elsewhere"))).toBe(true);
  });

  it("keeps your place in chat when lines above it are folded (D-40)", async () => {
    await parts("show", "chat");
    await parts(
      "chatEntries",
      [1, 2, 3, 4, 5].map((n) => caught(n)),
    );
    await parts("chatLines", 2000, 60);
    await page.locator(".chat-line").nth(64).waitFor();
    const line = page.locator('[data-key="m:2020"]');
    await line.evaluate((el: unknown) => (el as { scrollIntoView(o: object): void }).scrollIntoView({ block: "start" }));
    await page.waitForTimeout(100);
    const before = (await line.boundingBox())!.y;
    await parts("chatEntries", [caught(6)]);
    await page.locator(".chat-fold").waitFor({ state: "attached" });
    await page.waitForTimeout(100);
    expect(Math.abs((await line.boundingBox())!.y - before)).toBeLessThan(3);
  });
});

describe("the poll being written", () => {
  it("is still there after the Poll/Prediction switch, and after its panel goes and comes back", async () => {
    await parts("topic", "polls.state", POLLS);
    await parts("show", "polls");
    await page.getByRole("button", { name: "Start a poll" }).click();
    const question = page.getByLabel("Question");
    expect(await focusedOn(question)).toBe(true);
    await page.keyboard.type("Which boss?");
    await page.getByLabel("Choice 2").fill("Warden");
    await page.getByRole("radio", { name: "Other…" }).click();
    await page.getByLabel("Voting is open for, minutes and seconds").fill("3:30");
    await page.getByRole("radio", { name: "Prediction" }).click();
    await page.getByRole("radio", { name: "Poll", exact: true }).click();
    expect(await question.inputValue()).toBe("Which boss?");
    await parts("show", "none");
    await parts("show", "polls");
    expect(await question.inputValue()).toBe("Which boss?");
    expect(await page.getByLabel("Choice 2").inputValue()).toBe("Warden");
    expect(await page.getByLabel("Voting is open for, minutes and seconds").inputValue()).toBe("3:30");
    // Coming back does not take the keyboard.
    expect(await focusedOn(question)).toBe(false);
  });
});

describe("the background service gone", () => {
  it("says so in the compact strip, with nothing it last said shown as now and no button to press", async () => {
    await parts("answer", "counters.list", { counters: [COUNTER], max: 50, prefix: "!" });
    await parts("topic", "stream.live", { live: true, startedAt: 0 });
    await parts("topic", "testMode.state", { on: true });
    await parts("show", "compact");
    await page.locator("#compact-live").waitFor();
    expect(await page.locator("#compact-test-mode").innerText()).toContain("Test mode is on.");
    const add = page.getByRole("button", { name: "Add 1 to Deaths" });
    expect(await add.isEnabled()).toBe(true);
    await parts("connection", "closed");
    await page.locator("#compact-connection").waitFor();
    expect(await page.locator("#compact-connection").innerText()).toContain("The background service has stopped");
    expect(await page.locator("#compact-live").count()).toBe(0);
    expect(await page.locator("#compact-test-mode").count()).toBe(0);
    expect(await add.isEnabled()).toBe(false);
  });
});

describe("making a voice", () => {
  it("lets go of a microphone that opens after the page has gone", async () => {
    await page.evaluate(() => {
      const g = globalThis as unknown as Record<string, unknown> & { navigator: object };
      Object.defineProperty(g.navigator, "mediaDevices", {
        value: {
          getUserMedia: () => {
            g.asked = true;
            return new Promise((open) => {
              g.openMic = () => {
                const context = new (g.AudioContext as new () => { createMediaStreamDestination(): { stream: { getTracks(): unknown[] } } })();
                g.stream = context.createMediaStreamDestination().stream;
                open(g.stream);
              };
            });
          },
          enumerateDevices: () => Promise.resolve([]),
        },
      });
    });
    await parts("show", "voice");
    await page.keyboard.type("My voice");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForFunction(() => "asked" in globalThis);
    await parts("show", "none");
    const track = await page.evaluate(async () => {
      const g = globalThis as unknown as { openMic(): void; stream: { getTracks(): { readyState: string }[] } };
      g.openMic();
      await new Promise((done) => setTimeout(done, 100));
      return g.stream.getTracks().map((t) => t.readyState);
    });
    expect(track).toEqual(["ended"]);
  });
});

describe("stream info", () => {
  it("saves a category that was typed out in full, and asks for one from the list otherwise", async () => {
    const labels = {};
    await parts("answer", "streamInfo.get", {
      title: "Hello",
      category: { id: "1", name: "Minecraft" },
      language: "en",
      tags: [],
      labels,
      matureGame: false,
      brandedContent: false,
      canSave: true,
    });
    await parts("answer", "streamInfo.searchCategories", { categories: [{ id: "2", name: "Just Chatting" }] });
    await parts("answer", "streamInfo.save", {});
    await parts("show", "stream");
    const box = page.getByLabel("Category");
    const save = page.getByRole("button", { name: /save|update/i });
    await box.fill("Just Chat");
    await save.click();
    await page.getByText('Twitch has no category called "Just Chat".').waitFor();
    expect(await parts<unknown[]>("calls", "streamInfo.save")).toEqual([]);
    await box.fill("just chatting");
    await save.click();
    await expect.poll(() => parts<{ categoryId?: string }[]>("calls", "streamInfo.save").then((c) => c[0]?.categoryId)).toBe("2");
  });
});

describe("the dashboard's tips", () => {
  it("pass over a tip with nothing to point at, so the rest can be finished", async () => {
    // The status pill and the rail's Studio button are there; the Activity panel, with its Test button, is not.
    await page.evaluate(() => {
      const { document } = globalThis as unknown as { document: { body: { insertAdjacentHTML(where: string, html: string): void } } };
      document.body.insertAdjacentHTML(
        "beforeend",
        '<button id="top-pill">All good</button><nav id="rail"><button aria-label="Open Studio">Studio</button></nav>',
      );
    });
    await parts("show", "tips");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByText("Studio has your settings and editors").waitFor({ timeout: 5_000 });
    await page.getByRole("button", { name: "Done" }).click();
    expect(await parts<unknown[]>("calls", "tips.done")).toHaveLength(1);
  });
});
