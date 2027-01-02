/** Connecting assistants to ShowSteward: each with a key I made for it, and in the settings of the app it is in. */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import {
  ASSISTANT_GROUPS,
  ASSISTANT_KEY_PREFIX,
  ASSISTANT_SERVER_NAME,
  assistantGroupLabel,
  type AssistantAddApp,
  type AssistantGroup,
} from "../../../../packages/protocol/src/index.js";
import { MY_ASSISTANT, AssistantWorld } from "../../run/assistant-world.js";
import { canBeAsked } from "../../run/asked.js";
import { button, opens } from "../../run/by-name.js";
import { onOff } from "../../run/fields.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

// ------------------------------------------------------------ with a key

const makes = async (world: World, name: string): Promise<{ id: string; key: string }> => {
  const { assistant, key } = await world.puts((client) => client.request("assistants.add", { name, kind: "other", groups: [...ASSISTANT_GROUPS] }));
  return { id: assistant.id, key };
};
const removes = (world: World, id: string): Promise<unknown> => world.does((client) => client.request("assistants.remove", { id }));

When("my assistant tries to connect", async (world: World) => world.assistant.opens((await makes(world, MY_ASSISTANT)).key));
/** The whole key in a line or a file, or nothing. */
const keyIn = (text: string): string => new RegExp(`${ASSISTANT_KEY_PREFIX}[\\w-]{40,}`).exec(text)?.[0] ?? "";
const KEYS: Readonly<Record<string, (world: World) => Promise<string>>> = {
  "the key I made for it": async (world) => (await makes(world, MY_ASSISTANT)).key,
  // As long as a real one, and nobody's.
  "a made-up key": async (world) => `${ASSISTANT_KEY_PREFIX}${"a".repeat((await makes(world, "Another one")).key.length - ASSISTANT_KEY_PREFIX.length)}`,
  "no key": () => Promise.resolve(""),
  "the key of an assistant I removed": async (world) => {
    const { id, key } = await makes(world, MY_ASSISTANT);
    await removes(world, id);
    return key;
  },
};
When("an assistant tries to connect with {string}", async (world: World, words: string) => {
  const key = KEYS[words];
  if (!key) throw new Error(`It can have "${Object.keys(KEYS).join('", "')}", and never "${words}"`);
  await world.assistant.opens(await key(world));
});

/** More than one, each in an app of its own. */
const apps = new WeakMap<World, Map<string, AssistantWorld>>();
const appOf = (world: World, name: string): AssistantWorld => {
  const found = apps.get(world)?.get(name);
  if (!found) throw new Error(`I haven't connected an assistant "${name}"`);
  return found;
};
When("I connect the assistants {string} and {string}", async (world: World, first: string, second: string) => {
  const names = [first, second];
  const all = new Map<string, AssistantWorld>();
  apps.set(world, all);
  for (const name of names) {
    const app = new AssistantWorld(world);
    all.set(name, app);
    await app.opens((await makes(world, name)).key);
  }
});
/** Each looks again by itself every so often. */
const LOOKS_AGAIN = 60_000;
const areConnected =
  (are: boolean) =>
  async (world: World, first: string, second: string): Promise<void> => {
    const names = [first, second];
    await world.time.sees(
      async () => {
        const { assistants } = await world.assistant.state();
        expect(names.map((name) => ({ name, connected: assistants.find((one) => one.name === name)?.connected }))).toEqual(
          names.map((name) => ({ name, connected: are })),
        );
      },
      1_000,
      LOOKS_AGAIN,
    );
  };
Then("the assistants {string} and {string} are connected", areConnected(true));
Then("the assistants {string} and {string} aren't connected", areConnected(false));
Then("my assistants are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  expect((await world.assistant.state()).assistants.map(({ name }) => name)).toEqual(rows.map(({ name }) => name));
});
Then("I have no assistants", async (world: World) => {
  await world.time.settle();
  expect((await world.assistant.state()).assistants.map(({ name }) => name)).toEqual([]);
});
When("I delete the assistant {string}", async (world: World, name: string) => removes(world, (await world.assistant.mine(name)).id));
Then("the assistant {string} can't do anything in ShowSteward", async (world: World, name: string) => {
  const app = appOf(world, name);
  await app.calls({ tool: "list_animations", args: {} });
  expect(() => app.gets()).toThrow("My assistant gets nothing");
});

// ------------------------------------------------------------ in the settings of its app

const APPS: Readonly<Record<string, { app: AssistantAddApp; file: string }>> = {
  "Claude Desktop": { app: "claude-desktop", file: "claude-desktop.json" },
  "VS Code": { app: "vscode", file: "vscode.json" },
  "Devin Desktop": { app: "devin", file: "devin.json" },
};
const settingsOf = async (world: World, name: string): Promise<string> => {
  const it = APPS[name];
  if (!it) throw new Error(`ShowSteward adds itself to ${Object.keys(APPS).join(" · ")}, and not to "${name}"`);
  // Where the scenario's own ShowSteward has them, and never the real ones of this computer (run/world.ts).
  return path.join(await world.dir(), it.file);
};
const OTHERS = { theme: "dark", mcpServers: { weather: { command: "weather", args: ["--uk"], env: { KEY: "mine" } } } };
const HAS: Readonly<Record<string, string>> = {
  "other tools": JSON.stringify(OTHERS, null, 2),
  "comments between its lines": `{\n  // My tools\n  "mcpServers": {}\n}\n`,
};
Given("the settings file of {string} has {string}", async (world: World, name: string, what: string) => {
  const text = HAS[what];
  if (text === undefined) throw new Error(`It can have "${Object.keys(HAS).join('", "')}", and never "${what}"`);
  await writeFile(await settingsOf(world, name), text);
});
Then("the settings file of {string} has {string}", async (world: World, name: string, what: string) => {
  await world.time.settle();
  const text = await readFile(await settingsOf(world, name), "utf8");
  if (what !== "the same other tools and ShowSteward") return expect(text).toBe(HAS[what]);
  const { mcpServers, ...rest } = JSON.parse(text) as { mcpServers: Record<string, { command: string; env: Record<string, string> }> };
  const { [ASSISTANT_SERVER_NAME]: ours, ...others } = mcpServers;
  expect({ ...rest, mcpServers: others }).toEqual(OTHERS);
  // With what starts it, and the key that lets it in.
  await world.puts((client) => client.request("assistants.setEnabled", { enabled: true }));
  await world.assistant.opens(keyIn(JSON.stringify(ours)));
  expect({ starts: Boolean(ours?.command), getsIn: (await world.assistant.state()).assistants.map(({ connected }) => connected) }).toEqual({
    starts: true,
    getsIn: [true],
  });
});
for (const [name, { app }] of Object.entries(APPS))
  button(`Add to ${name}`, async (world) => {
    const { id, key } = await makes(world, name);
    return (await world.client()).request("assistants.addToApp", { id, key, app });
  });

// ------------------------------------------------------------ on its page

opens("Connect an assistant", async (world) => {
  await world.windows.goTo("AI assistants");
  await world.windows.front().press("Connect an assistant");
});
canBeAsked<{ groups: AssistantGroup[] }>("change what my assistant may do", "assistants.update", {
  with: ({ groups }) => Object.fromEntries(ASSISTANT_GROUPS.map((group) => [assistantGroupLabel(group), onOff(groups.includes(group))])),
});
Page.Then("{string} is right under {string}", (world: World, name: string, above: string) => world.windows.front().isRightUnder(name, above));
Page.Then("{string} has the key hidden", async (world: World, name: string) => {
  const line = await world.windows.front().setting(name);
  expect(line).toContain("claude mcp add");
  expect(keyIn(line)).toBe("");
});
Page.Then("I have copied the whole line, with the real key in it", async (world: World) => {
  const line = await world.windows.front().copied();
  expect(line).toContain("claude mcp add");
  const { assistants } = await world.assistant.state();
  expect(assistants).toHaveLength(1);
  // It is the real one when it lets an assistant in.
  await world.assistant.opens(keyIn(line));
  expect((await world.assistant.state()).assistants.map(({ connected }) => connected)).toEqual([true]);
});
