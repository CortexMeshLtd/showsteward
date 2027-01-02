/** What an assistant may put in a rule, a command, a group or a running order without asking (decision record 46; lesson 24). */
import { appContract, type ActionNode, type Rule, type ThemeHtml } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createFakeMixer } from "../mixer-fake/index.js";
import type { AssistantActions } from "./run-and-setup.js";
import type { MicReader } from "./mic-heard.js";
import { createGuard, RULE_METHODS, type RuleMethod, type RuleQuestion } from "./rule-guard.js";
import { builtInDocument, type CallCore } from "./tools.js";

const step = (action: string, params: Record<string, unknown> = {}): ActionNode => ({ type: "action", action, params });
const PROGRAM = step("program.run", { program: "C:\\tools\\door.exe" });
const HELLO = step("chat.send", { text: "Hello" });
/** What viewers hear: OBS closed, and the mixer off. mic-questions.unit.test.ts has the rest. */
const NO_OBS: MicReader = {
  read: () =>
    Promise.resolve({
      obs: null,
      closed: true,
      why: "it isn't connected to OBS",
      advice: "OBS is not connected.",
      mixer: { on: false, carrying: false, inputs: [], replaces: [], without: [] },
    }),
  inputsFor: () => [],
  filterKind: () => Promise.resolve(null),
  mixSource: () => null,
};
/** OBS with one scene and a microphone in it that nobody hears. */
const HIDDEN_MIC: MicReader = {
  ...NO_OBS,
  read: async () => ({
    ...(await NO_OBS.read()),
    closed: false,
    why: "",
    obs: {
      onAir: "s0",
      scenes: [
        { uuid: "s0", name: "BRB", group: false, items: [{ id: 1, uuid: "i1", name: "Mic", shown: false }] },
        { uuid: "s1", name: "Live", group: false, items: [{ id: 1, uuid: "i1", name: "Mic", shown: true }] },
      ],
      sources: [{ uuid: "i1", name: "Mic", kind: "mic", device: "default", silent: false, never: false, everywhere: false }],
    },
  }),
};

const rule = (id: string, actions: ActionNode): Rule => ({
  id,
  name: id,
  kind: "command",
  enabled: false,
  triggers: [{ event: "chat.command", command: { name: id, aliases: [] } }],
  conditions: [],
  actions,
  whileRunning: "queue",
  alsoPlayAlert: true,
  meta: { description: "", group: null, tags: [], createdAt: 0, updatedAt: 0 },
});

/** The Core with two commands (!door runs a program, !hello only talks), a group for each switch, a paused reward and a show. */
function guarded() {
  const saved: [string, Record<string, unknown>][] = [];
  const asked: RuleQuestion[] = [];
  const themes: { now: string; punk: ThemeHtml } = { now: "marquee", punk: { looks: { goal: "look-1", "latest-follower": "look-2" } } };
  const redeems: Rule = {
    ...rule("redeem", PROGRAM),
    kind: "reward",
    enabled: true,
    triggers: [{ event: "twitch.reward.redeemed", reward: { id: "rw1" } }],
  };
  const rules = [rule("door", PROGRAM), rule("hello", HELLO), redeems, rule("boom", step("overlay.animation", { animation: "sparks" }))];
  const group = (id: string, enabled: boolean) => ({ id, name: id, enabled, permission: "moderators", cooldownSeconds: 0, userCooldownSeconds: 0 });
  const answers: Record<string, (p: Record<string, unknown>) => unknown> = {
    // "sparks" is HTML and !boom plays it; "spare" is HTML that nothing plays; "layers" is neither.
    "animations.open": (p) => ({ document: { id: p.id, name: p.id, ...(p.id === "layers" ? { layers: [] } : { html: "<b>Hi</b>", css: "" }) }, updatedAt: 1 }),
    "animations.list": () => ({
      animations: [
        { id: "sparks", usedBy: [{ kind: "command", name: "!boom" }] },
        { id: "spare", usedBy: [] },
      ],
    }),
    "themeAlerts.list": () => ({ theme: "marquee", alerts: [{ key: "raid", label: "Raid", pick: null }] }),
    "rules.get": (p) => ({ rule: rules.find((r) => r.id === p.id) }),
    "rules.list": () => ({ rules: rules.map((r) => ({ rule: r })) }),
    "commands.list": () => ({
      commands: [
        { id: "door", name: "door", group: "off" },
        { id: "hello", name: "hello", group: "chatty" },
      ],
      groups: [group("off", false), group("chatty", false), group("on", true)],
    }),
    "rewards.list": () => ({ rewards: [{ id: "rw1", title: "Door", enabled: false, paused: false }] }),
    "shows.get": () => ({ shows: [] }),
    "obs.getInputMuted": () => ({ muted: true }),
    "obs.getInputs": () => ({
      inputs: [
        { name: "Mic", uuid: "i1", kind: "wasapi_input_capture" },
        { name: "Desktop Audio", uuid: "i2", kind: "wasapi_output_capture" },
      ],
    }),
    "obsBuild.devices": () => ({ kind: "microphone", from: null, devices: [], note: null }),
    // The microphone is silent in the scene "BRB".
    "mixer.get": () => {
      const state = createFakeMixer().state();
      return { ...state, channels: state.channels.map((c) => (c.id === "mic" ? { ...c, silentIn: ["u-brb"] } : c)) };
    },
    "overlayTheme.get": () => ({ theme: themes.now, tweaks: {} }),
    // Racing is on stream, over the theme Marquee.
    "gameLayouts.get": () => ({
      games: [
        { id: "racing", name: "Racing", group: null, theme: themes.now, wrong: [] },
        { id: "minecraft", name: "Minecraft", group: null, theme: "punk", wrong: [] },
        { id: "chatting", name: "Chatting", group: null, theme: "plain", wrong: [] },
        { id: "old", name: "Old", group: null, theme: "punk", wrong: ["theme-gone"] },
      ],
      game: "racing",
      themeWithoutGame: "marquee",
    }),
    "overlayThemes.list": () => ({
      themes: [
        { id: "punk", name: "Photocopy Punk", ...themes.punk },
        { id: "plain", name: "Plain", looks: {} },
      ],
    }),
  };
  const raw = ((method: string, params: Record<string, unknown>) => {
    const answer = answers[method];
    if (answer) return Promise.resolve(answer(params));
    saved.push([method, params]);
    return Promise.resolve(null);
  }) as CallCore;
  const ask = (question: RuleQuestion): Promise<void> => {
    asked.push(question);
    return Promise.reject(new Error("Not now"));
  };
  const call = createGuard(raw, ["look", "setup"], ask, HIDDEN_MIC).call as unknown as (method: string, params: unknown) => Promise<unknown>;
  return { call, asked, saved, themes };
}

describe("the guard on an assistant's rules", () => {
  it("says how it treats every method that can write or run one", () => {
    const families = new Set(Object.keys(RULE_METHODS).map((m) => m.split(".")[0]));
    const inContract = Object.keys(appContract.spec.methods).filter((m) => families.has(m.split(".")[0]));
    expect(Object.keys(RULE_METHODS).sort()).toEqual(inContract.sort());
  });

  it("lets no assistant say which id a new one gets, as that could be one that is there", async () => {
    const { call, asked, saved } = guarded();
    for (const [method, params] of [
      ["rules.save", { rule: { name: "x", actions: HELLO }, asNew: "door" }],
      ["commands.save", { command: { name: "new", steps: [HELLO] }, asNew: "door" }],
      ["timedMessages.save", { timedMessage: { name: "x", messages: ["Hi"] }, asNew: "door" }],
    ] as const)
      await expect(call(method, params)).rejects.toThrow("An assistant can't choose the id of a new one.");
    expect({ asked, saved }).toEqual({ asked: [], saved: [] });
  });

  it("asks before each one that puts a program step to work, and lets the same through for words in chat", async () => {
    const show = (action: ActionNode) => ({ rev: 1, show: { id: "s1", name: "Friday", parts: [{ id: "p1", name: "Start", things: [{ id: "t1", action }] }] } });
    // Every method marked "judged", with what makes it reach a program and, where there is one, the same with only words.
    const cases: Record<string, [powerful: unknown, harmless?: unknown]> = {
      "rules.save": [{ rule: { name: "x", actions: PROGRAM } }, { rule: { name: "x", actions: HELLO } }],
      "rules.setEnabled": [
        { id: "door", enabled: true },
        { id: "hello", enabled: true },
      ],
      "alerts.save": [{ alert: { id: "door" } }, { alert: { id: "hello" } }],
      "alerts.setEnabled": [
        { id: "door", enabled: true },
        { id: "door", enabled: false },
      ],
      "commands.save": [{ command: { name: "new", steps: [HELLO, PROGRAM] } }, { command: { name: "new", steps: [HELLO] } }],
      "commands.setEnabled": [
        { id: "door", enabled: true },
        { id: "hello", enabled: true },
      ],
      // In it already; "hello" is in another group.
      "commands.saveGroup": [{ group: { id: "off", permission: "everyone" } }, { group: { id: "chatty", permission: "everyone" } }],
      "commands.setGroupEnabled": [
        { id: "off", enabled: true },
        { id: "chatty", enabled: true },
      ],
      "commands.removeGroup": [{ id: "off" }, { id: "chatty" }],
      "timedMessages.save": [{ timedMessage: { id: "door" } }, { timedMessage: { id: "hello" } }],
      "timedMessages.setEnabled": [
        { id: "door", enabled: true },
        { id: "hello", enabled: true },
      ],
      "rewards.save": [
        { id: "rw1", reward: { enabled: true } },
        { id: "rw1", reward: { enabled: false } },
      ],
      "shows.save": [show(PROGRAM), show(HELLO)],
      // Decision 92: an animation with HTML of its own, put on stream.
      "themeAlerts.pick": [
        { theme: "marquee", key: "raid", animation: "spare" },
        { theme: "marquee", key: "raid", animation: "layers" },
      ],
      "rules.useAnimation": [
        { id: "hello", animation: "spare" },
        { id: "boom", animation: "sparks" },
      ],
      "animations.save": [{ document: { id: "sparks", name: "sparks", html: "<i>New</i>" } }, { document: { id: "spare", name: "spare", html: "<i>New</i>" } }],
      "animations.test": [{ document: { id: "spare", name: "spare", html: "<i>New</i>" } }, { document: { id: "layers", name: "layers", layers: [] } }],
      "overlayTheme.use": [{ theme: "punk" }, { theme: "plain" }],
      "gameLayouts.use": [{ id: "minecraft" }, { id: "chatting" }],
      "gameLayouts.update": [
        { id: "racing", theme: "punk" },
        { id: "racing", theme: "plain" },
      ],
      // What of these is the streamer's alone is refused, not asked about, below.
      "overlayThemes.create": [null, { name: "Creeper Cosy", from: { kind: "scratch" } }],
      "overlayThemes.save": [null, { id: "punk", name: "Punk" }],
      // Only when it takes one with HTML off the stream, below.
      "gameLayouts.remove": [null, { id: "racing" }],
      // Decision 81: anything new that viewers would hear.
      "mixer.update": [
        { id: "mic", change: { device: { id: "d1", name: "Webcam" } } },
        { id: "mic", change: { volume: 40 } },
      ],
      "mixer.add": [{ kind: "device", device: { id: "d1", name: "Webcam" } }],
      // And a microphone that is there, where viewers can't hear it now.
      "mixer.setScene": [
        { id: "mic", scene: "u-brb", heard: true },
        { id: "mic", scene: "u-game", heard: false },
      ],
      // Decision 87: a microphone that is silent now.
      "obs.switchScene": [{ sceneName: "Live" }, { sceneName: "BRB" }],
      "obs.setSourceVisible": [
        { sceneName: "BRB", sourceName: "Mic", visible: true },
        { sceneName: "BRB", sourceName: "Mic", visible: false },
      ],
      "obs.setInputMuted": [
        { inputName: "Mic", muted: false },
        { inputName: "Mic", muted: true },
      ],
      "obs.toggleInputMute": [{ inputName: "Mic" }, { inputName: "Desktop Audio" }],
      "obsBuild.build": [
        { scenes: [{ name: "New", sources: [{ kind: "microphone" }] }] },
        { scenes: [{ name: "New", sources: [{ kind: "text", text: "Hi" }] }] },
      ],
      "obsBuild.arrange": [
        { scene: "BRB", source: "Mic", visible: true },
        { scene: "BRB", source: "Mic", order: "top" },
      ],
      "obsBuild.chooseDevice": [
        { source: "Mic", device: "Blue Yeti" },
        { source: "Mic", device: null },
      ],
    };
    const judged = (Object.keys(RULE_METHODS) as RuleMethod[]).filter((m) => RULE_METHODS[m] === "judged");
    expect(Object.keys(cases).sort()).toEqual(judged.sort());
    for (const [method, [powerful, harmless]] of Object.entries(cases)) {
      const { call, asked, saved } = guarded();
      const drawn = method === "rules.useAnimation" || method.startsWith("animations.") || method.startsWith("themeAlerts.");
      const themed = method === "overlayTheme.use" || method.startsWith("gameLayouts.");
      if (powerful !== null) {
        await expect(call(method, powerful), method).rejects.toThrow("Not now");
        const why = themed
          ? "HTML of its own for 2 kinds of widget"
          : drawn
            ? /HTML/
            : method === "mixer.setScene" || method.startsWith("obs")
              ? /Viewers will hear (your microphone|the microphone "Mic)/
              : method.startsWith("mixer.")
                ? 'the sound from "Webcam"'
                : "run the program";
        if (typeof why === "string") expect(asked[0]?.why, method).toContain(why);
        else expect(asked[0]?.why, method).toMatch(why);
        expect(saved, method).toEqual([]);
      }
      if (harmless === undefined) continue;
      await call(method, harmless);
      expect(asked, method).toHaveLength(powerful === null ? 0 : 1);
      expect(
        saved.map(([m]) => m),
        method,
      ).toEqual([method]);
    }
  });

  it("asks before an assistant's own HTML is shown under a built-in animation's id, and not for the built-in itself", async () => {
    const { call, asked, saved } = guarded();
    const builtIn = builtInDocument("marquee-follow")!;
    await call("animations.test", { document: builtIn });
    expect([asked.length, saved.length]).toEqual([0, 1]);
    for (const change of [{ html: "<h1>ANY WORDS</h1>" }, { name: "Any words" }])
      await expect(call("animations.test", { document: { ...builtIn, ...change } })).rejects.toThrow("Not now");
    expect([asked.length, saved.length]).toEqual([2, 1]);
  });

  it("asks before a switch away from a theme with HTML of its own too, and not when nothing would change", async () => {
    const { call, asked, saved, themes } = guarded();
    await call("overlayTheme.use", { theme: "clean" });
    themes.now = "punk";
    await call("overlayTheme.use", { theme: "punk" });
    expect(asked).toEqual([]);
    expect(saved).toHaveLength(2);
    await expect(call("overlayTheme.use", { theme: "clean" })).rejects.toThrow("Not now");
    expect(asked[0]).toMatchObject({
      title: 'Switch the overlay theme to "Clean"',
      why: expect.stringContaining('"Photocopy Punk", has HTML of its own') as string,
    });
    expect(saved).toHaveLength(2);
    // For one widget or alert only: that is HTML of its own as well.
    themes.punk = { ones: { widgets: { nether: "look-3" }, alerts: { cheer: "look-4" } } };
    await expect(call("overlayTheme.use", { theme: "clean" })).rejects.toThrow("Not now");
    expect(asked[1]?.why).toContain("for 2 single widgets or alerts");
  });

  it("asks before a game with such a theme goes on stream or comes off it, whichever way, and not for one that isn't on stream", async () => {
    const { call, asked, saved, themes } = guarded();
    // Its theme has gone, so it would use the one without a game; and a game not on stream changes nothing there.
    await call("gameLayouts.use", { id: "old" });
    await call("gameLayouts.update", { id: "chatting", theme: "punk" });
    await call("gameLayouts.remove", { id: "minecraft" });
    expect(asked).toEqual([]);
    expect(saved).toHaveLength(3);
    themes.now = "punk";
    for (const [method, params] of [
      ["gameLayouts.use", { id: null }],
      ["gameLayouts.use", { id: "chatting" }],
      ["gameLayouts.remove", { id: "racing" }],
      ["gameLayouts.update", { id: "racing", theme: "plain" }],
    ] as const)
      await expect(call(method, params), method).rejects.toThrow("Not now");
    expect(asked.map((a) => a.title)).toEqual([
      "Go back to the Default layouts",
      'Put the game layout "Chatting" on stream',
      'Delete the game "Racing", which is on stream',
      'Change the theme of the game "Racing", which is on stream',
    ]);
    expect(saved).toHaveLength(3);
  });

  it.each([
    ["kind", { looks: { goal: "look-2" } }],
    ["widget", { looks: { goal: "look-1" }, ones: { widgets: { nether: "look-2" }, alerts: {} } }],
  ])("does nothing when a theme's HTML for a %s changed while the streamer was being asked", async (_what, changed: ThemeHtml) => {
    let punk: ThemeHtml = { looks: { goal: "look-1" } };
    const used: string[] = [];
    const raw = ((method: string) => {
      if (method === "overlayTheme.get") return Promise.resolve({ theme: "marquee", tweaks: {} });
      if (method === "overlayThemes.list") return Promise.resolve({ themes: [{ id: "punk", name: "Punk", ...punk }] });
      used.push(method);
      return Promise.resolve(null);
    }) as unknown as CallCore;
    const yes = (): Promise<void> => {
      punk = changed;
      return Promise.resolve();
    };
    const call = createGuard(raw, ["setup"], yes, NO_OBS).call;
    await expect(call("overlayTheme.use", { theme: "punk" })).rejects.toThrow("The overlay's themes changed while the streamer was being asked");
    expect(used).toEqual([]);
    await call("overlayTheme.use", { theme: "punk" });
    expect(used).toEqual(["overlayTheme.use"]);
  });

  it("lets a theme be made and changed, but never with HTML, nor one that goes on the overlay by its first Save", async () => {
    const { call, asked, saved, themes } = guarded();
    await expect(call("overlayThemes.create", { name: "Cosy", from: { kind: "built-in", id: "cosy" }, useOnSave: true })).rejects.toThrow("can't do that");
    await expect(call("overlayThemes.save", { id: "punk", html: [{ look: null }] })).rejects.toThrow("only suggest HTML");
    Object.assign(themes.punk, { useOnSave: true });
    await expect(call("overlayThemes.save", { id: "punk" })).rejects.toThrow("hasn't saved it yet");
    expect([asked, saved]).toEqual([[], []]);
  });

  it("asks before a command, a rule or a show newly plays an animation with HTML of its own, once for all of it", async () => {
    const { call, asked, saved } = guarded();
    const plays = (animation: string) => step("overlay.animation", { animation });
    for (const [method, params] of [
      ["commands.save", { command: { name: "new", animation: "spare" } }],
      ["commands.save", { command: { name: "new", steps: [plays("spare")] } }],
      ["rules.save", { rule: { name: "x", kind: "custom", actions: { type: "sequence", steps: [plays("layers"), plays("spare")], stopOnError: false } } }],
    ] as const)
      await expect(call(method, params), method).rejects.toThrow("Not now");
    expect(asked.every((a) => a.why.includes('"spare" is an animation with HTML of its own'))).toBe(true);
    // A program step and HTML at once is one question with both.
    await expect(call("commands.save", { command: { name: "new", animation: "spare", steps: [PROGRAM] } })).rejects.toThrow("Not now");
    expect(asked).toHaveLength(4);
    expect(asked[3]!.why).toMatch(/run the program[\s\S]*HTML of its own/);
    // It plays there already, or it isn't HTML.
    await call("rules.save", { rule: { id: "boom", name: "Boom" } });
    await call("commands.save", { command: { name: "new", animation: "layers" } });
    expect(saved.map(([m]) => m)).toEqual(["rules.save", "commands.save"]);
  });

  it("asks when a command is moved into a group, and names the group", async () => {
    const { call, asked, saved } = guarded();
    await expect(call("commands.saveGroup", { group: { name: "Open to all", permission: "everyone" }, commands: ["hello", "door"] })).rejects.toThrow(
      "Not now",
    );
    expect(asked[0]?.title).toBe('Make the command group "Open to all"');
    expect(saved).toEqual([]);
    // Off is always allowed, and so is deleting a group that is on: its commands answer already.
    await call("commands.setGroupEnabled", { id: "off", enabled: false });
    await call("commands.removeGroup", { id: "on" });
    expect(asked).toHaveLength(1);
  });

  it("always asks for a file of rules and for the whole mixer, and lets none through that no tool has a use for", async () => {
    const marked = (mark: string) => (Object.keys(RULE_METHODS) as RuleMethod[]).filter((m) => RULE_METHODS[m] === mark).sort();
    expect(marked("asks")).toEqual(["mixer.switch", "rules.import"]);
    // Those that go through with no question, by hand: a method joins them only by being written here too.
    const free: Record<string, string[]> = {
      rules: ["list", "get", "catalogue", "export", "remove", "test", "animationUsage", "channelRewards", "testAnimation", "seenChatters"],
      alerts: ["list", "get", "catalogue", "remove", "test", "preview", "tryAmount"],
      themeAlerts: ["list"],
      animations: ["list", "get", "open", "duplicate", "move", "rename", "remove", "hide"],
      commands: ["list", "packs", "remove"],
      timedMessages: ["remove"],
      rewards: ["list", "requests", "remove"],
      shows: ["get", "create", "remove"],
      builtinCommands: ["list"],
      overlayTheme: ["get", "tweak"],
      overlayThemes: ["list"],
      layoutGroups: ["create", "rename", "remove"],
      gameLayouts: ["get", "add"],
      mixer: ["get", "choices", "remove", "setHeadphones"],
      obs: ["getState", "getInputs", "getInputMuted", "getSceneItems", "removeSources"],
      obsBuild: ["info", "devices", "check", "setTransition"],
      obsBuilt: ["get", "remove"],
    };
    expect(marked("free")).toEqual(
      Object.entries(free)
        .flatMap(([family, names]) => names.map((n) => `${family}.${n}`))
        .sort(),
    );
    for (const method of Object.keys(RULE_METHODS) as RuleMethod[]) {
      const { call, asked, saved } = guarded();
      if (RULE_METHODS[method] === "asks") {
        await expect(call(method, { text: "{}" }), method).rejects.toThrow("Not now");
        expect(asked, method).toHaveLength(1);
      }
      if (RULE_METHODS[method] === "refused") await expect(call(method, {}), method).rejects.toThrow("An assistant can't do that");
      if (RULE_METHODS[method] !== "free" && RULE_METHODS[method] !== "judged") expect(saved, method).toEqual([]);
    }
  });

  it("holds a web request in a command's steps or a running order until the streamer has looked, as in a rule", async () => {
    const web = step("web.request", { url: "https://example.com", method: "GET" });
    const saved: Record<string, unknown>[] = [];
    const raw = ((method: string, params: Record<string, unknown>) => {
      if (method === "rules.list") return Promise.resolve({ rules: [] });
      if (method === "shows.get") return Promise.resolve({ shows: [] });
      saved.push(params);
      return Promise.resolve(null);
    }) as CallCore;
    const call = createGuard(raw, ["look", "setup"], () => Promise.resolve(), NO_OBS).call as unknown as (method: string, params: unknown) => Promise<unknown>;
    await call("commands.save", { command: { name: "web", steps: [web] } });
    await call("shows.save", { rev: 1, show: { id: "s1", name: "Friday", parts: [{ id: "p1", name: "Start", things: [{ id: "t1", action: web }] }] } });
    expect(JSON.stringify(saved[0])).toContain('"needsLook":true');
    expect(JSON.stringify(saved[1])).toContain('"needsLook":true');
  });
});

/** Lesson 254: whether viewers can hear somebody is the streamer's to say, by whatever way an assistant gets there. */
describe("the guard on a microphone", () => {
  const MUTED = step("obs.set-muted", { input: "Mic", muted: true });
  const UNMUTED = step("obs.set-muted", { input: "Mic", muted: false });
  const EVERYTHING = ["look", "setup", "obs", "control", "moderate"] as const;

  /** A Core whose microphone is muted in OBS and in the mixer, for an assistant that may do everything. */
  function muted({ obsOpen = true } = {}) {
    const mixer = createFakeMixer();
    const quiet = mixer.state().channels.map((c) => (c.id === "mic" ? { ...c, muted: true, volume: 0 } : c.id === "music" ? { ...c, muted: true } : c));
    mixer.set({ channels: quiet });
    const rules = [
      { ...rule("back", UNMUTED), enabled: true },
      { ...rule("away", MUTED), enabled: true },
      { ...rule("round", step("rule.run", { rule: "back" })), enabled: true },
    ];
    const part = (id: string, action: ActionNode) => ({ id, name: id, things: [{ id: `t-${id}`, action }] });
    const shows = {
      shows: [{ show: { id: "s1", name: "Friday", parts: [part("live", UNMUTED), part("brb", MUTED), part("again", UNMUTED)] } }],
      picked: "s1",
      running: null as { show: string; part: string } | null,
    };
    const answers: Record<string, () => unknown> = {
      "rules.list": () => ({ rules: rules.map((r) => ({ rule: r })) }),
      "shows.get": () => shows,
      "mixer.get": () => mixer.state(),
      "obs.getInputMuted": () => ({ muted: true }),
      "obs.getInputs": () => {
        if (!obsOpen) throw new Error("OBS is not connected.");
        return {
          inputs: [
            { name: "Mic", uuid: "i1", kind: "wasapi_input_capture" },
            { name: "Elgato", uuid: "i2", kind: "dshow_input" },
            { name: "Desktop Audio", uuid: "i3", kind: "wasapi_output_capture" },
          ],
        };
      },
      "panic.get": () => ({ steps: [{ kind: "mute-source", status: "done", undo: "none", did: 'Muted "Mic"' }] }),
    };
    const saved: string[] = [];
    const raw = ((method: string) => {
      const answer = answers[method];
      if (!answer) saved.push(method);
      return new Promise((resolve) => resolve(answer?.() ?? null));
    }) as unknown as CallCore;
    const ran: unknown[] = [];
    const runner = {
      state: () =>
        Promise.resolve({
          obs: obsOpen
            ? {
                mics: [
                  { name: "Mic", muted: true },
                  { name: "Second", muted: false },
                ],
              }
            : null,
          mixer: { on: true, channels: mixer.state().channels.map((c) => ({ ...c, icon: "x" })) },
        }),
      choices: () => Promise.reject(new Error("not needed")),
      run: (call: unknown) => {
        ran.push(call);
        return Promise.resolve({ ok: true, done: "done" });
      },
    } as unknown as AssistantActions;
    const asked: RuleQuestion[] = [];
    const no = (question: RuleQuestion): Promise<void> => {
      asked.push(question);
      return Promise.reject(new Error("Not now"));
    };
    const guard = createGuard(raw, EVERYTHING, no, NO_OBS);
    return { call: guard.call as unknown as (method: string, params: unknown) => Promise<unknown>, actions: guard.actions(runner), asked, saved, ran, shows };
  }

  it("asks before OBS unmutes a microphone, a capture card or what it can't tell apart from one, and before nothing else", async () => {
    const { call, asked, saved } = muted();
    for (const inputName of ["Mic", "Elgato", "Renamed since"])
      await expect(call("obs.setInputMuted", { inputName, muted: false }), inputName).rejects.toThrow("Not now");
    await expect(call("obs.toggleInputMute", { inputUuid: "i1" })).rejects.toThrow("Not now");
    expect(asked[0]).toEqual({ title: 'Unmute "Mic" in OBS', why: 'Viewers will hear the microphone "Mic".' });
    expect(asked[1]?.why).toBe('Viewers will hear "Elgato", and it may be a microphone or a capture card.');
    expect(saved).toEqual([]);
    await call("obs.setInputMuted", { inputName: "Mic", muted: true });
    await call("obs.setInputMuted", { inputName: "Desktop Audio", muted: false });
    expect(asked).toHaveLength(4);
    expect(saved).toEqual(["obs.setInputMuted", "obs.setInputMuted"]);
  });

  it("asks before saving a rule that unmutes or turns up one, whatever the permissions, and with OBS closed for any source", async () => {
    const save = (actions: ActionNode) => ["rules.save", { rule: { name: "x", actions } }] as const;
    const open = muted();
    for (const action of [UNMUTED, step("rule.run", { rule: "back" }), step("obs.set-volume", { source: "Mic", percent: 40 })])
      await expect(open.call(...save(action)), JSON.stringify(action)).rejects.toThrow("Not now");
    expect(open.asked[0]?.why).toBe('When it runs, it will unmute "Mic" in OBS (viewers will hear that microphone). That always needs your yes.');
    expect(open.asked[2]?.why).toContain('set the volume of "Mic" in OBS to 40% (viewers will hear that microphone)');
    for (const action of [MUTED, step("obs.set-volume", { source: "Mic", percent: 0 }), step("obs.set-muted", { input: "Desktop Audio", muted: false })])
      await open.call(...save(action));
    expect(open.asked).toHaveLength(3);
    const closed = muted({ obsOpen: false });
    await expect(closed.call(...save(step("obs.set-muted", { input: "Desktop Audio", muted: false })))).rejects.toThrow("Not now");
  });

  it("asks before the remote runner lets one be heard, by every action that can", async () => {
    const { actions, asked, ran, shows } = muted();
    const run = (action: string, input: Record<string, unknown> = {}, on?: boolean) =>
      actions.run({ action, input, confirmed: true, ...(on === undefined ? {} : { on }) } as Parameters<AssistantActions["run"]>[0]);
    const heard = [
      ["obs.mic", {}],
      ["obs.mic", { target: "Mic" }, false],
      ["obs.mic", { target: "Gone" }],
      ["mixer.mute", { target: "mic" }],
      ["mixer.mute", { target: "mic" }, false],
      ["mixer.volume", { target: "mic", value: 30 }],
      ["mixer.louder", { target: "mic" }],
      ["commands.run", { target: "back" }],
      ["rules.run", { target: "round" }],
      ["shows.start-end", {}],
      ["panic.undo", {}],
    ] as const;
    for (const [action, input, on] of heard) await expect(run(action, input, on), `${action} ${JSON.stringify(input)}`).rejects.toThrow("Not now");
    expect(ran).toEqual([]);
    expect(asked).toHaveLength(heard.length);
    for (const { why } of asked) expect(why).toMatch(/[Vv]iewers will hear/);
    expect(asked[8]).toEqual({ title: 'Run "round"', why: 'It will unmute "Mic" in OBS (viewers will hear that microphone).' });

    shows.running = { show: "s1", part: "live" };
    const free = [
      ["obs.mic", { target: "Mic" }, true],
      ["mixer.mute", { target: "mic" }, true],
      ["mixer.volume", { target: "mic", value: 0 }],
      ["mixer.quieter", { target: "mic" }],
      ["mixer.ears-mute", { target: "mic" }, false],
      ["mixer.mute", { target: "music" }],
      ["commands.run", { target: "away" }],
      ["shows.next", {}],
      ["shows.start-end", {}],
    ] as const;
    for (const [action, input, on] of free) await run(action, input, on);
    expect(asked).toHaveLength(heard.length);
    expect(ran).toHaveLength(free.length);
    shows.running = { show: "s1", part: "brb" };
    await expect(run("shows.next")).rejects.toThrow("Not now");
    await expect(run("shows.back")).rejects.toThrow("Not now");
    // A switch goes the way it was judged to: a mute that comes in between isn't turned round.
    await run("obs.mic", { target: "Second" });
    expect(ran.at(-1)).toEqual({ action: "obs.mic", input: { target: "Second" }, confirmed: true, on: true });
  });
});
