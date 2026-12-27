/** Adding packs, over the real commands module, word list and rule store, with the disk in memory. */
import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { commandsArea, createCommands, createCommandWords, CommandsError, type CommandWordsDeps } from "../commands/index.js";

import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createCommandPacks, type CommandPacksDeps } from "./index.js";

async function setup(options: { counters?: CommandWordsDeps["counters"]; save?: (real: CommandPacksDeps["commands"]) => CommandPacksDeps["commands"] } = {}) {
  const { clock, schedule } = createFakeTime();
  const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [rulesArea, commandsArea], fs: createMemoryFileSystem() });
  await settings.open();
  const rules = createRuleStore({ settings, clock, logger: silentLogger });
  const bus = createEventBus({ clock, logger: silentLogger, catalogue: eventCatalogue });
  const engine = createEngine({ bus, rules, actions: createActionRegistry(), clock, schedule, logger: silentLogger });
  const words = createCommandWords({ rules: () => rules.list(), ...(options.counters ? { counters: options.counters } : {}) });
  const chat = {
    send: () => Promise.reject(new Error("no test sends chat")),
    preview: (text: string) => ({ ok: true as const, parts: [text], from: "broadcaster" as const }),
    isOwnMessage: () => false,
  };
  const commands = createCommands({ settings, rules, engine, bus, chat, clock, logger: silentLogger, schedule, words });
  await commands.start();
  const { handlers } = createCommandPacks({ commands: options.save?.(commands) ?? commands, words, logger: silentLogger });
  const byName = (name: string) => commands.listCommands().find((c) => c.name === name);
  const add = async (params: Partial<Parameters<(typeof handlers)["commands.addPacks"]>[0]>) =>
    handlers["commands.addPacks"]({ packs: ["reactions", "replies", "looking-after"], discord: "", socials: "", ...params });
  const free = async (): Promise<string[]> =>
    (await handlers["commands.packs"]({})).packs.flatMap((p) => p.commands.filter((c) => !c.taken).map((c) => c.name));
  return { commands, add, free, byName };
}

const ALL_BUT_LIST = ["hype", "gg", "clap", "fail", "wave", "lurk", "uptime", "discord", "socials", "hydrate", "stretch"];

describe("command packs", () => {
  it("add every command but the built-in !commands, each with something to do and a wait", async () => {
    const { add, free, commands } = await setup();
    expect(await free()).toEqual(ALL_BUT_LIST);
    expect(await add({ discord: "https://discord.gg/abc", socials: "YouTube: me" })).toEqual({
      added: ALL_BUT_LIST,
      skipped: ["commands"],
      off: [],
      problem: null,
    });
    expect(await free()).toEqual([]);
    const made = commands.listCommands().filter((c) => !c.builtIn);
    expect(made.map((c) => c.name)).toEqual(ALL_BUT_LIST);
    for (const c of made) {
      expect(c, c.name).toMatchObject({ enabled: true, editable: true, builtIn: false });
      expect(c.reply !== "" || c.animation !== null, c.name).toBe(true);
      expect(c.cooldownSeconds, c.name).toBeGreaterThan(0);
    }
  });

  it("play the built-in animations, with !lurk answering too", async () => {
    const { add, byName } = await setup();
    await add({});
    const playing = { hype: "hype-burst", gg: "gg-stamp", clap: "clap", fail: "fail", wave: "wave", lurk: "lurk", hydrate: "water-break", stretch: "stand-up" };
    for (const [name, animation] of Object.entries(playing)) expect(byName(name), name).toMatchObject({ animation });
    expect(byName("lurk")?.reply).toContain("{user}");
  });

  it("adding twice, or from two windows at once, adds nothing twice", async () => {
    const { add, commands } = await setup();
    const [one, two] = await Promise.all([add({}), add({})]);
    expect(one.added).toEqual(ALL_BUT_LIST);
    expect(two).toMatchObject({ added: [], off: [], problem: null });
    expect(two.skipped).toHaveLength(12);
    const names = commands.listCommands().map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("leaves alone a word that is another name, a switched-off command or a counter's", async () => {
    const { add, commands, byName } = await setup({ counters: () => [{ id: "fails", name: "Fails", chat: { enabled: true, command: "fail" } as never }] });
    await commands.saveCommand({ name: "chat", aliases: ["discord"], reply: "mine" });
    await commands.saveCommand({ name: "hype", reply: "mine too", enabled: false });
    expect((await add({ packs: ["reactions", "replies"], discord: "https://discord.gg/abc" })).skipped).toEqual(["hype", "fail", "commands", "discord"]);
    expect(byName("hype")).toMatchObject({ reply: "mine too", enabled: false });
    expect(byName("discord")).toBeUndefined();
  });

  it("adds a command with no link switched off, its reply showing where the link goes", async () => {
    const { add, byName } = await setup();
    expect((await add({ packs: ["replies"], discord: " https://discord.gg/abc ", socials: "  " })).off).toEqual(["socials"]);
    expect(byName("discord")).toMatchObject({ enabled: true, reply: "Come and say hello on Discord: https://discord.gg/abc" });
    expect(byName("socials")).toMatchObject({ enabled: false, reply: "You can find me here too: your links go here" });
  });

  it("keeps what was typed as typed: one line, braces that are no variable, and never over 500 characters", async () => {
    const { add, byName } = await setup();
    await add({ packs: ["replies"], discord: "https://discord.gg/{user}\nand {nothing}", socials: "{".repeat(300) });
    expect(byName("discord")?.reply).toBe("Come and say hello on Discord: https://discord.gg/{{user}} and {{nothing}}");
    const long = byName("socials")!;
    expect(long.enabled).toBe(true);
    expect(long.reply.length).toBeLessThanOrEqual(500);
    expect(long.reply.slice("You can find me here too: ".length)).toMatch(/^(\{\{)+$/);
  });

  it("stops at an error and says what was added; with nothing added, it is refused", async () => {
    const failing = (after: number) =>
      setup({
        save: (real) => {
          let n = 0;
          return {
            listCommands: () => real.listCommands(),
            saveCommand: (input) =>
              ++n > after ? Promise.reject(new CommandsError("invalid", "ShowSteward keeps at most 200 commands.")) : real.saveCommand(input),
          };
        },
      });
    const partly = await failing(2);
    expect(await partly.add({})).toEqual({
      added: ["hype", "gg"],
      skipped: [],
      off: [],
      problem: "!hype and !gg were added, then it stopped. ShowSteward keeps at most 200 commands.",
    });
    expect((await partly.free())[0]).toBe("clap");
    await expect((await failing(0)).add({})).rejects.toThrow("ShowSteward keeps at most 200 commands.");
  });
});
