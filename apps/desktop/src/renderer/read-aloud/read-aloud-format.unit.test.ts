import { describe, expect, it } from "vitest";
import type { ReadAloudState, ReadAloudUse } from "@showsteward/protocol";
import { appLinkUrl, isAppLink } from "../../bridge/app-pages-api.js";
import {
  deleteBody,
  fillWords,
  goneText,
  levelOf,
  madeText,
  micProblem,
  noVoices,
  overlayCard,
  pcmChunks,
  readAloudUseRoute,
  TRY_IT_SAMPLE,
  tryItNote,
  usualAfterDelete,
} from "./read-aloud-format.js";

const settings = { leaveOutLinks: true, cutAt: 200, shortenRepeats: true };
const use = (name: string, kind: ReadAloudUse["kind"], voice: string | null = "own:1"): ReadAloudUse => ({
  ruleId: name.replace(/\W/g, ""),
  name,
  kind,
  voice,
});
const voice = (id: string, name: string, group: "bundled" | "system" | "own", available = true) => ({
  id,
  name,
  group,
  language: group === "own" ? "" : "English (UK)",
  madeAt: group === "own" ? Date.UTC(2026, 11, 18, 12) : null,
  available,
});
const state = (voices: ReturnType<typeof voice>[], usual: string | null): Pick<ReadAloudState, "voices" | "groups" | "usualVoice" | "looking"> => ({
  voices,
  groups: {
    bundled: { available: true, reason: null },
    system: { available: true, reason: null },
    own: { available: false, reason: "Pocket TTS could not start." },
  },
  usualVoice: voices.find((v) => v.id === usual) ?? null,
  looking: false,
});

describe("Read aloud's words (S-31, S-32, X-18)", () => {
  it("says when a voice was made, what the sample leaves out, and keeps a value it doesn't know", () => {
    const made = Date.UTC(2026, 11, 18, 12);
    expect(madeText(made, made + 30_000)).toBe("Made just now");
    expect(madeText(made, made + 86_400_000)).toBe("Made 18 Dec");
    expect(tryItNote(TRY_IT_SAMPLE, settings)).toBe('The link is left out, the long "o" is read twice and the emote three times.');
    expect(fillWords("{user} says: {input} {other}", { user: "alexplays", input: "hi" })).toBe("alexplays says: hi {other}");
  });

  it("knows there is no voice when none of those listed can be used", () => {
    expect(noVoices(state([voice("bundled:stuart", "Stuart Bell", "bundled")], "bundled:stuart"))).toBe(false);
    expect(noVoices(state([voice("sapi:Hazel", "Microsoft Hazel", "system", false)], null))).toBe(true);
  });

  it("names every step a gone or deleted voice leaves, and who reads instead", () => {
    const uses = [use("!tts", "command"), use("Cheer alert", "alert")];
    expect(goneText("Microsoft Hazel", uses, "Stuart Bell")).toBe(
      "Two steps used Microsoft Hazel: !tts and the Cheer alert. They read with your usual voice, Stuart Bell, until you choose another.",
    );
    expect(deleteBody([use("Say it out loud", "rule")], "Stuart Bell")).toBe(
      'It is taken off this PC and can\'t be brought back. The rule "Say it out loud" uses it, so that step will read with your usual voice, Stuart Bell, instead.',
    );
    const s = state([voice("bundled:stuart", "Stuart Bell", "bundled"), voice("own:1", "Late night me", "own")], "own:1");
    expect(usualAfterDelete(s, "own:1")).toBe("Stuart Bell");
  });

  it("opens the command or the rule that uses a voice", () => {
    expect(readAloudUseRoute({ kind: "command", ruleId: "c1" })).toBe("#commands/c1");
    expect(readAloudUseRoute({ kind: "rule", ruleId: "r1" })).toBe("#automation/rule/r1");
  });

  it("says first that the overlay isn't in OBS, whatever else is wrong", () => {
    const onAir = { scene: "Just Chatting", hasOverlay: true };
    expect(overlayCard({ connected: false, muted: true, onAir, mutedWarningOff: false, sceneWarningOff: false })).toBe("away");
  });

  it("reads a microphone's errors", () => {
    expect(micProblem({ name: "NotAllowedError" })).toBe("blocked");
    expect(micProblem({ name: "NotFoundError" })).toBe("none");
    expect(micProblem(new Error("busy"))).toBe("other");
  });

  it("turns samples into 16-bit pieces no longer than the limit, and a level for the meter", () => {
    // Five samples over and over, so there are some on both sides of every join between two pieces.
    const pieces = pcmChunks(
      new Float32Array(10_000).map((_, i) => [0, 0.5, -1, 1, -0.5][i % 5]!),
      4096,
    );
    expect(pieces.length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.length <= 4096)).toBe(true);
    const bytes = Buffer.concat(pieces.map((p) => Buffer.from(p, "base64")));
    expect(bytes).toHaveLength(20_000);
    const heard = Array.from({ length: 10_000 }, (_, i) => bytes.readInt16LE(i * 2));
    expect(heard).toEqual(heard.map((_, i) => [0, 16_384, -32_768, 32_767, -16_384][i % 5]));
    expect(levelOf(new Float32Array(100))).toBe(0);
    expect(levelOf(new Float32Array(100).fill(1))).toBe(1);
    const talking = levelOf(new Float32Array(100).fill(0.1));
    expect(talking).toBeGreaterThan(0.45);
    expect(talking).toBeLessThan(0.75);
  });
});

describe("Read aloud in the Studio, the rule editor and the window process", () => {
  it("opens the microphone settings for the system it runs on, and nothing elsewhere", () => {
    expect(isAppLink("microphoneSettings")).toBe(true);
    expect(appLinkUrl("microphoneSettings", "win32")).toBe("ms-settings:privacy-microphone");
    expect(appLinkUrl("microphoneSettings", "darwin")).toBe("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
    expect(appLinkUrl("microphoneSettings", "linux")).toBeNull();
    expect(appLinkUrl("donate", "linux")).toMatch(/^https:/);
  });
});
