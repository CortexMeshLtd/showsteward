/**
 * The quote book (S-52, decision record 63): !quote's forms in chat with the real bus, an in-memory settings
 * store and the real word registry; the page's add, change, delete and Close the gaps; the CSV file.
 */
import { eventCatalogue, QUOTE_STARTING_SETTINGS, quoteDate, type QuoteSettings } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { CHAT_COMMAND_REFUSAL } from "../chat/index.js";
import { createCommandWords } from "../commands/index.js";
import { createEventBus, type Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { quotesArea, settingsImportArea, type Quote } from "../settings-import/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { quoteSettingsArea, readQuoteSettings } from "./area.js";
import { createQuotes, importedQuotes, quoteGaps, quotesCsv, quoteText, readQuoteRequest, showText } from "./quotes.js";

const DAY = 24 * 60 * 60_000;

async function setup(
  quotes: Quote[] = [],
  options: { rules?: Rule[]; random?: number; roles?: Record<string, string[]>; counterWord?: string; caught?: (text: string) => boolean } = {},
) {
  const time = createFakeTime();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [quotesArea, quoteSettingsArea, settingsImportArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  await settings.set(quotesArea, { ...settings.get(quotesArea), quotes });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const replies: { text: string; replyTo: string | null; rehearsal: boolean }[] = [];
  const notes: string[] = [];
  const files = new Map<string, string>();
  const words = createCommandWords({
    rules: () => options.rules ?? [],
    counters: () => (options.counterWord ? [{ id: "c1", name: "Quotes said", chat: { enabled: true, command: options.counterWord } }] : []) as never,
    quotes: () => {
      const s = settings.get(quoteSettingsArea);
      return s.on ? ["quote", ...s.aliases] : [];
    },
  });
  let game = "Minecraft";
  let channel: string | null = "1001";
  const channelWatchers = new Set<() => void>();
  const book = createQuotes({
    settings,
    bus,
    reply: (text, replyTo, rehearsal) => {
      replies.push({ text, replyTo, rehearsal });
      return Promise.resolve();
    },
    game: () => game,
    streamer: () => {
      const name = channel === "1001" ? "comedymonkey" : `streamer${channel}`;
      return channel === null ? null : { id: channel, login: name, displayName: name };
    },
    watchChannel: (listener) => {
      channelWatchers.add(listener);
      return () => channelWatchers.delete(listener);
    },
    rolesOf: (userId) => options.roles?.[userId] ?? [],
    words,
    ...(options.caught ? { caught: options.caught } : {}),
    note: (line) => notes.push(line.words.map((w) => (typeof w === "string" ? w : w[0])).join("")),
    writeFile: (path, text) => {
      files.set(path, text);
      return Promise.resolve();
    },
    random: () => options.random ?? 0,
    clock: time.clock,
    logger: silentLogger,
  });
  const stop = book.start();
  let n = 0;
  const type = async (who: string, roles: string[], argsText: string, more: { command?: string; rehearsal?: boolean; test?: boolean } = {}) => {
    n += 1;
    const result = bus.publish(
      {
        type: "chat.command",
        source: "twitch",
        payload: {
          messageId: `m${n}`,
          user: { id: `id-${who}`, login: who.toLowerCase(), displayName: who, roles },
          command: more.command ?? "quote",
          args: argsText.split(" ").filter(Boolean),
          argsText,
        },
      },
      { test: more.test === true, ...(more.rehearsal ? { rehearsal: true } : {}) },
    );
    expect(result.ok).toBe(true);
    await time.settle();
  };
  const said = (): string[] => replies.map((r) => r.text);
  /** Another channel signs in (or, with null, everyone signs out). */
  const signIn = async (id: string | null) => {
    channel = id;
    for (const listener of [...channelWatchers]) listener();
    await time.settle();
  };
  return { time, settings, book, replies, said, notes, files, stop, type, signIn, setGame: (g: string) => (game = g) };
}

const quote = (id: number, text: string, by: string, more: Partial<Quote> = {}): Quote => ({
  id,
  text,
  by,
  addedBy: "PixelWarden",
  game: "Minecraft",
  at: new Date(2026, 11, 21, 20, 41).getTime(),
  ...more,
});

describe("what follows !quote", () => {
  it("reads each form, the @name straight after add, and leaves out an add with no words", () => {
    expect(readQuoteRequest("")).toEqual({ kind: "random" });
    expect(readQuoteRequest("  17 ")).toEqual({ kind: "number", number: 17 });
    expect(readQuoteRequest("#17")).toEqual({ kind: "number", number: 17 });
    expect(readQuoteRequest("LAST")).toEqual({ kind: "last" });
    expect(readQuoteRequest("castle")).toEqual({ kind: "find", words: "castle" });
    expect(readQuoteRequest("addition")).toEqual({ kind: "find", words: "addition" });
    expect(readQuoteRequest("add @mossy_owl The moat is decorative.")).toEqual({ kind: "add", by: "mossy_owl", text: "The moat is decorative." });
    expect(readQuoteRequest("add @mossy_owl: the moat")).toEqual({ kind: "add", by: "mossy_owl", text: "the moat" });
    expect(readQuoteRequest("add Tea first.   Then the boss.")).toEqual({ kind: "add", by: null, text: "Tea first. Then the boss." });
    // The replies put their own quotation marks round the words.
    expect(readQuoteRequest('add @mossy_owl "The moat is decorative."')).toEqual({ kind: "add", by: "mossy_owl", text: "The moat is decorative." });
    expect(quoteText("“Tea first.”")).toBe("Tea first.");
    expect(quoteText('"Tea" then "the boss"')).toBe('"Tea" then "the boss"');
    // Somebody's name with nothing they said, and "add" alone, add nothing.
    expect(readQuoteRequest("add @mossy_owl")).toBeNull();
    expect(readQuoteRequest("add")).toBeNull();
    // An @ that is not a Twitch name is part of the words.
    expect(readQuoteRequest("add @@ wow")).toEqual({ kind: "add", by: null, text: "@@ wow" });
  });
});

describe("!quote in chat", () => {
  it("adds with the next number for VIPs, mods and you, with the category and the date; ignores anyone else", async () => {
    const { book, said, notes, type, time } = await setup([
      quote(1, "Tea first. Then the boss.", "alexplays"),
      quote(212, "Nobody touch the redstone.", "Rookwood"),
    ]);
    await type("new_neighbour", [], "add lol");
    expect(said()).toEqual([]); // no reply, so chat isn't flooded
    expect(book.state().count).toBe(2);

    await type("alexplays", ["vip"], "add @mossy_owl The moat is decorative.");
    expect(said()).toEqual(['Quote #213 added: "The moat is decorative." said mossy_owl']);
    expect(book.list({ find: "moat", order: "number", limit: 10 }).quotes[0]).toEqual({
      id: 213,
      text: "The moat is decorative.",
      by: "mossy_owl",
      addedBy: "alexplays",
      game: "Minecraft",
      at: time.clock.now().getTime(),
    });
    expect(notes).toEqual(["alexplays added quote 213 · in chat"]);

    // No @name: it was said by the streamer. Adding never waits.
    await type("PixelWarden", ["moderator"], "add Ever so slightly on fire.");
    await type("comedymonkey", ["broadcaster"], "add I meant to do that.");
    expect(said().slice(1)).toEqual([
      'Quote #214 added: "Ever so slightly on fire." said comedymonkey',
      'Quote #215 added: "I meant to do that." said comedymonkey',
    ]);
  });

  it("brings quotes up by number, word, name and last, waits between them, and says when there is none", async () => {
    const at = new Date(2026, 0, 20, 21, 0).getTime();
    const { said, type, time } = await setup([
      quote(14, "Tea first. Then the boss.", "alexplays", { game: "Just Chatting", at }),
      quote(17, "The castle is load-bearing.", "mossy_owl"),
      quote(20, "Nobody touch the redstone.", "Rookwood"),
    ]);
    await type("tin_can_tom", [], "14");
    expect(said()).toEqual(['#14: "Tea first. Then the boss." said alexplays, playing Just Chatting, 20 Jan 2026']);
    // Within the 10-second wait, for everyone: no reply.
    await type("mossy_owl", [], "17");
    expect(said()).toHaveLength(1);
    await time.advance(10_000);
    await type("mossy_owl", [], "15");
    expect(said().at(-1)).toBe("There's no quote #15.");
    await time.advance(10_000);
    await type("mossy_owl", [], "CASTLE");
    expect(said().at(-1)).toBe(`#17: "The castle is load-bearing." said mossy_owl, playing Minecraft, ${quoteDate(quote(1, "", "").at)}`);
    await time.advance(10_000);
    await type("mossy_owl", [], "@rookwood");
    expect(said().at(-1)).toMatch(/^#20: "Nobody touch the redstone\." said Rookwood/);
    await time.advance(10_000);
    await type("mossy_owl", [], "dragon");
    expect(said().at(-1)).toBe('No quote has "dragon" in it.');
    await time.advance(10_000);
    await type("mossy_owl", [], "last");
    expect(said().at(-1)).toMatch(/^#20: /);
  });

  it("picks at random, says the book is empty, and leaves out what a quote doesn't have", async () => {
    const empty = await setup();
    await empty.type("mossy_owl", [], "");
    expect(empty.said()).toEqual(["There are no quotes yet."]);

    const some = await setup([quote(1, "One.", "a"), quote(2, "Two.", "", { game: "", at: null }), quote(3, "Three.", "c")], { random: 0.5 });
    await some.type("mossy_owl", [], "");
    expect(some.said()).toEqual(['#2: "Two."']);
  });

  it("cuts a long reply to Twitch's 500 characters with …", async () => {
    const long = "word ".repeat(99).trim();
    const { said, type } = await setup([quote(1, long, "alexplays")]);
    await type("mossy_owl", [], "1");
    expect(said()[0]!.length).toBe(500);
    expect(said()[0]!.endsWith("…")).toBe(true);
  });

  it("answers to its other names, stands aside for the streamer's own !quote, and does nothing while off or for a test", async () => {
    const rule = { id: "r1", name: "!quote", kind: "command", enabled: true, triggers: [{ command: { name: "quote", aliases: [] } }] } as unknown as Rule;
    const mine = await setup([quote(1, "One.", "a")], { rules: [rule] });
    await mine.type("mossy_owl", [], "1");
    expect(mine.said()).toEqual([]);
    await mine.type("mossy_owl", [], "1", { command: "quotes" });
    expect(mine.said()).toEqual(['#1: "One." said a, playing Minecraft, 21 Dec 2026']);

    const off = await setup([quote(1, "One.", "a")]);
    await off.type("mossy_owl", [], "1", { test: true });
    expect(off.said()).toEqual([]);
    expect((await off.book.saveSettings({ ...QUOTE_STARTING_SETTINGS, on: false })).ok).toBe(true);
    await off.type("mossy_owl", [], "1");
    expect(off.said()).toEqual([]);
    expect(off.book.commands()).toEqual([]);
  });

  it("stands aside on !quotes, the word it starts with, when a counter has it (QUOTE5-4: both answered)", async () => {
    const { said, type } = await setup([quote(1, "One.", "a")], { counterWord: "quotes" });
    await type("mossy_owl", [], "1", { command: "quotes" });
    expect(said()).toEqual([]);
    await type("mossy_owl", [], "1");
    expect(said()).toEqual(['#1: "One." said a, playing Minecraft, 21 Dec 2026']);
  });

  it("doesn't keep a quote a chat filter would catch, and says so in Activity (QUOTE5-3: ShowSteward repeated it later)", async () => {
    const { book, said, notes, type } = await setup([], { caught: (text) => text.includes("example.com") });
    await type("alexplays", ["vip"], "add Visit example.com now");
    expect(book.state().count).toBe(0);
    expect(said()).toEqual([]);
    expect(notes).toEqual(["alexplays's quote was not added: a chat filter would catch it · in chat"]);
    await type("alexplays", ["vip"], "add A clean one.");
    expect(book.state().count).toBe(1);
  });

  it("answers a pretend viewer's add as it would be, and keeps nothing (D-47)", async () => {
    const { book, replies, notes, type } = await setup([quote(5, "Five.", "a")]);
    await type("alexplays", ["vip"], "add The moat is decorative.", { rehearsal: true });
    expect(replies).toEqual([{ text: 'Quote #6 added: "The moat is decorative." said comedymonkey', replyTo: "m1", rehearsal: true }]);
    expect(book.state().count).toBe(1);
    expect(notes).toEqual([]);
  });
});

describe("the quote book's page", () => {
  it("adds by hand, changes only what is sent, deletes leaving a gap, and closes the gaps", async () => {
    const { book, notes } = await setup([quote(1, "One.", "a"), quote(2, "Two.", "b"), quote(4, "Four.", "d")]);
    expect(book.state()).toMatchObject({ count: 3, lowest: 1, highest: 4, next: 5, gaps: [3], gapCount: 1 });

    const added = await book.add({ text: "  The castle is   load-bearing. ", by: "mossy_owl", game: "Minecraft", at: 1_000 });
    expect(added).toMatchObject({ ok: true, id: 5 });
    expect(book.list({ find: "", order: "number", limit: 10 }).quotes.at(-1)).toEqual({
      id: 5,
      text: "The castle is load-bearing.",
      by: "mossy_owl",
      addedBy: "comedymonkey",
      game: "Minecraft",
      at: 1_000,
    });
    expect(notes).toEqual(["You added quote 5"]);
    expect(await book.add({ text: "  ", by: "", game: "", at: null })).toMatchObject({ ok: false, reason: "A quote needs its words." });

    // Only the words change; the number, who said it and who added it stay.
    expect(await book.edit({ id: 2, text: "Two, changed." })).toMatchObject({ ok: true, id: 2 });
    expect(book.list({ find: "changed", order: "number", limit: 10 }).quotes).toEqual([quote(2, "Two, changed.", "b")]);
    expect(await book.edit({ id: 9, by: "x" })).toMatchObject({ ok: false });

    // Deleting the highest leaves its number free; deleting one in the middle leaves a gap.
    expect(await book.remove(2)).toMatchObject({ ok: true });
    expect(notes.at(-1)).toBe("You deleted quote 2");
    expect(book.state()).toMatchObject({ count: 3, gaps: [2, 3], gapCount: 2, next: 6 });

    expect(await book.closeGaps()).toMatchObject({ ok: true });
    expect(book.list({ find: "", order: "number", limit: 10 }).quotes.map((q) => [q.id, q.text])).toEqual([
      [1, "One."],
      [2, "Four."],
      [3, "The castle is load-bearing."],
    ]);
    expect(await book.closeGaps()).toMatchObject({ ok: false, reason: "There are no gaps to close." });
  });

  it("finds by words, name or game, and sorts as asked", async () => {
    const { book } = await setup([
      quote(1, "Alpha.", "zed", { at: 3 * DAY }),
      quote(2, "Beta castle.", "Amy", { at: DAY, game: "Stardew Valley" }),
      quote(3, "Gamma.", "bob", { at: 2 * DAY }),
    ]);
    const ids = (order: "newest" | "oldest" | "number" | "by", find = "") => book.list({ find, order, limit: 10 }).quotes.map((q) => q.id);
    expect(ids("newest")).toEqual([1, 3, 2]);
    expect(ids("oldest")).toEqual([2, 3, 1]);
    expect(ids("number")).toEqual([1, 2, 3]);
    expect(ids("by")).toEqual([2, 3, 1]);
    expect(ids("number", "CASTLE")).toEqual([2]);
    expect(ids("number", "amy")).toEqual([2]);
    expect(ids("number", "stardew")).toEqual([2]);
    expect(book.list({ find: "", order: "number", limit: 2 })).toMatchObject({ found: 3, quotes: [{ id: 1 }, { id: 2 }] });
  });

  it("saves the settings, refuses another name that is taken or a reply Twitch would treat as a command", async () => {
    const { book, settings } = await setup();
    const next: QuoteSettings = { ...QUOTE_STARTING_SETTINGS, addBy: "moderators", waitSeconds: 30, aliases: ["quotes", "q"] };
    expect(await book.saveSettings(next)).toMatchObject({ ok: true });
    expect(settings.get(quoteSettingsArea)).toEqual(next);
    expect(await book.saveSettings({ ...next, replies: { ...next.replies, added: "/ban {user}" } })).toMatchObject({
      ok: false,
      reason: CHAT_COMMAND_REFUSAL,
    });
    expect(await book.saveSettings({ ...next, replies: { ...next.replies, show: " " } })).toMatchObject({ ok: false });
    expect(await book.saveSettings({ ...next, waitSeconds: -1 })).toMatchObject({ ok: false });
  });

  it("refuses another name a command already has", async () => {
    const rule = { id: "r1", name: "!q", kind: "command", enabled: true, triggers: [{ command: { name: "q", aliases: [] } }] } as unknown as Rule;
    const { book } = await setup([], { rules: [rule] });
    expect(await book.saveSettings({ ...QUOTE_STARTING_SETTINGS, aliases: ["quotes", "q"] })).toMatchObject({
      ok: false,
      reason: "!q is already used by the command !q.",
    });
  });

  it("saves every quote as CSV with the six columns, quoting commas and defusing formulas", async () => {
    const { book, files } = await setup([quote(2, 'She said "hi", then left', "a, b"), quote(1, "=HYPERLINK(1)", "@x", { at: null, game: "" })]);
    expect(await book.saveCsv("C:/q.csv")).toEqual({ count: 2 });
    expect(files.get("C:/q.csv")).toBe(
      "\uFEFFNumber,Words,Who said it,Game,Date,Added by\r\n" +
        "1,'=HYPERLINK(1),'@x,,,PixelWarden\r\n" +
        `2,"She said ""hi"", then left","a, b",Minecraft,21 Dec 2026,PixelWarden\r\n`,
    );
    expect(quotesCsv([])).toBe("\uFEFFNumber,Words,Who said it,Game,Date,Added by\r\n");
  });
});

describe("the parts", () => {
  it("names the gaps up to twenty, and counts them all", () => {
    expect(quoteGaps([{ id: 1 }, { id: 2 }])).toEqual({ gaps: [], gapCount: 0 });
    expect(quoteGaps([{ id: 3 }, { id: 30 }])).toEqual({ gaps: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21], gapCount: 28 });
  });

  it("fills in the reply the streamer wrote as written", () => {
    expect(showText("{words} ({by})", quote(1, "One.", "", { game: "" }), { user: "x" })).toBe("One. ()");
  });

  it("reads the banner from the last import while it is still in", () => {
    const record = {
      source: "firebot",
      at: 5,
      lines: [{ kind: "quotes", title: "1,212 quotes", detail: "With their numbers" }],
      undone: false,
      undo: { quotesBefore: [] },
    } as unknown as Parameters<typeof importedQuotes>[0];
    expect(importedQuotes(record)).toEqual({ source: "firebot", at: 5, count: 1212, kept: true });
    expect(importedQuotes({ ...record!, undone: true })).toBeNull();
    expect(importedQuotes(null)).toBeNull();
  });

  it("reads stored settings field by field, keeping the drawn ones for what can't be used", () => {
    expect(readQuoteSettings(undefined)).toEqual(QUOTE_STARTING_SETTINGS);
    expect(
      readQuoteSettings({ on: false, addBy: "admins", waitSeconds: 90, aliases: ["!Quotes", "quote", "bad word"], replies: { empty: "Nothing yet." } }),
    ).toEqual({
      ...QUOTE_STARTING_SETTINGS,
      on: false,
      waitSeconds: 90,
      aliases: ["quotes"],
      replies: { ...QUOTE_STARTING_SETTINGS.replies, empty: "Nothing yet." },
    });
  });
});

describe("each channel's quote book (lesson 41)", () => {
  it("gives the quotes kept before to the first channel, keeps each channel's apart, and shows each its own on switching back", async () => {
    const { book, settings, type, said, signIn } = await setup([quote(1, "Tea first.", "alexplays")]);
    // The book from before goes with the channel signed in when ShowSteward starts, and is saved as its.
    expect(settings.get(quotesArea)).toMatchObject({ channel: "1001", fromBefore: "1001", elsewhere: [] });
    expect(book.state()).toMatchObject({ count: 1, channel: "signed-in" });

    // Another channel: an empty book of its own, and chat there adds to it.
    await signIn("2002");
    expect(book.state()).toMatchObject({ count: 0, channel: "signed-in" });
    await type("streamer2002", ["broadcaster"], "add Second channel's first.");
    expect(said().at(-1)).toBe('Quote #1 added: "Second channel\'s first." said streamer2002');
    expect(settings.get(quotesArea)).toMatchObject({ channel: "2002", elsewhere: [{ channel: "1001", held: [{ id: 1, text: "Tea first." }] }] });

    // Back again: the first channel's book, untouched, and the second's put aside.
    await signIn("1001");
    expect(book.list({ find: "", order: "number", limit: 10 }).quotes.map((q) => q.text)).toEqual(["Tea first."]);
    expect(settings.get(quotesArea).elsewhere).toEqual([{ channel: "2002", held: [expect.objectContaining({ text: "Second channel's first." })] }]);

    // Nobody signed in: the last channel's book stays, and the page says whose it is.
    await signIn(null);
    expect(book.state()).toMatchObject({ count: 1, channel: "last" });
  });

  it("says when no channel has taken the book yet, and the banner goes with the book the import went into", async () => {
    const { book, settings, signIn } = await setup();
    await signIn(null);
    await settings.set(quotesArea, { quotes: [quote(1, "One.", "a")], channel: null, fromBefore: null, elsewhere: [] });
    expect(book.state()).toMatchObject({ count: 1, channel: "none" });

    const record = {
      source: "firebot",
      at: 5,
      lines: [{ kind: "quotes", title: "2 quotes", detail: "With their numbers" }],
      undone: false,
      undo: { quotesBefore: [] },
    } as unknown as NonNullable<Parameters<typeof importedQuotes>[0]>;
    const shown = { source: "firebot", at: 5, count: 2, kept: true };
    // Brought across while a channel was signed in: only over that channel's book.
    expect(importedQuotes({ ...record, channel: "1001" }, { channel: "1001", fromBefore: null })).toEqual(shown);
    expect(importedQuotes({ ...record, channel: "1001" }, { channel: "2002", fromBefore: "1001" })).toBeNull();
    // From before books were per channel: over the book the first channel took, and over one nobody has taken yet.
    expect(importedQuotes(record, { channel: "1001", fromBefore: "1001" })).toEqual(shown);
    expect(importedQuotes(record, { channel: "2002", fromBefore: "1001" })).toBeNull();
    expect(importedQuotes(record, { channel: null, fromBefore: null })).toEqual(shown);
  });
});

describe("Or anyone with a role (S-52)", () => {
  it("lets anyone with a chosen role add as well as the level, and taking the role out leaves the level alone", async () => {
    const { book, said, type, settings } = await setup([], { roles: { "id-friendly_fern": ["friend"], "id-stranger": ["regular"] } });
    expect(await book.saveSettings({ ...QUOTE_STARTING_SETTINGS, addBy: "moderators", addRoles: ["friend", "friend"] })).toMatchObject({ ok: true });
    expect(settings.get(quoteSettingsArea).addRoles).toEqual(["friend"]);
    expect(book.usesRole("friend")).toBe(true);
    expect(book.usesRole("regular")).toBe(false);

    await type("friendly_fern", [], "add Friends can add.");
    await type("stranger", [], "add Strangers can't.");
    await type("PixelWarden", ["moderator"], "add Mods still can.");
    expect(said()).toEqual(['Quote #1 added: "Friends can add." said comedymonkey', 'Quote #2 added: "Mods still can." said comedymonkey']);

    // The role is deleted on Viewers: it comes off who can add quotes, and only the level is left.
    await book.dropRole("friend");
    expect(settings.get(quoteSettingsArea)).toMatchObject({ addBy: "moderators", addRoles: [] });
    await type("friendly_fern", [], "add Not any more.");
    expect(book.state().count).toBe(2);
  });
});
