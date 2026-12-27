import { describe, expect, it } from "vitest";
import type { CommandPack } from "@showsteward/protocol";
import { addCount, addedToast, linksWanted, packsToAdd } from "./command-packs-format.js";

const pack = (id: CommandPack["id"], free: string[], taken: string[] = []): CommandPack => ({
  id,
  name: id,
  text: "",
  commands: [...free.map((name) => ({ name, taken: false })), ...taken.map((name) => ({ name, taken: true }))].map((c) => ({
    ...c,
    link: c.name === "discord" || c.name === "socials" ? c.name : null,
  })),
});
const PACKS = [
  pack("reactions", ["hype", "gg"], ["fail"]),
  pack("replies", ["discord", "lurk"], ["commands", "socials"]),
  pack("looking-after", [], ["hydrate"]),
];

describe("command packs", () => {
  it("counts only what would really be added, and sends only packs with something to add", () => {
    const all = new Set(["reactions", "replies", "looking-after"] as const);
    expect(addCount(PACKS, all)).toBe(4);
    expect(packsToAdd(PACKS, all)).toEqual(["reactions", "replies"]);
    expect(addCount(PACKS, new Set())).toBe(0);
  });

  it("asks for a link only when its command would be added", () => {
    expect(linksWanted(PACKS, new Set(["reactions"]))).toEqual([]);
    expect(linksWanted(PACKS, new Set(["replies"]))).toEqual(["discord"]);
  });

  it("says what was added and what waits for its link", () => {
    expect(addedToast({ added: ["clap", "fail", "wave"], off: [] })).toEqual({ title: "Added 3 commands: !clap, !fail and !wave" });
    expect(addedToast({ added: ["discord"], off: ["discord"] })).toEqual({
      title: "Added 1 command: !discord",
      text: "!discord stays switched off until you put your link in the reply.",
    });
    expect(addedToast({ added: [], off: [] }).title).toBe("Nothing was added: you already have them all");
  });
});
