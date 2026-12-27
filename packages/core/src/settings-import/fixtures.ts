/**
 * Made-up files for the tests: an app archive (app.asar) and tiny WebM files with just enough header
 * for the media library to read (as assets/fixtures.ts makes them). Nothing of V1's own is used.
 * Not exported from the module.
 */
import { V1_COMMAND_VIDEOS } from "./v1-program.js";

const text = (s: string): Buffer => Buffer.from(s, "latin1");

// EBML (WebM): ids as given, sizes written as four-byte numbers.
function el(id: number, ...payload: Buffer[]): Buffer {
  const idBytes: number[] = [];
  for (let v = id; v > 0; v = Math.floor(v / 256)) idBytes.unshift(v & 0xff);
  const data = Buffer.concat(payload);
  const size = Buffer.from([0x10 | (data.length >>> 24), (data.length >>> 16) & 0xff, (data.length >>> 8) & 0xff, data.length & 0xff]);
  return Buffer.concat([Buffer.from(idBytes), size, data]);
}
const uintEl = (id: number, n: number): Buffer => el(id, Buffer.from([n >> 8, n & 0xff]));

/** A tiny transparent VP9 WebM: a header and nothing to play. `seed` makes each one different. */
export function tinyWebm(options: { width: number; height: number; ms: number; seed?: number }): Buffer {
  const header = el(0x1a45dfa3, el(0x4282, text("webm")));
  const duration = Buffer.alloc(4);
  duration.writeFloatBE(options.ms);
  const info = el(0x1549a966, el(0x2ad7b1, Buffer.from([0x0f, 0x42, 0x40])), el(0x4489, duration));
  const video = el(0xe0, uintEl(0xb0, options.width), uintEl(0xba, options.height), el(0x53c0, Buffer.from([1])));
  const track = el(0xae, el(0x83, Buffer.from([1])), el(0x86, text("V_VP9")), video);
  const cluster = Buffer.alloc(16);
  cluster.writeUInt32BE(options.seed ?? 0);
  const segment = el(0x18538067, info, el(0x1654ae6b, track), el(0x1f43b675, cluster));
  return Buffer.concat([header, segment]);
}

/** An app archive holding these files ("a/b.webm" -> bytes). Those named in `unpacked` are left out of it, for app.asar.unpacked. */
export function makeAsar(files: Readonly<Record<string, Buffer>>, unpacked: readonly string[] = []): Buffer {
  type Node = { files: Record<string, Node | { size: number; offset?: string; unpacked?: boolean }> };
  const root: Node = { files: {} };
  const data: Buffer[] = [];
  let offset = 0;
  for (const [where, bytes] of Object.entries(files)) {
    const parts = where.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) node = (node.files[part] ??= { files: {} }) as Node;
    const name = parts[parts.length - 1]!;
    if (unpacked.includes(where)) node.files[name] = { size: bytes.length, unpacked: true };
    else {
      node.files[name] = { size: bytes.length, offset: String(offset) };
      data.push(bytes);
      offset += bytes.length;
    }
  }
  const json = Buffer.from(JSON.stringify(root), "utf8");
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4)]);
  const pickle = Buffer.alloc(8);
  pickle.writeUInt32LE(4 + padded.length, 0);
  pickle.writeUInt32LE(json.length, 4);
  const header = Buffer.concat([pickle, padded]);
  const sizes = Buffer.alloc(8);
  sizes.writeUInt32LE(4, 0);
  sizes.writeUInt32LE(header.length, 4);
  return Buffer.concat([sizes, header, ...data]);
}

/** V1's 20 command videos as tiny made-up WebM files, by their path inside V1's archive. */
export function madeUpV1Videos(only?: readonly string[]): Record<string, Buffer> {
  return Object.fromEntries(
    V1_COMMAND_VIDEOS.filter((c) => !only || only.includes(c.name)).map((c, i) => [
      `public/media/commands/cmd_${c.name}.webm`,
      tinyWebm({ width: 1920, height: c.height, ms: Math.round(c.seconds * 1000), seed: i + 1 }),
    ]),
  );
}
