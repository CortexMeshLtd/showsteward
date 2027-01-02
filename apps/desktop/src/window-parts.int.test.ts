/**
 * Parts of the windows used as a person would, in a real page (renderer/testing/parts-page.tsx):
 * where the keyboard goes when a menu closes, what is kept when a panel comes and goes, and what is
 * shown while the background service is away. A browser is opened unseen; the page has no network.
 */
import type { Locator } from "@playwright/test";
import { MIXER_DEFAULTS, MUSIC_SETTINGS_DEFAULTS, WIDGET_TYPES, withWidgetSamples } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { broken, drawn, focusedOn, page, parts, takesPresses, usePartsPage } from "./window-parts-page.test.js";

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

/** Opens a page of the Studio with three layouts. */
async function openLayouts(state: object = LAYOUTS, hash = "overlay-layout", contents: Record<string, unknown[]> = CONTENTS): Promise<void> {
  await parts("topic", "overlayLayouts.state", state);
  await parts("answer", "overlayLayouts.get", state);
  for (const [id, widgets] of Object.entries(contents))
    await parts("answerFor", "overlayLayout.get", "layout", id, { layout: { id, canvas: CANVAS, widgets } });
  await parts("answer", "overlayTheme.get", { theme: "marquee", tweaks: {}, picks: {} });
  await parts("answer", "overlayThemes.list", { themes: [] });
  await page.evaluate((to) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = to;
  }, hash);
  await parts("show", "studio");
}
const tab = (name: RegExp): Locator => page.getByRole("tab", { name });
const chooseScenes = async (): Promise<void> => {
  await page.getByRole("button", { name: "Scenes and address…" }).click();
  await page.getByRole("button", { name: "Choose scenes…" }).click();
};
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
    expect(await page.getByRole("tab", { selected: true }).getAttribute("title")).toBe("Gameplay: Default · Gameplay and 2 more scenes");
    expect(await page.locator('[role="tab"]:has(.dot)').allInnerTexts()).toEqual([expect.stringContaining("Gameplay")]);
    await tab(/Gameplay/).focus();
    await page.keyboard.press("ArrowRight");
    await page.locator('.ol-ph[data-widget="chat2"]').waitFor();
    expect(await focusedOn(tab(/Just Chatting/))).toBe(true);
    await page.keyboard.press("End");
    await page.locator('.ol-ph[data-widget="label"]').waitFor();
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
    await page.locator('.ol-ph[data-widget="goal"]').waitFor();
    expect(await page.getByRole("tab", { selected: true }).innerText()).toContain("Gameplay");
  });

  it("lands an old link to Views here", async () => {
    await openLayouts(LAYOUTS, "views");
    await tab(/Gameplay/).waitFor();
    expect(broken).toEqual([]);
  });

  it("keeps what is ticked when the scenes change while they are being chosen, and sends it all", async () => {
    await openLayouts();
    await tab(/Just Chatting/).click();
    await chooseScenes();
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
    await chooseScenes();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("This is the default layout").waitFor();
    expect((await ticks()).slice(0, 2)).toEqual(["x Gameplay: Always shows this layout", "- Starting Soon: Shows this layout, because it has none of its own"]);
    await dialog.getByRole("button", { name: "Cancel" }).click();

    await tab(/Breaks/).click();
    await chooseScenes();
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

  it("opens an old link to a widget's settings in a layout that has it, and saves to the layout whose tab is open", async () => {
    // The layout showing now has no chat, so a link that names no layout opens the first that has.
    await openLayouts({ ...LAYOUTS, showing: "brb" }, "widgets/chat");
    const settings = page.getByRole("region", { name: "Chat: settings" });
    await settings.getByText("Just Chatting has its own Chat.").waitFor();
    expect(await page.getByRole("tab", { selected: true }).innerText()).toContain("Gameplay");
    await tab(/Just Chatting/).click();
    await page.locator('.ol-ph[data-widget="chat2"]').waitFor();
    await page.getByRole("option", { name: "Chat", exact: true }).click();
    await settings.getByRole("switch", { name: "Show badges" }).click();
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
  /** The canvas's drawing of these widgets, as the Core makes it. */
  const drawingOf = (widgets: object[], alerts: object[] = []): object => {
    const at = Date.UTC(2026, 11, 18, 20, 0);
    const time = { steps: [], pressed: [], since: at, began: at, now: at, card: MUSIC_SETTINGS_DEFAULTS.card, still: true };
    const state = withWidgetSamples({ layout: { id: "main", canvas: CANVAS, widgets } } as never, time, { keep: false });
    return { at, theme: "marquee", onStream: "marquee", state, alerts };
  };
  const ALERT = {
    id: "raid",
    name: "Raid",
    sample: {
      ...{ alert: "raid", values: { viewers: "42" }, variation: null, look: null },
      play: {
        ...{
          id: "p1",
          animation: "marquee-raid",
          document: null,
          first: true,
          together: false,
          lane: "alerts",
          variables: { user: "BlockByBlockBea", viewers: "42" },
        },
        ...{ countdownTo: null, text: {}, durationMs: 6_000, sound: null, test: true, tag: null, startAtMs: 0 },
      },
    },
  };

  it("draws the overlay itself under the boxes, with something of every type of widget to see", async () => {
    const types = Object.keys(WIDGET_TYPES);
    const widgets = types.map((type, i) =>
      box(type, type, type === "text-label" ? { text: "Day 47" } : {}, { x: (i % 5) * 380, y: Math.floor(i / 5) * 210, width: 360, height: 200 }),
    );
    await parts("answerFor", "layoutDemo.drawing", "layout", "main", drawingOf(widgets, [ALERT]));
    await openLayouts({ ...LAYOUTS, layouts: LAYOUTS.layouts.slice(0, 1), scenes: [] }, "overlay-layout", { main: widgets });
    const drawn = (type: string): Promise<number> =>
      page.locator(`.op-player [data-widget="${type}"]`).evaluate((el: unknown) => {
        // Words and pictures, in the drawing's own closed-off parts too.
        const count = (node: { childNodes: Iterable<never>; shadowRoot?: never; nodeName: string; data?: string; src?: string }): number => {
          if (node.nodeName === "STYLE") return 0;
          const own =
            node.nodeName === "#text"
              ? (node.data ?? "").trim().length
              : ["CANVAS", "svg"].includes(node.nodeName) || (node.nodeName === "IMG" && node.src)
                ? 1
                : 0;
          return [node, node.shadowRoot].reduce((n: number, part) => n + [...(part?.childNodes ?? [])].reduce((m, c) => m + count(c), 0), own);
        };
        return count(el as never);
      });
    const empty = (): Promise<string[]> => Promise.all(types.map(async (type) => ((await drawn(type)) > 0 ? "" : type))).then((all) => all.filter(Boolean));
    // An image is the streamer's own picture, and none is picked: its box says so.
    await expect.poll(empty, { timeout: 8_000 }).toEqual(["image"]);
    await page.locator('.ol-ph[data-widget="image"]').getByText("No picture yet").waitFor();
    expect(broken).toEqual([]);
  });

  it("keeps an element where it is put while that is saved, and gives the overlay nothing to do while it is dragged", async () => {
    await parts("answerFor", "layoutDemo.drawing", "layout", "main", drawingOf(GAMEPLAY));
    await openLayouts();
    const goal = page.locator('.ol-ph[data-widget="goal"]');
    const drawn = page.locator('.op-player [data-widget="goal"]');
    await drawn.waitFor({ state: "attached" });
    // The window here is small: the canvas may be further down than what shows.
    await goal.scrollIntoViewIfNeeded();
    const left = (of: Locator): Promise<number> => of.boundingBox().then((b) => Math.round(b!.x));
    const from = (await goal.boundingBox())!;
    const placed = await left(drawn);
    await page.mouse.move(from.x + 10, from.y + 5);
    await page.mouse.down();
    await page.keyboard.down("Alt");
    await page.mouse.move(from.x + 40, from.y + 5, { steps: 6 });
    await page.locator('.ol-ph.moving[data-widget="goal"]').waitFor();
    expect(await left(drawn)).toBe(placed);
    await page.mouse.up();
    await page.keyboard.up("Alt");
    // Not answered yet: both are where it was dropped, and the box is an outline again.
    expect(await goal.getAttribute("class")).not.toContain("moving");
    const put = await left(goal);
    expect(put).toBeGreaterThan(from.x + 25);
    expect(Math.abs((await left(drawn)) - placed - (put - Math.round(from.x)))).toBeLessThanOrEqual(1);
    const [asked] = await parts<{ widgets: { x: number }[] }[]>("calls", "overlayLayout.place");
    const saved = GAMEPLAY.map((w) => (w.id === "goal" ? { ...w, x: asked!.widgets[0]!.x } : w));
    await parts("answer", "overlayLayout.place", { layout: { id: "main", canvas: CANVAS, widgets: saved } });
    await expect.poll(() => page.getByRole("button", { name: "Undo", exact: true }).isEnabled()).toBe(true);
    expect(await left(goal)).toBe(put);
  });

  it("counts an arrow key pressed after a move was saved but before it was drawn", async () => {
    const goal = (x: number): unknown => ({
      id: "main",
      canvas: { width: 1920, height: 1080 },
      widgets: [{ id: "goal", type: "goal-bar", x, y: 500, width: 560, height: 80, layer: 1, visible: true, props: {} }],
    });
    await parts("answerFor", "overlayLayout.get", "layout", "main", { layout: goal(680) });
    await openLayouts({ ...LAYOUTS, layouts: LAYOUTS.layouts.slice(0, 1), scenes: [] });
    const element = page.locator('.ol-ph[data-widget="goal"]');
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
    await drawn();
    await page.clock.runFor(1_000);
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
    await drawn();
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
    await drawn();
    const before = (await line.boundingBox())!.y;
    await parts("chatEntries", [caught(6)]);
    await page.locator(".chat-fold").waitFor({ state: "attached" });
    await drawn();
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

describe("Undo, pressed first for the one that went first", () => {
  /** Opens a page of the Studio. */
  const open = async (hash: string): Promise<void> => {
    await page.evaluate((to) => {
      (globalThis as unknown as { location: { hash: string } }).location.hash = to;
    }, hash);
    await parts("show", "studio");
  };
  const toast = (title: string): Locator => page.locator(".toast", { hasText: title });
  const undo = (title: string): Promise<void> => toast(title).getByRole("button", { name: "Undo" }).click();

  it("puts a rule's steps back in their places, one changed meanwhile among them", async () => {
    const limits = { maxRules: 500, maxTriggers: 10, maxConditions: 20, maxActionNodes: 200, maxWaitMs: 3_600_000, maxCooldownSeconds: 86_400 };
    await parts("answer", "rules.catalogue", { kinds: [], actions: [], events: [], limits });
    await open("automation/rule/new");
    const steps = page.locator(".re-top-steps > .re-wait");
    const waits = (): Promise<string[]> =>
      steps.getByLabel("Wait, in seconds").evaluateAll((boxes) => boxes.map((b) => (b as unknown as { value: string }).value));
    const set = async (at: number, seconds: string): Promise<void> => {
      const box = steps.nth(at).getByLabel("Wait, in seconds");
      await box.fill(seconds);
      await box.press("Enter");
      await expect.poll(async () => (await waits())[at]).toBe(seconds);
    };
    for (let i = 0; i < 4; i++) {
      await page.getByRole("button", { name: "Add a wait", exact: true }).click();
      await expect.poll(() => steps.count()).toBe(i + 1);
      await set(i, String(i + 11));
    }
    for (const seconds of [11, 12]) await page.getByRole("button", { name: `Remove the wait of ${seconds} seconds` }).click();
    await expect.poll(waits).toEqual(["13", "14"]);
    await set(0, "33");
    await undo("Wait 11 seconds");
    await expect.poll(waits).toEqual(["11", "33", "14"]);
    await undo("Wait 12 seconds");
    await expect.poll(waits).toEqual(["11", "12", "33", "14"]);
  });

  it("puts the mixer's sounds back in their places", async () => {
    const status = { state: "ok", from: "", why: null, open: [] };
    const fixed = MIXER_DEFAULTS.channels.map((channel) => ({ ...channel, status }));
    const app = (id: string, name: string) => ({ ...MIXER_DEFAULTS.channels[1]!, id, kind: "app" as const, name, duck: 0, status });
    const [chat, browser] = [app("app-1", "Discord"), app("app-2", "Browser")] as const;
    const core = async (...more: ReturnType<typeof app>[]): Promise<void> => {
      const state = {
        supported: true,
        on: true,
        setUp: true,
        running: "running",
        why: null,
        channels: [...fixed, ...more],
        splitMusic: true,
        headphones: null,
        headphonesMissing: false,
        game: null,
        scenes: [],
        onAir: null,
        replaces: [],
        missingScenes: [],
        obs: true,
        sample: { doing: null, kept: false },
      };
      await parts("answer", "mixer.get", state);
      await parts("topic", "mixer.state", state);
    };
    await core(chat, browser);
    await open("mixer");
    for (const [gone, left] of [
      [chat, [browser]],
      [browser, []],
    ] as const) {
      const { status: _status, ...channel } = gone;
      await parts("answer", "mixer.remove", { channel, at: fixed.length });
      await page.locator(`[data-channel="${gone.id}"] .mx-name`).click();
      await page.getByRole("button", { name: `More for ${gone.name}` }).click();
      await page.getByRole("menuitem", { name: "Take it out" }).click();
      await toast(`${gone.name} taken out`).waitFor();
      await core(...left);
    }
    await parts("answer", "mixer.restore", { id: chat.id });
    await undo("Discord taken out");
    await expect.poll(() => parts<unknown[]>("calls", "mixer.restore")).toHaveLength(1);
    await core(chat);
    await undo("Browser taken out");
    await expect.poll(() => parts<unknown[]>("calls", "mixer.restore")).toHaveLength(2);
    expect((await parts<{ at: number }[]>("calls", "mixer.restore")).map((c) => c.at)).toEqual([fixed.length, fixed.length + 1]);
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

type SlotStatus = "signed-out" | "signed-in" | "needs-sign-in";
const twitchAuth = (status: SlotStatus, bot: SlotStatus = "signed-out"): object => ({
  available: true,
  unavailableReason: null,
  broadcaster: {
    ...{ slot: "broadcaster", status, account: { userId: "1", login: "comedymonkey", displayName: "Comedymonkey" }, signIn: null, reason: null },
    ...{ granted: [], missing: ["ads"], validatedAt: 0 },
  },
  bot: { slot: "bot", status: bot, account: null, signIn: null, reason: null, granted: [], missing: [], validatedAt: null },
});
const obsNow = (status: "connected" | "waiting"): object => ({
  ...{ available: true, unavailableReason: null, status, versionWarning: null, version: null, nextAttemptAt: null },
  problem: status === "waiting" ? { code: "not-running", message: "OBS is not open.", fix: "Open OBS." } : null,
  connection: { port: 4455, passwordSource: "obs", settingsFound: true, install: "standard" },
  ...{ scenes: [], currentScene: null, readings: null, mics: [], warnings: [] },
});

describe("the cards under the top bar", () => {
  const chips = (where: Locator): Promise<string[]> => where.locator(".conn-works .chip").allInnerTexts();
  const twitch = async (reached: boolean): Promise<void> => {
    await parts("topic", "twitch.auth", twitchAuth(reached ? "signed-in" : "needs-sign-in"));
    await parts("topic", "twitch.connection", { state: reached ? "connected" : "offline", attempts: 0, reason: null, nextAttemptAt: null });
  };

  it("names chat and commands as working on the changed address's card only while Twitch is reached", async () => {
    await twitch(true);
    await parts("appStatus", { overlay: { host: "127.0.0.1", port: 8318, requestedPort: 8317, moved: true } });
    await parts("topic", "obs.state", obsNow("waiting"));
    await parts("show", "banners");
    const moved = page.locator(".conn-card", { has: page.getByRole("button", { name: "Fix it" }) });
    await moved.waitFor();
    expect(await chips(moved)).toEqual(["Chat", "Commands"]);
    await twitch(false);
    await expect.poll(() => chips(moved)).toEqual([]);
    expect(await moved.innerText()).not.toContain("Still working");
  });

  it("names as working, when the overlay is put back, only what is: chat and commands with Twitch, alerts where they can come and be seen", async () => {
    await twitch(false);
    await parts("topic", "obs.state", obsNow("connected"));
    await parts("topic", "obs.sources", {
      ...{ checkedAt: 1, connected: true, overlay: { status: "ok", name: "ShowSteward Overlay", changes: [], message: null } },
      inScenes: [
        { sceneName: "Gameplay", sceneUuid: "g" },
        { sceneName: "Raid", sceneUuid: "r" },
      ],
      hidden: [{ sceneName: "Raid", sceneUuid: "r" }],
      ...{ missing: [{ sceneName: "BRB", sceneUuid: "b" }], repaired: null, error: null },
    });
    await parts("show", "banners");
    await page.getByRole("button", { name: "Put it back" }).click();
    const question = page.getByRole("dialog");
    await question.waitFor();
    expect(await chips(question)).toEqual([]);
    expect(await question.innerText()).not.toContain("Still working");
    // Ko-fi's donations play as alerts without Twitch.
    await parts("topic", "donations.state", { services: [{ provider: "kofi", status: "on" }] });
    await expect.poll(() => chips(question)).toEqual(["Alerts in 1 other scene"]);
    await twitch(true);
    await expect.poll(() => chips(question)).toEqual(["Chat", "Commands", "Alerts in 1 other scene"]);
  });

  it("don't bring the overlay missing from a scene back up because OBS closed", async () => {
    const check = (connected: boolean, missing: boolean): object => ({
      ...{ checkedAt: 1, connected, inScenes: [], repaired: null, error: null },
      overlay: connected ? { status: "ok", name: "ShowSteward Overlay", changes: [], message: null } : null,
      missing: missing ? [{ sceneName: "BRB", sceneUuid: "b" }] : [],
    });
    const strip = page.locator(".conn-missing");
    await parts("topic", "obs.state", obsNow("connected"));
    await parts("topic", "obs.sources", check(true, true));
    await parts("show", "banners");
    await strip.getByRole("button", { name: "Put it back" }).click();
    await takesPresses(page.locator("dialog[open]"));
    await page.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
    await expect.poll(() => strip.count()).toBe(0);
    await parts("topic", "obs.sources", check(false, false));
    await drawn();
    await parts("topic", "obs.sources", check(true, true));
    await drawn();
    expect(await strip.count()).toBe(0);
    // Back in its scene, and taken out again.
    await parts("topic", "obs.sources", check(true, false));
    await drawn();
    await parts("topic", "obs.sources", check(true, true));
    await strip.waitFor();
  });
});

describe("the music put back in OBS", () => {
  it("names as working only the layouts that are, and alerts and chat only while Twitch is reached", async () => {
    const at = { source: "ShowSteward Overlay", size: null, scenes: [{ name: "Gameplay", uuid: "g", how: "placed", via: null, hidden: false }], takenOut: [] };
    const layout = (id: string, answering: boolean): object => ({ id, name: id, number: 1, address: null, obs: { ...at, muted: false, answering } });
    await parts("layoutsGiven", {
      perLayout: true,
      obsOpen: true,
      layouts: [layout("main", true), layout("chatting", false)],
      scenes: [],
      defaultLayout: "main",
    });
    await parts("topic", "twitch.auth", twitchAuth("needs-sign-in"));
    await parts("show", "music-put-back");
    const chips = (): Promise<string[]> => page.getByRole("dialog").locator(".conn-works .chip").allInnerTexts();
    await page.getByRole("dialog").waitFor();
    expect(await chips()).toEqual(["1 of your 2 overlay layouts"]);
    await parts("topic", "twitch.auth", twitchAuth("signed-in"));
    await parts("topic", "twitch.connection", { state: "connected", attempts: 0, reason: null, nextAttemptAt: null });
    await expect.poll(chips).toEqual(["1 of your 2 overlay layouts", "Alerts", "Chat"]);
  });
});

describe("the compact strip's warning", () => {
  it("says the scene on air has no overlay and that the music is missing from OBS, as the full dashboard does", async () => {
    await parts("topic", "obs.state", obsNow("connected"));
    await parts("topic", "warnings.state", { items: [], off: [], cleared: null });
    const scene = { name: "Gameplay", uuid: "g", layout: null, inObs: true, hasOverlay: false, onAir: true, holds: [], through: null, leftOut: false };
    const layouts = { perLayout: true, obsOpen: true, layouts: [], scenes: [scene], defaultLayout: "main" };
    await parts("topic", "overlayLayouts.state", layouts);
    await parts("show", "compact");
    const warning = page.locator("#compact-warning");
    await warning.waitFor();
    expect(await warning.innerText()).toContain("No overlay");
    await parts("topic", "music.state", { hasMusic: true, sendToStream: true });
    await parts("topic", "music.routing", { source: "missing" });
    await expect.poll(() => warning.getAttribute("title")).toContain("And 1 more in the full dashboard.");
    // The overlay back in the scene: the music's is the one left.
    await parts("topic", "overlayLayouts.state", { ...layouts, scenes: [{ ...scene, leftOut: true }] });
    await expect.poll(() => warning.innerText()).toContain("Music missing");
  });

  it("starts the mixer again when it has stopped", async () => {
    await parts("topic", "obs.state", obsNow("connected"));
    const stopped = { code: "mixer-stopped", title: "The mixer stopped, so OBS is using your own sources again", text: "Viewers can hear you." };
    await parts("topic", "warnings.state", { items: [stopped], off: [], cleared: null });
    await parts("answer", "mixer.restart", { ok: false, message: "No microphone is plugged in." });
    await parts("show", "compact");
    await page.locator("#compact-warning").getByRole("button", { name: "Start the mixer again" }).click();
    expect(await parts("calls", "mixer.restart")).toEqual([{}]);
    await expect.poll(() => page.locator(".toast").innerText()).toContain("No microphone is plugged in.");
  });
});

describe("Home's Fix for the overlay in OBS", () => {
  const scene = { name: "Guests", uuid: "u-guests" };
  const layoutsState = (perLayout: boolean): object => ({
    ...{ perLayout, obsOpen: true, hidden: false, address: null, swap: null, defaultLayout: "main", showing: null },
    layouts: [{ id: "main", name: "Main", number: 1, address: null, obs: null, widgets: 1, alerts: true, effects: true }],
    scenes: [{ ...scene, layout: null, inObs: true, hasOverlay: false, onAir: true, holds: [], through: null, leftOut: false, bothKept: false }],
  });
  const onHome = async (perLayout: boolean): Promise<Locator> => {
    await page.evaluate(() => {
      (globalThis as unknown as { location: { hash: string } }).location.hash = "#home";
    });
    await parts("topic", "obs.state", { ...obsNow("connected"), currentScene: scene });
    const check = { name: "overlay in OBS", state: "degraded", reason: '"Guests" has no overlay.', fix: "add-overlay" };
    await parts("topic", "diagnostics.health", { overall: "degraded", checkedAt: 1, checks: [check] });
    await parts("topic", "overlayLayouts.state", layoutsState(perLayout));
    await parts("answer", "overlayLayouts.get", layoutsState(perLayout));
    await parts("show", "studio");
    return page.getByRole("main").getByRole("button", { name: "Fix", exact: true });
  };

  it("asks which layout to give the scene on air, and adds nothing by itself", async () => {
    await (await onHome(true)).click();
    const question = page.locator("dialog[open]");
    await question.waitFor();
    expect(await question.innerText()).toContain('"Guests" has no overlay');
    await takesPresses(question);
    await question.getByTestId("x20-give-layout").click();
    await page.getByRole("menuitem", { name: /^Main/ }).click();
    await expect.poll(() => parts("calls", "overlayLayouts.setSceneLayout")).toEqual([{ scene, layout: "main" }]);
    expect(await parts("calls", "obs.ensureSources")).toEqual([]);
  });

  it("adds the one shared source while there is no source for each layout yet", async () => {
    await (await onHome(false)).click();
    await expect.poll(() => parts("calls", "obs.ensureSources")).toEqual([{ scenes: [{ sceneUuid: "u-guests" }] }]);
  });
});
