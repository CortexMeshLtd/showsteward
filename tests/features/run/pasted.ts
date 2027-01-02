/** What a person pastes into a box to connect a service, and the secrets of the donation services: by what scenarios call them. */
import { DONATION_PROVIDER_WORDS } from "../../../packages/protocol/src/index.js";
import { secretsAre } from "./secrets.js";
import type { World } from "./world.js";

function linkOf({ link }: { link: string }, service: string): string {
  if (link === "") throw new Error(`I have made no ${service} link`);
  return link;
}
/** What I paste into the box, by what a scenario calls it. A token is a header, a claim and a signature, between dots. */
const PASTED: Record<string, (world: World) => Promise<string>> = {
  "my JWT": async (world) => (await world.donations.mine()).jwt,
  "my new JWT": async (world) => (await world.donations.mine(true)).jwt,
  // Whoever has it can send me donations that nobody made.
  "my Ko-fi link": ({ donations: { kofi } }) => Promise.resolve(linkOf(kofi, "Ko-fi")),
  "my Throne link": ({ donations: { throne } }) => Promise.resolve(linkOf(throne, "Throne")),
  "my Buy Me a Coffee link": ({ donations: { bmac } }) => Promise.resolve(linkOf(bmac, "Buy Me a Coffee")),
  "my Overlay Token": () => Promise.resolve("aB3dE5fG7hJ9kL1mN2pQ"),
  "half of my JWT": async (world) => {
    const { jwt } = await world.donations.mine();
    return jwt.slice(0, Math.floor(jwt.length / 2));
  },
  "my JWT with one letter changed": async (world) => {
    const { jwt } = await world.donations.mine();
    const at = jwt.lastIndexOf(".") + 3;
    return jwt.slice(0, at) + (jwt[at] === "x" ? "y" : "x") + jwt.slice(at + 1);
  },
};
/** What is typed as it stands is given back as it is. */
export const pasted = async (world: World, words: string): Promise<string> => (await PASTED[words]?.(world)) ?? words;
secretsAre(async (world, words) => {
  const what = PASTED[words];
  if (what) return [await what(world)];
  // A sign-in is two tokens, and new ones each time it is refreshed.
  const [, service] = /^my (.+) sign-in$/.exec(words) ?? [];
  const id = Object.entries(DONATION_PROVIDER_WORDS).find(([, name]) => name === service)?.[0];
  if (!id) return null;
  return ((await world.donations.fakes())[id as "patreon"] as { secrets?: string[] } | undefined)?.secrets ?? [];
});
