/** Which of Activity's lines mods see (MV-16), from the real Activity's own lines, so a new kind of line shows here as it is written. */
import { describe, expect, it } from "vitest";
import type { ActivityEntry, StreamEvent } from "@showsteward/protocol";
import { createActivity } from "../activity/index.js";
import type { EngineActivity } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { forMods, GIVEN_LINE, wordsForMods } from "./desk-activity.js";

const NOW = Date.UTC(2026, 11, 26, 19);
let n = 0;
const event = (type: string, payload: object = {}): StreamEvent =>
  ({ id: `e${++n}`, type, version: 1, timestamp: NOW, source: "twitch", payload }) as unknown as StreamEvent;
/** !brew run, by whoever typed it in chat or by hand. */
const brew = (its: StreamEvent) =>
  ({
    type: "fired",
    runId: `r${++n}`,
    rule: { id: "brew", name: "Brew", kind: "command" },
    eventId: its.id,
    eventType: its.type,
    event: its,
    at: NOW,
  }) as unknown as EngineActivity;
const MOD = { login: "pixelwarden", name: "PixelWarden" };
const PERSON = { id: "42", login: "mossy_owl", name: "mossy_owl" };

describe("Activity for mods", () => {
  it("has alerts, what mods did and what happened on stream, and nothing of the streamer's own", () => {
    const activity = createActivity({
      dataRoot: "unused",
      fs: { readText: () => Promise.resolve(null), writeAtomic: () => Promise.resolve(), rename: () => Promise.resolve() },
      clock: { now: () => new Date(NOW) },
      logger: silentLogger,
      setTimer: () => () => undefined,
    });
    const added = (note: () => void): ActivityEntry => {
      const before = new Set(activity.list().map((e) => e.id));
      note();
      const found = activity.list().find((e) => !before.has(e.id));
      if (!found) throw new Error(`nothing was listed: ${note.toString()}`);
      return found;
    };
    const theirs = [
      () => activity.noteEvent(event("twitch.follow", { user: PERSON })),
      () => activity.noteEvent(event("stream.started")),
      () => activity.noteEvent(event("stream.ended")),
      () => activity.noteEvent(event("twitch.ad_break.started", { durationSeconds: 60 })),
      () => activity.noteEvent(event("twitch.channel.updated", { title: "New", titleChanged: true })),
      () => activity.noteEvent(event("twitch.reward.redeemed", { user: PERSON, reward: { title: "Hydrate!", cost: 1 } })),
      () => activity.noteEvent(event("twitch.ban", { user: PERSON, permanent: true })),
      () => activity.noteRun(brew(event("chat.command", { command: "brew", user: PERSON }))),
      () => activity.noteMod({ by: MOD, how: "mod view", words: [["PixelWarden"], " spun a wheel"], icon: "repeat" }),
      () => activity.noteShow("The show started"),
      () => activity.noteQuote({ words: ["A quote added"] }),
      () => activity.notePoints({ words: ["You gave 5 Coins"], detail: "", person: PERSON }),
    ];
    const own = [
      () => activity.noteEvent(event("obs.connected")),
      () => activity.noteEvent(event("obs.disconnected")),
      () => activity.noteAssistant("Claude suggests a theme"),
      () => activity.noteRun(brew(event("manual.fired", { from: "assistant" }))),
      () => activity.noteRun(brew(event("manual.fired", { from: "deck", app: "Loupedeck" }))),
      () => activity.noteBackup({ text: "Backup saved", tone: null }),
      () => activity.noteDiscord("Discord didn't take the post"),
      () => activity.noteMixer({ text: "The mixer stopped", stopped: true }),
      () => activity.noteMod({ id: `${GIVEN_LINE}1`, by: MOD, how: "", words: [["Bea"], " gave you the mod view"], icon: "user" }),
      () => activity.noteRemote({ ok: true, label: "Scene", text: "Changed the scene.", how: "by an AI assistant" }),
      () => activity.noteRemote({ ok: false, label: "Scene", text: "OBS is closed", how: "" }),
      () => activity.noteRaid({ ok: false, text: "Slow mode couldn't be put back" }),
      () => activity.noteEvent(event("twitch.follow", { user: PERSON }), { test: true }),
    ];
    const told = (notes: (() => void)[]) => notes.map((note) => added(note)).map((e) => [e.words.map((w) => w.text).join(""), forMods(e)]);
    expect(told(theirs).filter(([, sent]) => !sent)).toEqual([]);
    expect(told(own).filter(([, sent]) => sent)).toEqual([]);

    // Named, never "You": that is the mod who reads it.
    const read = (note: () => void, name: string | null = "ComedyMonkey") => wordsForMods(added(note), name);
    const wheel = { wheel: { id: "w", name: "Wheel" }, result: "Yes", via: "you" };
    expect(read(() => activity.noteEvent(event("wheel.landed", wheel)))).toBe("ComedyMonkey spun Wheel: Yes");
    expect(read(() => activity.noteEvent(event("wheel.landed", wheel)), null)).toBe("The streamer spun Wheel: Yes");
    expect(read(() => activity.notePoints({ words: [["You"], " gave ", ["you_there"], " 5 Coins"], detail: "", person: PERSON }))).toBe(
      "ComedyMonkey gave you_there 5 Coins",
    );
    expect(read(() => activity.noteModByYou({ words: ["You put ", ["Alerts"], " back as it was before PixelWarden's change"], icon: "history" }))).toBe(
      "ComedyMonkey put Alerts back as it was before PixelWarden's change",
    );
    const lines: [(string | [string])[], string][] = [
      [["Giveaway opened: ", ["Hoodie by you"], " · by you"], "Giveaway opened: Hoodie by you · by ComedyMonkey"],
      [["!giveaway draw by ", ["you"], ": Nobody entered"], "!giveaway draw by ComedyMonkey: Nobody entered"],
      [[["Bea"], " shouted you out to 5 viewers"], "Bea shouted ComedyMonkey out to 5 viewers"],
      [["#sounds · ", ["Bea"], ": the link to your list was sent"], "#sounds · Bea: the link to ComedyMonkey's list was sent"],
      [[["You rock"], " · played by hand"], "You rock · played by hand"],
      [[["Bea"], ": are you by your PC?"], "Bea: are you by your PC?"],
    ];
    const pieces = (words: (string | [string])[]) => ({
      words: words.map((w) => (typeof w === "string" ? { text: w, bold: false } : { text: w[0], bold: true })),
    });
    expect(lines.map(([words]) => wordsForMods(pieces(words), "ComedyMonkey"))).toEqual(lines.map(([, said]) => said));
  });
});
