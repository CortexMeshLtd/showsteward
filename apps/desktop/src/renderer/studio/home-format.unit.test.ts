import { describe, expect, it } from "vitest";
import type {
  BackupsState,
  HaState,
  HueState,
  ChatFiltersState,
  DiscordState,
  DonationsState,
  HealthReport,
  MusicSource,
  ObsSourceCheck,
  ObsWindowState,
  PlexState,
  ReadAloudState,
  RecapEntry,
  RemoteApiState,
  RewardsPage,
  ScheduleState,
  ShowsState,
  TwitchAuthState,
} from "@showsteward/protocol";
import type { UpdateSnapshot } from "../../bridge/api.js";
import {
  attentionItems,
  greeting,
  lastStreamLine,
  nextStreamCard,
  recapCardLine,
  seeAbove,
  setUpRows,
  setUpSummary,
  summaryLine,
  type AttentionFacts,
  type SetUpFacts,
} from "./home-format.js";

/** Only the fields Home reads; the rest of each state doesn't matter here. */
const as = <T>(value: unknown): T => value as T;
const at = (text: string): number => new Date(text).getTime();
const NOW = at("2026-12-21T18:30:00");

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

const summaryText = (parts: ReturnType<typeof summaryLine>): string => parts.map((p) => (typeof p === "string" ? p : p.label)).join("");

describe("Studio Home's greeting", () => {
  it("says the part of the day and the channel's name", () => {
    expect(greeting("comedymonkey", new Date("2026-12-21T19:00:00"))).toBe("Good evening, comedymonkey");
    expect(greeting("comedymonkey", new Date("2026-12-21T09:00:00"))).toBe("Good morning, comedymonkey");
    expect(greeting(null, new Date("2026-12-21T14:00:00"))).toBe("Good afternoon");
  });

  it("sums up Needs attention, counting problems and not news", () => {
    const line = (...args: Parameters<typeof summaryLine>): string => summaryText(summaryLine(...args));
    expect(line([], true)).toBe("Everything is ready for your next stream.");
    expect(line([{ tone: "warn" }, { tone: "warn" }, { tone: "info" }], true)).toBe(
      "Everything is ready for your next stream. Two small things could do with a look.",
    );
    expect(line([{ tone: "bad" }, { tone: "warn" }], true)).toBe("Two things need a look before your next stream.");
    expect(line([], false)).toMatch(/isn't answering/);
  });
});

describe("Needs attention", () => {
  it("says the drawing's three: a scene without the overlay, Plex offline and an update, worst first", () => {
    const items = attentionItems({
      ...noFacts,
      obs: obsConnected,
      sources: sourcesMissing,
      plex: as<PlexState>({ account: { status: "signed-in" }, server: { name: "Attic", connection: "offline" } }),
      updates: as<UpdateSnapshot>({ state: { kind: "ready", version: "2.0.4" }, deferred: true }),
      health: as<HealthReport>({
        overall: "degraded",
        checkedAt: 1,
        checks: [
          { name: "Plex", state: "degraded", reason: "Plex server Attic is offline." },
          { name: "OBS", state: "degraded", reason: "Repeats a stream warning." },
          { name: "rules", state: "failed", reason: "A rule could not be read." },
          { name: "logs", state: "ok", reason: "Fine." },
        ],
      }),
    });
    expect(items.map((i) => [i.tone, i.title, i.action.label])).toEqual([
      ["bad", "Your rules", "Show me"],
      ["warn", `"ShowSteward Overlay" isn't in your Starting Soon scene`, "Show me"],
      ["warn", `Plex server "Attic" is offline`, "Show me"],
      ["info", "An update is ready", "What's new"],
    ]);
    expect(items[0]!.action).toEqual({ kind: "page", label: "Show me", href: "#automation" });
    expect(items[3]!.text).toBe("Version 2.0.4 installs next time you close ShowSteward. Nothing to do.");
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

  it("only says a version is out in a copy that isn't signed", () => {
    const updates = as<UpdateSnapshot>({ state: { kind: "out", version: "2.0.4" }, deferred: false, tellsOnly: true });
    const items = attentionItems({ ...noFacts, updates });
    expect(items).toMatchObject([{ tone: "info", title: "Version 2.0.4 is out" }]);
    expect(items[0]!.text).toContain("never installs an update by itself");
  });

  it("offers the same Fix as Diagnostics for a Twitch sign-in that ended, and doesn't say it twice", () => {
    const auth = as<TwitchAuthState>({ available: true, broadcaster: { status: "needs-sign-in", reason: null, account: null }, bot: { status: "signed-out" } });
    const items = attentionItems({
      ...noFacts,
      auth,
      health: as<HealthReport>({ overall: "failed", checkedAt: 1, checks: [{ name: "twitch", state: "failed", reason: "Signed out." }] }),
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      tone: "bad",
      title: "You were signed out of Twitch",
      action: { kind: "fix", check: "twitch", fix: { kind: "twitch-sign-in", slot: "broadcaster" } },
    });
  });

  it("names a music folder that can't be reached by its own name", () => {
    const music = as<MusicSource[]>([
      { id: "f1", provider: "local", name: "D:\\Music\\Lo-fi", tracks: 40, status: { state: "unreachable", why: "The drive isn't connected." } },
    ]);
    expect(attentionItems({ ...noFacts, music })[0]).toMatchObject({ title: `Music folder "Lo-fi" can't be reached`, action: { href: "#music/sources" } });
  });

  it("decision 67: shows scheduled backups only once the Core says they need attention, never after one miss", () => {
    const health = as<HealthReport>({
      overall: "degraded",
      checkedAt: 1,
      checks: [{ name: "whole copies to a folder", state: "degraded", reason: "E:\\ShowSteward backups can't be found." }],
    });
    const problem = { reason: "E:\\ShowSteward backups can't be found.", code: "folder-missing", missed: 1, attention: false };
    const oneMiss = as<BackupsState>({ problem, lastGoodAt: "2026-12-19T23:40:00" });
    // The health row is amber after one miss; Home waits.
    expect(attentionItems({ ...noFacts, health, backups: oneMiss, now: NOW })).toEqual([]);
    const twoMissed = as<BackupsState>({ problem: { ...problem, missed: 2, attention: true }, lastGoodAt: "2026-12-19T23:40:00" });
    expect(attentionItems({ ...noFacts, health, backups: twoMissed, now: NOW })).toEqual([
      {
        key: "scheduled-backups",
        tone: "warn",
        icon: "save",
        title: "Backups aren't being made",
        text: "None made since Saturday. E:\\ShowSteward backups can't be found.",
        action: { kind: "page", label: "Show me", href: "#import-export/scheduled-backups" },
      },
    ]);
  });
});

describe("What's set up", () => {
  const facts: SetUpFacts = {
    auth: signedIn,
    obs: obsConnected,
    sources: sourcesMissing,
    alerts: { list: as({ enabledCount: 14, alerts: Array.from({ length: 17 }) }) },
    commands: { commands: as(Array.from({ length: 14 })), timedMessages: as(Array.from({ length: 3 })) },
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

  it("says each part as the drawing does, from the Core's own state, with a word beside each dot", () => {
    expect(setUpRows(facts).map((row) => [row.title, row.tone, row.text])).toEqual([
      ["Twitch", "good", "Signed in as comedymonkey · Affiliate"],
      ["OBS", "warn", "Connected to OBS 33.0.3 · one thing needs a look"],
      ["Alerts", "good", "14 of 17 switched on"],
      ["Commands", "good", "14 commands · 3 timers"],
      ["Channel rewards", "good", "12 of 50 used · 5 made in ShowSteward"],
      ["Music", "good", "1,284 tracks from 2 folders and Plex"],
      ["Donations", "good", "Ko-fi and Tiltify connected"],
      ["Read aloud", "good", "Stuart Bell · used by !tts and the Cheer alert"],
      ["Chat filters", "good", "Family friendly on · links filtered"],
      ["Discord", "good", `Going live and recaps posted as "ShowSteward"`],
      ["Philips Hue lights", "good", "“Upstairs” · 3 rooms, 11 lights"],
      ["Home Assistant", "neutral", "Checking…"],
      ["Decks", "good", "Stream Deck, one phone and one tablet paired"],
    ]);
  });

  it("gives Discord the word its chip on Integrations uses (UX-147)", () => {
    const off = { on: false };
    const quiet = {
      ...facts,
      discord: as<DiscordState>({ hook: { name: "ShowSteward" }, failed: null, needs: null, posts: { live: off, recap: off, schedule: off, clip: off } }),
    };
    expect(setUpRows(quiet).find((r) => r.key === "discord")).toMatchObject({ tone: "neutral", text: 'Connected as "ShowSteward"', word: "Nothing is posted" });
    expect(setUpRows(facts).find((r) => r.key === "discord")).toMatchObject({ word: "Connected" });
  });

  it("says the lights in your home as their cards on Integrations do, amber when one needs you (decision record 63)", () => {
    const row = (f: SetUpFacts, key: string) => setUpRows(f).find((r) => r.key === key);
    expect(row(facts, "hue")).toMatchObject({ href: "#integrations/hue", word: "Connected" });
    expect(row({ ...facts, hue: as<HueState>({ ...facts.hue, health: "not-answering" }) }, "hue")).toMatchObject({
      tone: "warn",
      text: "Not answering at 192.168.1.40",
      word: "Needs you",
    });
    expect(row({ ...facts, hue: as<HueState>({ available: true, bridge: null, health: null, lists: null }) }, "hue")).toMatchObject({
      tone: "neutral",
      text: "Not connected",
    });
    expect(row({ ...facts, hue: as<HueState>({ available: false, bridge: null, health: null, lists: null }) }, "hue")).toMatchObject({
      tone: "neutral",
      text: "Philips Hue lights can't be used in this copy of ShowSteward",
    });
    const home = as<HaState>({
      ...facts.homeAssistant,
      health: "connected",
      lists: { lights: Array.from({ length: 14 }), scripts: Array.from({ length: 3 }) },
    });
    expect(row({ ...facts, homeAssistant: home }, "home-assistant")).toMatchObject({
      tone: "good",
      text: "“Home” · 14 lights, 3 scripts",
      href: "#integrations/home-assistant",
    });
    expect(row({ ...facts, homeAssistant: null }, "home-assistant")).toMatchObject({ tone: "neutral", text: null });
  });

  it("folds to one line that counts what is set up, and leaves out what never was (decision 99)", () => {
    const named = (f: SetUpFacts, connected: boolean | null = true) => {
      const { line, tone, rows, wrong, startsOpen } = setUpSummary(setUpRows(f), connected);
      return { line, tone, rows: rows.map((r) => r.key), wrong: wrong.map((r) => r.key), startsOpen };
    };
    const fine = { ...facts, sources: null };
    expect(named(fine)).toMatchObject({ line: "13 things set up, all working", tone: "good", wrong: [], startsOpen: false });
    // Never set up: gone from the list and the count. Discord with every post off was set up.
    const off = { on: false };
    const few: SetUpFacts = {
      ...fine,
      donations: as<DonationsState>({ services: [{ provider: "kofi", status: "off" }] }),
      hue: as<HueState>({ available: true, bridge: null, health: null, lists: null }),
      homeAssistant: null,
      music: [],
      discord: as<DiscordState>({ hook: { name: "ShowSteward" }, failed: null, needs: null, posts: { live: off, recap: off, schedule: off, clip: off } }),
    };
    expect(named(few)).toMatchObject({
      line: "9 things set up, all working",
      rows: ["twitch", "obs", "alerts", "commands", "rewards", "read-aloud", "chat-filters", "discord", "decks"],
    });
    // What is wrong is named apart, so it shows while the list is folded.
    expect(named(facts)).toMatchObject({ line: "13 things set up, one needs a look", tone: "warn", wrong: ["obs"] });
  });

  it("starts open while Twitch or OBS isn't connected, with both in it, and folded while nothing is known", () => {
    const nothing: SetUpFacts = { ...facts };
    for (const key of Object.keys(nothing) as (keyof SetUpFacts)[]) nothing[key] = null;
    expect(setUpSummary(setUpRows(nothing), null)).toEqual({ line: "Looking at what's set up…", tone: "neutral", rows: [], wrong: [], startsOpen: false });
    const fresh: SetUpFacts = {
      ...nothing,
      auth: as<TwitchAuthState>({ available: true, broadcaster: { status: "signed-out", account: null }, bot: { status: "signed-out" } }),
      obs: as<SetUpFacts["obs"]>({ available: true, status: "off", problem: null }),
    };
    const summary = setUpSummary(setUpRows(fresh), false);
    expect(summary).toMatchObject({ line: "Nothing set up yet", tone: "neutral", startsOpen: true });
    expect(summary.rows.map((r) => [r.key, r.text])).toEqual([
      ["twitch", "Not signed in"],
      ["obs", "Not connected"],
    ]);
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

describe("the top row and the last stream", () => {
  const entry = as<RecapEntry>({ id: "rc1", startedAt: at("2026-12-18T19:00:00"), endedAt: at("2026-12-18T22:12:00"), minutes: 192, followers: 14 });

  it("says the recap that is ready, with subs and raids once the recap is read", () => {
    expect(recapCardLine(entry, null, NOW)).toBe("Friday 18 December · 3 h 12 min · 14 new followers");
    const recap = as<Parameters<typeof recapCardLine>[1]>({ subs: 9, moments: [{ kind: "raid" }, { kind: "raid" }, { kind: "clip" }] });
    expect(recapCardLine(entry, recap, NOW)).toBe("Friday 18 December · 3 h 12 min · 14 new followers, 9 subs, 2 raids");
  });

  it("says the next stream on the Twitch schedule and its running order, or offers to add one", () => {
    const shows = as<ShowsState>({ picked: null, shows: [{ show: { id: "mc", name: "Minecraft night", parts: Array.from({ length: 6 }) } }] });
    const schedule = as<ScheduleState>({
      status: "ready",
      problem: null,
      zone: "Europe/London",
      holiday: null,
      next: { startsAt: at("2026-12-28T19:00:00Z"), title: "Building the nether hub", category: { id: "1", name: "Minecraft" }, show: "mc" },
    });
    expect(nextStreamCard(schedule, shows, at("2026-12-23T12:00:00Z"))).toEqual({
      title: "Monday 19:00",
      line: "Building the nether hub · Minecraft · from your Twitch schedule",
      show: { line: "Running order: Minecraft night, 6 parts", href: "#running-order/mc" },
      empty: null,
    });
    expect(nextStreamCard({ ...schedule, next: null }, null, NOW)).toMatchObject({
      title: "No stream on your Twitch schedule",
      empty: { label: "Add one", href: "#schedule" },
    });
    expect(nextStreamCard({ ...schedule, status: "signed-out", next: null }, null, NOW).empty).toEqual({ label: "Twitch", href: "#twitch" });
  });

  it("says the last stream from the newest recap", () => {
    expect(lastStreamLine([entry], NOW)).toBe("Last stream: Friday, 3 h 12 min, 14 new followers.");
    expect(lastStreamLine([], NOW)).toBeNull();
    // With the recap's counts, as S-01 draws them; a count not known is left out, never 0.
    expect(lastStreamLine([{ ...entry, alerts: 41, commands: 96 }], NOW)).toBe(
      "Last stream: Friday, 3 h 12 min, 14 new followers. 41 alerts played, 96 commands used.",
    );
    expect(lastStreamLine([{ ...entry, alerts: 1, commands: 0 }], NOW)).toBe(
      "Last stream: Friday, 3 h 12 min, 14 new followers. 1 alert played, no commands used.",
    );
    expect(lastStreamLine([{ ...entry, alerts: null, commands: null }], NOW)).toBe("Last stream: Friday, 3 h 12 min, 14 new followers.");
  });
});

describe("Decision 62: Home never says ready while Twitch or OBS isn't set up, and says each problem once", () => {
  const notSetUp = as<HealthReport>({
    overall: "ok",
    checkedAt: 1,
    checks: [
      { name: "twitch", state: "off", off: "not-set-up", reason: "Not connected to Twitch." },
      { name: "chat", state: "off", off: "not-set-up", reason: "Not connected to Twitch, so ShowSteward cannot send chat messages." },
      { name: "OBS", state: "off", off: "not-set-up", reason: "Not connected to OBS." },
      { name: "Ko-fi relay", state: "off", off: "not-set-up", reason: "Ko-fi isn't connected." },
    ],
  });

  it("asks to sign in to Twitch and connect OBS, with links, and lists the two as info rows, not problems", () => {
    const items = attentionItems({ ...noFacts, health: notSetUp });
    expect(items.map((i) => [i.tone, i.title, i.action])).toEqual([
      ["info", "Twitch isn't set up yet", { kind: "page", label: "Show me", href: "#twitch" }],
      ["info", "OBS isn't set up yet", { kind: "page", label: "Show me", href: "#obs" }],
    ]);
    expect(summaryLine(items, true, { twitch: true, obs: true })).toEqual([
      { label: "Sign in to Twitch", href: "#twitch" },
      " and ",
      { label: "connect OBS", href: "#obs" },
      " to get ready for your first stream.",
    ]);
    expect(summaryText(summaryLine(items, true, { twitch: false, obs: true }))).toBe("Connect OBS to get ready for your first stream.");
    // OBS closed is set up: only "not set up" counts.
    const closed = as<HealthReport>({ ...notSetUp, checks: [{ name: "OBS", state: "off", off: "closed", reason: "OBS is not open." }] });
    expect(attentionItems({ ...noFacts, health: closed })).toEqual([]);
    expect(summaryText(summaryLine([], true, { twitch: false, obs: false }))).toBe("Everything is ready for your next stream.");
    // A real problem still comes first.
    expect(summaryText(summaryLine([{ tone: "bad" }], true, { twitch: true, obs: true }))).toBe("One thing needs a look before your next stream.");
  });

  it("points a set-up row with a problem at Needs attention, only when an item there says it", () => {
    const items = [{ key: "sign-in-broadcaster" }, { key: "obs-missing" }, { key: "warning-music-missing" }];
    expect(seeAbove({ key: "twitch", tone: "bad" }, items)).toBe(true);
    expect(seeAbove({ key: "obs", tone: "warn" }, items)).toBe(true);
    expect(seeAbove({ key: "music", tone: "warn" }, items)).toBe(true);
    expect(seeAbove({ key: "obs", tone: "good" }, items)).toBe(false);
    expect(seeAbove({ key: "donations", tone: "warn" }, items)).toBe(false);
    expect(seeAbove({ key: "rewards", tone: "warn" }, items)).toBe(false);
  });
});
