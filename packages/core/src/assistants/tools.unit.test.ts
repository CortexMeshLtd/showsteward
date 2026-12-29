/**
 * The assistant tools that act on OBS, Twitch and rules, against a recording stand-in for the Core's
 * methods: which methods each calls, what the activity list says, and what Undo calls back. The real
 * methods are tested with their modules; assistants.int.test.ts runs the tools against a real Core.
 */
import { ASSISTANT_TOOL_INPUTS, type AnimationDocument, type Rule } from "@showsteward/protocol";
import { templateDocument } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { describeRequest, runTool, runUndo, ToolFailure, type CallCore } from "./tools.js";

type Answers = Record<string, (params: Record<string, unknown>) => unknown>;

function fakeCore(answers: Answers): { call: CallCore; calls: [string, unknown][] } {
  const calls: [string, unknown][] = [];
  const call = ((method: string, params: Record<string, unknown>) => {
    calls.push([method, params]);
    const answer = answers[method];
    if (!answer) return Promise.reject(new ToolFailure(`no ${method} here`));
    try {
      return Promise.resolve(answer(params));
    } catch (err) {
      return Promise.reject(err instanceof Error ? err : new Error(String(err)));
    }
  }) as CallCore;
  return { call, calls };
}

const rule = (over: Partial<Rule>): Rule => ({
  id: "r1",
  name: "Discord",
  kind: "command",
  enabled: true,
  triggers: [{ event: "chat.command", command: { name: "discord", aliases: [] } }],
  conditions: [],
  actions: { type: "sequence", steps: [], stopOnError: false },
  whileRunning: "queue",
  alsoPlayAlert: true,
  meta: { description: "", group: null, tags: [], createdAt: 0, updatedAt: 0 },
  ...over,
});

describe("assistant tools for animations", () => {
  it("change only the version they read, and undo only their own change", async () => {
    // A library of one animation, with the Core's own rule: a save made from an older version is refused.
    let stored = { document: templateDocument("text-pop", { id: "pop", name: "Pop", stage: { width: 1920, height: 1080 } }), updatedAt: 1 };
    const { call } = fakeCore({
      "animations.open": () => stored,
      "animations.save": (p) => {
        if (p.madeFrom !== stored.updatedAt) throw new ToolFailure("older");
        stored = { document: p.document as AnimationDocument, updatedAt: stored.updatedAt + 1 };
        return { id: "pop", name: stored.document.name, updatedAt: stored.updatedAt };
      },
    });
    const read = (await runTool("get_animation", { id: "pop" }, { call })).data as typeof stored;
    expect(read.updatedAt).toBe(1);
    const html = "<p>{user}</p>";
    // The editor saves meanwhile: what the assistant read is old now.
    stored = { document: { ...stored.document, durationMs: 5000 }, updatedAt: 2 };
    await expect(runTool("patch_animation", { id: "pop", changes: { html }, updatedAt: 1 }, { call })).rejects.toThrow("has changed since you read it");
    await expect(runTool("patch_animation", { id: "pop", changes: { html } }, { call })).rejects.toThrow("give the updatedAt");
    await expect(runTool("update_animation", { document: read.document, updatedAt: 1 }, { call })).rejects.toThrow("has changed since you read it");
    expect(stored.document.durationMs).toBe(5000);

    const first = await runTool("patch_animation", { id: "pop", changes: { name: "One" } }, { call });
    const second = await runTool("patch_animation", { id: "pop", changes: { name: "Two" } }, { call });
    // Newest first, each undoes; out of order, or after the streamer's own change, nothing is lost.
    await expect(runUndo(first.undo!, call)).rejects.toThrow("has changed since then");
    await runUndo(second.undo!, call);
    expect(stored.document.name).toBe("One");
    await runUndo(first.undo!, call);
    expect(stored.document).toMatchObject({ name: "Pop", durationMs: 5000 });
  });
});

describe("assistant tools for OBS, Twitch and rules", () => {
  it("switches scenes and shows sources with an undo that puts back what was there", async () => {
    let onScene = "Live";
    const { call, calls } = fakeCore({
      "obs.getState": () => ({ currentScene: { name: onScene, uuid: "u1" } }),
      "obs.switchScene": () => null,
      "obs.getSceneItems": () => ({ items: [{ sceneItemId: 3, sourceName: "Webcam", sourceUuid: "s3", enabled: true, isGroup: false }] }),
      "obs.setSourceVisible": () => null,
    });
    const switched = await runTool("switch_obs_scene", { scene: "Just Chatting" }, { call });
    expect(switched).toMatchObject({
      title: 'Switched OBS to "Just Chatting"',
      detail: 'was "Live"',
      undo: { kind: "switch-scene", scene: "Live", made: "Just Chatting" },
    });
    // The streamer has moved on to another scene: OBS is left where it is.
    onScene = "Brb";
    await expect(runUndo(switched.undo!, call)).rejects.toThrow('OBS isn\'t on "Just Chatting" any more');
    onScene = "Just Chatting";
    expect(await runUndo(switched.undo!, call)).toBe('Switched back to "Live".');
    expect(calls.filter(([m]) => m === "obs.switchScene").map(([, p]) => p)).toEqual([{ sceneName: "Just Chatting" }, { sceneName: "Live" }]);

    const hidden = await runTool("set_obs_source_visible", { scene: "Live", source: "Webcam", visible: false }, { call });
    expect(hidden.undo).toEqual({ kind: "set-source-visible", scene: "Live", source: "Webcam", visible: true });
    await expect(runTool("set_obs_source_visible", { scene: "Live", source: "Nope", visible: false }, { call })).rejects.toThrow('has no source called "Nope"');
  });

  it("moderates through the chat page's own method: a timeout's undo ends it, and chat modes put back only what was changed", async () => {
    let modes = { slowSeconds: null as number | null, followersMinutes: 10, subscribersOnly: false, emotesOnly: false, uniqueChat: false };
    const { call, calls } = fakeCore({
      "chat.moderate": (p) =>
        p.action === "timeout"
          ? { ok: true, done: "Timed out mossy_owl for 10 minutes" }
          : p.action === "ban"
            ? { ok: false, reason: "You can't ban yourself.", feature: null }
            : { ok: true, done: p.action === "modes" ? "Slow mode on: 30 seconds. Emote-only on" : "Ended mossy_owl's timeout" },
      "chat.getSettings": () => ({ modes, reason: null }),
      "ads.start": () => ({ lengthSeconds: 90, retryAfterSeconds: 480, message: "" }),
    });
    const timedOut = await runTool("timeout_viewer", { user: "@Mossy_Owl", seconds: 600, reason: "Spoilers" }, { call });
    expect(timedOut).toMatchObject({
      title: "Timed out mossy_owl for 10 minutes",
      detail: "Reason: Spoilers",
      untrusted: true,
      undo: { kind: "untimeout", user: "mossy_owl" },
    });
    expect(await runUndo(timedOut.undo!, call)).toBe("mossy_owl can chat again.");
    // Twitch's refusal, in the moderation module's words, is what the assistant hears.
    await expect(runTool("ban_viewer", { user: "bonesy" }, { call })).rejects.toThrow("You can't ban yourself.");

    const slow = await runTool("set_chat_modes", { slowSeconds: 30, emotesOnly: true }, { call });
    expect(slow.detail).toBe("Slow mode on: 30 seconds. Emote-only on. Now on: slow mode (30 s), followers-only, emote-only");
    expect(slow.undo).toEqual({ kind: "restore-chat-modes", change: { slowSeconds: null, emotesOnly: false }, made: { slowSeconds: 30, emotesOnly: true } });
    // Slow mode was changed again since: nothing is sent.
    modes = { ...modes, slowSeconds: 60, emotesOnly: true };
    await expect(runUndo(slow.undo!, call)).rejects.toThrow("The chat modes have changed since then");
    modes = { ...modes, slowSeconds: 30 };
    expect(await runUndo(slow.undo!, call)).toBe("Put back as it was.");

    const ad = await runTool("run_ad", { seconds: 90 }, { call });
    expect(ad).toMatchObject({ title: "Ran a 90-second ad", detail: "next one possible in 8 minutes" });
    expect(calls.map(([m, p]) => (m === "chat.moderate" ? `${m} ${(p as { action: string }).action}` : m))).toEqual([
      "chat.moderate timeout",
      "chat.moderate untimeout",
      "chat.moderate ban",
      "chat.getSettings",
      "chat.moderate modes",
      "chat.getSettings",
      "chat.getSettings",
      "chat.moderate modes",
      "ads.start",
    ]);
  });

  it("deletes a command through the Commands methods, brings it back from its export, and makes and changes rewards through the Channel rewards page's methods", async () => {
    const command = rule({});
    let fart = {
      id: "rw1",
      title: "Fart",
      cost: 500,
      prompt: "",
      colour: "#3BB3E0",
      userInput: false,
      enabled: true,
      paused: false,
      inStock: true,
      cooldownSeconds: null,
      maxPerStream: null,
      maxPerUserPerStream: null,
      skipQueue: true,
      madeHere: true,
      image: null,
      rule: null,
      happens: { editable: true, animation: null, chat: null, summary: "" },
      stats: null,
    };
    const { call, calls } = fakeCore({
      "rules.get": () => ({ rule: command, stats: { runs: 0, lastRunAt: null, lastBy: null, lastResult: null }, problems: [] }),
      "rules.export": () => ({ text: '{"format":"showsteward-rules"}', count: 1 }),
      "commands.remove": () => null,
      "rules.import": () => ({ imported: 1, renamedIds: {} }),
      "rewards.save": (p) => (fart = { ...fart, ...(p.reward as object) }),
      "rewards.list": () => ({
        status: "ready",
        message: null,
        rewards: [fart, { ...fart, id: "tw1", title: "Hydrate", madeHere: false }],
        checkedAt: 0,
      }),
      "rewards.remove": () => null,
    });
    expect(await describeRequest("delete_rule", { id: "r1" }, call)).toBe("Delete the !discord command");
    expect(await describeRequest("run_ad", { seconds: 90 }, call)).toBe("Run a 90-second ad");
    const deleted = await runTool("delete_rule", { id: "r1" }, { call });
    expect(deleted).toMatchObject({ title: "Deleted the !discord command", undo: { kind: "import-rules" } });
    expect(await runUndo(deleted.undo!, call)).toBe("The !discord command is back.");
    expect(calls.filter(([m]) => m === "commands.remove" || m === "rules.import").map(([m, p]) => [m, p])).toEqual([
      ["commands.remove", { id: "r1" }],
      ["rules.import", { text: '{"format":"showsteward-rules"}', mode: "add" }],
    ]);

    const parsed = ASSISTANT_TOOL_INPUTS.create_channel_reward.parse({ title: "Fart", cost: 500 });
    const made = await runTool("create_channel_reward", parsed, { call });
    expect(made).toMatchObject({ title: 'Created the channel point reward "Fart" (500 points)', undo: { kind: "remove-reward", id: "rw1" } });
    expect(calls.find(([m]) => m === "rewards.save")?.[1]).toMatchObject({ reward: { title: "Fart", cost: 500, colour: "#3BB3E0", skipQueue: true } });

    // A change keeps every other field, and Undo saves the reward as it was.
    const paused = await runTool("update_channel_reward", { id: "rw1", paused: true }, { call });
    expect(calls.at(-1)).toEqual(["rewards.save", { id: "rw1", reward: expect.objectContaining({ title: "Fart", cost: 500, paused: true }) as unknown }]);
    expect(paused.undo).toMatchObject({ kind: "restore-reward", id: "rw1", reward: { paused: false, cost: 500 } });
    fart = { ...fart, cost: 900 };
    await expect(runUndo(paused.undo!, call)).rejects.toThrow('The reward "Fart" has changed since then');
    await expect(runUndo(made.undo!, call)).rejects.toThrow('The reward "Fart" has changed since then');
    expect(fart.cost).toBe(900);
    fart = { ...fart, cost: 500 };
    expect(await runUndo(paused.undo!, call)).toBe('The reward "Fart" is as it was.');
    expect(await runUndo(made.undo!, call)).toContain('"Fart"');
    // One made on Twitch is refused before anything is sent.
    await expect(runTool("delete_channel_reward", { id: "tw1" }, { call })).rejects.toThrow("Only the app that made a reward can delete it.");
    expect(calls.some(([m, p]) => m === "rewards.remove" && (p as { id: string }).id === "tw1")).toBe(false);
  });
});

describe("assistant tools added in the gap fixes", () => {
  it("undo a mute only while OBS still has it as the assistant left it", async () => {
    let muted = false;
    const { call } = fakeCore({
      "obs.getInputMuted": () => ({ muted }),
      "obs.setInputMuted": (p) => (muted = p.muted as boolean),
    });
    const mute = await runTool("set_obs_muted", { input: "Mic", muted: true }, { call });
    expect(mute).toMatchObject({ change: true, undo: { kind: "restore-obs-muted", input: "Mic", muted: false, made: true } });
    muted = false;
    await expect(runUndo(mute.undo!, call)).rejects.toThrow('"Mic" has been unmuted since then');
    muted = true;
    expect(await runUndo(mute.undo!, call)).toBe('"Mic" is unmuted again.');
    expect(muted).toBe(false);
    expect((await runTool("set_obs_muted", { input: "Mic", muted: false }, { call })).undo).toBeNull();
  });

  it("pick what an alert plays in one theme and move an animation to another folder, and undo only their own change", async () => {
    const row = (key: string, variation: number | null, label: string) => ({
      key,
      alert: "raid",
      variation,
      label,
      own: "marquee-raid",
      name: "Marquee · Raid",
    });
    const rows = [row("raid", null, "Raid"), row("raid/4", 4, "Raid, 50 or more")];
    let pick: string | null = null;
    let folder = "base";
    const { call, calls } = fakeCore({
      "rules.get": () => ({ rule: rule({ id: "raid", name: "Raid alert", kind: "alert" }) }),
      "overlayTheme.get": () => ({ theme: "marquee", tweaks: {}, picks: {} }),
      "overlayThemes.list": () => ({ themes: [{ id: "t1", name: "Creeper Cosy" }] }),
      "themeAlerts.list": () => ({ theme: "t1", alerts: rows.map((r) => ({ ...r, pick: r.variation ? pick : null })) }),
      "themeAlerts.pick": (p) => {
        pick = p.animation as string | null;
        return { theme: "t1", alerts: rows.map((r) => ({ ...r, pick: r.variation ? pick : null })) };
      },
      "animations.get": () => templateDocument("text-pop", { id: "pop", name: "Pop", stage: { width: 1920, height: 1080 } }),
      "animations.open": () => ({ document: templateDocument("text-pop", { id: "pop", name: "Pop", stage: { width: 1920, height: 1080 } }), updatedAt: 1 }),
      "animations.list": () => ({ animations: [{ id: "pop", name: "Pop", folder }] }),
      "animations.move": (p) => ({ id: "pop", folder: (folder = p.folder as string) }),
    });
    const used = await runTool("use_animation_for", { animation: "pop", rule: "raid", variation: 1, theme: "t1" }, { call });
    expect(used).toMatchObject({
      change: true,
      undo: { kind: "restore-pick", theme: "t1", key: "raid/4", animation: null, made: "pop" },
      open: "#overlay-themes/t1/alerts/raid/4",
    });
    expect(used.title).toContain("in Creeper Cosy");
    pick = "other";
    await expect(runUndo(used.undo!, call)).rejects.toThrow("changed since then");
    pick = "pop";
    await runUndo(used.undo!, call);
    expect(pick).toBeNull();
    await expect(runTool("use_animation_for", { animation: "pop", reward: { id: "rw1", title: "Hydrate" }, theme: "t1" }, { call })).rejects.toThrow(
      "Only an alert",
    );
    await expect(runTool("use_animation_for", { animation: "pop", rule: "raid", theme: "gone" }, { call })).rejects.toThrow("There is no theme");

    const moved = await runTool("move_animation", { id: "pop", folder: "t1" }, { call });
    expect(moved.title).toBe('Moved "Pop" to "Creeper Cosy"');
    expect(await runUndo(moved.undo!, call)).toBe('"Pop" is back where it was.');
    expect(calls.at(-1)).toEqual(["animations.move", { id: "pop", folder: "base" }]);
  });

  it("pass on only chat a viewer could see, and only real events", async () => {
    const user = { login: "viewer", displayName: "Viewer", roles: [] };
    const line = (text: string, over: Record<string, unknown> = {}) => ({ at: 1, user, text, ...over });
    const { call } = fakeCore({
      "chat.getLog": () => ({
        entries: [
          line("hello"),
          line("held back", { held: true }),
          line("caught", { caught: true }),
          line("taken down", { deleted: true }),
          line("a test", { test: true }),
          line("a rehearsal", { rehearsal: true }),
          { at: 1, user: null, text: "Slow mode is on", notice: true },
          line("from next door", { source: { login: "other" } }),
        ],
      }),
      "activity.get": () => ({
        entries: [
          { id: "e1", at: 2, group: "follows", words: [{ text: "Viewer" }, { text: " followed" }], test: false },
          { id: "e2", at: 1, group: "follows", words: [{ text: "Test" }], test: true },
        ],
      }),
    });
    const chat = await runTool("read_recent_chat", {}, { call });
    expect(chat).toMatchObject({ untrusted: true, detail: "2 messages" });
    expect((chat.data as { messages: { text: string }[] }).messages.map((m) => m.text)).toEqual(["hello", "from next door"]);
    const events = await runTool("read_recent_events", {}, { call });
    expect(events.untrusted).toBe(true);
    expect((events.data as { events: { what: string }[] }).events.map((e) => e.what)).toEqual(["Viewer followed"]);
  });
});

describe("assistant tools for command groups (stage 5 of 2026-12-23)", () => {
  /** The Commands page's group methods as the Core keeps them: a command's group is on its rule. */
  function groupCore() {
    type Group = { id: string; name: string; enabled: boolean; permission: string; cooldownSeconds: number; userCooldownSeconds: number };
    let groups: Group[] = [{ id: "g-raid", name: "Raid tools", enabled: true, permission: "everyone", cooldownSeconds: 0, userCooldownSeconds: 0 }];
    let rules: Rule[] = [
      rule({ id: "r1", meta: { description: "", group: null, tags: ["group:g-raid"], createdAt: 0, updatedAt: 1 } }),
      rule({ id: "r2", name: "Lurk", triggers: [{ event: "chat.command", command: { name: "lurk", aliases: [] } }] }),
    ];
    const groupOf = (r: Rule): string | null => r.meta.tags.find((t) => t.startsWith("group:"))?.slice(6) ?? null;
    const touch = (r: Rule, tags: string[]): Rule => ({ ...r, meta: { ...r.meta, tags, updatedAt: r.meta.updatedAt + 1 } });
    const { call, calls } = fakeCore({
      "commands.list": () => ({ commands: rules.map((r) => ({ id: r.id, name: r.name, group: groupOf(r) })), groups }),
      "rules.list": () => ({ rules: rules.map((r) => ({ rule: r })) }),
      "commands.saveGroup": (p) => {
        const input = p.group as Partial<Group>;
        const before = groups.find((g) => g.id === input.id);
        const group = {
          ...(before ?? { id: "g-new", enabled: true, permission: "everyone", cooldownSeconds: 0, userCooldownSeconds: 0, name: "" }),
          ...input,
        };
        groups = before ? groups.map((g) => (g.id === group.id ? group : g)) : [...groups, group];
        const members = p.commands as string[] | undefined;
        if (members)
          rules = rules.map((r) =>
            members.includes(r.id) ? (groupOf(r) === group.id ? r : touch(r, [`group:${group.id}`])) : groupOf(r) === group.id ? touch(r, []) : r,
          );
        return group;
      },
      "commands.setGroupEnabled": (p) => {
        groups = groups.map((g) => (g.id === p.id ? { ...g, enabled: p.enabled as boolean } : g));
        return groups.find((g) => g.id === p.id);
      },
      "commands.removeGroup": (p) => {
        groups = groups.filter((g) => g.id !== p.id);
        rules = rules.map((r) => (groupOf(r) === p.id ? touch(r, []) : r));
        return null;
      },
      "commands.restoreGroup": (p) => {
        const group = p.group as Group;
        if (groups.some((g) => g.id === group.id)) throw new ToolFailure("That group is there already.");
        groups = [...groups, group];
        return group;
      },
      "rules.putBack": (p) => {
        for (const { rule: back, readAt } of p.rules as { rule: Rule; readAt: number }[]) {
          const now = rules.find((r) => r.id === back.id)!;
          if (now.meta.updatedAt !== readAt) throw new ToolFailure("changed");
          rules = rules.map((r) => (r.id === back.id ? { ...back, meta: { ...back.meta, updatedAt: now.meta.updatedAt + 1 } } : r));
        }
        return null;
      },
    });
    return {
      call,
      calls,
      groups: () => groups,
      member: (id: string) => groupOf(rules.find((r) => r.id === id)!),
      rename: (id: string, name: string) => void (rules = rules.map((r) => (r.id === id ? { ...r, name } : r))),
      renameGroup: (id: string, name: string) => void (groups = groups.map((g) => (g.id === id ? { ...g, name } : g))),
    };
  }

  it("make, switch and delete a group through the Commands methods, each with an Undo that puts back what it rewrote", async () => {
    const core = groupCore();
    const { call } = core;

    const deleted = await runTool("delete_command_group", { id: "g-raid" }, { call });
    expect(deleted.title).toBe('Deleted the command group "Raid tools"');
    expect([core.groups().length, core.member("r1")]).toEqual([0, null]);
    expect(await describeRequest("delete_command_group", { id: "g-raid" }, call)).toBe('Delete the command group "g-raid"');
    expect(await runUndo(deleted.undo!, call)).toBe('The group "Raid tools" is back.');
    expect([core.groups().map((g) => g.id), core.member("r1")]).toEqual([["g-raid"], "g-raid"]);

    const made = await runTool("save_command_group", { name: "Fun", commands: ["r2"] }, { call });
    expect(made).toMatchObject({ title: 'Made the command group "Fun"', detail: "1 command in it", made: ["command-group g-new"] });
    expect(core.member("r2")).toBe("g-new");
    await runUndo(made.undo!, call);
    expect([core.groups().map((g) => g.id), core.member("r2")]).toEqual([["g-raid"], null]);

    const off = await runTool("set_command_group_enabled", { id: "g-raid", enabled: false }, { call });
    expect(off.title).toBe('Switched the command group "Raid tools" off');
    expect(core.groups()[0]?.enabled).toBe(false);
    await runUndo(off.undo!, call);
    expect(core.groups()[0]?.enabled).toBe(true);
    await expect(runTool("save_command_group", { commands: ["r1"] }, { call })).rejects.toThrow("needs a name");
    await expect(runTool("set_command_group_enabled", { id: "g-gone", enabled: true }, { call })).rejects.toThrow('There is no command group "g-gone"');
  });

  it("checks the group and every command before anything is put back (lesson 222)", async () => {
    const core = groupCore();
    const { call, calls } = core;
    const changed = await runTool("save_command_group", { id: "g-raid", name: "Raids", commands: ["r1", "r2"] }, { call });
    expect(changed.title).toBe('Changed the command group "Raids"');
    // The streamer renames one of the commands it moved: nothing is undone, not even the group's name.
    core.rename("r2", "Lurking");
    const before = calls.length;
    await expect(runUndo(changed.undo!, call)).rejects.toThrow("has changed since then");
    expect(calls.slice(before).map(([m]) => m)).toEqual(["commands.list", "rules.list"]);
    expect([core.groups()[0]?.name, core.member("r2")]).toEqual(["Raids", "g-raid"]);

    const off = await runTool("set_command_group_enabled", { id: "g-raid", enabled: false }, { call });
    core.renameGroup("g-raid", "Raid things");
    await expect(runUndo(off.undo!, call)).rejects.toThrow('The group "Raids" has changed since then');
    expect(core.groups()[0]?.enabled).toBe(false);
  });
});
