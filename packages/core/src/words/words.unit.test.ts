/** The word lists and covering them (S-35 "How strict", O-23). The strongest words are never written here in full: they are read from the list. */
import { describe, expect, it } from "vitest";
import type { ChatFilterSettings } from "@showsteward/protocol";
import { CHAT_FILTER_DEFAULTS, caughtBy, partsOf } from "../chat-filters/index.js";
import { cleanUp } from "../read-aloud/index.js";
import { COVER, coverParts, coverWords, findWords, namesList, STRONGEST_WORDS, swearWords, withoutBlockedWords } from "./index.js";

/** A strong word without its wildcard. */
const strong = STRONGEST_WORDS.find((w) => w.endsWith("king") || w.startsWith("fu"))!.replace(/\*/g, "");
const catches = (text: string, level: "strong" | "everyday" | "everything", never: string[] = []) => findWords(text, swearWords(level, never)).length > 0;

describe("the three levels", () => {
  it("each holds the one before it", () => {
    expect([catches(strong, "strong"), catches(strong, "everyday"), catches(strong, "everything")]).toEqual([true, true, true]);
    expect([catches("what a bastard", "strong"), catches("what a bastard", "everyday"), catches("what a bastard", "everything")]).toEqual([false, true, true]);
    expect([catches("oh damn", "strong"), catches("oh damn", "everyday"), catches("oh damn", "everything")]).toEqual([false, false, true]);
  });

  it("finds a word however it is written, and what it ends in", () => {
    for (const text of [`${strong}ing`, strong.toUpperCase(), [...strong].join(" "), [...strong].join("."), `x_${strong}_x`, `ab${strong}lutely`])
      expect(catches(`well ${text} then`, "strong"), "a way of writing it").toBe(true);
  });

  it("leaves ordinary words, places and games alone at every level", () => {
    const fine = [
      "I live in Scunthorpe",
      "a classic assassin class",
      "Moby Dick and a cockpit full of cocktails",
      "cum laude",
      "pass the grass, glass and brass",
      "shell hello michelle",
      "therapist in Essex",
      "my Maine Coon cat",
      "Homo sapiens",
      "a button and a butterfly",
      "peacock, hancock, shiitake",
      "Sussex, Middlesex and Penistone",
      "chinks of light? no: a chink of light".replace(/chinks?/g, "gap"),
      "document the analysis",
      "flame retardant",
      "the raccoon is in the cocoon",
      "spice up the suspicious spaceship",
      "he'll be there, we'll see",
    ];
    for (const text of fine) expect(catches(text, "everything"), text).toBe(false);
  });

  it("'Never catch' wins", () => {
    expect(catches("bloody hell", "everything", ["bloody hell"])).toBe(false);
    expect(catches("bloody hell, bloody rain", "everything", ["bloody hell"])).toBe(true);
  });

  it("Twitch can take every word family friendly blocks: 2 to 500 characters, a * only at the end, none twice", () => {
    expect(new Set(STRONGEST_WORDS).size).toBe(STRONGEST_WORDS.length);
    for (const word of STRONGEST_WORDS) expect(/^[a-z ]{3,}\*?$/.test(word)).toBe(true);
  });
});

describe("covering (O-23)", () => {
  const list = swearWords("everything");
  it("puts four stars over the word, whatever its length, and leaves the rest", () => {
    expect(coverWords("that was bloody brilliant", list)).toBe(`that was ${COVER} brilliant`);
    expect(coverWords("damn, crap and DAMNED", list)).toBe("****, **** and ****");
    expect(coverWords("nothing here", list)).toBe("nothing here");
  });

  it("covers it in a command's reply with a link, and never goes round and round", () => {
    expect(coverWords("crap: https://example.com/a", list)).toBe("****: https://example.com/a");
    expect(coverWords("cr crap ap", list)).not.toContain("crap");
  });

  it("covers one that lies across pieces where it starts, keeps as many pieces, and covers a mentioned name whole", () => {
    expect(coverParts(["oh da", "m", "n, crap", " ok"], list)).toEqual(["oh ****", "", ", ****", " ok"]);
    expect(coverParts([], list)).toEqual([]);
    const clean = ["nothing ", "here"];
    expect(coverParts(clean, list)).toBe(clean);
    expect(coverParts([`@xx${strong}99 hi`, " damn"], list, namesList("strong"))).toEqual(["@**** hi", " ****"]);
  });

  it("finds the strongest inside a name, and the others only as words", () => {
    const names = namesList("strong");
    expect(findWords(`xx${strong}99`, names)).toHaveLength(1);
    expect(findWords(`Big${strong[0]!.toUpperCase()}${strong.slice(1)}er`, names)).toHaveLength(1);
    for (const name of ["Scunthorpe_Sam", "tin_can_tom", "Hancock99", "ClassicAssassin", "Butterfly"]) expect(findWords(name, names), name).toHaveLength(0);
  });
});

it("looks through a long message quickly, also one made to be slow", () => {
  const list = swearWords("everything");
  findWords("warm up", list);
  for (const text of ["a ".repeat(250), "a".repeat(500), "f.u.".repeat(125), "shi".repeat(160), "@$!".repeat(160), "5h1 ".repeat(125)]) {
    const start = performance.now();
    coverWords(text, list);
    expect(performance.now() - start, text.slice(0, 12)).toBeLessThan(250);
  }
});

describe("text made to be slow (SEC2-1)", () => {
  // Anybody in chat can send these, and everything in ShowSteward waits for the answer.
  const longest = 500;
  // A few milliseconds on a computer with nothing else to do; the rest of the tests run beside this one.
  const MOST_MS = 30;
  const made = (word: string): string[] => {
    const first = [...word][0] ?? "";
    const last = [...word].at(-1) ?? "";
    const held = first.repeat(3) + word.slice(1);
    return [
      held,
      word + last.repeat(2),
      held + last.repeat(2),
      word + word,
      first.repeat(4),
      first,
      [...word].join("."),
      `${word} `,
      [...word].map((l) => l.repeat(3)).join(""),
    ].map((piece) => `${piece.repeat(Math.ceil(longest / piece.length)).slice(0, longest - 1)}7`);
  };
  const shapes = ["lemol", "aaaa", "aaaaaa", "abab", "abba", "aabbaa", "alolal", "le*ol", "l*m*l", "le mol el"];

  const { unsure, except } = swearWords("everyday");
  const listed = [...swearWords("everything").words, ...STRONGEST_WORDS, ...(unsure?.beside ?? []), ...(except ?? [])];
  it.each([...new Set([...listed, ...shapes])].map((word, i) => [i, word] as const))(
    "word %i is looked for in no time, however the message is made",
    (_i, word) => {
      for (const text of made(word)) {
        const from = performance.now();
        findWords(text, { words: [word] });
        expect(performance.now() - from).toBeLessThan(100);
      }
    },
    5000,
  );

  it("the whole list at once, with signs of abuse and stars all through the message", () => {
    const list = swearWords("everyday");
    for (const word of list.unsure?.words ?? []) {
      for (const piece of [`${word} `, `you ${word} `, `you a ${word}. `, `${word[0]}*${word.slice(2)} `, `${word}* `, "you is a ", "you a a "]) {
        const text = piece.repeat(Math.ceil(longest / piece.length)).slice(0, longest);
        const from = performance.now();
        findWords(text, list);
        expect(performance.now() - from, piece).toBeLessThan(250);
      }
    }
  });

  // What a streamer blocks is anything at all, so these are the shapes of words and not a list of them.
  const pairs = (a: string, b: string, longestWord: number): string[] => {
    let last = [""];
    const all: string[] = [];
    for (let n = 1; n <= longestWord; n++) all.push(...(last = last.flatMap((word) => [word + a, word + b])));
    return all;
  };
  const ownWords = [
    ...pairs("a", "b", 5),
    ...pairs("i", "l", 4),
    ...pairs("a", "*", 6).filter((word) => word.includes("a*a")),
    ...["www.evil.com", "hmmm", "ewww", "aaabbbaaa", "*a*b*a*b*", "*aaa*", "aaa*bbb*", "s$s", "!!", "4", "a1a1a", "ééé"],
    ...["it is as it is now", "i i i i i i i i", "a a a a a a a", "as as as as as", "a b a b", "a* a* a* a*", "*a *a *a", "*a* *a* *a*", "aa aa aa b"],
    ...["ab".repeat(100), "a".repeat(200), "a b ".repeat(50).trim(), "i ".repeat(100).trim(), "a*".repeat(60)],
  ];
  const madeAgainst = (word: string): string[] => {
    const letters = [...word.replace(/[^\p{L}\p{N}]/gu, "")];
    const [first = "a"] = letters;
    const last = letters.at(-1) ?? "a";
    const pieces = [
      word.replace(/\*/g, ""),
      `${word.replace(/\*/g, "")} `,
      letters.join(""),
      `${letters.join("")}4 `,
      `@${letters.join("")} `,
      letters.join(" ") + " ",
      letters.join("."),
      letters.map((l) => l.repeat(3)).join(""),
      letters.map((l) => l.repeat(4)).join(" "),
      first,
      `${first} `,
      ...["!+!$@$", "4", "4 ", "4 4 4 4", "1! ", "a!", "a*", " ", ".", "aB", "\uFDFA"],
    ].filter((piece) => piece !== "");
    const nested = `${first} `.repeat(longest / 4) + `${last} `.repeat(longest / 4);
    return [...pieces.map((piece) => piece.repeat(Math.ceil(longest / piece.length))), nested].flatMap((text) =>
      ["", "z", "7"].map((end) => text.slice(0, longest - end.length) + end),
    );
  };
  const filters = (word: string): ChatFilterSettings => ({
    ...CHAT_FILTER_DEFAULTS,
    swearing: { ...CHAT_FILTER_DEFAULTS.swearing, never: [word] },
    links: { ...CHAT_FILTER_DEFAULTS.links, sites: [] },
  });
  const ways: Readonly<Record<string, (text: string, word: string) => unknown>> = {
    "the finder": (text, word) => findWords(text, { words: [word] }),
    "Read aloud": (text, word) => cleanUp(text, { leaveOutLinks: true, shortenRepeats: true, cutAt: longest, blockedWords: [word] }),
    "the cover": (text, word) => coverParts([text.slice(0, 200), text.slice(200)], { words: [word] }, { words: [word] }),
    "the filters": (text, word) => caughtBy(partsOf(text), filters(word)),
  };
  it.each(Object.keys(ways))(
    "no message takes more than a few milliseconds against any word a streamer can block: %s",
    (name) => {
      const slow: string[] = [];
      for (const word of new Set(ownWords)) {
        for (const text of new Set(madeAgainst(word))) {
          // The best of a few, so that a busy computer is not taken for a slow word.
          let best = Infinity;
          for (let turn = 0; turn < 8 && best > MOST_MS; turn++) {
            const from = performance.now();
            ways[name]?.(text, word);
            best = Math.min(best, performance.now() - from);
            if (best > 1000) break;
          }
          if (best > MOST_MS) slow.push(`${word.slice(0, 20)} in ${text.slice(0, 20)}: ${Math.round(best)} ms`);
        }
        if (slow.length > 5) break;
      }
      expect(slow).toEqual([]);
    },
    120_000,
  );

  it("still finds a word with three of a letter in a row, with stars in it, and in signs", () => {
    const found = (text: string, word: string): string[] => findWords(text, { words: [word] }).map(([from, to]) => text.slice(from, to));
    for (const text of ["www.evil.com", "wwwevilcom", "w w w e v i l c o m", "wwwevilcomwwwevilcom"]) expect(found(text, "www.evil.com"), text).toEqual([text]);
    expect(found("wwevilcom", "www.evil.com")).toEqual([]);
    expect(found("oh hmmm, hmmmmm and hmm", "hmmm")).toEqual(["hmmm", "hmmmmm"]);
    expect(found("xadarnbx darn_good", "*a*b*")).toEqual(["xadarnbx"]);
    expect(found("so !t !s now", "it is now")).toEqual(["!t !s now"]);
  });

  it("nothing is read of words put round words many times over, and everything that is left of a few", () => {
    expect(withoutBlockedWords("hello d d a r n a r n there", ["darn"]).replace(/\s+/g, " ")).toBe("hello there");
    expect(withoutBlockedWords(`hello ${"a ".repeat(100)}${"b ".repeat(100)}`, ["a b"])).toBe("");
  });

  it("still finds a word with a letter held, and one over and over", () => {
    const list = { words: ["lemol"] };
    for (const text of ["lemol", "lllemol", "lemolll", "llllemollll", "lemollemol", "lllemollllemolll", "l.e.m.o.l", "leeeemol"]) {
      expect(findWords(text, list), text).toEqual([[0, text.length]]);
    }
  });
});

describe("words that are ordinary ones too", () => {
  const list = { words: ["darn"], unsure: { words: ["heck"], beside: ["what the heck", "heck no"] }, starred: ["darn", "blast*", "*frick*"] };
  it("count beside a sign of abuse only, and only the word itself is covered", () => {
    for (const text of ["heck", "the heck family", "thank you. heck is here", "heck and back"]) expect(findWords(text, list), text).toEqual([]);
    expect(coverWords("what the heck is it", list)).toBe("what the **** is it");
    expect(coverWords("you heck", list)).toBe("you ****");
    expect(coverWords("he's such a big heck", list)).toBe("he's such a big ****");
    expect(coverWords("heck it, darn", list)).toBe("**** it, ****");
  });

  it("one star stands for one letter inside a word", () => {
    for (const text of ["d*rn", "da*n", "bl*st", "bla*ting", "xfr*ckx", "D*RN"]) expect(findWords(text, list), text).toEqual([[0, text.length]]);
    for (const text of ["d*n", "*arn", "dar*", "d**n", "d*rns", "a*b", "b*st", "2*3"]) expect(findWords(text, list), text).toEqual([]);
  });

  it("a phrase does not run over a full stop", () => {
    const phrase = { words: ["jump off"] };
    for (const text of ["jump off", "jump-off", "jump, off", "jump.off"]) expect(findWords(text, phrase), text).toHaveLength(1);
    for (const text of ["that was a jump. off to bed", "jump! off we go", "jump... off"]) expect(findWords(text, phrase), text).toEqual([]);
  });
});
