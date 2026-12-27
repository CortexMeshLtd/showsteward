/**
 * Message framing on a byte stream: a 4-byte big-endian length, then that many bytes of
 * UTF-8 JSON. A length prefix (rather than newline-delimited text) lets the receiver refuse
 * an oversize message from its header alone, before buffering any of it.
 */

export const FRAME_HEADER_BYTES = 4;

/** Returns the framed bytes, or null when the text is larger than maxBytes once encoded. */
export function encodeFrame(text: string, maxBytes: number): Buffer | null {
  const length = Buffer.byteLength(text, "utf8");
  if (length > maxBytes) return null;
  const frame = Buffer.allocUnsafe(FRAME_HEADER_BYTES + length);
  frame.writeUInt32BE(length, 0);
  frame.write(text, FRAME_HEADER_BYTES, "utf8");
  return frame;
}

export interface FrameDecoder {
  /** Feed bytes as they arrive, in any chunking. Ignored after an error. */
  push(chunk: Uint8Array): void;
}

export interface FrameDecoderHandlers {
  message(text: string): void;
  /** Called once; the stream cannot be resynchronised after this, so the caller closes it. */
  error(reason: string): void;
}

export function createFrameDecoder(maxBytes: number, handlers: FrameDecoderHandlers): FrameDecoder {
  let chunks: Buffer[] = [];
  let buffered = 0;
  /** Body length of the frame being read, once its header is in. */
  let expected: number | null = null;
  let failed = false;

  /** Removes and returns the first n buffered bytes (n <= buffered). */
  const take = (n: number): Buffer => {
    if (n === 0) return Buffer.alloc(0);
    const first = chunks[0]!;
    if (first.length >= n) {
      const out = first.subarray(0, n);
      if (first.length === n) chunks.shift();
      else chunks[0] = first.subarray(n);
      buffered -= n;
      return out;
    }
    const all = Buffer.concat(chunks, buffered);
    chunks = all.length > n ? [all.subarray(n)] : [];
    buffered -= n;
    return all.subarray(0, n);
  };

  return {
    push(chunk) {
      if (failed || chunk.length === 0) return;
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      buffered += chunk.length;
      for (;;) {
        if (expected === null) {
          if (buffered < FRAME_HEADER_BYTES) return;
          expected = take(FRAME_HEADER_BYTES).readUInt32BE(0);
          if (expected > maxBytes) {
            failed = true;
            chunks = [];
            handlers.error(`message is too large (${expected} bytes, limit ${maxBytes})`);
            return;
          }
        }
        if (buffered < expected) return;
        const body = take(expected);
        expected = null;
        handlers.message(body.toString("utf8"));
      }
    },
  };
}
