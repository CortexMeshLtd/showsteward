/**
 * Read aloud's text (decision record 40): S-31's clean-up as the streamer sees it in "Read as:",
 * and what the engine is given (numbers spelled out, names split, short pieces).
 */
import { describe, expect, it, vi } from "vitest";
import type { HelixRequest } from "../helix/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem } from "../settings/index.js";
import { createBlockedTerms } from "../blocked-terms/index.js";
import { firebotTtsToReadAloud } from "./firebot.js";
import { cleanUp, cutAtWord, pieces, prepareSpeech, type CleanUpOptions } from "./text.js";

const usual: CleanUpOptions = { leaveOutLinks: true, shortenRepeats: true, cutAt: 200, blockedWords: [] };

describe("read aloud clean-up (S-31)", () => {
  it("reads S-31's and S-13's examples as the mock-ups show them", () => {
    expect(cleanUp("soooooo good!! PogChamp PogChamp PogChamp PogChamp PogChamp check www.example.com/free", usual)).toBe(
      "soo good!! PogChamp PogChamp PogChamp check",
    );
    expect(cleanUp("alexplays says: that creeper had a plan all along, see https://clips.twitch.tv/AbcDef", usual)).toBe(
      "alexplays says: that creeper had a plan all along, see",
    );
  });

  it("leaves out links, blocked words (whole words, any case) and a cheer's cheermotes; each setting can be off", () => {
    expect(cleanUp("look clips.example.com and example.org/x now", usual)).toBe("look and now");
    expect(cleanUp("Darn it, DARN darned", { ...usual, blockedWords: ["darn"] })).toBe("it, darned");
    expect(cleanUp("Cheer100 great stream Kappa50", { ...usual, cheer: true })).toBe("great stream");
    expect(cleanUp("Cheer100 great stream", usual)).toBe("Cheer100 great stream");
    expect(cleanUp("see www.example.com", { ...usual, leaveOutLinks: false })).toBe("see www.example.com");
    expect(cleanUp("nooooo LULLULLULLUL", usual)).toBe("noo LULLULLUL");
    expect(cleanUp("nooooo", { ...usual, shortenRepeats: false })).toBe("nooooo");
    // Nothing worth saying is nothing.
    expect(cleanUp("!!! https://example.com ???", usual)).toBe("");
  });

  it("cuts a long message at the last whole word before the limit", () => {
    expect(cutAtWord("one two three four", 9)).toBe("one two");
    expect(cleanUp("one two, three four", { ...usual, cutAt: 20 })).toBe("one two, three four");
    expect(cleanUp("alpha beta gamma delta epsilon zeta", { ...usual, cutAt: 23 })).toBe("alpha beta gamma delta");
  });
});

describe("blocked words, however a viewer writes them (S-31 'Blocked words are never read')", () => {
  const blocked = (text: string, ...blockedWords: string[]) => {
    const options = { ...usual, blockedWords };
    const said = cleanUp(text, options);
    return { said, voice: prepareSpeech(said, blockedWords) };
  };

  it("leaves the word out of what is shown and of what the voice gets", () => {
    const disguised = [
      ...["da\u200Brn", "da\u00ADrn", "d\u2060arn", "da\u115Frn", "\u202Edarn"], // invisible characters
      ...["ｄａｒｎ", "𝓭𝓪𝓻𝓷", "dаrn", "dárn", "d̶a̶r̶n̶", "ᴅᴀʀɴ", "d4rn", "d@rn"], // look-alikes
    ];
    for (const trick of disguised) expect(blocked(`well ${trick} friend`, "darn"), trick).toEqual({ said: "well friend", voice: "well friend" });
    // Of these, a letter or two beside the word may stay.
    const tricks = [
      ...["darn_it", "DarnIt", "xDarn", "darn2", "2darn", "x_darn_x", "DaRn", "darndarn"], // joined
      ...["d a r n", "d  a r   n", "d.a.r.n", "d-a-r-n", "d_a_r_n", "da-rn", "d a rn", "d'arn", "daaaarn", "d🙂a🙂r🙂n"], // spread out
    ];
    for (const trick of tricks) {
      const { said, voice } = blocked(`well ${trick} friend`, "darn");
      for (const text of [said, voice]) {
        expect(text, trick).toMatch(/^well\b.*\bfriend$/);
        expect(text.replace(/[^\p{L}]/gu, "").toLowerCase(), trick).not.toMatch(/d[aа4@á]+rn/u);
      }
      expect(voice.split(" ").length, `${trick}: ${voice}`).toBeLessThanOrEqual(4);
    }
    expect(blocked("pixel_pete gave 5 bits", "pete").voice).toBe("pixel gave five bits");
    expect(blocked("a Bad_Word, a BadWord and a b a d w o r d", "bad word").said).toBe("a, a and a");
    // Taking one out never leaves another behind.
    expect(blocked("da darn rn d darn a r n ok", "darn").voice).toBe("da rn ok");
  });

  it("looks at the words the voice makes out of numbers, and shows what is left of them", () => {
    expect(blocked("it is 69 of them", "sixty nine")).toEqual({ said: "it is of them", voice: "it is of them" });
    expect(blocked("it is 69 of them", "69")).toEqual({ said: "it is of them", voice: "it is of them" });
  });

  it("leaves innocent words alone", () => {
    const innocent: [string, ...string[]][] = [
      ["he'll say we're classic assassins in Scunthorpe", "hell", "were", "ass", "cunt"],
      ["my pen is on an us map, go to the A55 or 455", "penis", "anus", "got", "ass"],
      ["a therapist is a good cocktail, dodo", "the rapist", "god", "cock", "do"],
      ["el año que viene", "ano"],
      ["it was well said, as soon as she sat", "ass", "wells"],
      ["darned good, darnit", "darn"],
    ];
    for (const [text, ...words] of innocent) expect(blocked(text, ...words).said).toBe(text);
  });
});

describe("blocked words: the channel's blocked terms on Twitch (S-31, decision records 34 and 40)", () => {
  it("leaves out a phrase and Twitch's * wildcard, and reads every page of the channel's terms, without expired ones", async () => {
    expect(cleanUp("darned good,  BAD   word here", { ...usual, blockedWords: ["darn*", "bad word"] })).toBe("good, here");
    expect(cleanUp("superdarn and darnit", { ...usual, blockedWords: ["*darn"] })).toBe("and darnit");
    expect(cleanUp("d4rned, darn_good stream", { ...usual, blockedWords: ["darn*"] })).toBe(", good stream");

    let now = Date.UTC(2026, 11, 19, 12);
    let channel: string | null = "1001";
    let permitted = false;
    const asked: HelixRequest[] = [];
    const pages: Record<string, unknown> = {
      first: { data: [{ text: "darn*" }, { text: "spoiler", expires_at: "2026-12-19T12:30:00Z" }], pagination: { cursor: "p2" } },
      p2: { data: [{ text: "the ending" }], pagination: {} },
    };
    const terms = createBlockedTerms({
      helix: {
        request: <T>(_slot: unknown, req: HelixRequest) => {
          asked.push(req);
          return Promise.resolve({ status: 200, body: pages[String(req.query?.after ?? "first")] as T });
        },
      },
      broadcasterId: () => channel,
      permitted: () => permitted,
      clock: { now: () => new Date(now) },
      logger: silentLogger,
    });
    // Without the permission nothing is asked and nothing is left out.
    await terms.refresh();
    expect(asked).toHaveLength(0);
    expect(terms.words()).toEqual([]);
    permitted = true;
    await terms.refresh();
    expect(asked.map((r) => [r.path, r.query?.moderator_id, r.query?.after, r.feature])).toEqual([
      ["moderation/blocked_terms", "1001", undefined, "blocked-terms"],
      ["moderation/blocked_terms", "1001", "p2", "blocked-terms"],
    ]);
    expect(terms.words()).toEqual(["darn*", "spoiler", "the ending"]);
    now += 60 * 60_000; // AutoMod's term for a while has run out
    expect(terms.words()).toEqual(["darn*", "the ending"]);
    channel = "2002"; // another channel's list never applies
    expect(terms.words()).toEqual([]);
  });

  it("applies the last list before Twitch answers, and asks again within seconds until it has", async () => {
    vi.useFakeTimers();
    try {
      const fs = createMemoryFileSystem();
      const store = { fs, dir: "/d", file: "/d/blocked-terms.json" };
      let down = false;
      let asked = 0;
      const make = () =>
        createBlockedTerms({
          helix: {
            request: <T>() => {
              asked++;
              return down ? Promise.reject(new Error("503")) : Promise.resolve({ status: 200, body: { data: [{ text: asked > 1 ? "new" : "darn" }] } as T });
            },
          },
          broadcasterId: () => "1001",
          permitted: () => true,
          clock: { now: () => new Date(0) },
          logger: silentLogger,
          store,
        });
      const stopFirst = make().start();
      await vi.advanceTimersByTimeAsync(0);
      stopFirst();

      down = true;
      const terms = make();
      const stop = terms.start();
      await vi.advanceTimersByTimeAsync(0);
      expect(terms.words()).toEqual(["darn"]);
      const before = asked;
      await vi.advanceTimersByTimeAsync(20_000);
      expect(asked - before).toBeGreaterThanOrEqual(3);
      down = false;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(terms.words()).toEqual(["new"]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("what the engine is given", () => {
  it("spells out numbers, times, ordinals, years and money, and reads names as words", () => {
    expect(prepareSpeech("pixel_pete says: that creeper had a plan all along, we're 3 hours in and it's 10:30pm!")).toBe(
      "pixel pete says: that creeper had a plan all along, we're three hours in and it's ten thirty p m!",
    );
    expect(prepareSpeech("PixelPete gave £5.50 on the 3rd of May 2026, pete2000 $20")).toBe(
      "Pixel Pete gave five pounds fifty pence on the third of May twenty twenty six, pete two thousand twenty dollars",
    );
    expect(prepareSpeech("1,500 bits")).toBe("one thousand five hundred bits");
    // Digit by digit from the digits written, however long (never "NaN").
    expect(prepareSpeech("123456789012345678901234")).toBe("one two three four five six seven eight nine zero ".repeat(2) + "one two three four");
    expect(prepareSpeech(`£${"9".repeat(400)}`)).not.toContain("undefined");
  });

  it("splits into sentences, and long sentences at commas", () => {
    const long = "and then a really long sentence follows here, with commas in it, which goes on and on and on, until it is far too long for one piece.";
    expect(pieces(`First one. Second one! ${long}`)).toEqual([
      "First one.",
      "Second one!",
      "and then a really long sentence follows here, with commas in it,",
      "which goes on and on and on, until it is far too long for one piece.",
    ]);
  });
});

describe("Firebot's !tts as a Read aloud step (for the importer)", () => {
  it("reads the message for Firebot's own !tts, and words with ShowSteward's variables otherwise", () => {
    expect(firebotTtsToReadAloud({ type: "firebot:tts", text: "$arg[all]" })).toMatchObject({ read: "message", text: "", voice: null });
    expect(firebotTtsToReadAloud({ type: "firebot:tts", text: "$username says $arg[all] $randomNumber[1,6]" })).toMatchObject({
      read: "words",
      text: "{user} says {input}",
    });
    expect(firebotTtsToReadAloud({ text: 42 })).toMatchObject({ read: "message" });
  });
});
