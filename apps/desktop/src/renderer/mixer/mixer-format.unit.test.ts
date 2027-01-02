import { describe, expect, it } from "vitest";
import { MIXER_DEFAULTS, MIXER_VOICE_SOUNDS, MIXER_VOICES, mixerAppSchema, mixerFineSchema } from "@showsteward/protocol";
import { appFromFile, appWords, FINE_ROWS, rowLine, stoppedWords, withApp, type ChannelView } from "./mixer-format.js";

const ok = { state: "ok" as const, why: null, open: [] };
const channels: ChannelView[] = MIXER_DEFAULTS.channels.map((c) => ({ ...c, status: { ...ok, from: "ShowSteward" } }));
const [mic, game] = channels as [ChannelView, ChannelView];

describe("a sound's row (S-64)", () => {
  it("says where it comes from, or why nobody hears it, in that order", () => {
    const from = { ...game, status: { ...ok, from: "Minecraft" } };
    expect(rowLine(from, "s1", false)).toEqual({ text: "Minecraft", tone: "quiet" });
    expect(rowLine(from, "s1", true)).toEqual({ text: "Lower while you talk", tone: "low" });
    // Not lowered by talking, so nothing is said.
    expect(rowLine({ ...from, duck: 0 }, "s1", true).text).toBe("Minecraft");
    expect(rowLine({ ...from, silentIn: ["s1"] }, "s1", true)).toEqual({ text: "Not in this scene", tone: "quiet" });
    expect(rowLine({ ...from, silentIn: ["s1"], muted: true }, "s1", true).text).toBe("Muted");
  });

  it("says what is wrong in the Core's words", () => {
    const away = { ...mic, status: { ...ok, state: "missing" as const, from: "Shure MV7+", why: "Not plugged in" } };
    expect(rowLine(away, "s1", false)).toEqual({ text: "Not plugged in", tone: "warn" });
    expect(rowLine({ ...away, status: { ...away.status, why: null } }, "s1", false).text).toBe("Shure MV7+");
  });
});

describe("the banners and the set-up", () => {
  it("says OBS uses the microphone only when OBS is there to do it", () => {
    expect(stoppedWords({ obs: true, why: "It closed by itself." }).text).toMatch(/too\. It closed by itself\.$/);
    expect(stoppedWords({ obs: false, why: null })).toEqual({ title: "The mixer stopped", text: "OBS isn't connected, so nothing could be checked there." });
  });
});

describe("the microphone's voices and Fine-tune…", () => {
  it("has a slider for each number of the contract, inside its limits, and each voice's number on it", () => {
    expect(FINE_ROWS.map((r) => r.key).sort()).toEqual(Object.keys(mixerFineSchema.shape).sort());
    for (const { key, min, max, step } of FINE_ROWS) {
      const one = mixerFineSchema.shape[key];
      expect([one.safeParse(min).success, one.safeParse(max).success, one.safeParse(min - 1).success, one.safeParse(max + 1).success], key).toEqual([
        true,
        true,
        false,
        false,
      ]);
      for (const voice of MIXER_VOICES) expect(((MIXER_VOICE_SOUNDS[voice][key] - min) / step) % 1, `${voice} ${key}`).toBe(0);
    }
  });
});

describe("choosing where a sound comes from", () => {
  it("takes a program by its file's name, as the contract wants it, and refuses anything else", () => {
    const picked = appFromFile("Hollow Knight.exe");
    expect(picked).toEqual({ exe: "hollow knight.exe", name: "Hollow Knight" });
    expect(mixerAppSchema.safeParse(picked).success).toBe(true);
    expect([appFromFile("notes.txt"), appFromFile("run.bat"), appFromFile(".exe"), appFromFile(`${"a".repeat(120)}.exe`)]).toEqual([null, null, null, null]);
    expect([appWords({ exe: "javaw.exe", name: "Minecraft" }), appWords({ exe: "game.exe", name: "game.exe" })]).toEqual(["Minecraft (javaw.exe)", "game.exe"]);
  });

  it("puts a pick in front once, and keeps to the limit", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ exe: `g${i}.exe`, name: `G${i}` }));
    expect(withApp(many, { exe: "g3.exe", name: "Third" }).slice(0, 2)).toEqual([{ exe: "g3.exe", name: "Third" }, many[0]]);
    expect(withApp(many, { exe: "g3.exe", name: "Third" })).toHaveLength(30);
    expect(withApp(many, { exe: "new.exe", name: "New" })).toHaveLength(30);
  });
});
