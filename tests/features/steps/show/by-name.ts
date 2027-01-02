/** The settings and buttons of my show, by the words on them (run/by-name.ts). */
import { DISCORD_PING_WORDS, DISCORD_POST_WORDS, DISCORD_POSTS, type DiscordPing } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import { back, changeShow, myShow, next } from "../shared/my-show.js";
import { alsoSays } from "../../run/telling.js";
import { cardLine, discordChip, discordFailedTitle, waitingLine } from "../../../../apps/desktop/src/renderer/discord/discord-format.js";

// ------------------------------------------------------------ the running order

button("Next", next);
button("Back", back);
for (const [words, key] of [
  ["Start show also goes live in OBS", "goLive"],
  ["Ending the show also ends the stream", "endStream"],
] as const)
  setting(words, {
    get: async (world) => ((await myShow(world)).show[key] ? "on" : "off"),
    set: (world, to) => changeShow(world, (show) => ({ ...show, [key]: to === "on" })),
  });

// On the Schedule page.
aSwitch(
  "!schedule in chat",
  async (client) => (await client.request("builtinCommands.list", {})).commands.find(({ id }) => id === "schedule")!.enabled,
  (client, enabled) => client.request("builtinCommands.save", { id: "schedule", enabled }),
);

// ------------------------------------------------------------ Discord

for (const post of DISCORD_POSTS)
  aSwitch(
    DISCORD_POST_WORDS[post].title,
    async (client) => (await client.request("discord.get", {})).posts[post].on,
    (client, on) => client.request("discord.save", { post: { post, on } }),
  );
const A_ROLE = /^the role (.+)$/;
/** The number Discord has for a role of mine: the same for the same name. */
const roleId = (name: string): string =>
  `9${[...name]
    .reduce((all, letter) => (all * 31 + letter.charCodeAt(0)) % 1e15, 7)
    .toString()
    .padStart(17, "0")}`;
const rolesNamed = new Map<string, string>();
// The box in "The words for “You went live”".
setting("What to post", {
  get: async (world) => (await (await world.client()).request("discord.get", {})).posts.live.words,
  set: async (world, words) => (await world.client()).request("discord.save", { post: { post: "live", words } }),
});
setting("Who gets pinged", {
  get: async (world) => {
    const { who, role } = (await (await world.client()).request("discord.get", {})).ping;
    return who === "role" ? `the role ${rolesNamed.get(role ?? "") ?? role}` : DISCORD_PING_WORDS[who];
  },
  set: async (world, to) => {
    const client = await world.client();
    const role = A_ROLE.exec(to)?.[1];
    if (role !== undefined) {
      rolesNamed.set(roleId(role), role);
      return client.request("discord.save", { ping: { who: "role", role: roleId(role) } });
    }
    const who = (Object.keys(DISCORD_PING_WORDS) as DiscordPing[]).find((one) => DISCORD_PING_WORDS[one] === to);
    if (!who) throw new Error(`Nobody is called "${to}" there: ${Object.values(DISCORD_PING_WORDS).join(" · ")}`);
    return client.request("discord.save", { ping: { who, role: null } });
  },
});
button("Send a test", async (world) => (await world.client()).request("discord.test", {}));
// Its page: what didn't get there, and what waits.
alsoSays(async (world, name) => {
  if (name !== "Discord") return undefined;
  const state = await (await world.client()).request("discord.get", {});
  return [state.failed && discordFailedTitle(state.failed), state.failed?.reason, waitingLine(state), discordChip(state)?.text, cardLine(state)];
});
