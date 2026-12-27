import { describe, expect, it } from "vitest";
import { encodeQr, qrSvgPath, type QrCode, type QrErrorLevel } from "./qr-code.js";

// A small, independent QR reader. Its tables are written out separately from the encoder's, so a slip in
// either shows up as a failed round trip rather than being shared by both.

const LEVELS: readonly QrErrorLevel[] = ["L", "M", "Q", "H"];

/** Data codewords for versions 1 to 40 (index 0 is version 1), by level. */
const DATA_CODEWORDS: Record<QrErrorLevel, readonly number[]> = {
  L: [
    19, 34, 55, 80, 108, 136, 156, 194, 232, 274, 324, 370, 428, 461, 523, 589, 647, 721, 795, 861, 932, 1006, 1094, 1174, 1276, 1370, 1468, 1531, 1631, 1735,
    1843, 1955, 2071, 2191, 2306, 2434, 2566, 2702, 2812, 2956,
  ],
  M: [
    16, 28, 44, 64, 86, 108, 124, 154, 182, 216, 254, 290, 334, 365, 415, 453, 507, 563, 627, 669, 714, 782, 860, 914, 1000, 1062, 1128, 1193, 1267, 1373, 1455,
    1541, 1631, 1725, 1812, 1914, 1992, 2102, 2216, 2334,
  ],
  Q: [
    13, 22, 34, 48, 62, 76, 88, 110, 132, 154, 180, 206, 244, 261, 295, 325, 367, 397, 445, 485, 512, 568, 614, 664, 718, 754, 808, 871, 911, 985, 1033, 1115,
    1171, 1231, 1286, 1354, 1426, 1502, 1582, 1666,
  ],
  H: [
    9, 16, 26, 36, 46, 60, 66, 86, 100, 122, 140, 158, 180, 197, 223, 253, 283, 313, 341, 385, 406, 442, 464, 514, 538, 596, 628, 661, 701, 745, 793, 845, 901,
    961, 986, 1054, 1096, 1142, 1222, 1276,
  ],
};

/** Error correction blocks for versions 1 to 40, by level. */
const BLOCKS: Record<QrErrorLevel, readonly number[]> = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
};

/** Alignment pattern centres for versions 1 to 40, as listed in the standard. */
const ALIGNMENT: readonly (readonly number[])[] = [
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
  [6, 30, 54],
  [6, 32, 58],
  [6, 34, 62],
  [6, 26, 46, 66],
  [6, 26, 48, 70],
  [6, 26, 50, 74],
  [6, 30, 54, 78],
  [6, 30, 56, 82],
  [6, 30, 58, 86],
  [6, 34, 62, 90],
  [6, 28, 50, 72, 94],
  [6, 26, 50, 74, 98],
  [6, 30, 54, 78, 102],
  [6, 28, 54, 80, 106],
  [6, 32, 58, 84, 110],
  [6, 30, 58, 86, 114],
  [6, 34, 62, 90, 118],
  [6, 26, 50, 74, 98, 122],
  [6, 30, 54, 78, 102, 126],
  [6, 26, 52, 78, 104, 130],
  [6, 30, 56, 82, 108, 134],
  [6, 34, 60, 86, 112, 138],
  [6, 30, 58, 86, 114, 142],
  [6, 34, 62, 90, 118, 146],
  [6, 30, 54, 78, 102, 126, 150],
  [6, 24, 50, 76, 102, 128, 154],
  [6, 28, 54, 80, 106, 132, 158],
  [6, 32, 58, 84, 110, 136, 162],
  [6, 26, 54, 82, 110, 138, 166],
  [6, 30, 58, 86, 114, 142, 170],
];

/** Remainder bits left over after the last codeword, by version. */
function remainderBits(version: number): number {
  if (version === 1) return 0;
  if (version <= 6) return 7;
  if (version <= 13) return 0;
  if (version <= 20) return 3;
  if (version <= 27) return 4;
  if (version <= 34) return 3;
  return 0;
}

/** Byte-mode capacity: data bits less the mode indicator and character count. */
function byteCapacity(version: number, level: QrErrorLevel): number {
  return Math.floor((DATA_CODEWORDS[level][version - 1]! * 8 - 4 - (version <= 9 ? 8 : 16)) / 8);
}

/** GF(256) multiplication by shift and add, reducing by 0x11D. */
function gfMul(a: number, b: number): number {
  let result = 0;
  while (b > 0) {
    if (b & 1) result ^= a;
    a <<= 1;
    if (a & 0x100) a ^= 0x11d;
    b >>= 1;
  }
  return result;
}

/** Remainder of a polynomial over GF(2) (as bits) divided by a generator. */
function gf2Mod(value: number, generator: number): number {
  const generatorLength = 32 - Math.clz32(generator);
  while (32 - Math.clz32(value) >= generatorLength) value ^= generator << (32 - Math.clz32(value) - generatorLength);
  return value;
}

/** The standard's mask conditions, in its own terms: i is the row, j the column. */
const READER_MASKS: readonly ((i: number, j: number) => boolean)[] = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (_i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
];

interface ReadResult {
  readonly text: string;
  readonly level: QrErrorLevel;
  readonly mask: number;
  readonly versionWord: number | null;
}

function readQr(qr: QrCode): ReadResult {
  const { size, version, modules } = qr;
  expect(size).toBe(17 + 4 * version);
  expect(modules).toHaveLength(size);
  for (const row of modules) expect(row).toHaveLength(size);
  const dark = (row: number, col: number): boolean => modules[row]![col]!;
  const readWord = (cells: readonly (readonly [number, number])[]): number => cells.reduce((word, [r, c]) => (word << 1) | (dark(r, c) ? 1 : 0), 0);

  // Format information, most significant bit first. Copy one wraps the top left finder; copy two is split
  // between the bottom left (bits 14 to 8) and top right (bits 7 to 0).
  const copyOne: [number, number][] = [
    ...[0, 1, 2, 3, 4, 5, 7, 8].map((c): [number, number] => [8, c]),
    ...[7, 5, 4, 3, 2, 1, 0].map((r): [number, number] => [r, 8]),
  ];
  const copyTwo: [number, number][] = [
    ...[1, 2, 3, 4, 5, 6, 7].map((k): [number, number] => [size - k, 8]),
    ...[8, 7, 6, 5, 4, 3, 2, 1].map((k): [number, number] => [8, size - k]),
  ];
  const format = readWord(copyOne);
  expect(readWord(copyTwo)).toBe(format);
  const unmasked = format ^ 0x5412;
  expect(gf2Mod(unmasked, 0x537)).toBe(0);
  const level = (["M", "L", "H", "Q"] as const)[unmasked >>> 13]!;
  const mask = (unmasked >>> 10) & 7;
  expect(dark(size - 8, 8)).toBe(true); // the dark module

  // Version information, versions 7 and up: bit k sits at row k / 3, column size - 11 + k % 3 (and transposed).
  let versionWord: number | null = null;
  if (version >= 7) {
    const topRight: [number, number][] = [];
    const bottomLeft: [number, number][] = [];
    for (let k = 17; k >= 0; k--) {
      topRight.push([Math.floor(k / 3), size - 11 + (k % 3)]);
      bottomLeft.push([size - 11 + (k % 3), Math.floor(k / 3)]);
    }
    versionWord = readWord(topRight);
    expect(readWord(bottomLeft)).toBe(versionWord);
    expect(versionWord >>> 12).toBe(version);
    expect(gf2Mod(versionWord, 0x1f25)).toBe(0);
  }

  // Which modules hold data.
  const centres = ALIGNMENT[version - 1]!;
  const isFunction = (r: number, c: number): boolean => {
    if (r < 9 && c < 9) return true; // top left finder, separator and format
    if (r < 9 && c >= size - 8) return true; // top right
    if (r >= size - 8 && c < 9) return true; // bottom left, including the dark module
    if (r === 6 || c === 6) return true; // timing
    if (version >= 7 && ((r < 6 && c >= size - 11 && c < size - 8) || (c < 6 && r >= size - 11 && r < size - 8))) return true;
    for (const cy of centres) {
      for (const cx of centres) {
        const onFinder = (cy === 6 && cx === 6) || (cy === 6 && cx === size - 7) || (cy === size - 7 && cx === 6);
        if (!onFinder && Math.abs(r - cy) <= 2 && Math.abs(c - cx) <= 2) return true;
      }
    }
    return false;
  };

  // Zigzag: column pairs from the right, alternately upwards and downwards, column 6 skipped.
  const bits: number[] = [];
  let pair = 0;
  for (let right = size - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    const goingUp = pair % 2 === 0;
    pair++;
    for (let k = 0; k < size; k++) {
      const r = goingUp ? size - 1 - k : k;
      for (const c of [right, right - 1]) {
        if (isFunction(r, c)) continue;
        bits.push((dark(r, c) ? 1 : 0) ^ (READER_MASKS[mask]!(r, c) ? 1 : 0));
      }
    }
  }
  expect(bits.length % 8).toBe(remainderBits(version));
  const codewords: number[] = [];
  for (let k = 0; k + 8 <= bits.length; k += 8) codewords.push(bits.slice(k, k + 8).reduce((byte, bit) => (byte << 1) | bit, 0));

  // De-interleave: data codewords round the blocks, then error correction codewords round the blocks.
  const total = codewords.length;
  const dataTotal = DATA_CODEWORDS[level][version - 1]!;
  const blockCount = BLOCKS[level][version - 1]!;
  expect((total - dataTotal) % blockCount).toBe(0);
  const eccLength = (total - dataTotal) / blockCount;
  const shortCount = blockCount - (total % blockCount);
  const dataLengths = Array.from({ length: blockCount }, (_, b) => Math.floor(total / blockCount) - eccLength + (b < shortCount ? 0 : 1));
  const blocks: number[][] = dataLengths.map(() => []);
  let next = 0;
  for (let k = 0; k < Math.max(...dataLengths); k++) {
    blocks.forEach((block, b) => {
      if (k < dataLengths[b]!) block.push(codewords[next++]!);
    });
  }
  for (let k = 0; k < eccLength; k++) for (const block of blocks) block.push(codewords[next++]!);
  expect(next).toBe(total);

  // Every syndrome (the block's polynomial at a^0 to a^(eccLength-1)) is zero for a valid code word.
  let alphaPower = 1;
  for (let k = 0; k < eccLength; k++) {
    for (const block of blocks) {
      const syndrome = block.reduce((sum, coefficient) => gfMul(sum, alphaPower) ^ coefficient, 0);
      expect(syndrome).toBe(0);
    }
    alphaPower = gfMul(alphaPower, 2);
  }

  // Byte mode data, then the terminator and padding.
  const data = blocks.flatMap((block, b) => block.slice(0, dataLengths[b]));
  const dataBits = data.flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((shift) => (byte >>> shift) & 1));
  let position = 0;
  const take = (length: number): number => {
    let value = 0;
    for (let k = 0; k < length; k++) value = (value << 1) | dataBits[position++]!;
    return value;
  };
  expect(take(4)).toBe(0b0100);
  const count = take(version <= 9 ? 8 : 16);
  const bytes = Uint8Array.from({ length: count }, () => take(8));
  const terminator = Math.min(4, dataBits.length - position);
  expect(take(terminator)).toBe(0);
  expect(take((8 - (position % 8)) % 8)).toBe(0);
  for (let pad = 0; position < dataBits.length; pad++) expect(take(8)).toBe(pad % 2 === 0 ? 0xec : 0x11);

  return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), level, mask, versionWord };
}

const PAIRING_LINK = "http://192.168.100.200:65535/pair#AbCdEf0123456789_-AbCdEf0123456789_-AbCdEf0";
const LONG_TEXT = "ShowSteward pairs your phone with the deck. ".repeat(6);

describe("encodeQr round trips", () => {
  const cases: [string, string][] = [
    ["empty text", ""],
    ["short ASCII", "Hello, stream!"],
    ["a pairing link", PAIRING_LINK],
    ["UTF-8 with non-ASCII", "Café £5 ✓ ストリーム 🎮"],
    ["long text", LONG_TEXT],
  ];
  for (const [name, text] of cases) {
    it(`reads back ${name} at every level`, () => {
      for (const level of LEVELS) {
        const qr = encodeQr(text, level);
        const read = readQr(qr);
        expect(read.text).toBe(text);
        expect(read.level).toBe(level);
      }
    });
  }

  it("needs version 7 or more for the long text, with version information present", () => {
    for (const level of ["L", "M"] as const) {
      const qr = encodeQr(LONG_TEXT, level);
      expect(qr.version).toBeGreaterThanOrEqual(10); // also exercises the 16-bit character count
      expect(readQr(qr).versionWord).not.toBeNull();
    }
    // Version 6-L holds 134 bytes, so 135 needs version 7, whose version information is 0x07C94 in the standard.
    const seven = encodeQr("x".repeat(135), "L");
    expect(seven.version).toBe(7);
    expect(readQr(seven).versionWord).toBe(0x07c94);
  });

  it("defaults to level M", () => {
    expect(readQr(encodeQr(PAIRING_LINK)).level).toBe("M");
  });
});

describe("encodeQr sizing", () => {
  it("picks the smallest version that fits", () => {
    // Version 1-M holds 14 bytes.
    expect(encodeQr("a".repeat(14), "M").version).toBe(1);
    expect(encodeQr("a".repeat(15), "M").version).toBe(2);
    // UTF-8 counts bytes, not characters: seven pound signs are 14 bytes, eight are 16.
    expect(encodeQr("£".repeat(7), "M").version).toBe(1);
    expect(encodeQr("£".repeat(8), "M").version).toBe(2);
  });

  // Version v is only chosen when v - 1 is too small, and the reader checks the data codeword count, so this pins every capacity.
  it("fills every version at every level to exactly its byte capacity", () => {
    const masksSeen = new Set<number>();
    for (const level of LEVELS) {
      for (let version = 1; version <= 40; version++) {
        const capacity = byteCapacity(version, level);
        const text = Array.from({ length: capacity }, (_, k) => String.fromCharCode(33 + ((k * 7) % 90))).join("");
        const qr = encodeQr(text, level);
        expect({ level, version: qr.version }).toEqual({ level, version });
        const read = readQr(qr);
        expect(read.text).toBe(text);
        masksSeen.add(read.mask);
      }
    }
    expect(masksSeen.size).toBeGreaterThan(4);
  }, 30_000);

  it("throws a plain error when the text does not fit", () => {
    expect(() => encodeQr("a".repeat(byteCapacity(40, "L") + 1), "L")).toThrow(/too long/);
    expect(() => encodeQr("a".repeat(byteCapacity(40, "H") + 1), "H")).toThrow(/too long/);
  });

  it("puts the three finder patterns in the corners", () => {
    const qr = encodeQr(PAIRING_LINK, "M");
    const finderAt = (top: number, left: number): boolean => {
      for (let dy = 0; dy < 7; dy++) {
        for (let dx = 0; dx < 7; dx++) {
          const ring = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          if (qr.modules[top + dy]![left + dx] !== (ring !== 2)) return false;
        }
      }
      return true;
    };
    expect(finderAt(0, 0)).toBe(true);
    expect(finderAt(0, qr.size - 7)).toBe(true);
    expect(finderAt(qr.size - 7, 0)).toBe(true);
    expect(finderAt(qr.size - 7, qr.size - 7)).toBe(false);
  });
});

describe("qrSvgPath", () => {
  it("draws exactly the dark modules with M, h, v and z only", () => {
    const qr = encodeQr(PAIRING_LINK, "M");
    for (const border of [4, 0]) {
      const path = qrSvgPath(qr, border);
      expect(path.replace(/[\d\s-]/g, "")).toMatch(/^[Mhvz]+$/);
      const rects = [...path.matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)];
      expect(rects.map((m) => m[0]).join("")).toBe(path);

      const covered = qr.modules.map((row) => row.map(() => false));
      for (const [, x, y, width, back] of rects) {
        expect(back).toBe(width);
        for (let k = 0; k < Number(width); k++) {
          const row = Number(y) - border;
          const col = Number(x) - border + k;
          expect(covered[row]![col]).toBe(false);
          covered[row]![col] = true;
        }
      }
      expect(covered).toEqual(qr.modules);
      const area = rects.reduce((sum, m) => sum + Number(m[3]), 0);
      expect(area).toBe(qr.modules.flat().filter(Boolean).length);
    }
    expect(qrSvgPath(qr).startsWith("M4 4h7v1h-7z")).toBe(true);
  });
});
