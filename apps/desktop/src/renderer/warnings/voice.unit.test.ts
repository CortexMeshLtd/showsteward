/**
 * WARN4-1: a warning's voice plays only on the Listen sound device chosen, found by its name. Gone, unnamed (the
 * page can't read device names) or refused, it is not played at all: never on the computer's default device, which
 * OBS's Desktop Audio records.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { playOnDevice } from "./voice.js";

function sink(options: { canChoose?: boolean; refuse?: boolean } = {}) {
  const played: string[] = [];
  const chosen: string[] = [];
  const listeners = new Map<string, () => void>();
  const el = {
    src: "",
    setSinkId:
      options.canChoose === false
        ? undefined
        : (id: string) => {
            if (options.refuse) return Promise.reject(new Error("NotAllowedError"));
            chosen.push(id);
            return Promise.resolve();
          },
    addEventListener: (type: string, listener: () => void) => void listeners.set(type, listener),
    play: () => {
      played.push(el.src);
      queueMicrotask(() => listeners.get("ended")?.());
      return Promise.resolve();
    },
  };
  return { el: el as unknown as HTMLAudioElement, played, chosen };
}

function devices(list: { kind: string; label: string; deviceId: string }[]): void {
  vi.stubGlobal("navigator", { mediaDevices: { enumerateDevices: () => Promise.resolve(list) } });
}

afterEach(() => vi.unstubAllGlobals());

describe("a warning's voice on the Listen sound device", () => {
  it("plays on the device of that name", async () => {
    devices([
      { kind: "audiooutput", label: "Headphones", deviceId: "default" },
      { kind: "audiooutput", label: "Speakers", deviceId: "s1" },
      { kind: "audiooutput", label: "Headphones", deviceId: "h1" },
    ]);
    const s = sink();
    expect(await playOnDevice("tts-1", "Headphones", s.el)).toBe("played");
    expect(s.chosen).toEqual(["h1"]);
    expect(s.played).toHaveLength(1);
  });

  it("finds a USB device chosen by the name Windows gives it", async () => {
    devices([
      { kind: "audiooutput", label: "Default - Speakers (Creative BT-W5) (041e:3130)", deviceId: "default" },
      { kind: "audiooutput", label: "Speakers (Creative BT-W5) (041e:3130)", deviceId: "u1" },
    ]);
    const s = sink();
    expect(await playOnDevice("tts-1", "Speakers (Creative BT-W5)", s.el)).toBe("played");
    expect(s.chosen).toEqual(["u1"]);
  });

  it("plays nothing when the device is unplugged, its name can't be read, or it can't be chosen", async () => {
    devices([{ kind: "audiooutput", label: "Speakers", deviceId: "s1" }]);
    const gone = sink();
    expect(await playOnDevice("tts-1", "Headphones", gone.el)).toBe("missing");
    expect(gone.played).toEqual([]);

    devices([{ kind: "audiooutput", label: "", deviceId: "h1" }]);
    const unnamed = sink();
    expect(await playOnDevice("tts-1", "Headphones", unnamed.el)).toBe("missing");
    expect(unnamed.played).toEqual([]);

    devices([{ kind: "audiooutput", label: "Headphones", deviceId: "h1" }]);
    const refused = sink({ refuse: true });
    expect(await playOnDevice("tts-1", "Headphones", refused.el)).toBe("missing");
    expect(refused.played).toEqual([]);
    const cannot = sink({ canChoose: false });
    expect(await playOnDevice("tts-1", "Headphones", cannot.el)).toBe("missing");
    expect(cannot.played).toEqual([]);
  });
});
