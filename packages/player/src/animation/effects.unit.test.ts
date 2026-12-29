/** What runs from numbers alone: the words' values, the particles, the check for flashing, and what fits. */
import { ANIMATION_FORMAT, ANIMATION_VERSION, parseAnimationDocument, type AnimationDocument } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { waveformPeaks } from "../audio/waveform.js";
import { checkFlashing } from "./flashing.js";
import { verticalSafeArea } from "./layout-report.js";
import { createParticleSystem } from "./particles.js";
import { FakeCanvasContext } from "./testing.js";
import { fillText, isBlank } from "./text.js";

describe("text variables", () => {
  it("fills variables as plain text, leaves missing ones blank and keeps literal braces", () => {
    expect(fillText("{user} cheered {bits} bits", { user: "tin_can_tom", bits: "500" })).toBe("tin_can_tom cheered 500 bits");
    expect(fillText("Thanks {user}{message}", { user: "a" })).toBe("Thanks a");
    expect(fillText("{{user}} and {user}", { user: "{bits}<b>" })).toBe("{user} and {bits}<b>");
    expect(fillText("{user}", { user: "line\nbreak\u0007" })).toBe("line break ");
    expect(fillText("{user} gave {amount}", { user: "Jo\u202E", amount: "£10.00" })).toBe("Jo gave £10.00");
    expect(fillText("{toString}", {})).toBe("");
    expect(fillText("{user}", { user: "x".repeat(900) })).toHaveLength(500);
    expect(fillText("Gifted {count|a sub|# subs}", { count: "1" })).toBe("Gifted a sub");
    expect(fillText("Gifted {count|a sub|# subs}", { count: "5" })).toBe("Gifted 5 subs");
    expect(fillText("Raid · {viewers|# viewer|# viewers}", {})).toBe("Raid · ");
    expect(isBlank('"{message}"', { message: "" })).toBe(true);
    expect(isBlank('"{message}"', { message: "hi" })).toBe(false);
    expect(isBlank("Hype train", {})).toBe(false);
  });
});

describe("particles", () => {
  const settings: Parameters<typeof createParticleSystem>[0] = {
    preset: "fireworks",
    count: 300,
    size: "medium",
    speed: "medium",
    spread: "wide",
    from: "top",
    colours: ["#ffffff"],
    seed: 7,
  };

  it("is deterministic: seeking to t gives the same picture whether reached directly, stepwise or by going back", () => {
    const direct = createParticleSystem(settings, { width: 1920, height: 1080 }, 6000);
    direct.stepTo(1000);
    const stepped = createParticleSystem(settings, { width: 1920, height: 1080 }, 6000);
    for (let t = 0; t <= 4000; t += 37) stepped.stepTo(t);
    stepped.stepTo(1000);
    expect(stepped.alive()).toBe(direct.alive());
    const a = new FakeCanvasContext();
    const b = new FakeCanvasContext();
    direct.draw(a, 1);
    stepped.draw(b, 1);
    expect(a.calls).toEqual(b.calls);
    expect(direct.alive()).toBeGreaterThan(0);
    expect(direct.alive()).toBeLessThanOrEqual(400);
  });

  it("never has more than 400 pieces on screen, for any preset", () => {
    for (const preset of ["fireworks", "streamers", "finale", "confetti", "sparks", "hearts", "snow"] as const) {
      const system = createParticleSystem({ ...settings, preset, count: 400 }, { width: 1920, height: 1080 }, 9000);
      let most = 0;
      for (let t = 0; t <= 9000; t += 250) {
        system.stepTo(t);
        most = Math.max(most, system.alive());
      }
      expect(most, preset).toBeLessThanOrEqual(400);
      expect(most, preset).toBeGreaterThan(0);
    }
  });
});

describe("flashing check (S-A08, S-A12)", () => {
  const drawn = (css: string): AnimationDocument => {
    const r = parseAnimationDocument({
      ...{ format: ANIMATION_FORMAT, version: ANIMATION_VERSION, kind: "html", id: "check", name: "Check" },
      ...{ stage: { width: 1920, height: 1080 }, durationMs: 2000, html: '<div class="box"></div>', css },
    });
    if (!r.ok) throw new Error(r.error);
    return r.value;
  };
  const flicker = "@keyframes flicker { 0%, 100% { opacity: 1 } 50% { opacity: 0 } }";

  it("warns of a big part that flashes more than three times a second, says which, and lets a small or a slow one be", () => {
    const big = checkFlashing(drawn(`${flicker}\n.box { width: 100%; height: 600px; animation: flicker 0.2s infinite; }`));
    expect(big).toMatchObject({ ok: false, findings: [{ parts: [".box"], line: 2, strong: true, flashesPerSecond: 5 }] });
    const small = checkFlashing(drawn(`${flicker}\n.box { width: 80px; height: 80px; animation: flicker 0.2s infinite; }`));
    expect([small.ok, small.findings.length]).toEqual([true, 1]);
    expect(checkFlashing(drawn(`${flicker}\n.box { animation: flicker 0.5s infinite; }`)).findings).toEqual([]);
  });

  it("starts late or part of the way through, and is found on its own line", () => {
    const at = (css: string) => checkFlashing(drawn(`/* a \n b */ ${flicker}\n\n${css}`)).findings.map((f) => [f.start, f.line]);
    expect(at('.a::before { content: "}"; animation: flicker 0.2s 1s infinite; }')).toEqual([[1100, 4]]);
    expect(at(".a { animation: flicker 0.2s -10s infinite; }")).toEqual([[100, 4]]);
  });

  // Each held the Core or the Studio up for between ten seconds and hours, from a file of a few KB.
  it.each([
    ["the shortest rounds there can be", `${flicker} p { animation: flicker .00000001ms infinite; }`],
    ["thousands at once", `${flicker} p { animation: ${Array.from({ length: 4000 }, () => "flicker 1ms infinite").join(",")}; }`],
    ["one long before it is seen", `${flicker} p { animation: flicker 1ms -${"9".repeat(200)}s infinite; }`],
    ["comments and strings that never end", `${flicker} p { animation: flicker 9ms infinite; } ${'/* "'.repeat(20_000)}`],
    ["rules inside each other", `${flicker} p { animation: flicker 9ms infinite; } ${"@media all{".repeat(8_000)}${"}".repeat(8_000)}`],
  ])("says of anything it is given that it flashes, in no time: %s", (_name, css) => {
    const { ok, findings } = checkFlashing({ ...drawn(""), css } as AnimationDocument);
    expect([ok, findings.length > 0]).toEqual([false, true]);
  });
});

describe("vertical safe area (S-A12)", () => {
  it("is the middle a phone keeps of a wide stage, and nothing on one that is a phone's already", () => {
    expect(verticalSafeArea({ width: 1920, height: 1080 })).toEqual({ x: 656.25, y: 21.6, width: 607.5, height: 1036.8 });
    expect(verticalSafeArea({ width: 1080, height: 1920 })).toBeNull();
  });
});

describe("waveform (S-A09)", () => {
  it("gives the loudest sample of every channel in each bar, for the whole sound or a part", () => {
    const left = [0, 0.5, -1, 0.2, 0, 0];
    const right = [0.1, -0.7, 0, 0, 0.3, 0];
    expect(waveformPeaks([left, right], 3)).toEqual([0.7, 1, 0.3]);
    expect(waveformPeaks([left, right], 2, 2, 6)).toEqual([1, 0.3]);
    expect(waveformPeaks([], 4)).toEqual([0, 0, 0, 0]);
  });
});
