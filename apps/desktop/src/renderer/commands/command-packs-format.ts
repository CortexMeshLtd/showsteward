/** What W-10 and S-12's "Add from a pack" count and say about command packs (command-packs.tsx). */
import type { AddCommandPacksResult, CommandPack, CommandPackId } from "@showsteward/protocol";

/** The commands a pack would still add: words already taken are not counted. */
export const freeIn = (pack: CommandPack): number => pack.commands.filter((c) => !c.taken).length;

/** "1 command", "5 commands". */
export const commandsWord = (n: number): string => `${n} ${n === 1 ? "command" : "commands"}`;

/** "!hype", "!hype and !gg", "!hype, !gg and !clap". */
export function bangs(names: readonly string[]): string {
  const said = names.map((n) => `!${n}`);
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]!}`;
}

/** The ticked packs that still have something to add: what is sent to the Core. */
export const packsToAdd = (packs: readonly CommandPack[], ticked: ReadonlySet<CommandPackId>): CommandPackId[] =>
  packs.filter((p) => ticked.has(p.id) && freeIn(p) > 0).map((p) => p.id);

/** How many commands adding the ticked packs would make. */
export const addCount = (packs: readonly CommandPack[], ticked: ReadonlySet<CommandPackId>): number =>
  packs.filter((p) => ticked.has(p.id)).reduce((n, p) => n + freeIn(p), 0);

/** The links the ticked packs would put in a reply, so W-10 asks only for those. */
export function linksWanted(packs: readonly CommandPack[], ticked: ReadonlySet<CommandPackId>): ("discord" | "socials")[] {
  const wanted = packs.filter((p) => ticked.has(p.id)).flatMap((p) => p.commands.filter((c) => !c.taken).map((c) => c.link));
  return (["discord", "socials"] as const).filter((l) => wanted.includes(l));
}

/** The toast after adding, with the ones that wait for a link. */
export function addedToast({ added, off }: Pick<AddCommandPacksResult, "added" | "off">): { title: string; text?: string } {
  if (added.length === 0) return { title: "Nothing was added: you already have them all" };
  return {
    title: `Added ${commandsWord(added.length)}: ${bangs(added)}`,
    ...(off.length > 0 ? { text: `${bangs(off)} ${off.length === 1 ? "stays" : "stay"} switched off until you put your link in the reply.` } : {}),
  };
}
