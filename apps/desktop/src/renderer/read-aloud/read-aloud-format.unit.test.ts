import { describe, expect, it } from "vitest";
import type { ReadAloudState, ReadAloudUse } from "@showsteward/protocol";
import { appLinkUrl, isAppLink } from "../../bridge/app-pages-api.js";
import { actionMenu, stepDetail, stepTitle } from "../rules/rule-words.js";
import { draftGaps, newAction } from "../rules/rule-form.js";
import { STUDIO_SIDEBAR, studioRouteOf, studioTitle } from "../studio/studio-routes.js";
import {
  cleanUpLine,
  clockText,
  deleteBody,
  fillWords,
  goneText,
  keepUsualLabel,
  levelOf,
  madeText,
  micProblem,
  nameProblem,
  noVoices,
  overlayCard,
  overlayChip,
  hearWords,
  pcmChunks,
  problemCard,
  speedText,
  TRY_IT_SAMPLE,
  tryItNote,
  usualAfterDelete,
  readAloudUseRoute,
  valueHelp,
  voiceGroups,
  voiceLabel,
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
  it("names voices, speeds and times as the mock-ups do", () => {
    expect(voiceLabel(voice("bundled:stuart", "Stuart Bell", "bundled"))).toBe("Stuart Bell · English (UK)");
    expect(voiceLabel(voice("own:1", "Late night me", "own"))).toBe("Late night me");
    expect([speedText(1), speedText(1.25), speedText(0.5)]).toEqual(["1.0×", "1.25×", "0.5×"]);
    expect(clockText(21.7)).toBe("0:21");
    const made = Date.UTC(2026, 11, 18, 12);
    expect(madeText(made, made + 30_000)).toBe("Made just now");
    expect(madeText(made, made + 86_400_000)).toBe("Made 18 Dec");
    expect(cleanUpLine(settings)).toBe(
      "Cleaned up first, the same everywhere: links left out, cut at 200 characters, blocked words never read, repeats shortened.",
    );
    expect(tryItNote(TRY_IT_SAMPLE, settings)).toBe('The link is left out, the long "o" is read twice and the emote three times.');
    expect(fillWords("{user} says: {input} {other}", { user: "alexplays", input: "hi" })).toBe("alexplays says: hi {other}");
  });

  it("groups the voices and says when there are none", () => {
    const s = state([voice("bundled:stuart", "Stuart Bell", "bundled"), voice("sapi:Hazel", "Microsoft Hazel", "system")], "bundled:stuart");
    const groups = voiceGroups(s);
    expect(groups.map((g) => [g.label, g.voices.length, g.reason])).toEqual([
      ["Comes with ShowSteward", 1, null],
      ["On this PC", 1, null],
      ["Your voices", 0, "Pocket TTS could not start."],
    ]);
    expect(noVoices(s)).toBe(false);
    expect(noVoices(state([voice("sapi:Hazel", "Microsoft Hazel", "system", false)], null))).toBe(true);
  });

  it("says which steps a gone or deleted voice leaves, and who reads instead", () => {
    const uses = [use("!tts", "command"), use("Cheer alert", "alert")];
    expect(goneText("Microsoft Hazel", uses, "Stuart Bell")).toBe(
      "Two steps used Microsoft Hazel: !tts and the Cheer alert. They read with your usual voice, Stuart Bell, until you choose another.",
    );
    expect(keepUsualLabel("Stuart Bell", 2)).toBe("Keep Stuart Bell for both");
    expect(deleteBody([use("Say it out loud", "rule")], "Stuart Bell")).toBe(
      'It is taken off this PC and can\'t be brought back. The rule "Say it out loud" uses it, so that step will read with your usual voice, Stuart Bell, instead.',
    );
    expect(deleteBody([], "Stuart Bell")).toMatch(/No Read aloud step uses it\.$/);
    const s = state([voice("bundled:stuart", "Stuart Bell", "bundled"), voice("own:1", "Late night me", "own")], "own:1");
    expect(usualAfterDelete(s, "own:1")).toBe("Stuart Bell");
    expect(readAloudUseRoute({ kind: "rule", ruleId: "r1" })).toBe("#automation/rule/r1");
    expect(readAloudUseRoute({ kind: "command", ruleId: "c1" })).toBe("#commands/c1");
  });

  it("checks names and takes, and reads microphone errors", () => {
    expect(nameProblem("  ", [])).toBe("Give your voice a name.");
    expect(nameProblem("late NIGHT me", [{ name: "Late night me" }])).toMatch(/already have a voice called/);
    expect(nameProblem("Announcer me", [{ name: "Late night me" }])).toBeNull();
    expect(problemCard("short", { speechSeconds: 6 }, false).text).toBe(
      "ShowSteward heard 6 seconds of talking and needs at least 10. Read the whole passage, then press Stop.",
    );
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

  it("shows X-19's cards in order: away, muted, not in the scene or hidden in it", () => {
    const base = { connected: true, muted: false, onAir: { scene: "Just Chatting", hasOverlay: true }, mutedWarningOff: false, sceneWarningOff: false };
    expect(overlayCard(base)).toBeNull();
    expect(overlayCard({ ...base, connected: false, muted: true })).toBe("away");
    expect(overlayCard({ ...base, muted: true })).toBe("muted");
    expect(overlayCard({ ...base, muted: true, mutedWarningOff: true })).toBeNull();
    expect(overlayCard({ ...base, onAir: { scene: "Just Chatting", hasOverlay: false } })).toBe("not-in-scene");
    expect(overlayCard({ ...base, onAir: { scene: "Just Chatting", hasOverlay: false }, sceneWarningOff: true })).toBeNull();
    expect(overlayCard({ ...base, onAir: { scene: "Just Chatting", hasOverlay: true, hidden: true } })).toBe("hidden");
    // Decision 61: X-19 names the source of the layout on air.
    expect(overlayChip(base, true)).toEqual({ tone: "good", text: "Your overlay is in OBS" });
    const hear = hearWords(true, "ShowSteward Overlay: Just Chatting");
    expect(hear.away).toBe(
      `The overlay in the scene on air, "ShowSteward Overlay: Just Chatting", isn't connected: OBS is closed, or the source has been removed.`,
    );
    expect(hear.notInScene("Chat with guests")).toEqual({
      title: 'No overlay in "Chat with guests"',
      text: "The scene on stream now has no layout's source, so Read aloud and alerts aren't seen or heard while it shows.",
    });
  });
});

describe("Read aloud in the Studio, the rule editor and the window process", () => {
  it("has a page under Stream, after Queues, with S-32 under it", () => {
    const stream = STUDIO_SIDEBAR.find((g) => g.group === "Stream")!.entries.map((e) => e.label);
    expect(stream.slice(stream.indexOf("Queues"))).toEqual(["Queues", "Read aloud", "Chat filters", "Viewers", "Viewer points", "Games", "Giveaways"]);
    expect(studioRouteOf("#read-aloud/make")).toBe("read-aloud");
    const lookups = { alertLabel: () => undefined, commandName: () => undefined };
    expect(studioTitle("#read-aloud", lookups)).toBe("Studio · Read aloud");
    expect(studioTitle("#read-aloud/make", lookups)).toBe("Studio · Read aloud · Make your own voice");
  });

  it("offers Read aloud and Skip, marked New, and words them", () => {
    const menu = actionMenu(new Set(["sound.play", "read-aloud", "read-aloud.skip", "chat.send"]), false);
    const onStream = menu.find((g) => g.heading === "On stream")!.items;
    expect(onStream.map((i) => [i.label, i.isNew ? "New" : null])).toEqual([
      ["Play a sound on its own", null],
      ["Read aloud", "New"],
      ["Skip what is being read aloud", "New"],
      ["Send a chat message", null],
    ]);
    const labels = { actions: new Map<string, string>(), animationName: () => undefined } as unknown as Parameters<typeof stepTitle>[1];
    const read = newAction("read-aloud", { animation: null, scene: null, speed: 1.25 });
    expect(read).toEqual({ type: "action", action: "read-aloud", params: { voice: null, speed: 1.25, volume: 1, read: "message", text: "", minAmount: null } });
    expect(stepTitle(read, labels)).toBe("Read their message aloud");
    expect(stepDetail(read, labels)).toBe("Waits for any alert in front of it, then reads");
    expect(stepTitle(newAction("read-aloud.skip", { animation: null, scene: null }), labels)).toBe("Skip what is being read aloud");
    const words = { ...read, params: { ...(read.type === "action" ? read.params : {}), read: "words", text: "" } } as typeof read;
    const draft = { name: "Say it", triggers: [{ event: "chat.message" }], checks: [], checksMode: "all", actions: { type: "sequence", steps: [words] } };
    expect(draftGaps(draft as unknown as Parameters<typeof draftGaps>[0]).map((g) => g.text)).toContain("Type the words to read aloud.");
  });

  it("opens the microphone settings for the system it runs on, and nothing elsewhere", () => {
    expect(isAppLink("microphoneSettings")).toBe(true);
    expect(appLinkUrl("microphoneSettings", "win32")).toBe("ms-settings:privacy-microphone");
    expect(appLinkUrl("microphoneSettings", "darwin")).toBe("x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone");
    expect(appLinkUrl("microphoneSettings", "linux")).toBeNull();
    expect(appLinkUrl("donate", "linux")).toMatch(/^https:/);
  });
});

describe("the step's Click to insert chips (UX-033)", () => {
  it("says what each value becomes, and why it can't be used yet", () => {
    expect(valueHelp("{user}", true)).toBe("Their name");
    expect(valueHelp("{message}", true)).toBe("Their message");
    expect(valueHelp("{tier}", true)).toBe("Filled in when it is read");
    expect(valueHelp("{user}", false)).toBe('Choose "Words of my own" to mix in values.');
  });
});
