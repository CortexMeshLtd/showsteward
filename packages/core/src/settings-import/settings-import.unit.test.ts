/** The importer's pure parts: Firebot's files and variables, V1's allow-list, and the check list with its name clashes. */
import { describe, expect, it } from "vitest";
import { firebotAlerts, firebotCommands, firebotQuotesFromCsv, firebotTimers, readSetupFile, translateVariables, withBalances } from "./firebot.js";
import { emptyIncoming, type IncomingCommand } from "./model.js";
import { buildPlan, type Existing } from "./plan.js";
import { readV1File, v1Incoming } from "./v1.js";

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const chat = (message: string) => ({ list: [{ type: "firebot:chat", message }] });

describe("Firebot's files", () => {
  it("reads each viewer's points as the viewer export gives them, and as a number alone", () => {
    const coins = {
      key: "points:0",
      sourceId: "c",
      name: "Coins",
      earn: { amount: 5, everyMinutes: 5 },
      balances: null,
      theirs: "",
      outcome: "same" as const,
      why: [],
    };
    const viewer = (id: string, held: unknown) => ({ _id: id, username: `v${id}`, displayName: `V${id}`, currency: { c: held } });
    const [read] = withBalances([coins], [viewer("1", { id: "c", name: "Coins", amount: 250 }), viewer("2", 40), viewer("3", { id: "c", amount: 0 })]);
    expect(read?.balances?.map((b) => [b.userId, b.points])).toEqual([
      ["1", 250],
      ["2", 40],
    ]);
  });

  it("translates variables, and names the ones that can't come across", () => {
    expect(translateVariables("$user hugs $arg[1] {not a variable}", "command")).toMatchObject({
      text: "{user} hugs {1} {{not a variable}}",
      unknown: [],
    });
    expect(translateVariables("$arg[all]", "command").text).toBe("{input}");
    expect(translateVariables("Deaths: $counter[Deaths]", "command", new Map([["deaths", "deaths"]])).text).toBe("Deaths: {counter_deaths}");
    const quote = translateVariables("$quote", "command");
    expect(quote.unknown).toEqual(["$quote"]);
    expect(quote.reason).toMatch(/quote/);
  });

  it("tells a Setup file from a backup, a damaged file and a newer layout", () => {
    expect(readSetupFile(new Uint8Array([0x50, 0x4b, 3, 4]), "backup.zip")).toMatchObject({ ok: false, problem: { code: "not-setup" } });
    expect(readSetupFile(bytes("{ not json"), "a.firebotsetup")).toMatchObject({ ok: false, problem: { code: "damaged" } });
    expect(readSetupFile(bytes(JSON.stringify({ components: { commands: { a: 1 } } })), "a.firebotsetup")).toMatchObject({
      ok: false,
      problem: { code: "newer" },
    });
    expect(readSetupFile(bytes(JSON.stringify({ components: { commands: [] } })), "a.firebotsetup").ok).toBe(true);
  });

  it("never opens a command to more people than Firebot did, whatever kind of limit it had (CORE-4)", () => {
    const read = (restrictions: unknown[], more: object = {}) => {
      const [c] = firebotCommands({ commands: [{ trigger: "!x", effects: chat("hi"), restrictionData: { restrictions, ...more } }] }, new Map(), new Map());
      return c?.outcome === "cant" ? "cant" : `${c?.permission}${c?.widened ? " widened" : ""}${c?.liveOnly ? " live" : ""}`;
    };
    const roles = (...roleIds: string[]) => ({ type: "firebot:permissions", mode: "roles", roleIds });
    expect(read([])).toBe("everyone");
    expect(read([{ type: "firebot:permissions", mode: "viewer", username: "mossy" }])).toBe("cant");
    expect(read([{ type: "firebot:permissions", mode: "ranks", ranks: ["gold"] }])).toBe("cant");
    expect(read([roles()])).toBe("cant");
    expect(read([roles("tier3")])).toBe("moderators widened");
    expect(read([roles("tier1", "tier2", "tier3")])).toBe("subscribers");
    // Both must pass, whichever comes first.
    expect(read([roles("mod"), roles("sub")])).toBe("moderators");
    expect(read([roles("sub"), roles("mod")])).toBe("moderators");
    expect(read([roles("mod"), roles("sub")], { mode: "any" })).toBe("cant");
    expect(read([roles("mod")], { mode: "none" })).toBe("cant");
    expect(read([roles("mod")], { mode: "any" })).toBe("moderators");
    expect(read([{ type: "firebot:only-when-live" }])).toBe("everyone live");
    expect(read([{ type: "firebot:livestream" }])).toBe("everyone live");
    expect(read([{ type: "firebot:activeChatUsers" }])).toBe("cant");
    // Turned round as a whole: "not mods" is not "mods".
    expect(read([roles("mod")], { invertCondition: true })).toBe("cant");
  });

  it("brings commands across without making any more open, and says why each one changes or can't", () => {
    const roles = new Map([["regs", "Regulars"]]);
    const [lurk, regular, mods, system, tts, raid, long, tooLong] = firebotCommands(
      {
        commands: [
          { trigger: "!lurk", effects: chat("$user is lurking") },
          { trigger: "!regular", effects: chat("hi"), restrictionData: { restrictions: [{ type: "firebot:permissions", mode: "roles", roleIds: ["regs"] }] } },
          {
            trigger: "!mods",
            effects: chat("hi"),
            restrictionData: { restrictions: [{ type: "firebot:permissions", mode: "roles", roleIds: ["mod", "regs"] }] },
          },
          { trigger: "!followage", type: "system", effects: chat("x") },
          { trigger: "!tts", effects: { list: [{ type: "firebot:tts" }] } },
          { trigger: "!raidcall", effects: { list: [{ type: "firebot:chat", message: "Raid!" }, { type: "firebot:discord-webhook" }] } },
          { trigger: "!rules", effects: chat("r ".repeat(306)) },
          { trigger: "!essay", effects: chat("e ".repeat(800)) },
        ],
      },
      roles,
      new Map(),
    );
    expect(lurk).toMatchObject({ outcome: "changed", reply: "{user} is lurking", permission: "everyone" });
    expect(regular).toMatchObject({ outcome: "changed", permission: "moderators", widened: true });
    expect(mods).toMatchObject({ permission: "moderators", widened: false });
    expect(system?.outcome).toBe("cant");
    // Firebot's own !tts ($arg[all], or no text) reads what the viewer typed (decision record 40).
    expect(tts).toMatchObject({
      outcome: "changed",
      reply: "",
      readAloud: { read: "message", voice: null },
      why: ["It gets a Read aloud step in your default voice. Firebot's own voice settings don't come across."],
    });
    expect(raid?.why.join(" ")).toMatch(/Discord.*left out/);
    expect(long?.why.join(" ")).toMatch(/sent as 2 messages/);
    expect(tooLong?.outcome).toBe("cant");
  });

  it("waits for a chat line where Firebot posted to an empty room, and reads the quotes CSV", () => {
    const [socials] = firebotTimers({ timers: [{ name: "Socials", interval: 2700, requiredChatLines: 0, effects: chat("Follow me") }] });
    expect(socials).toMatchObject({ intervalMinutes: 45, minChatLines: 1, outcome: "changed" });
    const csv = firebotQuotesFromCsv(
      bytes('ID,Text,Originator,Creator,Category,Created\n17,"Never, ever ""again""",Mossy,mod,Elden Ring,2026-01-02\n'),
      "q.csv",
    );
    expect(csv).toMatchObject({ ok: true, quotes: [{ id: 17, text: 'Never, ever "again"', by: "Mossy", game: "Elden Ring" }] });
    expect(firebotQuotesFromCsv(bytes("a,b\n1,2"), "other.csv")).toMatchObject({ ok: false, problem: { code: "not-setup" } });
  });
});

describe("Intermission V1's file", () => {
  it("keeps only the allowed fields: tokens, keys and secrets never get past the reader", () => {
    const file = {
      token: "oauth:SECRET-A",
      clientSecret: "SECRET-B",
      kofi: { token: "SECRET-C" },
      commands: { who: "mods", cooldown: 20, off: ["rip"], reminderText: "type !commands", apiKey: "SECRET-D" },
      kofiAnnounce: { text: "", minutes: 30, token: "SECRET-E" },
      playSound: false,
    };
    const read = readV1File(bytes(JSON.stringify(file)), "config.json");
    expect(JSON.stringify(read)).not.toMatch(/SECRET/);
    const incoming = v1Incoming(read, { commands: true, alerts: true, messages: true, places: true }, null);
    expect(JSON.stringify(incoming)).not.toMatch(/SECRET/);
    expect(incoming.commands).toHaveLength(20);
    // No videos found: each comes switched off, with no animation. V1's shared wait is the shared wait, not each one's.
    expect(incoming.commands.every((c) => !c.enabled && c.permission === "moderators" && c.cooldownSeconds === 0 && !c.video)).toBe(true);
    expect(incoming.v1?.waits).toEqual({ any: 20, each: 60 });
    expect(incoming.v1?.who).toMatch(/^Only mods could use them in V1/);
    expect(incoming.timed.map((t) => [t.name, t.outcome])).toEqual([
      ["Reminder", "same"],
      ["Ko-fi message", "cant"],
    ]);
    expect(incoming.alerts).toHaveLength(7);
    expect(incoming.alerts[0]).toMatchObject({ targets: ["follow"], silent: true });
    expect(incoming.alerts.at(-1)?.targets).toEqual(["donation", "membership", "shop-order", "commission"]);
    expect(readV1File(bytes("nope"), "config.json")).toMatchObject({ ok: false, problem: { code: "damaged" } });
  });

  it("brings each command with its video on or off as it was in V1, and only the parts chosen (decision record 59)", () => {
    const file = { commands: { who: "everyone", cooldown: 15, userCooldown: 45, modsSkip: false, off: ["rip"] } };
    const read = readV1File(bytes(JSON.stringify(file)), "config.json");
    const videos = new Set(["party", "rip"]);
    const incoming = v1Incoming(read, { commands: true, alerts: false, messages: false, places: false }, null, videos);
    const of = (name: string) => incoming.commands.find((c) => c.name === name)!;
    expect(of("party")).toMatchObject({ enabled: true, video: "party", detail: "On, with its video", outcome: "same", modsSkipCooldown: false });
    expect(of("party").why.join(" ")).toMatch(/along the bottom, full width/);
    expect(of("rip")).toMatchObject({ enabled: false, video: "rip", detail: "Off, with its video" });
    expect(of("hype")).toMatchObject({ enabled: false, video: null, outcome: "changed", detail: "Switched off: no video" });
    expect(of("hype").theirs).toMatch(/· \d+ s$/);
    expect(incoming.v1).toMatchObject({ waits: { any: 15, each: 45 } });
    expect(incoming.v1?.who).not.toMatch(/skip them/);
    expect(incoming.alerts).toEqual([]);
    expect(incoming.timed).toEqual([]);
    // Switched off as a whole in V1: every one comes off, still with its video.
    const allOff = v1Incoming(
      readV1File(bytes(JSON.stringify({ commands: { enabled: false } })), "c.json"),
      { commands: true, alerts: true, messages: true, places: false },
      null,
      videos,
    );
    expect(allOff.commands.filter((c) => c.enabled)).toEqual([]);
    expect(allOff.timed.find((t) => t.name === "Reminder")?.enabled).toBe(false);
    expect(allOff.alerts.every((a) => a.enabled && !a.silent)).toBe(true);
  });
});

describe("The check list", () => {
  const command = (name: string, extra: Partial<IncomingCommand> = {}): IncomingCommand => ({
    key: `command:${name}`,
    name,
    aliases: [],
    reply: "hi",
    permission: "everyone",
    cooldownSeconds: 0,
    userCooldownSeconds: 0,
    enabled: true,
    liveOnly: false,
    modsSkipCooldown: true,
    widened: false,
    theirs: "Replies",
    outcome: "same",
    why: [],
    ...extra,
  });
  const existing: Existing = {
    commands: [
      { id: "b-clip", what: "rule", name: "clip", aliases: [], builtIn: true, enabled: true, mine: "Makes a Twitch clip" },
      { id: "b-title", what: "rule", name: "title", aliases: [], builtIn: true, enabled: true, mine: "Changes the title" },
      {
        id: "mine-hype",
        what: "rule",
        name: "hype",
        aliases: ["hyped"],
        builtIn: false,
        enabled: true,
        rule: { called: "your !hype", plain: true, oneWord: false },
        mine: "Plays Hype burst",
      },
    ],
    timed: [],
    counters: [{ id: "deaths", name: "Deaths", mine: "12" }],
    quotes: 3,
    currencies: [],
  };

  it("starts a clash with a built-in that does the same job on Skip, any other on Keep both with a free name", () => {
    const incoming = emptyIncoming("firebot");
    incoming.commands = [
      command("clip"),
      command("title"),
      command("hyped"),
      command("lurk"),
      command("tts", { outcome: "cant", why: ["No text to speech."] }),
    ];
    incoming.counters = [{ key: "counter:0", name: "deaths", value: 340, min: 0, theirs: "340", outcome: "same", why: [] }];
    incoming.quotes = { key: "quotes:0", quotes: [{ id: 1, text: "q", by: "", addedBy: "", game: "", at: null }], theirs: "", outcome: "same", why: [] };
    const { preview } = buildPlan(incoming, existing, { session: "s" });
    const clash = (name: string) => preview.clashes.find((c) => c.name === name);
    expect(clash("!clip")).toMatchObject({ builtIn: true, start: "skip" });
    expect(clash("!title")).toMatchObject({ builtIn: true, start: "keep-both", newName: "!title2" });
    // An other name of the streamer's own counts too.
    expect(clash("!hyped")).toMatchObject({
      builtIn: false,
      start: "keep-both",
      mine: "Your !hype, which also answers to !hyped · Plays Hype burst",
      replaceNote: "Your !hype stays, but no longer answers to !hyped.",
    });
    expect(clash("deaths")?.newName).toBe("deaths (Firebot)");
    expect(clash("deaths")?.replaceNote).toContain("the count becomes 340");
    expect(clash("Quote book")).toMatchObject({ newName: "", canKeepBoth: true });
    // Rows in order: as they are, with a change, can't, names to choose.
    expect(preview.rows.filter((r) => r.kind === "command").map((r) => r.status)).toEqual(["same", "cant", "clash", "clash", "clash"]);
    expect(preview.counts).toEqual({ same: 1, changed: 0, cant: 1, clash: 5 });
    expect(preview.taken.command).toEqual(expect.arrayContaining(["clip", "title", "title2", "lurk"]));
  });

  it("brings Firebot's least amount for a raid or a cheer as Only from, and no other filter", () => {
    const event = (eventId: string, filters: unknown[], mode = "exclusive") => ({ sourceId: "twitch", eventId, active: true, filterData: { mode, filters } });
    const viewers = (comparisonType: string, value: number) => ({ type: "firebot:raid-viewer-count", comparisonType, value });
    const alerts = firebotAlerts({
      events: [
        event("raid", [viewers("greater than", 4)]),
        event("cheer", [{ type: "firebot:cheerbitsamount", comparisonType: "greater than or equal to", value: 100 }]),
        event("raid", [viewers("less than", 4)]),
        event("raid", [viewers("greater than", 4), { type: "firebot:username", comparisonType: "is", value: "a" }], "inclusive"),
      ],
    });
    expect(alerts.map((a) => a.from)).toEqual([5, 100, undefined, undefined]);
    expect(alerts[0]?.note).toBe("Only from 5 viewers, as in Firebot");
  });
});
