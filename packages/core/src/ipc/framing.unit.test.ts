import { duplexPair } from "node:stream";
import { describe, expect, it } from "vitest";
import { createStreamChannel } from "./channel.js";
import { createFrameDecoder, encodeFrame } from "./framing.js";

function decodeInChunks(bytes: Buffer, size: number, maxBytes = 1024): { messages: string[]; errors: string[] } {
  const messages: string[] = [];
  const errors: string[] = [];
  const decoder = createFrameDecoder(maxBytes, { message: (t) => messages.push(t), error: (e) => errors.push(e) });
  for (let i = 0; i < bytes.length; i += size) decoder.push(bytes.subarray(i, i + size));
  return { messages, errors };
}

describe("framing", () => {
  it("decodes the same messages however the bytes are split or merged", () => {
    const texts = ['{"kind":"hello","protocolVersion":1}', '{"text":"€ and 😀"}', ""];
    const bytes = Buffer.concat(texts.map((t) => encodeFrame(t, 1024)!));
    for (const size of [bytes.length, 1, 3, 7]) {
      expect(decodeInChunks(bytes, size), `chunks of ${size}`).toEqual({ messages: texts, errors: [] });
    }
  });

  it("refuses an oversize message from its header alone, counting UTF-8 bytes", () => {
    // 40 euro signs are 40 characters but 120 bytes.
    expect(encodeFrame("€".repeat(40), 100)).toBeNull();
    const header = Buffer.alloc(4);
    header.writeUInt32BE(101);
    const after = encodeFrame("{}", 100)!;
    const result = decodeInChunks(Buffer.concat([header, after]), 2, 100);
    expect(result.messages).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("too large")]);
  });

  it("carries messages over an in-memory stream and closes the channel on an oversize frame", async () => {
    const [left, right] = duplexPair();
    const a = createStreamChannel(left, { maxBytes: 100 });
    const b = createStreamChannel(right, { maxBytes: 100 });
    const received: string[] = [];
    const closed = new Promise<string>((resolve) => b.start({ message: (t) => received.push(t), close: resolve }));
    a.start({ message: () => undefined, close: () => undefined });

    expect(a.send('{"n":1}')).toBe(true);
    expect(a.send("x".repeat(101))).toBe(false); // the sender refuses too
    const header = Buffer.alloc(4);
    header.writeUInt32BE(5000);
    left.write(header); // a misbehaving peer

    expect(await closed).toContain("too large");
    expect(received).toEqual(['{"n":1}']);
  });
});
