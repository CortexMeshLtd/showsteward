import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WebSoundPageMessage } from "@showsteward/protocol";
import { createLiveInput, musicQuality, type LiveInput } from "./live-input.js";

const OFFER = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1\r\n";

/** A connection that does as it is told. */
class FakeConnection extends EventTarget {
  connectionState = "new";
  closed = false;
  setRemoteDescription = (): Promise<void> => Promise.resolve();
  createAnswer = (): Promise<{ sdp: string }> => Promise.resolve({ sdp: OFFER });
  setLocalDescription = (): Promise<void> => Promise.resolve();
  close(): void {
    this.closed = true;
  }
  becomes(state: string): void {
    this.connectionState = state;
    this.dispatchEvent(new Event("connectionstatechange"));
  }
  sound(): void {
    this.dispatchEvent(Object.assign(new Event("track"), { receiver: { jitterBufferTarget: null }, track: {} }));
  }
}
class FakeContext extends EventTarget {
  state = "running";
  currentTime = 0;
  readonly wires: string[] = [];
  private node(name: string): object {
    return {
      gain: { value: 1, setTargetAtTime: (to: number) => this.wires.push(`${name} to ${to}`), cancelScheduledValues: () => undefined },
      connect: (to: { name?: string }) => (this.wires.push(`${name} > ${to.name ?? "?"}`), to),
      disconnect: () => this.wires.push(`${name} off`),
      name,
    };
  }
  createMediaStreamSource = (): object => this.node("stream");
  createGain = (): object => this.node("fade");
}

describe("the web player's sound at a music output", () => {
  let said: WebSoundPageMessage[];
  let made: FakeConnection[];
  let context: FakeContext;
  let playing: boolean[];
  let released: number;
  let live: LiveInput;
  const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("MediaStream", class {});
    [said, made, context, playing, released] = [[], [], new FakeContext(), [], 0];
    live = createLiveInput({
      open: () => ({ context: context as unknown as AudioContext, input: { name: "music volume" } as unknown as AudioNode, release: () => released++ }),
      say: (message) => said.push(message),
      onPlaying: (on) => playing.push(on),
      createConnection: () => {
        const connection = new FakeConnection();
        made.push(connection);
        return connection as unknown as RTCPeerConnection;
      },
      createElement: () => ({ play: () => Promise.resolve() }) as unknown as HTMLAudioElement,
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function connect(key = "a"): Promise<FakeConnection> {
    live.message({ kind: "live", key, sdp: OFFER });
    await settle();
    const connection = made.at(-1)!;
    connection.sound();
    connection.becomes("connected");
    return connection;
  }

  it("answers, plays through the music's volume, and says it is connected only then", async () => {
    live.message({ kind: "live", key: "a", sdp: OFFER });
    await settle();
    expect(said).toEqual([{ kind: "live", key: "a", sdp: musicQuality(OFFER) }]);
    made[0]!.becomes("connected");
    expect(live.playing()).toBe(false); // connected, but nothing to hear yet
    made[0]!.sound();
    expect(context.wires).toEqual(["stream > fade", "fade > music volume", "fade to 1"]);
    expect(said[1]).toEqual({ kind: "live-state", key: "a", state: "connected" });
    expect(playing).toEqual([true]);
  });

  it("does not say it is connected while the browser keeps the page quiet", async () => {
    context.state = "suspended";
    await connect();
    expect(said).toHaveLength(1);
    context.state = "running";
    context.dispatchEvent(new Event("statechange"));
    expect(said).toHaveLength(2);
  });

  it("lets go when it is over, and takes a new one in place of the old", async () => {
    const first = await connect("a");
    const second = await connect("b");
    expect([first.closed, second.closed]).toEqual([true, false]);
    live.message({ kind: "live-end" });
    expect(second.closed).toBe(true);
    await vi.advanceTimersByTimeAsync(200);
    expect(released).toBe(2);
    expect(context.wires.filter((w) => w === "stream off")).toHaveLength(2);
    expect(live.playing()).toBe(false);
    expect(said.filter((m) => m.kind === "live-state" && m.state === "lost")).toEqual([]); // told to, so nothing was lost
  });

  it("rides out a short break, and says a long one or a failure is lost", async () => {
    const first = await connect("a");
    first.becomes("disconnected");
    await vi.advanceTimersByTimeAsync(2_000);
    first.becomes("connected");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(live.playing()).toBe(true);
    first.becomes("disconnected");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(said.at(-1)).toEqual({ kind: "live-state", key: "a", state: "lost" });
    const second = await connect("b");
    second.becomes("failed");
    expect(said.at(-1)).toEqual({ kind: "live-state", key: "b", state: "lost" });
    expect(playing).toEqual([true, false, true, false]);
  });

  it("asks for stereo at a rate for music, once", () => {
    const line = "a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000\r\n";
    expect(musicQuality(OFFER)).toContain(line);
    expect(musicQuality(musicQuality(OFFER))).toBe(musicQuality(OFFER));
    expect(musicQuality(OFFER.replace(/a=fmtp.*\r\n/, ""))).toContain("a=fmtp:111 stereo=1;");
    expect(musicQuality("v=0\r\n")).toBe("v=0\r\n");
  });
});
