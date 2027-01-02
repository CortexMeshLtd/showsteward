/** Other people's apps and pages that call ShowSteward with a key I gave them, or without one. */
import { expect } from "vitest";
import { REMOTE_API_BASE, type RemoteScope } from "../../../../packages/protocol/src/index.js";
import { at, Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** What a key may do, by the words of its ticks. */
const MAY: Record<string, RemoteScope> = { Look: "look", Control: "control", Moderate: "moderate" };
const keys = new WeakMap<World, Map<string, string>>();
Given("I made the key {string}, which may {string}", async (world: World, name: string, may: string) => {
  const scopes = may.split(", ").map((one) => {
    if (!MAY[one]) throw new Error(`A key may ${Object.keys(MAY).join(", ")}, and no "${one}"`);
    return MAY[one];
  });
  const { token } = await world.puts((client) => client.request("remote.addClient", { name, kind: "app", scopes }));
  keys.set(world, (keys.get(world) ?? new Map<string, string>()).set(name, token));
});

interface Caller {
  key?: string | undefined;
  address: string;
  origin?: string;
  /** Over the network, at the web deck's address. */
  onNetwork?: boolean;
}
const HERE = "127.0.0.1";
/** Of the right shape, and nobody's. */
const wrongKey = (world: World, i = 0): string => `${[...keys.get(world)!.values()][0]!.slice(0, -4)}${String(i).padStart(4, "0")}`;
const CALLERS: Record<string, (world: World) => Caller> = {
  "an app with no key": () => ({ address: HERE }),
  "an app with a wrong key": (world) => ({ key: wrongKey(world), address: HERE }),
  "another computer on my Wi-Fi with no key": (world) => ({ address: world.homeNetwork.address(), onNetwork: true }),
  "another computer on my Wi-Fi with my app's key": (world) => ({
    key: keys.get(world)!.get("Companion"),
    address: world.homeNetwork.address(),
    onNetwork: true,
  }),
  "a website open in a browser on my PC": (world) => ({ key: keys.get(world)!.get("Companion"), address: HERE, origin: "https://a-website.example" }),
};
const WHAT: Record<string, { path: string; body?: unknown; says?: (body: unknown) => string }> = {
  "see what is playing": { path: "/state", says: (body) => (body as { music: { title: string } }).music.title },
  "Pause alerts": { path: "/actions/run", body: { action: "alerts.pause", input: {}, on: true } },
  "Turn on shield mode": { path: "/actions/run", body: { action: "shield.toggle", input: {}, on: true } },
};
const told = new WeakMap<World, Map<string, string>>();
/** What an app was answered with last, or nothing for what isn't one. */
export const toldApp = (world: World, name: string): string | undefined => told.get(world)?.get(name);

async function asks(world: World, name: string, what: string): Promise<void> {
  const client = await world.client();
  const caller = CALLERS[name]?.(world) ?? { key: keys.get(world)?.get(name), address: HERE };
  if (!CALLERS[name] && !caller.key) throw new Error(`"${name}" has no key, and steps/decks/apps.ts doesn't say who it is`);
  const { path, body, says } = WHAT[what] ?? {};
  if (!path) throw new Error(`Say what an app sends for "${what}", in steps/decks/apps.ts`);
  const { loopback, lan } = await client.request("remote.get", {});
  const answer = await world.homeNetwork.call({
    port: caller.onNetwork ? lan.port! : loopback!.port,
    path: `${REMOTE_API_BASE}${path}`,
    method: body === undefined ? "GET" : "POST",
    body,
    address: caller.address,
    headers: {
      ...(caller.key ? { Authorization: `Bearer ${caller.key}` } : {}),
      ...(caller.origin ? { Origin: caller.origin } : {}),
    },
  });
  const read = JSON.parse(answer!.text) as { done?: string; error?: { message: string } };
  told.set(world, (told.get(world) ?? new Map<string, string>()).set(name, read.error?.message ?? says?.(read) ?? read.done ?? ""));
  await world.time.settle();
}
at("core").When("{string} asks to {string}", asks);

/** More of them, and faster, than anybody would let a phone try. */
const GUESSES = 40;
When("another program on my PC keeps trying wrong keys", async (world: World) => {
  const { loopback } = await (await world.client()).request("remote.get", {});
  const answers = new Set<string>();
  for (let i = 1; i <= GUESSES; i++) {
    const answer = await world.homeNetwork.call({
      port: loopback!.port,
      path: `${REMOTE_API_BASE}/state`,
      address: HERE,
      headers: { Authorization: `Bearer ${wrongKey(world, i)}` },
    });
    answers.add((JSON.parse(answer!.text) as { error: { message: string } }).error.message);
  }
  expect([...answers].at(-1)).toBe("Too many wrong keys. Wait a minute, then try again.");
});
