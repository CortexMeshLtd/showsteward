import { describe, expect, it } from "vitest";
import {
  cancelledText,
  incomingNotes,
  incomingWho,
  packAddedToast,
  packAddingLine,
  packAddLabel,
  packContentsLine,
  packSavedToast,
} from "./pack-file-format.js";

const counts = { adding: 2, skipped: 1, animations: 1, pictures: 0, videos: 0, sounds: 2, fonts: 0 };
const incoming = { name: "hype", aliases: ["hyped"], aliasesLeftOut: [], taken: false, permission: "everyone" as const, does: 'Play "Hype"', held: 0 };

describe("command pack files", () => {
  it("say what comes with the commands, and what the button adds", () => {
    expect(packContentsLine(counts)).toBe("With 1 animation and 2 sounds.");
    expect(packContentsLine({ ...counts, animations: 0, sounds: 0 })).toBe("");
    expect(packAddLabel(counts)).toBe("Add 2 commands");
    expect(packAddLabel({ ...counts, adding: 0 })).toBe("Nothing to add");
  });

  it("say what to know about each command: skipped, waiting for a look, or an other name left out", () => {
    expect(incomingNotes(incoming)).toEqual([]);
    expect(incomingNotes({ ...incoming, taken: true, held: 2 })).toEqual(["You already have !hype, so it is skipped and yours stays as it is."]);
    expect(incomingNotes({ ...incoming, held: 1, aliasesLeftOut: ["hyped"] })).toEqual([
      "1 step waits for you to check it in the command before it does anything.",
      "!hyped is left out: you already use that word.",
    ]);
  });

  it("say who can use each command, and what a cancelled import left", () => {
    expect(incomingWho(incoming)).toBe("Who can use it: Everyone");
    expect(incomingWho({ ...incoming, permission: "moderators" })).toBe("Who can use it: Mods");
    expect(cancelledText("Cancelled. Nothing was added.")).toBe("Nothing was added.");
    expect(cancelledText('Cancelled. ShowSteward could not take away "horn.mp3", so it is still here.')).toBe(
      'ShowSteward could not take away "horn.mp3", so it is still here.',
    );
  });

  it("say how far adding is: each file, then the commands", () => {
    const at = { importId: "x", file: 2, files: 6, name: "raid-intro.webm", progress: 0.62, secondsLeft: 40, heldWhileLive: false };
    expect(packAddingLine(at)).toBe("Adding 2 of 6: raid-intro.webm · 62%. About 40 seconds left.");
    expect(packAddingLine({ ...at, progress: null, secondsLeft: null, heldWhileLive: true })).toContain("It will be converted when your stream ends");
    expect(packAddingLine(null)).toBe("Adding the commands.");
  });

  it("toast what was added, skipped and held, and where a pack was saved", () => {
    expect(packAddedToast({ added: true, commands: ["hype", "boom"], skipped: ["gg"], held: ["boom"], animations: 1, files: 2 })).toEqual({
      title: "Added 2 commands: !hype and !boom",
      text: "!gg was already yours, so left as it was. !boom has a step that waits for you: open it and press Use this step.",
    });
    expect(packAddedToast({ added: true, commands: [], skipped: ["gg"], held: [], animations: 0, files: 0 })).toEqual({
      title: "Nothing was added: you already have them all",
    });
    expect(
      packSavedToast({ saved: true, fileName: "friday.showsteward-pack", bytes: 10, commands: 3, animations: 1, files: 0 }, "Videos\\ShowSteward\\Exports"),
    ).toEqual({
      title: "Saved friday.showsteward-pack",
      text: "In Videos\\ShowSteward\\Exports. It holds 3 commands and 1 animation.",
    });
  });
});
