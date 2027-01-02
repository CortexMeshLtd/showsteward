/** Adding packs, over the real commands module, word list and rule store, with the disk in memory. */
import { eventCatalogue } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { commandsArea, createCommands, createCommandWords, type CommandWordsDeps } from "../commands/index.js";

import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createCommandPacks } from "./index.js";

async function setup(options: { counters?: CommandWordsDeps["counters"] } = {}) {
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
  const { handlers } = createCommandPacks({ commands, words, logger: silentLogger });
  const byName = (name: string) => commands.listCommands().find((c) => c.name === name);
  const add = async (params: Partial<Parameters<(typeof handlers)["commands.addPacks"]>[0]>) =>
    handlers["commands.addPacks"]({ packs: ["reactions", "replies", "looking-after"], discord: "", socials: "", ...params });
  return { commands, add, byName };
}

describe("command packs", () => {
  it("adding from two windows at once adds nothing twice", async () => {
    const { add, commands } = await setup();
    const [one, two] = await Promise.all([add({}), add({})]);
    expect(one.added).toHaveLength(11);
    expect(two).toMatchObject({ added: [], off: [], problem: null });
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

  it("keeps what was typed as typed: one line, braces that are no variable, and never over 500 characters", async () => {
    const { add, byName } = await setup();
    await add({ packs: ["replies"], discord: "https://discord.gg/{user}\nand {nothing}", socials: "{".repeat(300) });
    expect(byName("discord")?.reply).toBe("Come and say hello on Discord: https://discord.gg/{{user}} and {{nothing}}");
    const long = byName("socials")!;
    expect(long.enabled).toBe(true);
    expect(long.reply.length).toBeLessThanOrEqual(500);
    expect(long.reply.slice("You can find me here too: ".length)).toMatch(/^(\{\{)+$/);
  });
});
