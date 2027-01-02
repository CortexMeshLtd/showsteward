/**
 * The quote book (S-52, decision record 63): the gaps counted, damaged settings, and each channel's quotes kept apart.
 * What chat and the page do is in tests/features.
 */
import { eventCatalogue, QUOTE_STARTING_SETTINGS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createCommandWords } from "../commands/index.js";
import { createEventBus, type Rule } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { quotesArea, settingsImportArea, type Quote } from "../settings-import/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { quoteSettingsArea, readQuoteSettings } from "./area.js";
import { createQuotes, quoteGaps, readQuoteRequest } from "./quotes.js";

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
  it.each([
    ["#17", { kind: "number", number: 17 }],
    ["LAST", { kind: "last" }],
    ["addition", { kind: "find", words: "addition" }],
    ["add @mossy_owl: the moat", { kind: "add", by: "mossy_owl", text: "the moat" }],
    // The replies put their own quotation marks round the words; the ones inside are kept.
    ['add "Tea first."', { kind: "add", by: null, text: "Tea first." }],
    ['add "Tea" then "the boss"', { kind: "add", by: null, text: '"Tea" then "the boss"' }],
    // Nothing was said, so nothing is added.
    ["add @mossy_owl", null],
    ["add", null],
  ])("%s", (typed, read) => {
    expect(readQuoteRequest(typed)).toEqual(read);
  });
});

describe("the book", () => {
  it("an edit changes only what was sent, a quote needs words, and any of them may come up", async () => {
    const { book, said, type } = await setup([quote(1, "One.", "a"), quote(2, "Two.", "b")], { random: 0.9 });
    expect(await book.add({ text: "  ", by: "", game: "", at: null })).toMatchObject({ ok: false });
    await book.edit({ id: 2, text: "Two, changed." });
    expect(book.list({ find: "changed", order: "number", limit: 10 }).quotes).toEqual([quote(2, "Two, changed.", "b")]);
    await type("mossy_owl", [], "");
    expect(said()).toEqual([expect.stringMatching(/^#2:/)]);
  });

  it("choosing a role lets its people add as well as the mods, and nobody else; a test adds nothing", async () => {
    const { book, type } = await setup([], { roles: { "id-fern": ["friend"] } });
    await book.saveSettings({ ...QUOTE_STARTING_SETTINGS, addBy: "moderators", addRoles: ["friend"] });
    await type("fern", [], "add One.");
    await type("PixelWarden", ["moderator"], "add Two.");
    await type("stranger", [], "add Three.");
    await type("PixelWarden", ["moderator"], "add Four.", { test: true });
    expect(book.state().count).toBe(2);
  });
});

describe("the parts", () => {
  it("names the gaps up to twenty, and counts them all", () => {
    expect(quoteGaps([{ id: 1 }, { id: 2 }])).toEqual({ gaps: [], gapCount: 0 });
    expect(quoteGaps([{ id: 3 }, { id: 30 }])).toEqual({ gaps: [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21], gapCount: 28 });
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
});
