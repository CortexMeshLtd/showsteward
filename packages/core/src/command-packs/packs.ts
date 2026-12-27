/**
 * Ready-made chat commands (W-10, and S-12 "Add from a pack"; decision record 53). Adding a pack makes
 * ordinary commands, as if the streamer had typed them in S-13; a word that already does something is
 * left alone, so adding twice adds nothing twice.
 */
import { COMMAND_PACK_IDS, type AddCommandPacksResult, type AppMethodHandlers, type CommandPack, type CommandPackId } from "@showsteward/protocol";
import { commandsIpcError } from "../commands-ipc/index.js";
import { CommandsError, MAX_REPLY_LENGTH, type ChatCommandInput, type Commands, type CommandWords } from "../commands/index.js";
import type { Logger } from "../ports/index.js";

export interface CommandPacksDeps {
  commands: Pick<Commands, "listCommands" | "saveCommand">;
  /** Who already answers to a word: commands, rules, counters and built-ins that are on. */
  words: Pick<CommandWords, "taken">;
  logger: Logger;
}

export interface CommandPacks {
  readonly handlers: Pick<AppMethodHandlers, "commands.packs" | "commands.addPacks">;
}

type LinkBox = NonNullable<CommandPack["commands"][number]["link"]>;

interface PackCommand extends ChatCommandInput {
  /** The reply is these words, then what the streamer typed in this box; without it, `unfilled`, switched off. */
  link?: { box: LinkBox; before: string; unfilled: string };
}

/** Waits are in seconds: between any two uses, then for the same viewer. */
const PACKS: Readonly<Record<CommandPackId, { name: string; text: string; commands: readonly PackCommand[] }>> = {
  reactions: {
    name: "Command reactions",
    text: "Each one plays a short animation on stream.",
    commands: [
      { name: "hype", animation: "hype-burst", cooldownSeconds: 30, userCooldownSeconds: 60 },
      { name: "gg", animation: "gg-stamp", cooldownSeconds: 20, userCooldownSeconds: 60 },
      { name: "clap", animation: "clap", cooldownSeconds: 20, userCooldownSeconds: 60 },
      { name: "fail", animation: "fail", cooldownSeconds: 20, userCooldownSeconds: 60 },
      { name: "wave", animation: "wave", cooldownSeconds: 10, userCooldownSeconds: 120 },
    ],
  },
  replies: {
    name: "Useful replies",
    text: "Answers in chat. !lurk plays an animation too.",
    commands: [
      // ShowSteward's own list has this word from the start, so this is for a streamer who deleted it.
      { name: "commands", reply: "Commands: {commands}", cooldownSeconds: 30, userCooldownSeconds: 0 },
      { name: "lurk", reply: "Thanks for the lurk, {user}. Enjoy the quiet.", animation: "lurk", cooldownSeconds: 5, userCooldownSeconds: 60 },
      // Off stream there is nothing to say: {uptime} is then "offline".
      { name: "uptime", reply: "The stream has been live for {uptime}.", cooldownSeconds: 15, userCooldownSeconds: 30, liveOnly: true },
      {
        name: "discord",
        link: { box: "discord", before: "Come and say hello on Discord: ", unfilled: "your Discord invite goes here" },
        cooldownSeconds: 15,
        userCooldownSeconds: 30,
      },
      {
        name: "socials",
        link: { box: "socials", before: "You can find me here too: ", unfilled: "your links go here" },
        cooldownSeconds: 15,
        userCooldownSeconds: 30,
      },
    ],
  },
  "looking-after": {
    name: "Looking after yourself",
    text: "Viewers remind you to drink and stretch, with an animation.",
    commands: [
      { name: "hydrate", animation: "water-break", cooldownSeconds: 300, userCooldownSeconds: 600 },
      { name: "stretch", animation: "stand-up", cooldownSeconds: 300, userCooldownSeconds: 600 },
    ],
  },
};

/** What the streamer typed, on one line, written so that a brace in it is a brace and not a {variable}, and short enough for one chat message. */
function linkText(typed: string, room: number): string {
  let out = "";
  for (const char of typed.replace(/\s+/g, " ").trim()) {
    const next = char === "{" || char === "}" ? char + char : char;
    if (out.length + next.length > room) break;
    out += next;
  }
  return out.trim();
}

function inputOf({ link, ...command }: PackCommand, links: Readonly<Record<LinkBox, string>>): ChatCommandInput {
  if (!link) return command;
  const filled = linkText(links[link.box], MAX_REPLY_LENGTH - link.before.length);
  return { ...command, reply: link.before + (filled || link.unfilled), enabled: filled !== "" };
}

const bang = (names: readonly string[]): string => {
  const said = names.map((n) => `!${n}`);
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said[said.length - 1]!}`;
};

export function createCommandPacks(deps: CommandPacksDeps): CommandPacks {
  const log = deps.logger.child("command-packs");

  /** A switched-off command of theirs keeps its word too: it is theirs, and may be switched on again. */
  const taken = (name: string): boolean =>
    deps.commands.listCommands().some((c) => c.name === name || c.aliases.includes(name)) || deps.words.taken([name]) !== null;

  async function add(packs: readonly CommandPackId[], links: Readonly<Record<LinkBox, string>>): Promise<AddCommandPacksResult> {
    const result: AddCommandPacksResult = { added: [], skipped: [], off: [], problem: null };
    for (const command of COMMAND_PACK_IDS.filter((id) => packs.includes(id)).flatMap((id) => PACKS[id].commands)) {
      if (taken(command.name)) {
        result.skipped.push(command.name);
        continue;
      }
      const input = inputOf(command, links);
      let failed: unknown = null;
      try {
        await deps.commands.saveCommand(input);
      } catch (err) {
        failed = err;
      }
      // "write-failed" is in use and saved later, so it was added all the same.
      if (failed === null || (failed instanceof CommandsError && failed.code === "write-failed" && taken(command.name))) {
        result.added.push(command.name);
        if (input.enabled === false) result.off.push(command.name);
      }
      if (failed === null) continue;
      log.warn("a pack stopped part way", { command: command.name, error: failed });
      if (result.added.length === 0) throw commandsIpcError(failed);
      const why = failed instanceof CommandsError ? failed.message : "ShowSteward could not save the next one.";
      result.problem = `${bang(result.added)} ${result.added.length === 1 ? "was" : "were"} added, then it stopped. ${why}`.slice(0, 600);
      break;
    }
    log.info("command packs added", { packs, added: result.added.length, skipped: result.skipped.length, off: result.off.length });
    return result;
  }

  // One at a time: two windows adding the same pack must not both find a word free.
  let last: Promise<unknown> = Promise.resolve();
  return {
    handlers: {
      "commands.packs": () => ({
        packs: COMMAND_PACK_IDS.map((id) => ({
          id,
          name: PACKS[id].name,
          text: PACKS[id].text,
          commands: PACKS[id].commands.map((c) => ({ name: c.name, taken: taken(c.name), link: c.link?.box ?? null })),
        })),
      }),
      "commands.addPacks": ({ packs, discord, socials }) => {
        const run = last.then(() => add(packs, { discord, socials }));
        last = run.catch(() => undefined);
        return run;
      },
    },
  };
}
