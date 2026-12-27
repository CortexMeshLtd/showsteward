/**
 * Command words (decision 68): !join, !giveaway and !raffle are kept for giveaways and the Coins raffle, and a saved
 * giveaway's own word is taken by it, so a command or another game can't answer to them too.
 */
import { describe, expect, it } from "vitest";
import { createCommandWords, wordTakenMessage } from "./words.js";

describe("words kept for giveaways", () => {
  it("are taken by giveaways and the Coins raffle, or by a saved giveaway's own word, and say so in plain words", () => {
    const words = createCommandWords({
      rules: () => [],
      giveaways: () => [
        { id: "giveaways", name: "Giveaways", words: ["join", "giveaway", "raffle"] },
        { id: "gv-key0001", name: "Game key", words: ["key"] },
      ],
    });
    const join = words.taken(["hello", "join"]);
    expect(join && wordTakenMessage(join)).toBe("!join is already used by giveaways and the Coins raffle.");
    const key = words.taken(["key"]);
    expect(key && wordTakenMessage(key)).toBe('!key is already used by the giveaway "Game key".');
    expect(words.taken(["key"], { except: { kind: "giveaway", id: "gv-key0001" } })).toBeNull();
    expect(words.taken(["raffle"], { kinds: ["command", "game"] })).toBeNull();
  });
});
