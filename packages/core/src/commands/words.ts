/**
 * Every word viewers can type that does something here, in one place: the streamer's commands and
 * any rule started by a chat command, counters and wheels with their own command, and the built-in !title,
 * !game, !clip and !marker. Everything that gives out a command word asks this one, so two things
 * never answer to the same word.
 *
 * Only what is switched on has a word. The one allowed clash is a command or rule with a built-in's
 * word: the built-in stands aside for it and S-12 asks which to keep.
 */
import type { Counter } from "../counters/index.js";
import type { Rule } from "../engine/index.js";
import type { Wheel } from "@showsteward/protocol";

export type CommandWordKind = "command" | "rule" | "counter" | "wheel" | "builtin" | "points" | "game" | "quote" | "giveaway";

export interface CommandWordOwner {
  kind: CommandWordKind;
  /** The rule's or counter's id; the built-in's name. */
  id: string;
  /** "!hype", "Deaths". */
  name: string;
}

/** A built-in as ../stream-info/builtin-commands.ts lists it, as far as its words go. */
interface BuiltinWords {
  id: string;
  enabled: boolean;
  aliases: readonly string[];
}

export interface CommandWordsDeps {
  rules: () => readonly Rule[];
  counters?: () => readonly Pick<Counter, "id" | "name" | "chat">[];
  builtins?: () => readonly BuiltinWords[];
  wheels?: () => readonly Pick<Wheel, "id" | "name" | "on" | "command">[];
  /** Viewer points' chat commands (S-50), by currency, while viewer points are on. */
  points?: () => readonly { id: string; name: string; words: readonly string[] }[];
  /** The games switched on (S-51), with their words. */
  games?: () => readonly { id: string; name: string; words: readonly string[] }[];
  /** The quote book's words (S-52, decision record 63), "quote" and its other names, while it is switched on. */
  quotes?: () => readonly string[];
  /**
   * Giveaways (decision 68): `!join`, `!giveaway` and `!raffle` are always kept for them and the Coins raffle, with each
   * saved giveaway's own command word. `id` "giveaways" for the kept words, a giveaway's id for its own.
   */
  giveaways?: () => readonly { id: string; name: string; words: readonly string[] }[];
}

export interface CommandWordsFilter {
  /** Leave this one out: the rule (a command is one), counter or built-in being changed. */
  except?: { kind: CommandWordKind; id: string };
  /** Look only among these. Default: all of them. */
  kinds?: readonly CommandWordKind[];
}

export interface CommandWords {
  /** Who answers to a word now, or null. Words are lower case, without "!". */
  owner(word: string, filter?: CommandWordsFilter): CommandWordOwner | null;
  /** Null when every word is free; otherwise the first that is not, and who has it. */
  taken(words: readonly string[], filter?: CommandWordsFilter): { word: string; owner: CommandWordOwner } | null;
}

/** The words a rule answers to. */
export const ruleWords = (rule: Pick<Rule, "triggers">): string[] => rule.triggers.flatMap((t) => (t.command ? [t.command.name, ...t.command.aliases] : []));

/** "!hug is already used by the command !hug." */
export function wordTakenMessage({ word, owner }: { word: string; owner: CommandWordOwner }): string {
  if (owner.kind === "builtin") return `!${word} is already a built-in command of ShowSteward's.`;
  const what =
    owner.kind === "command"
      ? `the command ${owner.name}`
      : owner.kind === "counter"
        ? `the counter "${owner.name}"`
        : owner.kind === "wheel"
          ? `the wheel "${owner.name}"`
          : owner.kind === "quote"
            ? "the quote book"
            : owner.kind === "giveaway"
              ? owner.id === "giveaways"
                ? "giveaways and the Coins raffle"
                : `the giveaway "${owner.name}"`
              : owner.kind === "points"
                ? `viewer points (${owner.name})`
                : owner.kind === "game"
                  ? `the game ${owner.name}`
                  : `the rule "${owner.name}"`;
  return `!${word} is already used by ${what}.`;
}

const isSame = (owner: CommandWordOwner, except: CommandWordsFilter["except"]): boolean =>
  except !== undefined && owner.id === except.id && (owner.kind === "command" ? "rule" : owner.kind) === (except.kind === "command" ? "rule" : except.kind);

export function createCommandWords(deps: CommandWordsDeps): CommandWords {
  function* owners(): Generator<{ owner: CommandWordOwner; words: readonly string[] }> {
    for (const rule of deps.rules()) {
      if (rule.enabled) yield { owner: { kind: rule.kind === "command" ? "command" : "rule", id: rule.id, name: rule.name }, words: ruleWords(rule) };
    }
    for (const counter of deps.counters?.() ?? []) {
      if (counter.chat.enabled) yield { owner: { kind: "counter", id: counter.id, name: counter.name }, words: [counter.chat.command] };
    }
    for (const wheel of deps.wheels?.() ?? []) {
      if (wheel.on && wheel.command.on) yield { owner: { kind: "wheel", id: wheel.id, name: wheel.name }, words: [wheel.command.word] };
    }
    for (const currency of deps.points?.() ?? []) yield { owner: { kind: "points", id: currency.id, name: currency.name }, words: currency.words };
    for (const game of deps.games?.() ?? []) yield { owner: { kind: "game", id: game.id, name: game.name }, words: game.words };
    for (const g of deps.giveaways?.() ?? []) yield { owner: { kind: "giveaway", id: g.id, name: g.name }, words: g.words };
    const quoteWords = deps.quotes?.() ?? [];
    if (quoteWords.length > 0) yield { owner: { kind: "quote", id: "quote", name: "!quote" }, words: quoteWords };
    for (const builtin of deps.builtins?.() ?? []) {
      if (builtin.enabled) yield { owner: { kind: "builtin", id: builtin.id, name: `!${builtin.id}` }, words: [builtin.id, ...builtin.aliases] };
    }
  }

  const owner: CommandWords["owner"] = (word, filter = {}) => {
    for (const o of owners()) {
      if (isSame(o.owner, filter.except) || (filter.kinds && !filter.kinds.includes(o.owner.kind))) continue;
      if (o.words.includes(word)) return o.owner;
    }
    return null;
  };

  return {
    owner,
    taken(words, filter) {
      for (const word of words) {
        const found = owner(word, filter);
        if (found) return { word, owner: found };
      }
      return null;
    },
  };
}
