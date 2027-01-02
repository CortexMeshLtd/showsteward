/**
 * The assistant tools for the stream controls, chat, events and viewers, and the rest of Set up
 * (gap fixes 2026-12-22; their names and inputs are the protocol's assistant-run-and-setup.ts).
 *
 * - run_action and run_moderation_action go through the remote runner, the one that runs hotkeys
 *   and deck buttons (decision record 19: one action list, one set of permission checks). Undo puts
 *   a switch, a level, a scene or a count back as it was, when it is still as the assistant left it.
 * - Look tools read the chat log, Activity and the viewers' records. Every word in them was typed by
 *   a viewer, so the result is marked as untrusted.
 * - Set up tools change settings and lists through the Core's own methods, which check them as the
 *   pages do. Each keeps what it changed, so S-26's Undo can put it back (lesson 98: only while it is
 *   still as the assistant left it).
 */
import { randomBytes } from "node:crypto";
import {
  ACTIVITY_CAUGHT,
  assistantActionAskFirst,
  ASSISTANT_ACTIONS,
  FEATURES,
  mixerActionParts,
  mixerHeard,
  mixerSound,
  remoteAction,
  remoteActionLit,
  sameRuleData,
  SETUP_PART_ROUTES,
  SETUP_PART_WORDS,
  type AppContract,
  type AssistantToolInput,
  type CounterView,
  type DeckForm,
  type DeckLayout,
  type MethodResult,
  type RemoteActionCallInput,
  type RemoteActionId,
  type RemoteActionInput,
  type RemoteActionInfo,
  type RemoteState,
  type RemoteTargetKind,
  type RUN_AND_SETUP_TOOL_INPUTS,
  type SetupSettingsPart,
  type Show,
  type Wheel,
  newGiveaway,
  type GiveawaySetup,
} from "@showsteward/protocol";
import { ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

export type RunAndSetupToolName = keyof typeof RUN_AND_SETUP_TOOL_INPUTS;
type Runner<N extends RunAndSetupToolName> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;

/** The remote runner and what it reads, as assistants reach them (the same runner hotkeys and decks use). */
export interface AssistantActions {
  /** Runs one action from the API, under the assistant's name for Activity. */
  run(call: RemoteActionCallInput): Promise<MethodResult<AppContract, "remote.run">>;
  state(): Promise<RemoteState>;
  choices(): Promise<MethodResult<AppContract, "remote.choices">>;
}

/** What an action's Undo checks first: it is still as the assistant left it. */
type ActionExpect =
  | { lit: { action: string; input: RemoteActionInput; is: boolean } }
  | { scene: string }
  | { volume: "stream" | "listen"; is: number }
  | { sound: string; ears: boolean; is: number }
  | { counter: string; is: number };

type CounterFields = Pick<CounterView, "name" | "label" | "step" | "min" | "startAt" | "chat">;
interface QuoteFields {
  text: string;
  by: string;
  game: string;
}
interface RoleFields {
  name: string;
  colour: string;
}
interface Who {
  id: string;
  login: string;
  name: string;
}

/** How a change made by these tools is put back (S-26 "Undo"). */
export type SetupUndo =
  | { kind: "action"; what: string; back: RemoteActionCallInput; expect: ActionExpect }
  | { kind: "restore-setup"; part: SetupSettingsPart; before: Record<string, unknown>; made: Record<string, unknown> }
  | { kind: "restore-deck"; form: DeckForm; before: DeckLayout; made: DeckLayout }
  | { kind: "restore-hotkey"; id: string; keys: string | null; made: string | null }
  | { kind: "remove-hotkey"; id: string; made: string | null }
  | { kind: "restore-counter"; id: string; before: CounterFields; made: CounterFields }
  | { kind: "remove-counter"; id: string; made: CounterFields }
  | { kind: "restore-wheel"; before: Wheel; made: Wheel }
  | { kind: "remove-wheel"; id: string; made: Wheel }
  | { kind: "restore-giveaway"; before: GiveawaySetup; made: GiveawaySetup }
  | { kind: "remove-giveaway"; id: string; made: GiveawaySetup }
  | { kind: "restore-show"; before: Show; made: Show }
  | { kind: "remove-show"; id: string; made: Show }
  | { kind: "restore-quote"; id: number; before: QuoteFields; made: QuoteFields }
  | { kind: "remove-quote"; id: number; made: QuoteFields }
  | { kind: "restore-role"; id: string; before: RoleFields; made: RoleFields }
  | { kind: "remove-role"; id: string; made: RoleFields }
  | { kind: "restore-viewer"; who: Who; note: { before: string; made: string } | null; roles: { role: string; had: boolean }[] }
  | { kind: "remove-blocked-word"; id: string; text: string }
  | { kind: "remove-music-folder"; id: string; name: string }
  | { kind: "remove-music-site"; id: string; name: string };

const quote = (name: string): string => `"${name}"`;
const loginOf = (user: string): string => user.trim().replace(/^@/, "").toLowerCase();
const newId = (prefix: "wc" | "pt" | "th"): string => `${prefix}-${randomBytes(6).toString("hex")}`;
/** `many`: the words name several things ("The quote book's settings"). */
const changedSince = (what: string, many = false): ToolFailure =>
  new ToolFailure(`${what} ${many ? "have" : "has"} changed since then, so undoing this would lose that change.`);

/** Whether each part's words (SETUP_PART_WORDS) name several things, so what is said about it reads as a sentence. */
const PART_IS_MANY: Readonly<Record<SetupSettingsPart, boolean>> = {
  general: true,
  appearance: false,
  menu: true,
  panic: false,
  "chat-filters": true,
  "read-aloud": true,
  quotes: true,
  viewers: true,
  music: true,
};

function needActions(deps: ToolDeps): AssistantActions {
  if (!deps.actions) throw new ToolFailure("ShowSteward's stream controls are not running yet. Try again in a moment.");
  return deps.actions;
}

// ---------------------------------------------------------------- the action list

/** What list_actions says each kind of target is. */
const NEEDS: Readonly<Record<RemoteTargetKind, string>> = {
  command: "target: an id from choices.commands",
  rule: "target: an id from choices.rules",
  animation: "target: an id from choices.effects",
  scene: "target: a name from choices.scenes",
  input: "target: a name from choices.microphones (left out: the first microphone)",
  filter: "target: the filter's name, and source: the OBS source it is on",
  counter: "target: an id from choices.counters",
  playlist: "target: an id from choices.playlists",
  wheel: "target: an id from choices.wheels",
  giveaway: "target: an id from choices.giveaways",
  widget: "target: an id from choices.widgets (it changes in every layout that has it)",
  "game-layout": "use_game_layout picks a game",
  "mixer-channel": "target: an id from choices.sounds",
  poll: "poll: { question, choices, seconds, pointsPerVote }",
  prediction: "prediction: { question, outcomes, seconds }",
};

const actionView = (a: RemoteActionInfo, state: RemoteState) => ({
  id: a.id,
  does: a.label,
  group: a.group,
  tool: a.scope === "moderate" ? "run_moderation_action" : "run_action",
  kind: a.kind === "toggle" ? "on-off" : a.kind === "slider" ? "level" : "press",
  ...(a.target ? { needs: NEEDS[a.target] } : {}),
  ...(a.value
    ? { value: { means: a.value.label, min: a.value.min, max: a.value.max, ...(a.value.default !== null ? { default: a.value.default } : {}) } }
    : {}),
  ...(a.kind === "toggle" && a.target === undefined ? { on: remoteActionLit(a.id, {}, state) } : {}),
  ...(assistantActionAskFirst({ action: a.id }) ? { asksFirst: true } : {}),
});

/** How loud one of the mixer's sounds is, on the stream or in the headphones; undefined once it has gone. */
function soundVolume(state: RemoteState, id: string | undefined, ears: boolean): number | undefined {
  const sound = mixerSound(state, id);
  return sound && mixerHeard(sound, ears).volume;
}

/** The undo of one action run, from the state before and after it; null when it changed nothing that can be put back. */
function actionUndo(info: RemoteActionInfo, input: RemoteActionInput, on: boolean | undefined, before: RemoteState, after: RemoteState): SetupUndo | null {
  const what = info.label;
  switch (info.id) {
    case "panic.press":
      return remoteActionLit("panic.press", {}, after) === true
        ? { kind: "action", what, back: { action: "panic.undo", input: {} }, expect: { lit: { action: "panic.press", input: {}, is: true } } }
        : null;
    case "obs.scene": {
      const was = before.obs?.scene ?? null;
      return was && input.target && was !== input.target
        ? { kind: "action", what, back: { action: "obs.scene", input: { target: was } }, expect: { scene: input.target } }
        : null;
    }
    case "music.volume-up":
    case "music.volume-down":
    case "music.stream-volume":
    case "music.listen-volume": {
      const output = info.id === "music.listen-volume" ? "listen" : "stream";
      const level = (s: RemoteState) => (output === "listen" ? s.music.listenVolume : s.music.streamVolume);
      const was = level(before);
      const is = level(after);
      return was !== is ? { kind: "action", what, back: { action: `music.${output}-volume`, input: { value: was } }, expect: { volume: output, is } } : null;
    }
    case "counters.add":
    case "counters.subtract":
    case "counters.set":
    case "counters.reset": {
      const id = input.target ?? "";
      const was = before.counters.find((c) => c.id === id)?.value;
      const is = after.counters.find((c) => c.id === id)?.value;
      return was !== undefined && is !== undefined && was !== is
        ? { kind: "action", what, back: { action: "counters.set", input: { target: id, value: was } }, expect: { counter: id, is } }
        : null;
    }
    case "mixer.volume":
    case "mixer.louder":
    case "mixer.quieter":
    case "mixer.ears-volume":
    case "mixer.ears-louder":
    case "mixer.ears-quieter": {
      const { target } = input;
      const ears = mixerActionParts(info.id)?.ears === true;
      const was = soundVolume(before, target, ears);
      const is = soundVolume(after, target, ears);
      const action = ears ? "mixer.ears-volume" : "mixer.volume";
      return target && was !== undefined && is !== undefined && was !== is
        ? { kind: "action", what, back: { action, input: { target, value: was } }, expect: { sound: target, ears, is } }
        : null;
    }
    case "mixer.mute":
    case "mixer.ears-mute":
    case "alerts.pause":
    case "alerts.mute-sounds":
    case "alerts.hold":
    case "music.play-pause":
    case "music.mute":
    case "obs.mic":
    case "chat.slow":
    case "chat.followers-only":
    case "chat.subs-only":
    case "chat.emotes-only":
    case "chat.unique":
    case "shield.toggle":
    case "read-aloud.pause": {
      const was = remoteActionLit(info.id, input, before);
      if (was === null) return null;
      const is = on ?? !was;
      if (is === was) return null;
      const slow = info.id === "chat.slow" && was && before.chat?.slowSeconds ? { value: before.chat.slowSeconds } : {};
      return {
        kind: "action",
        what,
        back: { action: info.id, input: { ...input, ...slow }, on: was },
        expect: { lit: { action: info.id, input, is } },
      };
    }
    default:
      return null;
  }
}

/** run_action and run_moderation_action take the same input (their action lists differ). */
async function runAction(args: AssistantToolInput<"run_action">, deps: ToolDeps): Promise<ToolOutput> {
  const actions = needActions(deps);
  const info = remoteAction(args.action);
  if (!info) throw new ToolFailure(`There is no action "${args.action}". See list_actions.`);
  const input: RemoteActionInput = {
    ...(args.target !== undefined ? { target: args.target } : {}),
    ...(args.source !== undefined ? { source: args.source } : {}),
    ...(args.value !== undefined ? { value: args.value } : {}),
    ...(args.poll !== undefined ? { poll: args.poll } : {}),
    ...(args.prediction !== undefined ? { prediction: args.prediction } : {}),
  };
  const before = await actions.state();
  // The microphone left out is OBS's first: named, so Undo puts back the same one.
  if (info.id === "obs.mic" && input.target === undefined && before.obs?.mics[0]) input.target = before.obs.mics[0].name;
  // "Ask me first" has already been asked on the PC (or the streamer switched it off for this assistant).
  const result = await actions.run({ action: info.id as RemoteActionId, input, confirmed: true, ...(args.on !== undefined ? { on: args.on } : {}) });
  if (!result.ok) throw new ToolFailure(result.reason);
  const after = await actions.state();
  return {
    data: { done: result.done },
    untrusted: true,
    title: result.done,
    detail: info.label,
    change: true,
    undo: actionUndo(info, input, args.on, before, after),
  };
}

// ---------------------------------------------------------------- settings parts

interface PartIo {
  read(call: CallCore): Promise<Record<string, unknown>>;
  write(call: CallCore, value: Record<string, unknown>): Promise<void>;
}

/** A quote book's or viewers' answer: its reason when it was refused. */
const done = (result: { ok: true } | { ok: false; reason: string }): void => {
  if (!result.ok) throw new ToolFailure(result.reason);
};

const area = (name: "app" | "appearance"): PartIo => ({
  read: async (call) => (await call("settings.get", { area: name })).value as Record<string, unknown>,
  write: async (call, value) => {
    await call("settings.set", { area: name, value });
  },
});

const PARTS: Readonly<Record<SetupSettingsPart, PartIo>> = {
  general: area("app"),
  appearance: area("appearance"),
  // Decision 85: each page that can be left out, true while it is in the menu.
  menu: {
    read: async (call) => {
      const { shown } = await call("features.get", {});
      return Object.fromEntries(FEATURES.map((id) => [id, shown.includes(id)]));
    },
    write: async (call, value) => {
      const wrong = FEATURES.find((id) => typeof value[id] !== "boolean");
      if (wrong) throw new ToolFailure(`"${wrong}" must be true (in the menu) or false.`);
      await call("features.set", { show: FEATURES.filter((id) => value[id] === true), hide: FEATURES.filter((id) => value[id] === false) });
    },
  },
  panic: {
    read: async (call) => (await call("panic.get", {})).settings,
    write: async (call, value) => {
      await call("panic.saveSettings", { settings: value as never });
    },
  },
  "chat-filters": {
    read: async (call) => (await call("chatFilters.get", {})).settings,
    write: async (call, value) => {
      await call("chatFilters.save", value as never);
    },
  },
  "read-aloud": {
    // The scenes it stays quiet in are chosen on the Read aloud page.
    read: async (call) => {
      const { notForScenes: _scenes, ...settings } = (await call("readAloud.get", {})).settings;
      return settings;
    },
    write: async (call, value) => {
      await call("readAloud.saveSettings", { settings: value });
    },
  },
  quotes: {
    read: async (call) => (await call("quotes.get", {})).settings,
    write: async (call, value) => done(await call("quotes.saveSettings", { settings: value as never })),
  },
  viewers: {
    read: async (call) => (await call("regulars.get", {})).settings,
    write: async (call, value) => done(await call("regulars.saveSettings", { settings: value as never })),
  },
  music: {
    read: async (call) => await call("music.getSettings", {}),
    write: async (call, value) => {
      await call("music.setSettings", value as never);
    },
  },
};

const pick = (from: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> => Object.fromEntries(keys.map((k) => [k, from[k]]));

// ---------------------------------------------------------------- lists

async function hotkeyRows(call: CallCore) {
  return (await call("hotkeys.get", {})).rows;
}

const counterFields = (c: CounterView): CounterFields => ({ name: c.name, label: c.label, step: c.step, min: c.min, startAt: c.startAt, chat: c.chat });
async function counterOf(call: CallCore, id: string): Promise<CounterView> {
  const counter = (await call("counters.list", {})).counters.find((c) => c.id === id);
  if (!counter) throw new ToolFailure(`There is no counter "${id}". See get_setup (counters).`);
  return counter;
}

async function wheelOf(call: CallCore, id: string): Promise<{ wheel: Wheel; rev: number }> {
  const entry = (await call("wheels.get", {})).wheels.find((w) => w.wheel.id === id);
  if (!entry) throw new ToolFailure(`There is no wheel "${id}". See get_setup (wheels).`);
  return entry;
}

/** A saved giveaway as it is now, by id (decision 68). */
async function giveawayOf(call: CallCore, id: string): Promise<GiveawaySetup> {
  const found = (await call("giveaways.get", {})).saved.find((g) => g.id === id);
  if (!found) throw new ToolFailure(`There is no saved giveaway "${id}". See get_setup (giveaways).`);
  return found;
}
/** A giveaway's set-up without what the Core keeps (when it last ran, its version), to tell whether it changed since. */
const giveawayFields = ({ lastRun: _lastRun, version: _version, ...fields }: GiveawaySetup) => fields;

async function showOf(call: CallCore, id: string): Promise<{ show: Show; rev: number }> {
  const entry = (await call("shows.get", {})).shows.find((s) => s.show.id === id);
  if (!entry) throw new ToolFailure(`There is no show "${id}". See get_setup (running-order).`);
  return entry;
}

async function quoteOf(call: CallCore, id: number): Promise<QuoteFields | null> {
  const found = (await call("quotes.list", { find: "", order: "number", limit: 20_000 })).quotes.find((q) => q.id === id);
  return found ? { text: found.text, by: found.by, game: found.game } : null;
}

async function roleOf(call: CallCore, id: string): Promise<(RoleFields & { people: number }) | null> {
  const role = (await call("regulars.get", {})).roles.find((r) => r.id === id);
  return role ? { name: role.name, colour: role.colour, people: role.people } : null;
}

/** A viewer as the viewers' records know them, or as Twitch does. */
async function whoIs(call: CallCore, user: string): Promise<{ who: Who; note: string; roles: string[] }> {
  const login = loginOf(user);
  const person = (await call("regulars.list", { find: login, show: "all", order: "name" })).people.find((p) => p.login.toLowerCase() === login);
  if (person) return { who: { id: person.id, login: person.login, name: person.name }, note: person.note, roles: [...person.roles] };
  const twitch = await call("chat.getUser", { user: { login } });
  if (!twitch.ok) throw new ToolFailure(twitch.reason);
  return { who: { id: twitch.user.id, login: twitch.user.login, name: twitch.user.displayName }, note: "", roles: [] };
}

const viewerView = async (call: CallCore, login: string) => {
  const person = (await call("regulars.list", { find: login, show: "all", order: "name" })).people.find((p) => p.login.toLowerCase() === login);
  if (!person) return null;
  const roles = new Map((await call("regulars.get", {})).roles.map((r) => [r.id, r.name]));
  return {
    login: person.login,
    name: person.name,
    note: person.note,
    roles: person.roles.map((id) => roles.get(id) ?? id),
    regular: person.regular,
    firstSeen: person.firstSeen,
    lastHere: person.lastHere,
    streams: person.streams,
    watchMinutes: person.watchMinutes,
    messages: person.messages,
    firstChat: person.firstChat,
  };
};

// ---------------------------------------------------------------- the tools

export const RUN_AND_SETUP_RUNNERS: { [N in RunAndSetupToolName]: Runner<N> } = {
  // ---- Look

  async list_actions({ group }, deps) {
    const actions = needActions(deps);
    const [state, choices] = await Promise.all([actions.state(), actions.choices()]);
    return {
      data: {
        actions: ASSISTANT_ACTIONS.filter((a) => group === undefined || a.group === group).map((a) => actionView(a, state)),
        choices: {
          commands: choices.commands,
          rules: choices.rules,
          effects: choices.animations,
          scenes: choices.scenes,
          microphones: choices.inputs,
          counters: choices.counters,
          playlists: choices.playlists,
          wheels: choices.wheels,
          giveaways: choices.giveaways,
          sounds: choices.mixerChannels,
          widgets: choices.widgets.map((w) => ({ id: w.id, name: w.name })),
        },
        now: {
          stream: state.stream,
          alerts: state.alerts,
          music: {
            playing: state.music.playing,
            title: state.music.title,
            artist: state.music.artist,
            streamVolume: state.music.streamVolume,
            listenVolume: state.music.listenVolume,
          },
          obs: state.obs,
          chat: state.chat,
          shield: state.shield,
          poll: state.poll,
          prediction: state.prediction,
          show: state.show ? { name: state.show.name, part: state.show.part, number: state.show.number, parts: state.show.parts } : null,
          counters: state.counters,
          giveaway: state.giveaway ?? null,
          mixer: state.mixer,
        },
      },
      untrusted: true,
      title: group ? `Read the stream controls (${group})` : "Read the stream controls",
    };
  },

  async read_recent_chat({ limit }, { call }) {
    const log = await call("chat.getLog", {});
    // Held by AutoMod, caught by a filter, deleted, a test or a rehearsal: never passed on (lesson 87).
    const lines = log.entries
      // Nor a follow, which stands there with no words of theirs: that is an event.
      .filter((e) => e.user && e.text !== "" && !e.held && !e.caught && !e.notice && !e.rehearsal && !e.deleted && !e.test)
      .slice(-(limit ?? 50))
      .map((e) => ({
        at: e.at,
        from: e.user!.displayName,
        login: e.user!.login,
        roles: e.user!.roles,
        text: e.text,
        ...(e.fromShowSteward ? { byShowSteward: true } : {}),
        ...(e.source ? { fromAnotherChannel: true } : {}),
      }));
    return {
      data: { messages: lines },
      untrusted: true,
      title: "Read recent chat",
      detail: `${lines.length} ${lines.length === 1 ? "message" : "messages"}`,
    };
  },

  async read_recent_events({ limit }, { call }) {
    const list = await call("activity.get", {});
    const events = list.entries
      .filter((e) => !e.test && !e.id.startsWith(ACTIVITY_CAUGHT))
      .slice(0, limit ?? 50)
      .map((e) => ({ at: e.at, group: e.group, what: e.words.map((w) => w.text).join(""), ...(e.detail ? { detail: e.detail } : {}) }));
    return {
      data: { events },
      untrusted: true,
      title: "Read recent events",
      detail: `${events.length} ${events.length === 1 ? "event" : "events"}`,
    };
  },

  async get_viewer({ user }, { call }) {
    const login = loginOf(user);
    const viewer = await viewerView(call, login);
    return {
      data: viewer ? { known: true, viewer } : { known: false, login },
      untrusted: true,
      title: `Read the record of ${login}`,
      detail: viewer ? null : "ShowSteward has no record of them",
      open: "#regulars",
    };
  },

  async get_setup({ part }, { call }) {
    let data: unknown;
    switch (part) {
      case "music-sources": {
        const [library, web] = await Promise.all([call("musicLibrary.sources", {}), call("webPlayer.get", {})]);
        data = {
          folders: library.sources.map((s) => ({ id: s.id, kind: s.provider, name: s.name, label: s.label, tracks: s.tracks })),
          sites: web.sites.map((s) => ({ id: s.id, name: s.name, url: s.url, label: s.label })),
        };
        break;
      }
      case "decks":
        data = await call("deck.get", {});
        break;
      case "hotkeys":
        data = { rows: (await hotkeyRows(call)).map((r) => ({ id: r.id, action: r.action, input: r.input, keys: r.keys, label: r.label, status: r.status })) };
        break;
      case "counters":
        data = { counters: (await call("counters.list", {})).counters };
        break;
      case "wheels":
        data = { wheels: (await call("wheels.get", {})).wheels.map((w) => w.wheel) };
        break;
      case "running-order": {
        // Stage 5 of 2026-12-23: which shows there are, which one Start show starts, and which is running, in which part.
        const state = await call("shows.get", {});
        const run = state.running;
        const show = run ? state.shows.find((e) => e.show.id === run.show)?.show : undefined;
        const at = show && run ? show.parts.findIndex((p) => p.id === run.part) : -1;
        const part = show?.parts[at];
        data = {
          shows: state.shows.map((s) => s.show),
          picked: state.picked,
          starting: state.starting,
          running:
            run && show && part
              ? {
                  show: { id: show.id, name: show.name },
                  part: { id: part.id, name: part.name, number: at + 1 },
                  parts: show.parts.length,
                  startedAt: run.startedAt,
                  partStartedAt: run.partStartedAt,
                  movesOnAt: run.movesAt,
                  staying: run.staying,
                  waitsForPanic: run.waitsForPanic,
                }
              : null,
        };
        break;
      }
      case "giveaways": {
        const state = await call("giveaways.get", {});
        data = { giveaways: state.saved, settings: state.settings, running: state.now ? { name: state.now.name, phase: state.now.phase } : null };
        break;
      }
      case "viewers": {
        const state = await call("regulars.get", {});
        data = { settings: state.settings, roles: state.roles.map((r) => ({ id: r.id, name: r.name, colour: r.colour, people: r.people })) };
        break;
      }
      case "read-aloud": {
        const voices = (await call("readAloud.get", {})).voices.map((v) => ({ id: v.id, name: v.name, available: v.available }));
        data = { settings: await PARTS["read-aloud"].read(call), voices };
        break;
      }
      default:
        data = { settings: await PARTS[part].read(call) };
    }
    return { data, untrusted: true, title: `Read ${SETUP_PART_WORDS[part]}` };
  },

  // ---- Control the stream and Moderate

  run_action: (args, deps) => runAction(args, deps),
  run_moderation_action: (args, deps) => runAction(args, deps),

  // ---- Set up

  async change_setup({ part, change }, { call }) {
    const io = PARTS[part];
    const before = await io.read(call);
    const unknown = Object.keys(change).filter((k) => !Object.hasOwn(before, k));
    if (unknown.length > 0)
      throw new ToolFailure(
        `${capitalise(SETUP_PART_WORDS[part])} ${PART_IS_MANY[part] ? "have" : "has"} no ${unknown.map(quote).join(", ")}. What can be changed: ${Object.keys(before).join(", ")}.`,
      );
    await io.write(call, { ...before, ...change });
    const after = await io.read(call);
    const changed = Object.keys(change).filter((k) => !sameRuleData(before[k], after[k]));
    return {
      data: { settings: after },
      title: `Changed ${SETUP_PART_WORDS[part]}`,
      detail: changed.length > 0 ? `Changed ${changed.join(", ")}`.slice(0, 600) : "Nothing was different",
      change: changed.length > 0,
      undo: changed.length > 0 ? { kind: "restore-setup", part, before: pick(before, changed), made: pick(after, changed) } : null,
      open: SETUP_PART_ROUTES[part],
    };
  },

  async save_deck_layout({ form, layout }, { call }) {
    const before = (await call("deck.get", {}))[form];
    const after = (await call("deck.set", { form, layout }))[form];
    const buttons = after.pages.reduce((n, p) => n + p.buttons.filter(Boolean).length, 0);
    return {
      data: { layout: after },
      untrusted: true,
      title: `Changed the ${form} deck`,
      detail:
        `${after.pages.length} ${after.pages.length === 1 ? "page" : "pages"} (${after.pages.map((p) => p.name).join(", ")}), ${buttons} ${buttons === 1 ? "button" : "buttons"}`.slice(
          0,
          600,
        ),
      change: !sameRuleData(before, after),
      undo: sameRuleData(before, after) ? null : { kind: "restore-deck", form, before, made: after },
      open: "#decks/layout",
    };
  },

  async save_hotkey({ id, action, input, keys }, { call }) {
    const rows = await hotkeyRows(call);
    let row = id !== undefined ? rows.find((r) => r.id === id) : rows.find((r) => r.action === action && sameRuleData(r.input, input ?? {}));
    if (id !== undefined && !row) throw new ToolFailure(`There is no hotkey row "${id}". See get_setup (hotkeys).`);
    let made = false;
    if (!row) {
      const added = await call("hotkeys.add", { action: action!, input: input ?? {} });
      row = added.state.rows.find((r) => r.id === added.id);
      if (!row) throw new ToolFailure("The hotkey row was not made.");
      made = true;
    }
    const was = row.keys;
    const state = await call("hotkeys.set", { id: row.id, keys });
    const now = state.rows.find((r) => r.id === row.id);
    const is = now?.keys ?? null;
    const words = keys === null ? "no keys" : keys;
    return {
      data: { row: now ?? null },
      untrusted: true,
      title: keys === null ? `Took the keys off the hotkey for ${quote(row.label)}` : `Set ${words} for ${quote(row.label)}`,
      detail: now && now.status !== "working" ? `It is ${now.status.replace("-", " ")}` : null,
      change: made || was !== is,
      undo: made ? { kind: "remove-hotkey", id: row.id, made: is } : was !== is ? { kind: "restore-hotkey", id: row.id, keys: was, made: is } : null,
      open: "#hotkeys",
    };
  },

  async save_counter({ id, onStream, ...fields }, { call }) {
    if (id !== undefined) {
      const before = await counterOf(call, id);
      const after = await call("counters.update", { id, changes: fields });
      return {
        data: { counter: after },
        untrusted: true,
        title: `Changed the counter ${quote(after.name)}`,
        change: true,
        undo: { kind: "restore-counter", id, before: counterFields(before), made: counterFields(after) },
        open: `#counters/${id}`,
        touches: [`counter ${id}`],
      };
    }
    if (fields.name === undefined) throw new ToolFailure('A new counter needs a name, such as "Deaths".');
    const made = await call("counters.create", { ...fields, name: fields.name, ...(onStream !== undefined ? { onStream } : {}) });
    return {
      data: { counter: made },
      untrusted: true,
      title: `Added the counter ${quote(made.name)}`,
      change: true,
      undo: { kind: "remove-counter", id: made.id, made: counterFields(made) },
      open: `#counters/${made.id}`,
      made: [`counter ${made.id}`],
    };
  },

  async save_wheel({ id, ...changes }, { call }) {
    let created: string | null = null;
    if (id === undefined) {
      const result = await call("wheels.create", changes.name !== undefined ? { name: changes.name } : {});
      if (!result.ok) throw new ToolFailure(result.reason);
      created = result.id;
      if (!created) throw new ToolFailure("The wheel was not made.");
    }
    const { wheel: before, rev } = await wheelOf(call, created ?? id!);
    const choices =
      changes.choices?.map((c) => {
        const kept = c.id ? before.choices.find((b) => b.id === c.id) : undefined;
        return { id: kept?.id ?? newId("wc"), label: c.label, shares: c.shares ?? kept?.shares ?? 1, off: kept?.off ?? false };
      }) ?? before.choices;
    const wheel: Wheel = { ...before, ...changes, choices };
    const saved = await call("wheels.save", { rev, wheel });
    if (!saved.ok) {
      if (created) await call("wheels.remove", { id: created }).catch(() => undefined);
      throw new ToolFailure(saved.reason);
    }
    const after = (await wheelOf(call, before.id)).wheel;
    return {
      data: { wheel: after },
      untrusted: true,
      title: created ? `Added the wheel ${quote(after.name)}` : `Changed the wheel ${quote(after.name)}`,
      detail: `${after.choices.length} choices`,
      change: true,
      undo: created ? { kind: "remove-wheel", id: after.id, made: after } : { kind: "restore-wheel", before, made: after },
      open: "#wheels",
      ...(created ? { made: [`wheel ${after.id}`] } : { touches: [`wheel ${after.id}`] }),
    };
  },

  async save_giveaway({ id, ...changes }, { call }) {
    const before = id === undefined ? null : await giveawayOf(call, id);
    const base = before ?? newGiveaway(`gv-${randomBytes(5).toString("hex")}`, changes.name ?? "New giveaway", changes.prize ?? "");
    const giveaway: GiveawaySetup = { ...base, ...changes, id: base.id, lastRun: base.lastRun, version: base.version };
    const saved = await call("giveaways.save", { giveaway, base: before ? before.version : null });
    if (!saved.ok) throw new ToolFailure(saved.reason);
    const after = await giveawayOf(call, giveaway.id);
    return {
      data: { giveaway: after, message: saved.message },
      untrusted: true,
      title: before ? `Changed the giveaway ${quote(after.name)}` : `Added the giveaway ${quote(after.name)}`,
      detail: after.prize,
      change: true,
      undo: before ? { kind: "restore-giveaway", before, made: after } : { kind: "remove-giveaway", id: after.id, made: after },
      open: "#giveaways",
      ...(before ? { touches: [`giveaway ${after.id}`] } : { made: [`giveaway ${after.id}`] }),
    };
  },

  async save_show({ id, template, ...changes }, { call }) {
    let created: string | null = null;
    if (id === undefined) {
      const result = await call("shows.create", { template: template ?? "empty" });
      if (!result.ok) throw new ToolFailure(result.reason);
      created = result.id;
      if (!created) throw new ToolFailure("The show was not made.");
    }
    const { show: before, rev } = await showOf(call, created ?? id!);
    const parts =
      changes.parts?.map((p) => ({
        id: p.id ?? newId("pt"),
        name: p.name,
        things: (p.things ?? []).map((t) => ({ id: t.id ?? newId("th"), action: t.action })),
        minutes: p.minutes ?? null,
        movesOn: p.movesOn ?? false,
      })) ?? before.parts;
    const show: Show = {
      ...before,
      ...(changes.name !== undefined ? { name: changes.name } : {}),
      ...(changes.goLive !== undefined ? { goLive: changes.goLive } : {}),
      parts,
    };
    const saved = await call("shows.save", { rev, show });
    if (!saved.ok) {
      if (created) await call("shows.remove", { id: created }).catch(() => undefined);
      throw new ToolFailure(saved.reason);
    }
    const after = (await showOf(call, before.id)).show;
    return {
      data: { show: after },
      untrusted: true,
      title: created ? `Added the show ${quote(after.name)} to the running order` : `Changed the show ${quote(after.name)}`,
      detail: `${after.parts.length} ${after.parts.length === 1 ? "part" : "parts"}: ${after.parts.map((p) => p.name).join(", ")}`.slice(0, 600),
      change: true,
      undo: created ? { kind: "remove-show", id: after.id, made: after } : { kind: "restore-show", before, made: after },
      open: "#running-order",
      ...(created ? { made: [`show ${after.id}`] } : { touches: [`show ${after.id}`] }),
    };
  },

  async save_quote({ id, text, by, game }, { call }) {
    if (id !== undefined) {
      const before = await quoteOf(call, id);
      if (!before) throw new ToolFailure(`There is no quote ${id}.`);
      const result = await call("quotes.edit", {
        id,
        ...(text !== undefined ? { text } : {}),
        ...(by !== undefined ? { by } : {}),
        ...(game !== undefined ? { game } : {}),
      });
      done(result);
      const after = (await quoteOf(call, id)) ?? before;
      return {
        data: { id, quote: after },
        untrusted: true,
        title: `Changed quote ${id}`,
        change: true,
        undo: { kind: "restore-quote", id, before, made: after },
        open: "#quotes",
      };
    }
    if (text === undefined) throw new ToolFailure("A new quote needs its words.");
    const book = await call("quotes.get", {});
    const result = await call("quotes.add", { text, by: by ?? "", game: game ?? book.game, at: Date.now() });
    if (!result.ok) throw new ToolFailure(result.reason);
    const added = result.id;
    if (added === null) throw new ToolFailure("The quote was not added.");
    const made = (await quoteOf(call, added)) ?? { text, by: by ?? "", game: game ?? book.game };
    return {
      data: { id: added, quote: made },
      untrusted: true,
      title: `Added quote ${added}`,
      detail: `"${made.text.slice(0, 120)}"${made.by ? `, ${made.by}` : ""}`,
      change: true,
      undo: { kind: "remove-quote", id: added, made },
      open: "#quotes",
    };
  },

  async save_viewer_role({ id, name, colour }, { call }) {
    const before = id !== undefined ? await roleOf(call, id) : null;
    if (id !== undefined && !before) throw new ToolFailure(`There is no role "${id}". See get_setup (viewers).`);
    const result = await call("regulars.saveRole", { ...(id !== undefined ? { id } : {}), name, colour });
    if (!result.ok) throw new ToolFailure(result.reason);
    const role = result.role;
    if (!role) throw new ToolFailure("The role was not saved.");
    const made = { name: role.name, colour: role.colour };
    return {
      data: { role },
      untrusted: true,
      title: before ? `Changed the role ${quote(before.name)}` : `Made the role ${quote(role.name)}`,
      change: true,
      undo: before
        ? { kind: "restore-role", id: role.id, before: { name: before.name, colour: before.colour }, made }
        : { kind: "remove-role", id: role.id, made },
      open: "#regulars",
      ...(before ? { touches: [`role ${role.id}`] } : { made: [`role ${role.id}`] }),
    };
  },

  async set_viewer({ user, note, roles }, { call }) {
    const { who, note: noteBefore, roles: had } = await whoIs(call, user);
    if (note !== undefined && note !== noteBefore) done(await call("regulars.setNote", { who, note }));
    const changed: { role: string; had: boolean }[] = [];
    for (const { role, has } of roles ?? []) {
      const before = had.includes(role);
      if (before === has) continue;
      const result = await call("regulars.giveRole", { who, role, has });
      if (!result.ok) throw new ToolFailure(result.reason);
      changed.push({ role, had: before });
    }
    const noteChanged = note !== undefined && note !== noteBefore;
    const what = [noteChanged ? (note === "" ? "took the note away" : "wrote a note") : null, changed.length > 0 ? "changed their roles" : null].filter(
      Boolean,
    );
    return {
      data: { viewer: await viewerView(call, who.login.toLowerCase()) },
      untrusted: true,
      title: `Changed ${who.name}'s record`,
      detail: what.length > 0 ? `${what.join(" and ")}`.replace(/^./, (c) => c.toUpperCase()) : "Nothing was different",
      change: noteChanged || changed.length > 0,
      undo:
        noteChanged || changed.length > 0
          ? { kind: "restore-viewer", who, note: noteChanged ? { before: noteBefore, made: note } : null, roles: changed }
          : null,
      open: "#regulars",
      touches: changed.map((c) => `role ${c.role}`),
    };
  },

  async add_blocked_word({ text }, { call }) {
    const known = new Set(((await call("blockedWords.list", {})).words ?? []).map((w) => w.id));
    const result = await call("blockedWords.add", { text });
    if (!result.ok) throw new ToolFailure(result.reason);
    const word = ((await call("blockedWords.list", {})).words ?? []).find((w) => !known.has(w.id));
    return {
      data: { done: result.done },
      title: `Blocked ${quote(text)} in chat on Twitch`,
      change: true,
      undo: word ? { kind: "remove-blocked-word", id: word.id, text } : null,
      open: "#chat-filters",
    };
  },

  async add_music_source({ folder, site }, { call }) {
    if (folder) {
      const known = new Set((await call("musicLibrary.sources", {})).sources.map((s) => s.id));
      const result = await call("musicLibrary.addFolder", { path: folder.path, ...(folder.label ? { label: folder.label } : {}) });
      if (!result.ok) throw new ToolFailure(result.message ?? "That folder could not be added.");
      const added = (await call("musicLibrary.sources", {})).sources.find((s) => !known.has(s.id));
      return {
        data: { added: added ?? null, message: result.message },
        title: `Added the music folder ${quote(added?.name ?? folder.path)}`,
        detail: result.message,
        change: true,
        undo: added ? { kind: "remove-music-folder", id: added.id, name: added.name } : null,
        open: "#music",
      };
    }
    const known = new Set((await call("webPlayer.get", {})).sites.map((s) => s.id));
    const result = await call("webPlayer.addSite", { name: site!.name, url: site!.url, label: site!.label });
    if (!result.ok) throw new ToolFailure(result.message ?? "That site could not be added.");
    const added = (await call("webPlayer.get", {})).sites.find((s) => !known.has(s.id));
    return {
      data: { added: added ?? null, message: result.message },
      title: `Added the music site ${quote(site!.name)}`,
      detail: result.message,
      change: true,
      undo: added ? { kind: "remove-music-site", id: added.id, name: added.name } : null,
      open: "#music",
    };
  },
};

// ---------------------------------------------------------------- undo

/** Refuses when it is no longer as the assistant left it, naming the thing itself: the button that changed it (`label`) only where that is its name. */
function checkAction(expect: ActionExpect, state: RemoteState, label: string): void {
  if ("lit" in expect) {
    const { action, input, is } = expect.lit;
    // A sound in the mixer or a microphone has a name of its own; every other switch is the only one of its kind.
    const name = mixerSound(state, input.target)?.name ?? input.target ?? label;
    if (remoteActionLit(action, input, state) !== is) throw changedSince(quote(name));
  } else if ("scene" in expect) {
    if (state.obs?.scene !== expect.scene) throw changedSince("The scene in OBS");
  } else if ("volume" in expect) {
    const { volume, is } = expect;
    if ((volume === "listen" ? state.music.listenVolume : state.music.streamVolume) !== is) throw changedSince(`The music's ${volume} volume`);
  } else if ("sound" in expect) {
    const sound = mixerSound(state, expect.sound);
    if (!sound) throw new ToolFailure("That sound has been taken out of the mixer since then.");
    if (soundVolume(state, expect.sound, expect.ears) !== expect.is)
      throw changedSince(`The volume of ${quote(sound.name)}${expect.ears ? " in your headphones" : ""}`);
  } else {
    const counter = state.counters.find((c) => c.id === expect.counter);
    if (!counter) throw new ToolFailure("That counter has been deleted since then.");
    if (counter.value !== expect.is) throw changedSince(`The counter ${quote(counter.name)}`);
  }
}

/** Puts back one of these tools' changes. Returns the toast's words. */
export async function runSetupUndo(step: SetupUndo, call: CallCore, actions: AssistantActions | undefined): Promise<string> {
  switch (step.kind) {
    case "action": {
      if (!actions) throw new ToolFailure("ShowSteward's stream controls are not running, so this can't be undone now.");
      checkAction(step.expect, await actions.state(), step.what);
      const result = await actions.run({ ...step.back, confirmed: true });
      if (!result.ok) throw new ToolFailure(result.reason);
      return result.done;
    }
    case "restore-setup": {
      const io = PARTS[step.part];
      const now = await io.read(call);
      const words = capitalise(SETUP_PART_WORDS[step.part]);
      const many = PART_IS_MANY[step.part];
      for (const key of Object.keys(step.made)) if (!sameRuleData(now[key], step.made[key])) throw changedSince(words, many);
      await io.write(call, { ...now, ...step.before });
      return many ? `${words} are as they were.` : `${words} is as it was.`;
    }
    case "restore-deck": {
      const now = (await call("deck.get", {}))[step.form];
      if (!sameRuleData(now, step.made)) throw changedSince(`The ${step.form} deck`);
      await call("deck.set", { form: step.form, layout: step.before });
      break;
    }
    case "restore-hotkey":
    case "remove-hotkey": {
      const row = (await hotkeyRows(call)).find((r) => r.id === step.id);
      if (!row) throw new ToolFailure("That hotkey row has been removed since then.");
      if (row.keys !== step.made) throw changedSince("The hotkey");
      if (step.kind === "remove-hotkey") await call("hotkeys.remove", { id: step.id });
      else await call("hotkeys.set", { id: step.id, keys: step.keys });
      break;
    }
    case "restore-counter":
    case "remove-counter": {
      const now = await counterOf(call, step.id);
      if (!sameRuleData(counterFields(now), step.made)) throw changedSince(`The counter "${now.name}"`);
      if (step.kind === "remove-counter") {
        await call("counters.remove", { id: step.id });
        return `The counter "${now.name}" was removed.`;
      }
      await call("counters.update", { id: step.id, changes: step.before });
      break;
    }
    case "restore-wheel":
    case "remove-wheel": {
      const wheelId = step.kind === "remove-wheel" ? step.id : step.before.id;
      const now = await wheelOf(call, wheelId);
      if (!sameRuleData(now.wheel, step.made)) throw changedSince(`The wheel "${now.wheel.name}"`);
      done(step.kind === "remove-wheel" ? await call("wheels.remove", { id: wheelId }) : await call("wheels.save", { rev: now.rev, wheel: step.before }));
      if (step.kind === "remove-wheel") return `The wheel "${now.wheel.name}" was removed.`;
      break;
    }
    case "restore-giveaway":
    case "remove-giveaway": {
      const giveawayId = step.kind === "remove-giveaway" ? step.id : step.before.id;
      const now = await giveawayOf(call, giveawayId);
      if (!sameRuleData(giveawayFields(now), giveawayFields(step.made))) throw changedSince(`The giveaway "${now.name}"`);
      if (step.kind === "remove-giveaway") {
        const removed = await call("giveaways.remove", { id: giveawayId });
        if (!removed.ok) throw new ToolFailure(removed.reason);
        return `The giveaway "${now.name}" was removed.`;
      }
      const put = await call("giveaways.save", { giveaway: { ...step.before, version: now.version }, base: now.version });
      if (!put.ok) throw new ToolFailure(put.reason);
      break;
    }
    case "restore-show":
    case "remove-show": {
      const showId = step.kind === "remove-show" ? step.id : step.before.id;
      const now = await showOf(call, showId);
      if (!sameRuleData(now.show, step.made)) throw changedSince(`The show "${now.show.name}"`);
      done(step.kind === "remove-show" ? await call("shows.remove", { id: showId }) : await call("shows.save", { rev: now.rev, show: step.before }));
      if (step.kind === "remove-show") return `The show "${now.show.name}" was removed.`;
      break;
    }
    case "restore-quote":
    case "remove-quote": {
      const now = await quoteOf(call, step.id);
      if (!now) throw new ToolFailure(`Quote ${step.id} has been deleted since then.`);
      if (!sameRuleData(now, step.made)) throw changedSince(`Quote ${step.id}`);
      done(step.kind === "remove-quote" ? await call("quotes.remove", { id: step.id }) : await call("quotes.edit", { id: step.id, ...step.before }));
      if (step.kind === "remove-quote") return `Quote ${step.id} was removed.`;
      break;
    }
    case "restore-role":
    case "remove-role": {
      const now = await roleOf(call, step.id);
      if (!now) throw new ToolFailure("That role has been deleted since then.");
      if (!sameRuleData({ name: now.name, colour: now.colour }, step.made)) throw changedSince(`The role "${now.name}"`);
      if (step.kind === "remove-role") {
        if (now.people > 0) throw new ToolFailure(`The role "${now.name}" has been given to people since then, so it was left.`);
        done(await call("regulars.deleteRole", { id: step.id }));
        return `The role "${now.name}" was removed.`;
      }
      done(await call("regulars.saveRole", { id: step.id, name: step.before.name, colour: step.before.colour as never }));
      break;
    }
    case "restore-viewer": {
      const { note, roles } = await whoIs(call, step.who.login);
      if (step.note && note !== step.note.made) throw changedSince(`${step.who.name}'s note`);
      for (const r of step.roles) if (roles.includes(r.role) === r.had) throw changedSince(`${step.who.name}'s roles`, true);
      if (step.note) done(await call("regulars.setNote", { who: step.who, note: step.note.before }));
      for (const r of step.roles) done(await call("regulars.giveRole", { who: step.who, role: r.role, has: r.had }));
      return `${step.who.name}'s record is as it was.`;
    }
    case "remove-blocked-word": {
      const result = await call("blockedWords.remove", { id: step.id });
      if (!result.ok) throw new ToolFailure(result.reason);
      return `"${step.text}" is no longer blocked.`;
    }
    case "remove-music-folder":
      await call("musicLibrary.removeFolder", { id: step.id });
      return `The music folder "${step.name}" was taken out of the library.`;
    case "remove-music-site":
      await call("webPlayer.removeSite", { id: step.id });
      return `The music site "${step.name}" was taken off the web player.`;
    default:
      // Written by a newer ShowSteward, or not a step at all.
      throw new ToolFailure("That can no longer be undone.");
  }
  return "Put back as it was.";
}

const capitalise = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/** The question on the PC for a stream control that asks first: "Set off the panic button". */
export function actionRequest(args: Record<string, unknown>): string | null {
  const info = typeof args.action === "string" ? remoteAction(args.action) : undefined;
  if (!info) return null;
  const value = typeof args.value === "number" ? args.value : null;
  if (info.id === "twitch.ad") return `Run a ${value ?? info.value?.default ?? 90}-second ad`;
  const poll = args.prediction as { question?: unknown } | undefined;
  if (info.id === "predictions.start" && typeof poll?.question === "string") return `Start the prediction "${poll.question.slice(0, 120)}"`;
  return info.label;
}
