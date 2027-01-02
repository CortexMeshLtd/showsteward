/** A message in my Chat panel: what its menu does, and where the panel has no page, what it shows of it. */
import { expect } from "vitest";
import { caughtButtons, siteAllowed } from "../../../../apps/desktop/src/renderer/chat/caught-format.js";
import { heldSystemLine } from "../../../../apps/desktop/src/renderer/chat/chat-format.js";
import type { ChatFilterAnswerParams, ChatModerateParams, ChatPanelEntry } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { type Line, lineOf } from "../../run/chat-line.js";
import type { Person } from "../../run/people.js";
import { at, type Under } from "../../run/steps.js";
import { asSaid } from "../../run/not-written.js";
import { shownAt } from "../../run/shown-at.js";
import type { Client, World } from "../../run/world.js";

const { When, Then } = at("core");

export const panel = async (world: World): Promise<ChatPanelEntry[]> => {
  const client = await world.client();
  await world.time.settle();
  return (await client.request("chat.getLog", {})).entries;
};
/** The newest thing they said, wherever ShowSteward shows it. */
export async function newestOf(world: World, who: Person): Promise<ChatPanelEntry> {
  const entry = (await panel(world)).findLast(({ user }) => user?.id === who.id || user?.login === who.login);
  if (!entry) throw new Error(`The Chat panel has nothing from ${who.name}`);
  return entry;
}

// ------------------------------------------------------------ its menu

const target = ({ user }: ChatPanelEntry): { id: string; name: string } => ({ id: user!.id, name: user!.displayName || user!.login });
/** Undo, where the message about it has one. */
const undoes = (world: World, params: ChatModerateParams | null): void => {
  world.undo = params && ((client) => client.request("chat.moderate", params));
};
const moderates =
  (params: (entry: ChatPanelEntry, words?: string) => ChatModerateParams) =>
  async (world: World, client: Client, entry: ChatPanelEntry, words?: string): Promise<unknown> => {
    const asked = params(entry, words);
    const answer = await client.request("chat.moderate", asked);
    undoes(world, answer.ok && asked.action === "timeout" ? { action: "untimeout", user: asked.user } : null);
    return answer;
  };
const timeout = (seconds: number): ReturnType<typeof moderates> =>
  moderates((entry, reason) => ({ action: "timeout", user: target(entry), seconds, ...(reason ? { reason } : {}) }));
const id = ({ messageIds }: ChatPanelEntry): string => messageIds[0]!;
const MENU: Record<string, (world: World, client: Client, entry: ChatPanelEntry, words?: string) => Promise<unknown>> = {
  "Delete message": moderates((entry) => ({ action: "delete", messageId: id(entry) })),
  "Timeout 1m": timeout(60),
  "Timeout 10m": timeout(600),
  "Timeout 1h": timeout(3_600),
  Warn: moderates((entry, reason = "") => ({ action: "warn", user: target(entry), reason })),
  Ban: moderates((entry, reason) => ({ action: "ban", user: target(entry), ...(reason ? { reason } : {}) })),
  Shoutout: moderates((entry) => ({ action: "shoutout", user: target(entry) })),
  "Make VIP": moderates((entry) => ({ action: "vip", user: target(entry), on: true })),
  "Remove VIP": moderates((entry) => ({ action: "vip", user: target(entry), on: false })),
  "Make moderator": moderates((entry) => ({ action: "mod", user: target(entry), on: true })),
  "Remove moderator": moderates((entry) => ({ action: "mod", user: target(entry), on: false })),
  "Pin message": (_, client, entry) => client.request("chat.pin", { messageId: id(entry) }),
  "Show on stream": async (world, client, entry) => {
    const answer = await client.request("chatHighlight.show", { messageId: id(entry) });
    if (answer.ok && answer.where) shownAt.set(world, answer.where);
    return answer;
  },
  Allow: (_, client, entry) => client.request("automod.answer", { messageId: id(entry), action: "allow" }),
  Deny: (_, client, entry) => client.request("automod.answer", { messageId: id(entry), action: "deny" }),
  Reply: async (world, client, entry, text = "") => {
    const answer = await client.request("chat.send", { text, replyTo: id(entry) });
    for (const one of answer.messageIds) world.onTwitch.typed.add(one);
    return answer;
  },
};
export async function choose(world: World, choice: string, who: Person, words?: string): Promise<void> {
  const chosen = MENU[choice];
  if (!chosen) throw new Error(`A message has no "${choice}". There are: ${Object.keys(MENU).join(" · ")}`);
  const entry = await newestOf(world, who);
  await world.does((client) => chosen(world, client, entry, words));
}
When("I press {string} on {who}'s message", (world: World, choice: string, who: Person) => choose(world, choice, who));
When("I press {string} on {who}'s message, with {string}", (world: World, choice: string, who: Person, words: string) => choose(world, choice, who, words));

/** On the card, for those that act at once. */
const CARD: Record<string, "unban" | "untimeout"> = { Unban: "unban", "End timeout": "untimeout" };
When("I press {string} on {who}'s card", async (world: World, name: string, { id, name: called }: Person) => {
  const action = CARD[name];
  if (!action) throw new Error(`The card has no "${name}" that acts at once. There are: ${Object.keys(CARD).join(" · ")}`);
  await world.does((client) => client.request("chat.moderate", { action, user: { id, name: called } }));
});

// ------------------------------------------------------------ the buttons of one a filter caught

const onCaught = (label: string): void =>
  button(`${label} on …`, async (world, name) => {
    const client = await world.client();
    let answer: ChatFilterAnswerParams | null = null;
    await world.time.sees(
      async () => {
        const { caught, settings } = await client.request("chatFilters.get", {});
        const theirs = caught.newest.filter((one) => one.name === name);
        if (theirs.length === 0) throw new Error(`No filter has caught ${name} this stream`);
        const offered = theirs.flatMap((it) => {
          const { timeoutSeconds, timeoutUndone, at: when, site } = it;
          const timedOut = timeoutSeconds > 0 && !timeoutUndone && when + timeoutSeconds * 1_000 > world.time.now();
          return caughtButtons(it, { timedOut, siteAllowed: siteAllowed(site, settings.links.sites) }).map((one) => ({ ...one, messageId: it.messageId }));
        });
        const found = offered.find((one) => one.label === label);
        if (!found) throw new Error(`${name}'s line has no "${label}". It has: ${offered.map((one) => one.label).join(" · ") || "no button"}`);
        answer = { messageId: found.messageId, answer: found.answer };
      },
      1_000,
      60_000,
    );
    return client.request("chatFilters.answer", answer!);
  });
for (const label of ["Try again", "Undo time-out", "Let them post it", "Always allow imgur.com"]) onCaught(label);

// ------------------------------------------------------------ the lines

/** As a table has it: who, says, marked. Who they are is only compared in a table that speaks of it. */
export function sameLines(now: Line[], rows: Record<string, string>[]): void {
  const spokenOf = new Set(rows.flatMap(({ marked = "" }) => marked.split(", ")));
  const shown = now.map(({ who, says, marks, about }) => ({ who, says, marked: [...marks, ...about.filter((one) => spokenOf.has(one))].join(", ") }));
  const row = (one: Record<string, string>): string => `${one.who} | ${one.says} | ${one.marked}`;
  const wanted = rows.map(({ who = "", says = "", marked = "" }) => row({ who, says: asSaid(says), marked }));
  if (shown.map(row).join("\n") !== wanted.join("\n"))
    throw new Error(`It has:\n  ${shown.map(row).join("\n  ") || "nothing"}\nnot:\n  ${wanted.join("\n  ")}`);
}
Then("my chat ends with:", async (world: World, { rows }: Under) => {
  sameLines((await panel(world)).slice(-rows.length).map(lineOf), rows);
});
Then("my chat has the line {string}", async (world: World, words: string) => expect((await panel(world)).map((one) => lineOf(one).says)).toContain(words));
Then("my chat is empty", async (world: World) => expect((await panel(world)).map(lineOf)).toEqual([]));
Then("{who}'s message is marked {string}", async (world: World, who: Person, mark: string) => {
  const { marks, about } = lineOf(await newestOf(world, who));
  expect([...marks, ...about]).toContain(mark);
});
Then("the Chat panel doesn't say {string}", async (world: World, words: string) => {
  const lines = (await panel(world)).map((entry) => (entry.held?.state === "denied" ? heldSystemLine(entry)! : lineOf(entry).says));
  if (lines.some((one) => one.includes(words))) throw new Error(`It says:\n  ${lines.join("\n  ")}`);
});
