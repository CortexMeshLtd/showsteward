/** The importer's pure parts: Firebot's files and variables, V1's allow-list, and the check list with its name clashes. */
import { describe, expect, it } from "vitest";
import { firebotAlerts, firebotCommands, firebotQuotesFromCsv, firebotTimers, translateVariables, withBalances } from "./firebot.js";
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

  it("posts a timed message as often as Firebot did", () => {
    const [socials] = firebotTimers({ timers: [{ name: "Socials", interval: 2700, requiredChatLines: 0, effects: chat("Follow me") }] });
    expect(socials).toMatchObject({ intervalMinutes: 45 });
  });

  it("reads the quotes CSV, with commas and quotation marks in the words", () => {
    const csv = firebotQuotesFromCsv(
      bytes('ID,Text,Originator,Creator,Category,Created\n17,"Never, ever ""again""",Mossy,mod,Elden Ring,2026-01-02\n'),
      "q.csv",
    );
    expect(csv).toMatchObject({ ok: true, quotes: [{ id: 17, text: 'Never, ever "again"', by: "Mossy", game: "Elden Ring" }] });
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

  it("brings only the parts chosen, and every command and the reminder switched off when V1 had them off as a whole (decision record 59)", () => {
    const videos = new Set(["party", "rip"]);
    const read = readV1File(bytes(JSON.stringify({ commands: { enabled: false } })), "c.json");
    // Only the parts that were ticked come.
    const some = v1Incoming(read, { commands: true, alerts: false, messages: false, places: false }, null, videos);
    expect([some.commands.length > 0, some.alerts, some.timed]).toEqual([true, [], []]);
    const allOff = v1Incoming(read, { commands: true, alerts: true, messages: true, places: false }, null, videos);
    expect(allOff.commands.filter((c) => c.enabled)).toEqual([]);
    expect(allOff.timed.find((t) => t.name === "Reminder")?.enabled).toBe(false);
    expect(allOff.alerts.every((a) => a.enabled && !a.silent)).toBe(true);
  });
});

describe("The check list", () => {
  it("takes no least amount from a filter that means something else", () => {
    const viewers = (comparisonType: string, value: number) => ({ type: "firebot:raid-viewer-count", comparisonType, value });
    const raid = (filters: unknown[], mode: string) => ({ sourceId: "twitch", eventId: "raid", active: true, filterData: { mode, filters } });
    const alerts = firebotAlerts({
      events: [
        raid([viewers("greater than", 4)], "exclusive"),
        raid([viewers("less than", 4)], "exclusive"),
        raid([viewers("greater than", 4), { type: "firebot:username", comparisonType: "is", value: "a" }], "inclusive"),
      ],
    });
    expect(alerts.map((a) => a.from)).toEqual([5, undefined, undefined]);
  });
});
