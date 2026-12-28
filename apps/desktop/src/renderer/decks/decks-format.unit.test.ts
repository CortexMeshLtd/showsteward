/** S-21's and S-22's words and sums: countdowns, the Actions list, places on a page, and a counter's deck buttons. */
import { deckDefaults, type RemoteApiState, type RemoteChoices } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { appPluginUrl, isAppLink } from "../../bridge/app-pages-api.js";
import {
  actionGroups,
  addCounterButton,
  buttonFromEntry,
  counterButtons,
  counterButtonsText,
  countdown,
  devicesText,
  doesText,
  filterGroups,
  hardwareRows,
  modsReason,
  movePage,
  moveButton,
  putButton,
  slotCount,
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
  it("takes the sound's name and icon until the streamer has chosen their own, and says what it does", () => {
    const fresh = buttonFromEntry({ key: "mixer.mute", label: "Mute a sound", icon: "volumeoff", action: "mixer.mute", input: {} });
    const mic = pointAtSound(fresh, "mic", choices);
    expect(mic).toMatchObject({ input: { target: "mic" }, label: "Mute Microphone", icon: "micoff" });
    expect(pointAtSound(mic, "game", choices)).toMatchObject({ label: "Mute Game", icon: "volumeoff" });
    expect(pointAtSound({ ...mic, label: "Hush" }, "game", choices).label).toBe("Hush");
    expect(pointAtSound(mic, undefined, choices)).toEqual(fresh);
    expect(doesText(mic, choices)).toBe('Mute or unmute "Microphone"');
    expect(doesText(fresh, choices)).toBe("Mute a sound: choose a sound");
    expect(doesText({ ...mic, action: "mixer.volume" }, choices)).toBe('Set the volume of "Microphone"');
    expect(doesText({ ...mic, action: "mixer.ears-louder" }, choices)).toBe('Make "Microphone" louder in your headphones');
    expect(doesText({ ...mic, input: { target: "app-1" } }, choices)).toBe("A sound that is no longer in the mixer");
    expect(modsReason(mic, new Map(), choices)).toBe("The mixer is never for mods.");
  });
});

describe("S-21", () => {
  it("counts a code down in minutes and seconds", () => {
    expect(countdown(120_000, 0)).toBe("2:00");
    expect(countdown(107_000, 400)).toBe("1:47");
    expect(countdown(0, 5_000)).toBe("0:00");
  });

  it("says which plugin is connected and its version, and never whether one is installed", () => {
    // Midday: a second ago is never yesterday.
    const now = new Date(2026, 11, 19, 12).getTime();
    const state = {
      localApps: [
        { id: "stream-deck", version: "0.2.0.0", connected: false, lastSeenAt: now - 1000, devices: [] },
        { id: "loupedeck", version: "1.1.0", connected: true, lastSeenAt: now, devices: [] },
      ],
    } as Partial<RemoteApiState> as RemoteApiState;
    const [streamDeck, loupedeck] = hardwareRows(state, now, true);
    expect(streamDeck).toMatchObject({ connected: false, text: "Keys, and dials on a Stream Deck +. Last connected just now." });
    expect(loupedeck).toMatchObject({ connected: true, text: "Plugin 1.1.0 · Buttons and dials, including music volume on a dial", open: null });
    expect(streamDeck?.open).toBeNull();
    for (const row of hardwareRows(null, now, true)) {
      expect(row.connected).toBe(false);
      expect(row.text).toMatch(/ The ShowSteward plugin connects by itself once it is installed\.$/);
    }
    // With the background service gone, the plugin it last saw is not "Connected" any more.
    expect(hardwareRows(state, now, false)[1]).toMatchObject({
      connected: false,
      text: "Buttons and dials, including music volume on a dial. Last connected just now.",
    });
  });
});

describe("S-21's Stream Deck row", () => {
  it("says which Stream Decks are plugged in and how many ShowSteward buttons they show, and offers Open Stream Deck", () => {
    const now = Date.now();
    const state = {
      localApps: [{ id: "stream-deck", version: "0.3.0.0", connected: true, lastSeenAt: now, devices: [{ model: "Stream Deck +", keys: 14 }] }],
    } as Partial<RemoteApiState> as RemoteApiState;
    expect(hardwareRows(state, now, true)[0]).toMatchObject({
      text: "Plugin 0.3.0.0 · Stream Deck + connected · 14 ShowSteward buttons showing",
      open: { label: "Open Stream Deck", link: "streamDeckApp" },
    });
    expect(
      devicesText([
        { model: "Stream Deck +", keys: 1 },
        { model: "Stream Deck Mini", keys: 0 },
      ]),
    ).toBe("Stream Deck + and Stream Deck Mini connected · 1 ShowSteward button showing");
    expect(devicesText([{ model: "Stream Deck Neo", keys: 0 }])).toBe("Stream Deck Neo connected · no ShowSteward buttons showing");
    expect(isAppLink("streamDeckApp")).toBe(true);
  });
});

describe("S-21's Get the plugin", () => {
  it("opens the plugin made for this version of ShowSteward, and only by name", () => {
    expect(hardwareRows(null, 0, true).map((row) => appPluginUrl(row.plugin, "2.0.0-beta.1"))).toEqual([
      "https://dl.showsteward.com/ShowSteward-2.0.0-beta.1.streamDeckPlugin",
      "https://dl.showsteward.com/ShowSteward-2.0.0-beta.1.lplug4",
    ]);
    expect(isAppLink("loupedeckPlugin")).toBe(true);
    expect(isAppLink("https://dl.showsteward.com/other.lplug4")).toBe(false);
    expect(isAppLink("toString")).toBe(false);
  });
});

describe("S-22's Actions list", () => {
  it("lists the streamer's own commands and effects by name, then the one action list by group, with the dashed group", () => {
    const groups = actionGroups(choices);
    const labels = groups.map((g) => g.label);
    expect(labels).toContain("Polls, predictions and shield");
    const commands = groups.find((g) => g.entries.some((e) => e.key === "cmd:c1"))!;
    expect(commands.entries.map((e) => e.label)).toEqual(expect.arrayContaining(["!hype", "Confetti burst"]));
    expect(groups.flatMap((g) => g.entries).some((e) => e.action === "commands.run" && e.key === "commands.run")).toBe(false);
    expect(filterGroups(groups, "shield").flatMap((g) => g.entries.map((e) => e.label))).toEqual(expect.arrayContaining(["Shield mode on or off"]));
    expect(filterGroups(groups, "zzz")).toEqual([]);
  });

  it("makes a ready button from an entry, worded as it will show", () => {
    const groups = actionGroups(choices).flatMap((g) => g.entries);
    const hype = buttonFromEntry(groups.find((e) => e.key === "cmd:c1")!);
    expect(hype).toMatchObject({ action: "commands.run", input: { target: "c1" }, label: "!hype", askFirst: false, showState: true });
    expect(doesText(hype, choices)).toContain("!hype");
    const ad = buttonFromEntry(groups.find((e) => e.key === "twitch.ad")!);
    expect(ad).toMatchObject({ input: { value: 90 }, askFirst: true, label: "Run ad 90s" });
    const spin = buttonFromEntry(groups.find((e) => e.key === "wheels.spin")!);
    expect(doesText(spin, choices)).toBe("Spin a wheel: choose a wheel");
    expect(doesText({ ...spin, input: { target: "wh-forfeits1" } }, choices)).toBe('Spin "Forfeits"');
    expect(doesText({ ...spin, input: { target: "wh-gone12345" } }, choices)).toBe("Spin a wheel that has been deleted");
  });

  it("lists the whole overlay and each widget by name, and words what a widget button does (decision record 48)", () => {
    const overlay = actionGroups(choices).find((g) => g.label === "Overlay")!;
    expect(overlay.entries.map((e) => e.label)).toEqual(["Hide or show the whole overlay", "Chat", "Game layout"]);
    const chat = buttonFromEntry(overlay.entries[1]!);
    expect(chat).toMatchObject({ action: "overlay.widget", input: { target: "chat" }, label: "Chat", icon: "eye" });
    expect(doesText(chat, choices)).toBe('Show or hide "Chat"');
    expect(doesText({ ...chat, input: { target: "chat", layout: "brb", show: false, value: 30 } }, choices)).toBe(
      'Hide "Chat" in "Be right back", then put it back after 30 seconds',
    );
    expect(doesText({ ...chat, input: { target: "gone" } }, choices)).toBe("Show or hide a widget that is no longer in your layouts");
    const whole = buttonFromEntry(overlay.entries[0]!);
    expect(doesText({ ...whole, input: { show: false, value: 60 } }, choices)).toBe("Hide the whole overlay, then put it back after 1 minute");
    // Decision 77: the game, or Default, is chosen in the button's settings.
    const game = buttonFromEntry(overlay.entries[2]!);
    expect(doesText({ ...game, input: { target: "g-minecraft" } }, choices)).toBe('Put the game layout "Minecraft" on stream');
    expect(doesText({ ...game, input: { target: "g-gone" } }, choices)).toBe("Put a game layout that has been deleted on stream");
  });

  it("lists Run for each saved giveaway, then the giveaway actions, and words them (decision 68)", () => {
    const giveaways = actionGroups(choices).find((g) => g.label === "Giveaways")!;
    expect(giveaways.entries.map((e) => e.label)).toEqual([
      "Run Sticker pack",
      "Close entries",
      "Draw a winner",
      "Accept the winner",
      "Draw again",
      "Pick someone in chat now",
      "Start a Coins raffle",
    ]);
    const run = buttonFromEntry(giveaways.entries[0]!);
    expect(run).toMatchObject({ action: "giveaways.run", input: { target: "gv-sticker01" }, label: "Sticker pack", icon: "gift" });
    expect(doesText(run, choices)).toBe('Run the giveaway "Sticker pack"');
    expect(doesText({ ...run, input: { target: "gv-gone00001" } }, choices)).toBe("Run a giveaway that has been deleted");
    const raffle = buttonFromEntry(giveaways.entries.at(-1)!);
    expect(doesText(raffle, choices)).toBe("Start a Coins raffle with its own pot");
    expect(doesText({ ...raffle, input: { value: 5000 } }, choices)).toBe("Start a Coins raffle for 5,000");
  });
});

describe("places on a page", () => {
  const main = deckDefaults().phone.pages[0]!;

  it("shows the buttons and a free row, four rows at least", () => {
    expect(slotCount(main, 3)).toBe(15);
    expect(slotCount({ ...main, buttons: [] }, 4)).toBe(16);
  });

  it("puts, clears and swaps buttons; empty places at the end go", () => {
    const cleared = putButton(main, 11, null);
    expect(cleared.buttons).toHaveLength(11);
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
  it("adds Deaths + in the first free place on the phone's first page of buttons, and words what is there", () => {
    const settings = deckDefaults();
    expect(counterButtonsText(counterButtons(settings, "deaths"))).toBe("No deck buttons yet");
    const added = addCounterButton(settings, "deaths", "Deaths")!;
    expect(added.page).toBe("Main");
    const next = { ...settings, phone: added.layout };
    expect(next.phone.pages[0]!.buttons[12]).toMatchObject({ action: "counters.add", input: { target: "deaths" }, label: "Deaths +" });
    expect(counterButtonsText(counterButtons(next, "deaths"))).toBe('1 deck button: "Deaths +" on your Main page');
    const twice = {
      ...next,
      tablet: { ...next.tablet, pages: next.tablet.pages.map((p, i) => (i === 2 ? { ...p, buttons: [...p.buttons, next.phone.pages[0]!.buttons[12]!] } : p)) },
    };
    expect(counterButtonsText(counterButtons(twice, "deaths"))).toBe("2 deck buttons, on Main and Mod");
  });
});

describe("the Studio's routes for Decks", () => {
  it("opens S-21 with the sidebar and S-22 folded, each with its title", async () => {
    const { foldsSidebar, studioRouteOf, studioTitle } = await import("../studio/studio-routes.js");
    const lookups = { alertLabel: () => undefined, commandName: () => undefined };
    expect(["#decks", "#decks/layout"].map(studioRouteOf)).toEqual(["decks", "decks"]);
    expect(studioTitle("#decks", lookups)).toBe("Studio · Decks");
    expect(studioTitle("#decks/layout", lookups)).toBe("Studio · Decks · Layout");
    expect([foldsSidebar("#decks"), foldsSidebar("#decks/layout")]).toEqual([false, true]);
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

  it("lets mods press a plain button, and a command or rule that runs nothing kept for the streamer", () => {
    expect(reason("alerts.skip")).toBeNull();
    expect(reason("commands.run", "c1")).toBeNull();
    expect(reason("rules.run", "r-loop")).toBeNull();
  });

  it("never offers OBS, ads, the streamer's windows, a held button or a slider", () => {
    expect(reason("obs.scene", "BRB")).toBe("OBS is never for mods.");
    expect(reason("twitch.ad")).toBe("Ads are never for mods.");
    expect(reason("twitch.snooze-ad")).toBe("Ads are never for mods.");
    expect(reason("warnings.show")).toMatch(/never for mods/);
    expect(reason("music.lower")).toBe("A button that is held down can't be pressed from the mod view.");
    expect(reason("music.stream-volume")).toBe("A slider can't be pressed from the mod view.");
  });

  it("names the step that keeps a command or rule from mods, in it or in a rule it runs", () => {
    expect(reason("rules.run", "r-prog")).toBe('"Lights on" has a Run a program step, which is never for mods.');
    expect(reason("rules.run", "r-web")).toMatch(/has a web request step/);
    expect(reason("rules.run", "r-ha")).toMatch(/has a Home Assistant step/);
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
