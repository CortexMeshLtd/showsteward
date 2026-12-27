/**
 * Files for the tests of the streamer's own themes. Not a test file itself: Vitest runs only
 * `*.unit.test.ts` and `*.int.test.ts`, and the `.test.` in its name keeps it out of the packed app.
 */

// Tiny files with just enough header for the media library to read (as assets/fixtures.ts makes them).
export const u32be = (n: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
export const chunk = (type: string, data: Buffer = Buffer.alloc(0)): Buffer =>
  Buffer.concat([u32be(data.length), Buffer.from(type, "latin1"), data, Buffer.alloc(4)]);
export function png(width: number, height: number, options: { seed?: number } = {}): Buffer {
  const ihdr = Buffer.concat([u32be(width), u32be(height), Buffer.from([8, 6, 0, 0, 0])]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", Buffer.from([options.seed ?? 0])),
    chunk("IEND"),
  ]);
}
export function font(): Buffer {
  const names = ["glyf", "loca", "cmap", "head", "hhea", "hmtx", "maxp", "name", "post"];
  const size = 54;
  const start = 12 + names.length * 16;
  const header = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.from([0, names.length]), Buffer.alloc(6)]);
  const records = names.map((t, i) => Buffer.concat([Buffer.from(t, "latin1"), Buffer.alloc(4), u32be(start + i * size), u32be(size)]));
  const tables = names.map((t) => {
    const data = Buffer.alloc(size);
    if (t === "head") data.writeUInt32BE(0x5f0f3cf5, 12);
    return data;
  });
  return Buffer.concat([header, ...records, ...tables]);
}

/** A JPEG's header; `jpeg(40, 20)` is 40 × 20. */
export function jpeg(width: number, height: number): Buffer {
  const app0 = Buffer.concat([Buffer.from([0xff, 0xe0, 0x00, 0x10]), Buffer.from("JFIF\0", "latin1"), Buffer.alloc(9)]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 8, height >> 8, height & 0xff, width >> 8, width & 0xff, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}

/** Stands in for the built page (packages/player/scripts/theme-page.mjs), with its places and a script of its own. */
export const PAGE_TEMPLATE = `<!DOCTYPE html>
<html><head>
<!-- THIS FILE IS A SHOWSTEWARD THEME -->
<script type="text/showsteward-theme" id="showsteward-theme">
%%SHOWSTEWARD-THEME%%
</script>%%SHOWSTEWARD-LOOKS%%</head>
<body><script type="text/plain" id="showsteward-picture">%%SHOWSTEWARD-PICTURE%%</script>
<script type="text/plain" id="showsteward-font">%%SHOWSTEWARD-FONT%%</script>%%SHOWSTEWARD-LOOK-FILES%%
<script>globalThis.ran = true</script></body></html>
`;
