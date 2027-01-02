import { describe, expect, it } from "vitest";
import { cancelledText, incomingNotes, packAddedToast, packAddingLine } from "./pack-file-format.js";
const incoming = { name: "hype", aliases: ["hyped"], aliasesLeftOut: [], taken: false, permission: "everyone" as const, does: 'Play "Hype"', held: 0 };

describe("command pack files", () => {
  it("say what waits for a look, and an other name left out", () => {
    expect(incomingNotes({ ...incoming, held: 1, aliasesLeftOut: ["hyped"] })).toEqual([
      "1 step waits for you to check it in the command before it does anything.",
      "!hyped is left out: you already use that word.",
    ]);
  });

  it("say which commands were left out, and which wait for a look before they do everything", () => {
    expect(packAddedToast({ added: true, commands: ["hype", "boom"], skipped: ["gg"], held: ["boom"], animations: 1, files: 2 }).text).toBe(
      "!gg was already yours, so left as it was. !boom has a step that waits for you: open it and press Use this step.",
    );
  });

  it("say what a cancelled import could not take away", () => {
    expect(cancelledText('Cancelled. ShowSteward could not take away "horn.mp3", so it is still here.')).toBe(
      'ShowSteward could not take away "horn.mp3", so it is still here.',
    );
  });

  it("say how long adding still takes, and that a conversion waits for the stream's end", () => {
    const at = { importId: "x", file: 2, files: 6, name: "raid-intro.webm", progress: 0.62, secondsLeft: 40, heldWhileLive: false };
    expect(packAddingLine(at)).toBe("Adding 2 of 6: raid-intro.webm · 62%. About 40 seconds left.");
    expect(packAddingLine({ ...at, progress: null, secondsLeft: null, heldWhileLive: true })).toContain("It will be converted when your stream ends");
  });
});
