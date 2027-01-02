/** What is secret on my PC: each used in ShowSteward as I would, and what to look for where it must never be. */
import { WEB_REQUEST_ACTION } from "../../../../packages/protocol/src/index.js";
import { actionStep } from "../../run/rules-world.js";
import { Given, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { standsFor } from "../shared/a-file.js";
import { isInLog, OF_MINE } from "./diagnostics.js";

const OBS_PASSWORD = "correct-horse-battery";
const RULE_KEY = "k3y-of-my-board-91xZ";
const MUSIC = "Quiet corner";

/** Every key of Twitch's that is kept, a long one in parts. */
export function twitchKeys(world: World): string[] {
  const kept = [...world.passwords.entries]
    .filter(([account]) => account.includes("twitch"))
    .map(([, value]) => value)
    .join("");
  return [...kept.matchAll(/"(?:access|refresh)Token":"([^"]+)"/g)].map(([, key]) => key!);
}
interface Secret {
  names: string[];
  use: (world: World) => Promise<unknown>;
  is: (world: World) => string[];
}
/**
 * A link is an address like any other: what follows "/k/" in it is the key. Its second half by itself is looked for too: the
 * first half is hidden for a reason of its own, so the whole key is never there in one piece.
 */
const keyIn = (link: string): string[] => {
  const key = /\/k\/([^/]+)/.exec(link)![1]!;
  return [key, key.slice(key.indexOf(".") + 1)];
};
const SECRETS: Secret[] = [
  { names: ["a Twitch sign-in", "my Twitch sign-in"], use: (world) => world.onTwitch.isSignedIn(), is: twitchKeys },
  {
    names: ["a password for OBS", "OBS's password"],
    use: (world) => world.puts((client) => client.request("obs.configure", { password: OBS_PASSWORD })),
    is: () => [OBS_PASSWORD],
  },
  {
    names: ["a key in a rule's web request"],
    use: async (world) => {
      const url = "http://127.0.0.1:9/board";
      // As the step's page does, as soon as I have typed it.
      const kept = await (await world.client()).request("webRequests.keepSecret", { value: `Bearer ${RULE_KEY}`, url });
      const headers = [{ name: "Authorization", value: "", ...kept }];
      // Nothing here ever sends it: no story sets this one off.
      const step = actionStep(WEB_REQUEST_ACTION, { method: "GET", url, headers, body: "", timeoutSeconds: 10 });
      await world.rules.have("Tell my board", { triggers: [{ event: "twitch.channel.raid" }], steps: [step] }, "reward");
    },
    is: () => [RULE_KEY],
  },
  {
    names: ["the address of a Discord webhook", "the address of my Discord webhook"],
    use: (world) => world.discord.isConnected(),
    is: (world) => [new URL(world.discord.mine!.address).pathname.split("/").at(-1)!],
  },
  {
    names: ["the key in my Throne link"],
    use: (world) => world.donations.connect("throne"),
    is: (world) => keyIn(world.donations.throne.link),
  },
  {
    names: ["the key in my Buy Me a Coffee link"],
    use: (world) => world.donations.connect("bmac"),
    is: (world) => keyIn(world.donations.bmac.link),
  },
  { names: ["music folders with labels of my own"], use: (world) => world.music.have([{ title: "Rain", folder: `D:\\Music\\${MUSIC}` }]), is: () => [MUSIC] },
];
for (const { names, is } of SECRETS) for (const name of names) standsFor(name, is);
const secretCalled = (name: string): Secret => {
  const it = SECRETS.find(({ names }) => names.includes(name));
  if (!it) throw new Error(`Say how "${name}" is used, in steps/shell/secrets.ts`);
  return it;
};
Given("I have used all of these:", async (world: World, { rows }: Under) => {
  for (const { secret = "" } of rows) await secretCalled(secret).use(world);
});
Given("these have been used, and are in ShowSteward's log:", async (world: World, { rows }: Under) => {
  for (const { secret = "" } of rows) {
    if (!(secret in OF_MINE)) await secretCalled(secret).use(world);
    await isInLog(world, OF_MINE[secret] ?? secretCalled(secret).is(world));
  }
});
