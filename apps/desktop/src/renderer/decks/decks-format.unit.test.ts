/** S-21's and S-22's words and sums: countdowns, the Actions list, places on a page, and a counter's deck buttons. */
import { DECK_LIMITS, deckButtonFor, deckDefaults, type DeckLayout, type RemoteChoices } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { isAppLink } from "../../bridge/app-pages-api.js";
import {
  actionGroups,
  addCounterButton,
  buttonFromEntry,
  doesText,
  filterGroups,
  modsReason,
  movePage,
  moveButton,
  pointAtSound,
  type RuleSteps,
} from "./decks-format.js";

const choices: RemoteChoices = {
  commands: [{ id: "c1", name: "hype" }],
  rules: [],
  animations: [{ id: "a1", name: "Confetti burst" }],
  scenes: ["Gameplay", "BRB"],
  inputs: [],
  counters: [{ id: "deaths", name: "Deaths", step: 1, min: null }],
  playlists: [],
  wheels: [{ id: "wh-forfeits1", name: "Forfeits" }],
  giveaways: [{ id: "gv-sticker01", name: "Sticker pack" }],
  gameLayouts: [
    { id: "default", name: "Default" },
    { id: "g-minecraft", name: "Minecraft" },
  ],
  mixerChannels: [
    { id: "mic", name: "Microphone" },
    { id: "game", name: "Game" },
  ],
  layouts: [
    { id: "main", name: "Main" },
    { id: "brb", name: "Be right back" },
  ],
  widgets: [{ id: "chat", name: "Chat", layouts: ["main", "brb"] }],
};

describe("a button for one of the mixer's sounds (decision 81)", () => {
  it("takes the sound's name and icon until the streamer has chosen their own", () => {
    const fresh = buttonFromEntry({ key: "mixer.mute", label: "Mute a sound", icon: "volumeoff", action: "mixer.mute", input: {} });
    const mic = pointAtSound(fresh, "mic", choices);
    expect(mic).toMatchObject({ input: { target: "mic" }, label: "Mute Microphone", icon: "micoff" });
    expect(pointAtSound(mic, "game", choices)).toMatchObject({ label: "Mute Game", icon: "volumeoff" });
    expect(pointAtSound({ ...mic, label: "Hush" }, "game", choices).label).toBe("Hush");
    expect(pointAtSound(mic, undefined, choices)).toEqual(fresh);
  });
});

describe("S-21's Get the plugin", () => {
  it("opens the plugins only by name, never an address given to it", () => {
    expect(isAppLink("loupedeckPlugin")).toBe(true);
    expect(isAppLink("https://dl.showsteward.com/other.lplug4")).toBe(false);
    expect(isAppLink("toString")).toBe(false);
  });
});

describe("S-22's Actions list", () => {
  it("finds an action by its own words or its group's, and nothing for words that are in neither", () => {
    const found = (search: string): string[] => filterGroups(actionGroups(choices), search).flatMap((g) => g.entries.map((e) => e.label));
    expect(found("SHIELD MODE")).toEqual(["Shield mode on or off"]);
    expect(found("giveaways")).toContain("Draw a winner");
    expect(found("zzz")).toEqual([]);
  });

  it("says when what a button was for has been deleted", () => {
    const gone = (action: Parameters<typeof deckButtonFor>[0]): string => doesText(deckButtonFor(action, { target: "gone12345678" }), choices);
    expect(gone("mixer.mute")).toBe("A sound that is no longer in the mixer");
    expect(gone("wheels.spin")).toBe("Spin a wheel that has been deleted");
    expect(gone("overlay.widget")).toBe("Show or hide a widget that is no longer in your layouts");
    expect(gone("overlay.game")).toBe("Put a game layout that has been deleted on stream");
    expect(gone("giveaways.run")).toBe("Run a giveaway that has been deleted");
  });

  it("lists Run for each saved giveaway before the giveaway actions", () => {
    const giveaways = actionGroups(choices).find((g) => g.label === "Giveaways")!;
    expect(giveaways.entries.map((e) => e.label).slice(0, 2)).toEqual(["Run Sticker pack", "Close entries"]);
    expect(buttonFromEntry(giveaways.entries[0]!)).toMatchObject({ action: "giveaways.run", input: { target: "gv-sticker01" }, label: "Sticker pack" });
  });
});

describe("places on a page", () => {
  const main = deckDefaults().phone.pages[0]!;

  it("swaps two buttons, and moves one to a free place", () => {
    const swapped = moveButton(main, 0, 1);
    expect(swapped.buttons[0]?.action).toBe("alerts.skip");
    expect(swapped.buttons[1]?.action).toBe("alerts.pause");
    const moved = moveButton(main, 0, 14);
    expect(moved.buttons[0]).toBeNull();
    expect(moved.buttons[14]?.action).toBe("alerts.pause");
  });

  it("moves a page left and right, never past the ends", () => {
    const layout = deckDefaults().phone;
    expect(movePage(layout, 0, 1).pages.map((p) => p.id)).toEqual(["scenes", "main", "music", "mod"]);
    expect(movePage(layout, 0, -1)).toBe(layout);
  });
});

describe("a counter's deck buttons (S-27, S-28)", () => {
  it("goes on to the next page of buttons with room when the first is full, and says no only when all are", () => {
    const settings = deckDefaults();
    const key = deckButtonFor("alerts.pause", {});
    const full = (name: string, id: string) => ({ ...settings.phone.pages[0]!, id, name, buttons: Array.from({ length: DECK_LIMITS.buttons }, () => key) });
    const withPages = (...pages: DeckLayout["pages"]) => ({ ...settings, phone: { ...settings.phone, pages } });
    const scenes = { ...settings.phone.pages[0]!, id: "s1", name: "Scenes", kind: "scenes" as const, buttons: [] };
    const roomy = { ...settings.phone.pages[0]!, id: "p2", name: "Second", buttons: [key, null, key] };
    const added = addCounterButton(withPages(full("Main", "p1"), scenes, roomy, full("Last", "p3")), "deaths", "Deaths")!;
    expect(added.page).toBe("Second");
    expect(added.layout.pages[2]!.buttons.map((b) => b?.label)).toEqual([key.label, "Deaths +", key.label]);
    expect(added.layout.pages.map((p) => p.buttons.length)).toEqual([DECK_LIMITS.buttons, 0, 3, DECK_LIMITS.buttons]);
    expect(addCounterButton(withPages(full("Main", "p1"), scenes, full("Last", "p3")), "deaths", "Deaths")).toBeNull();
    expect(addCounterButton(withPages(scenes), "deaths", "Deaths")).toBeNull();
  });
});

describe("S-22-mods: which buttons mods can press", () => {
  const step = (action: string, params: Record<string, unknown> = {}) => ({ type: "action" as const, action, params });
  const steps = (...list: ReturnType<typeof step>[]): RuleSteps["actions"] => ({ type: "sequence", steps: list, stopOnError: false });
  const rules = new Map<string, RuleSteps>([
    ["c1", { name: "hype", actions: steps(step("chat.send", { text: "HYPE" })) }],
    ["r-prog", { name: "Lights on", actions: steps(step("chat.send", { text: "hi" }), step("program.run", { program: "C:\\lights.exe" })) }],
    ["r-web", { name: "Ping", actions: steps(step("web.request", { url: "https://example.com" })) }],
    ["r-ha", { name: "Lamp", actions: steps(step("home-assistant.run", {})) }],
    ["r-discord", { name: "Tell Discord", actions: steps(step("discord.post", {})) }],
    ["r-obs", { name: "Scene", actions: steps(step("obs.scene", { scene: "BRB" })) }],
    ["r-outer", { name: "Starting", actions: steps(step("rule.run", { rule: "r-prog" })) }],
    ["r-loop", { name: "Loop", actions: steps(step("rule.run", { rule: "r-loop" }), step("chat.send", { text: "x" })) }],
    ["r-gone", { name: "Runs gone", actions: steps(step("rule.run", { rule: "deleted" })) }],
  ]);
  const withRules = {
    ...choices,
    rules: [
      { id: "r-prog", name: "Lights on" },
      { id: "r-outer", name: "Starting" },
      { id: "r-loop", name: "Loop" },
      { id: "r-gone", name: "Runs gone" },
    ],
  };
  const reason = (action: string, target?: string, known: ReadonlyMap<string, RuleSteps> | null = rules) =>
    modsReason({ action: action as never, input: target === undefined ? {} : { target } }, known, withRules);

  it("looks once at a rule that runs itself", () => {
    expect(reason("rules.run", "r-loop")).toBeNull();
  });

  it("never offers the streamer's windows, a held button or a slider", () => {
    expect(reason("warnings.show")).toMatch(/never for mods/);
    expect(reason("music.lower")).toBe("A button that is held down can't be pressed from the mod view.");
    expect(reason("music.stream-volume")).toBe("A slider can't be pressed from the mod view.");
  });

  it("names an OBS or Discord step, and the rule a rule runs that has a step kept from mods", () => {
    expect(reason("rules.run", "r-discord")).toMatch(/has a Post to Discord step/);
    expect(reason("rules.run", "r-obs")).toMatch(/has an OBS step/);
    expect(reason("rules.run", "r-outer")).toBe('"Starting" runs "Lights on", which has a Run a program step. That is never for mods.');
    expect(reason("rules.run", "r-gone")).toBe(`"Runs gone" runs a rule that has been deleted, so mods can't press it.`);
  });

  it("allows nothing it hasn't checked yet", () => {
    expect(reason("commands.run", "c1", null)).toBe("ShowSteward is still checking what it runs.");
    expect(reason("commands.run", "missing")).toBe("That command has been deleted.");
  });
});
