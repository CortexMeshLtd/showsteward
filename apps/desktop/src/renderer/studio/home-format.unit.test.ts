import { describe, expect, it } from "vitest";
import type {
  HaState,
  HueState,
  ChatFiltersState,
  DiscordState,
  DonationsState,
  HealthReport,
  MusicSource,
  ObsSourceCheck,
  ObsWindowState,
  OverlayLayoutsState,
  ReadAloudState,
  RemoteApiState,
  RewardsPage,
  ScheduleState,
  ShowsState,
  SoundsState,
  TwitchAuthState,
} from "@showsteward/protocol";
import type { UpdateSnapshot } from "../../bridge/api.js";
import { attentionItems, nextStreamCard, notSetUpFrom, setUpRows, setUpSummary, summaryLine, type AttentionFacts, type SetUpFacts } from "./home-format.js";

/** Only the fields Home reads; the rest of each state doesn't matter here. */
const as = <T>(value: unknown): T => value as T;

const signedIn = as<TwitchAuthState>({
  available: true,
  broadcaster: { status: "signed-in", account: { displayName: "comedymonkey" }, broadcasterType: "affiliate" },
  bot: { status: "signed-out" },
});
const obsConnected = as<ObsWindowState>({ available: true, status: "connected", version: { obs: "33.0.3" }, problem: null, warnings: [] });
const sourcesMissing = as<ObsSourceCheck>({
  connected: true,
  overlay: { status: "ok", name: "ShowSteward Overlay", message: null },
  inScenes: [],
  missing: [{ sceneName: "Starting Soon", sceneUuid: "s1" }],
});
const noFacts: AttentionFacts = { health: null, obs: null, auth: null, sources: null, warnings: [], music: null, plex: null, updates: null };

/** OBS closed, as the Core says it: grey while offline, amber while live or rehearsing (decision 62). */
const obsClosed = as<ObsWindowState>({ available: true, status: "waiting", problem: { code: "not-running", message: "OBS is not open.", fix: "Open OBS." } });
const obsCheck = (state: "off" | "degraded"): HealthReport =>
  as<HealthReport>({ checkedAt: 1, checks: [{ name: "OBS", state, ...(state === "off" ? { off: "closed" } : {}), reason: "OBS is not open." }] });

/** A source for each layout (decision 61): Main's was taken out of each of `main`'s scenes, and Breaks' out of each of `breaks`'s. */
const layoutsWith = (main: string[], breaks: string[] = [], leftOut: string[] = []): OverlayLayoutsState => {
  const layout = (id: string, name: string, out: string[]) => ({
    id,
    name,
    obs: {
      source: `ShowSteward Overlay: ${name}`,
      scenes: [],
      takenOut: out.map((scene) => ({ name: scene, uuid: scene, since: 1 })),
      answering: true,
      muted: false,
    },
  });
  return as<OverlayLayoutsState>({
    layouts: [layout("m", "Main", main), layout("b", "Breaks", breaks)],
    defaultLayout: "m",
    scenes: [...main, ...breaks].map((name) => ({
      name,
      uuid: name,
      layout: main.includes(name) ? "m" : "b",
      holds: [],
      leftOut: leftOut.includes(name),
      inObs: true,
    })),
    perLayout: true,
    obsOpen: true,
  });
};
const missingFrom = (...scenes: string[]): ObsSourceCheck =>
  as<ObsSourceCheck>({
    connected: true,
    // The default layout's source, whichever scene is missing one.
    overlay: { status: "ok", name: "ShowSteward Overlay: Main", message: null },
    inScenes: [],
    missing: scenes.map((name) => ({ sceneName: name, sceneUuid: name })),
  });

const summaryText = (parts: ReturnType<typeof summaryLine>): string => parts.map((p) => (typeof p === "string" ? p : p.label)).join("");

describe("Needs attention", () => {
  it("offers the same Fix as Diagnostics for a Twitch sign-in that ended, and doesn't say it twice", () => {
    const auth = as<TwitchAuthState>({ available: true, broadcaster: { status: "needs-sign-in", reason: null, account: null }, bot: { status: "signed-out" } });
    const items = attentionItems({
      ...noFacts,
      auth,
      health: as<HealthReport>({ overall: "failed", checkedAt: 1, checks: [{ name: "twitch", state: "failed", reason: "Signed out." }] }),
    });
    expect(items).toHaveLength(1);
    // Amber, as on Diagnostics and the Twitch page: Twitch needs the streamer, ShowSteward isn't broken (lesson 74).
    expect(items[0]).toMatchObject({
      tone: "warn",
      title: "You were signed out of Twitch",
      action: { kind: "fix", check: "twitch", fix: { kind: "twitch-sign-in", slot: "broadcaster" } },
    });
    expect(summaryText(summaryLine(items, true))).toBe("One thing needs a look before your next stream.");
    // First all the same, before a red one: nothing on Twitch works without it.
    const rules = as<HealthReport>({ checkedAt: 1, checks: [{ name: "rules", state: "failed", reason: "A rule could not be read." }] });
    expect(attentionItems({ ...noFacts, auth, health: rules }).map((i) => [i.tone, i.title])).toEqual([
      ["warn", "You were signed out of Twitch"],
      ["bad", "Your rules"],
    ]);
    // The bot's only means its messages come from the streamer: a small thing, in its turn.
    const bot = as<TwitchAuthState>({ ...signedIn, bot: { status: "needs-sign-in", reason: null, account: null } });
    const small = attentionItems({ ...noFacts, auth: bot, health: rules });
    expect(small.map((i) => [i.tone, i.title])).toEqual([
      ["bad", "Your rules"],
      ["warn", "Your bot account was signed out of Twitch"],
    ]);
    expect(summaryText(summaryLine(small.slice(1), true))).toBe("Everything is ready for your next stream. One small thing could do with a look.");
  });

  it("says that a version waits while live, chosen or not", () => {
    const words = (deferred: boolean): string =>
      attentionItems({ ...noFacts, updates: as<UpdateSnapshot>({ state: { kind: "ready", version: "2.0.4" }, deferred, live: true }) })[0]!.text;
    expect(words(false)).toBe("Version 2.0.4 is ready and will wait until your stream ends. Then you choose when it installs.");
    expect(words(true)).toBe("Version 2.0.4 installs after your stream ends, the next time you quit ShowSteward. Nothing to do.");
  });

  it("names the source that was taken out by its own layout, and says a scene once even while it is on air", () => {
    const words = (facts: Partial<AttentionFacts>): string[] => attentionItems({ ...noFacts, obs: obsConnected, ...facts }).map((i) => i.title);
    // One source for every scene, as before each layout had its own.
    expect(words({ sources: sourcesMissing })).toEqual([`"ShowSteward Overlay" isn't in your Starting Soon scene`]);
    // The scene that lost one is Breaks', not the default layout's.
    expect(words({ sources: missingFrom("BRB"), layouts: layoutsWith([], ["BRB"]) })).toEqual([`"ShowSteward Overlay: Breaks" isn't in your BRB scene`]);
    expect(words({ sources: missingFrom("Gameplay", "Chatting"), layouts: layoutsWith(["Gameplay", "Chatting"]) })).toEqual([
      `"ShowSteward Overlay: Main" isn't in two of your scenes`,
    ]);
    expect(words({ sources: missingFrom("Gameplay", "BRB"), layouts: layoutsWith(["Gameplay"], ["BRB"]) })).toEqual([
      "Two of your scenes have lost their overlay",
    ]);
    // Left without one on purpose: the streamer has answered.
    expect(words({ sources: missingFrom("BRB"), layouts: layoutsWith([], ["BRB"], ["BRB"]) })).toEqual([]);

    // On air, the health check says the same scene: one line, with the check's own Fix.
    const health = as<HealthReport>({
      checkedAt: 1,
      checks: [{ name: "overlay in OBS", state: "degraded", reason: 'The ShowSteward Overlay is not in "BRB", the scene on air.', fix: "add-overlay" }],
    });
    const onAir = as<ObsWindowState>({ ...obsConnected, currentScene: { name: "BRB", uuid: "BRB" } });
    const both = attentionItems({ ...noFacts, obs: onAir, health, sources: missingFrom("BRB"), layouts: layoutsWith([], ["BRB"]) });
    expect(both).toMatchObject([
      { title: `"ShowSteward Overlay: Breaks" isn't in your BRB scene`, action: { kind: "fix", check: "overlay in OBS", fix: { kind: "add-overlay" } } },
    ]);
    // The check is about another scene: both are said.
    const elsewhere = as<ObsWindowState>({ ...obsConnected, currentScene: { name: "Gameplay", uuid: "g" } });
    expect(words({ obs: elsewhere, health, sources: missingFrom("BRB"), layouts: layoutsWith([], ["BRB"]) })).toHaveLength(2);
  });

  it("doesn't call everything ready while no OBS was ever found on this computer, though the check calls it closed", () => {
    const closed = as<HealthReport>({ checks: [{ name: "OBS", state: "off", off: "closed", reason: "OBS is not open." }] });
    const never = as<ObsWindowState>({ ...obsClosed, version: null, foundBefore: false });
    expect(notSetUpFrom(closed, never)).toEqual({ twitch: false, obs: true });
    expect(notSetUpFrom(closed, { ...never, foundBefore: true })).toEqual({ twitch: false, obs: false });
  });

  it("says when the PC won't keep the sign-ins", () => {
    const health = as<HealthReport>({
      overall: "degraded",
      checkedAt: 1,
      checks: [{ name: "kept sign-ins", state: "degraded", reason: "Your sign-ins won't be kept." }],
    });
    expect(attentionItems({ ...noFacts, health })).toMatchObject([
      { tone: "warn", title: "Your sign-ins aren't being kept", text: "Your sign-ins won't be kept.", action: { kind: "page", href: "#diagnostics" } },
    ]);
  });
});

describe("What's set up", () => {
  const facts: SetUpFacts = {
    auth: signedIn,
    obs: obsConnected,
    sources: sourcesMissing,
    layouts: null,
    health: null,
    sounds: as<SoundsState>({ settings: { on: true }, sounds: Array.from({ length: 12 }, () => ({ sound: { on: true }, problem: null })) }),
    alerts: { list: as({ enabledCount: 14, alerts: Array.from({ length: 17 }, () => ({ builtIn: false })) }) },
    commands: { commands: as(Array.from({ length: 14 }, () => ({ builtIn: false }))), timedMessages: as(Array.from({ length: 3 })) },
    rewards: as<RewardsPage>({ status: "ready", message: null, rewards: Array.from({ length: 12 }, (_, i) => ({ madeHere: i < 5 })), checkedAt: 1 }),
    music: as<MusicSource[]>([
      { id: "a", provider: "local", name: "Music", tracks: 700, status: { state: "ready" } },
      { id: "b", provider: "local", name: "Lo-fi", tracks: 300, status: { state: "ready" } },
      { id: "c", provider: "plex", name: "Attic", tracks: 284, status: { state: "ready" } },
    ]),
    donations: as<DonationsState>({
      services: [
        { provider: "kofi", status: "on" },
        { provider: "tiltify", status: "on" },
        { provider: "donordrive", status: "off" },
      ],
    }),
    readAloud: as<ReadAloudState>({
      looking: false,
      usualVoice: { name: "Stuart Bell", available: true },
      uses: [
        { kind: "command", ruleId: "c1", name: "!tts" },
        { kind: "alert", ruleId: "a1", name: "Cheer alert" },
      ],
    }),
    chatFilters: as<ChatFiltersState>({
      needs: false,
      family: { on: true },
      settings: { links: { on: true }, swearing: { on: false }, capitals: { on: false }, emotes: { on: false } },
    }),
    discord: as<DiscordState>({
      hook: { name: "ShowSteward" },
      failed: null,
      posts: { live: { on: true }, recap: { on: true }, schedule: { on: false }, clip: { on: false } },
    }),
    hue: as<HueState>({
      available: true,
      bridge: { id: "b1", name: "Upstairs", address: "192.168.1.40", pairedAt: 1 },
      health: "connected",
      lists: { rooms: Array.from({ length: 3 }), zones: [], lights: Array.from({ length: 11 }), scenes: [] },
    }),
    homeAssistant: as<HaState>({ available: true, auth: { kind: "token", ending: "k3Zq", madeAt: 1 }, health: null, name: "Home", lists: null }),
    remote: as<RemoteApiState>({
      problem: null,
      localApps: [{ id: "stream-deck", connected: true }],
      clients: [{ kind: "device", form: "phone", name: "Kitchen" }, { kind: "device", name: "iPad · Safari" }, { kind: "app" }],
    }),
  };

  it("says a closed OBS quietly while offline, and as something to look at while on air, as the Core's own check does", () => {
    const summary = (state: "off" | "degraded") => setUpSummary(setUpRows({ ...facts, obs: obsClosed, sources: null, health: obsCheck(state) }), false);
    const offline = summary("off");
    expect(offline.rows.find((r) => r.key === "obs")).toMatchObject({ tone: "neutral", text: "Not connected: OBS is not open.", word: "Closed" });
    expect(offline).toMatchObject({ line: "14 things set up, OBS is closed", wrong: [], startsOpen: true });
    const live = summary("degraded");
    expect(live.rows.find((r) => r.key === "obs")).toMatchObject({ tone: "warn" });
    expect(live).toMatchObject({ line: "14 things set up, one needs a look", tone: "warn" });
    // On its way is no fault; any other problem is.
    const obs = (over: object) =>
      setUpRows({ ...facts, health: null, obs: as<ObsWindowState>({ available: true, status: "connecting", problem: null, ...over }) })[1];
    expect(obs({})).toMatchObject({ tone: "neutral", text: "Connecting…", word: "Connecting" });
    expect(obs({ status: "waiting", problem: { code: "wrong-password", message: "OBS refused the password." } })).toMatchObject({ tone: "warn" });
  });

  it("is amber for Twitch signed out, and counts OBS's scenes as Needs attention does", () => {
    const auth = as<TwitchAuthState>({
      available: true,
      broadcaster: { status: "needs-sign-in", account: { displayName: "comedymonkey" } },
      bot: { status: "signed-out" },
    });
    expect(setUpRows({ ...facts, auth })[0]).toMatchObject({ tone: "warn", text: "comedymonkey was signed out: sign in again" });
    const left = { ...facts, sources: missingFrom("BRB"), layouts: layoutsWith([], ["BRB"], ["BRB"]) };
    expect(setUpRows(left)[1]).toMatchObject({ tone: "good", text: "Connected to OBS 33.0.3" });
    expect(setUpRows({ ...left, layouts: layoutsWith([], ["BRB"]) })[1]).toMatchObject({
      tone: "warn",
      text: "Connected to OBS 33.0.3 · one thing needs a look",
    });
  });

  it("counts the sounds viewers can play, and says when some or all are off, or one can't be played", () => {
    const row = (state: object | null) =>
      setUpRows({ ...facts, sounds: state && as<SoundsState>({ settings: { on: true }, ...state }) }).find((r) => r.key === "sounds");
    const sound = (on: boolean, problem: string | null = null) => ({ sound: { on }, problem });
    expect(row({ sounds: [sound(true)] })).toMatchObject({ tone: "good", text: "1 sound", href: "#sounds" });
    expect(row({ sounds: [sound(true), sound(false), sound(true)] })).toMatchObject({ tone: "good", text: "3 sounds · 1 switched off" });
    expect(row({ sounds: [sound(true), sound(true, "The file is no longer in your media library.")] })).toMatchObject({
      tone: "warn",
      text: "2 sounds · one can't be played",
    });
    expect(row({ settings: { on: false }, sounds: [sound(true)] })).toMatchObject({ tone: "neutral", text: "1 sound", word: "Switched off" });
    // None: never set up, so it has no word of its own and the list leaves it out.
    expect(row({ sounds: [] })).toMatchObject({ tone: "neutral", text: "No sounds yet" });
    expect(row({ sounds: [] })!.word).toBeUndefined();
    expect(row(null)).toMatchObject({ tone: "neutral", text: null });
  });

  it("says it when the lights in your home need you", () => {
    const hue = as<HueState>({ ...facts.hue, health: "not-answering" });
    expect(setUpRows({ ...facts, hue }).find((r) => r.key === "hue")).toMatchObject({ tone: "warn", word: "Needs you" });
  });

  it("leaves a line out while the Core hasn't said, rather than make one up", () => {
    const rows = setUpRows({ ...facts, rewards: null, discord: null });
    expect(rows.find((r) => r.key === "rewards")).toMatchObject({ tone: "neutral", text: null });
    expect(rows.find((r) => r.key === "discord")).toMatchObject({ tone: "neutral", text: null });
    expect(setUpRows({ ...facts, commands: { commands: [], timedMessages: [] } }).find((r) => r.key === "commands")).toMatchObject({
      tone: "neutral",
      text: "no commands · no timers",
    });
  });
});

it("Next stream says the running order chosen for that stream, not the one that is picked now", () => {
  const show = (id: string, name: string) => ({ show: { id, name, parts: [] } });
  const shows = as<ShowsState>({ picked: "chat", shows: [show("chat", "Just chatting"), show("mc", "Minecraft night")] });
  const next = { startsAt: 1, title: "", category: null, show: "mc" };
  const schedule = as<ScheduleState>({ status: "ready", problem: null, zone: "Europe/London", holiday: null, next });
  expect(nextStreamCard(schedule, shows, 0).show).toEqual({ line: "Running order: Minecraft night, no parts", href: "#running-order/mc" });
});
