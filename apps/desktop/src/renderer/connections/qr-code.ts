/**
 * A small, dependency-free QR code encoder (ISO/IEC 18004), for the pairing code the Studio shows a phone.
 * Byte mode only: the text is encoded as UTF-8, in the smallest version that fits at the chosen error level.
 */

export type QrErrorLevel = "L" | "M" | "Q" | "H";

export interface QrCode {
  readonly version: number;
  readonly size: number;
  /** modules[y][x], true = dark */
  readonly modules: readonly (readonly boolean[])[];
}

/** Row in the tables below for each level. */
const LEVEL_INDEX: Record<QrErrorLevel, number> = { L: 0, M: 1, Q: 2, H: 3 };

/** The two level bits in the format information (the standard's order is not L, M, Q, H). */
const LEVEL_FORMAT_BITS: Record<QrErrorLevel, number> = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

// Error correction codewords in each block, by [level][version]. Index 0 is unused.
const ECC_CODEWORDS_PER_BLOCK: readonly (readonly number[])[] = [
  [
    0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
  [
    0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
    28, 28,
  ],
  [
    0, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
  [
    0, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
];

// Number of error correction blocks, by [level][version]. Index 0 is unused.
const ECC_BLOCK_COUNT: readonly (readonly number[])[] = [
  [0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  [0, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  [0, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
];

const MIN_VERSION = 1;
const MAX_VERSION = 40;

/** Encodes text as UTF-8 in byte mode, in the smallest version (1 to 40) that fits at that error level; throws an Error with a plain message if it does not fit. */
export function encodeQr(text: string, level: QrErrorLevel = "M"): QrCode {
  const bytes = new TextEncoder().encode(text);
  for (let version = MIN_VERSION; version <= MAX_VERSION; version++) {
    const layout = buildFunctionPatterns(version);
    const dataCodewords = dataCodewordCount(version, level, layout.dataModuleCount);
    const countBits = version <= 9 ? 8 : 16;
    if (4 + countBits + bytes.length * 8 > dataCodewords * 8) continue;

    const data = encodeData(bytes, countBits, dataCodewords);
    const codewords = addErrorCorrection(data, version, level, layout.dataModuleCount);
    placeCodewords(layout, codewords);
    applyBestMask(layout, level);
    return { version, size: layout.size, modules: layout.dark };
  }
  throw new Error(`This text is too long for a QR code (${bytes.length} bytes at error level ${level}).`);
}

/** One SVG path (viewBox "0 0 size+2*border size+2*border") drawing every dark module as a unit square, e.g. "M4 4h1v1h-1z...", merging runs of dark modules in a row into one rectangle is welcome. */
export function qrSvgPath(qr: QrCode, border = 4): string {
  const parts: string[] = [];
  qr.modules.forEach((row, y) => {
    let x = 0;
    while (x < qr.size) {
      if (!row[x]) {
        x++;
        continue;
      }
      // One rectangle for each run of dark modules in the row.
      const start = x;
      while (x < qr.size && row[x]) x++;
      const run = x - start;
      parts.push(`M${start + border} ${y + border}h${run}v1h-${run}z`);
    }
  });
  return parts.join("");
}

// ---------------------------------------------------------------------------
// Data bits and error correction
// ---------------------------------------------------------------------------

/** Data codewords available at a version and level: all codewords minus the error correction ones. */
function dataCodewordCount(version: number, level: QrErrorLevel, dataModuleCount: number): number {
  const total = Math.floor(dataModuleCount / 8);
  const row = LEVEL_INDEX[level];
  return total - ECC_CODEWORDS_PER_BLOCK[row]![version]! * ECC_BLOCK_COUNT[row]![version]!;
}

/** Mode indicator, character count, the bytes, then terminator and padding to fill the data codewords. */
function encodeData(bytes: Uint8Array, countBits: number, dataCodewords: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number): void => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits);
  for (const byte of bytes) push(byte, 8);

  const capacity = dataCodewords * 8;
  push(0, Math.min(4, capacity - bits.length)); // terminator
  push(0, (8 - (bits.length % 8)) % 8); // pad to a byte boundary

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j]!;
    codewords.push(byte);
  }
  for (let pad = 0xec; codewords.length < dataCodewords; pad ^= 0xec ^ 0x11) codewords.push(pad);
  return codewords;
}

/** Splits the data into blocks, adds Reed-Solomon codewords to each, and interleaves them. */
function addErrorCorrection(data: readonly number[], version: number, level: QrErrorLevel, dataModuleCount: number): number[] {
  const row = LEVEL_INDEX[level];
  const blockCount = ECC_BLOCK_COUNT[row]![version]!;
  const eccLength = ECC_CODEWORDS_PER_BLOCK[row]![version]!;
  const total = Math.floor(dataModuleCount / 8);
  // Some blocks hold one more data codeword than others; the shorter ones come first.
  const shortBlockCount = blockCount - (total % blockCount);
  const shortDataLength = Math.floor(total / blockCount) - eccLength;
  const generator = rsGenerator(eccLength);

  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let offset = 0;
  for (let b = 0; b < blockCount; b++) {
    const length = shortDataLength + (b < shortBlockCount ? 0 : 1);
    const block = data.slice(offset, offset + length);
    offset += length;
    dataBlocks.push(block);
    eccBlocks.push(rsRemainder(block, generator));
  }

  const result: number[] = [];
  for (let i = 0; i <= shortDataLength; i++) {
    for (const block of dataBlocks) if (i < block.length) result.push(block[i]!);
  }
  for (let i = 0; i < eccLength; i++) {
    for (const block of eccBlocks) result.push(block[i]!);
  }
  return result;
}

// GF(256) with the QR polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D), as exponent and logarithm tables.
const GF_EXP: number[] = [];
const GF_LOG: number[] = new Array<number>(256).fill(0);
for (let i = 0, x = 1; i < 255; i++) {
  GF_EXP[i] = x;
  GF_LOG[x] = i;
  x <<= 1;
  if (x & 0x100) x ^= 0x11d;
}

function gfMultiply(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[(GF_LOG[a]! + GF_LOG[b]!) % 255]!;
}

/** The generator polynomial (x - a^0)(x - a^1)...(x - a^(degree-1)), coefficients from the highest power down. */
function rsGenerator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    poly.forEach((coefficient, j) => {
      next[j]! ^= coefficient; // times x
      next[j + 1]! ^= gfMultiply(coefficient, GF_EXP[i]!); // times a^i (adding and subtracting are the same here)
    });
    poly = next;
  }
  return poly;
}

/** The remainder of data(x) * x^degree divided by the generator: the error correction codewords. */
function rsRemainder(data: readonly number[], generator: readonly number[]): number[] {
  const degree = generator.length - 1;
  const remainder = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    for (let j = 0; j < degree; j++) remainder[j]! ^= gfMultiply(generator[j + 1]!, factor);
  }
  return remainder;
}

// ---------------------------------------------------------------------------
// The module grid
// ---------------------------------------------------------------------------

interface Layout {
  readonly size: number;
  readonly dark: boolean[][];
  /** Modules that belong to a function pattern or the format and version areas; data never goes there. */
  readonly reserved: boolean[][];
  /** Modules left for data and error correction codewords (and any remainder bits). */
  readonly dataModuleCount: number;
}

/** Draws the finders, separators, timing, alignment patterns and dark module, and reserves the format and version areas. */
function buildFunctionPatterns(version: number): Layout {
  const size = 17 + 4 * version;
  const dark = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const reserved = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  const set = (x: number, y: number, isDark: boolean): void => {
    dark[y]![x] = isDark;
    reserved[y]![x] = true;
  };

  // Timing patterns along row 6 and column 6 (the finders draw over their ends).
  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // Finder patterns with their light separators, in three corners.
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || x >= size || y < 0 || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy)); // 0 to 4 from the centre
        set(x, y, ring !== 2 && ring !== 4);
      }
    }
  }

  // Alignment patterns at every pair of centres, except where they would sit on a finder.
  const centres = alignmentCentres(version);
  const last = centres.length - 1;
  centres.forEach((cy, i) => {
    centres.forEach((cx, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    });
  });

  // Format information areas (filled in once the mask is chosen), and the dark module.
  for (let i = 0; i < 9; i++) {
    if (i === 6) continue; // the timing patterns cross here
    set(8, i, false);
    set(i, 8, false);
  }
  for (let i = 0; i < 8; i++) {
    set(size - 1 - i, 8, false);
    set(8, size - 1 - i, false);
  }
  set(8, size - 8, true);

  // Version information, versions 7 and up: two 6 by 3 blocks beside the top right and bottom left finders.
  if (version >= 7) {
    const bits = versionInformation(version);
    for (let i = 0; i < 18; i++) {
      const bit = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, bit);
      set(b, a, bit);
    }
  }

  let dataModuleCount = 0;
  for (const row of reserved) for (const isReserved of row) if (!isReserved) dataModuleCount++;
  return { size, dark, reserved, dataModuleCount };
}

/** Centre coordinates of the alignment patterns: 6, then evenly spaced (by an even step) up to size - 7. */
function alignmentCentres(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const size = 17 + 4 * version;
  // Version 32 is the one exception to the spacing rule in the standard's table.
  const step = version === 32 ? 26 : Math.ceil((size - 13) / (count - 1) / 2) * 2;
  const centres = [6];
  for (let k = count - 2; k >= 0; k--) centres.push(size - 7 - k * step);
  return centres;
}

/** Writes the codewords' bits, most significant first, in the zigzag order: two columns at a time from the right, up then down. */
function placeCodewords(layout: Layout, codewords: readonly number[]): void {
  const { size, dark, reserved } = layout;
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2, upward = !upward) {
    if (right === 6) right = 5; // the vertical timing pattern takes column 6 out of the zigzag
    for (let step = 0; step < size; step++) {
      const y = upward ? size - 1 - step : step;
      for (const x of [right, right - 1]) {
        if (reserved[y]![x]) continue;
        // Any modules past the last codeword are remainder bits, left light before masking.
        if (bitIndex < totalBits) dark[y]![x] = ((codewords[bitIndex >>> 3]! >>> (7 - (bitIndex & 7))) & 1) === 1;
        bitIndex++;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Masks, format and version information
// ---------------------------------------------------------------------------

/** The eight data masks: true where the module flips. x is the column, y the row. */
const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** Tries all eight masks, keeps the one with the lowest penalty score, and writes its format information. */
function applyBestMask(layout: Layout, level: QrErrorLevel): void {
  let best = -1;
  let bestPenalty = Infinity;
  for (let mask = 0; mask < MASKS.length; mask++) {
    applyMask(layout, mask);
    drawFormatInformation(layout, level, mask);
    const penalty = penaltyScore(layout.dark);
    if (penalty < bestPenalty) {
      best = mask;
      bestPenalty = penalty;
    }
    applyMask(layout, mask); // masking twice undoes it
  }
  applyMask(layout, best);
  drawFormatInformation(layout, level, best);
}

function applyMask(layout: Layout, mask: number): void {
  const flips = MASKS[mask]!;
  for (let y = 0; y < layout.size; y++) {
    for (let x = 0; x < layout.size; x++) {
      if (!layout.reserved[y]![x] && flips(x, y)) layout.dark[y]![x] = !layout.dark[y]![x];
    }
  }
}

/** The remainder of value(x) * x^degree divided by the generator polynomial, over GF(2). */
function bchRemainder(value: number, generator: number, degree: number): number {
  let remainder = value << degree;
  for (let bit = 31 - Math.clz32(remainder); bit >= degree; bit--) {
    if ((remainder >>> bit) & 1) remainder ^= generator << (bit - degree);
  }
  return remainder;
}

/** 15 format bits: level and mask, a BCH(15,5) code, then XOR with 0x5412 so the bits are never all light. */
function formatInformation(level: QrErrorLevel, mask: number): number {
  const data = (LEVEL_FORMAT_BITS[level] << 3) | mask;
  return ((data << 10) | bchRemainder(data, 0x537, 10)) ^ 0x5412;
}

/** 18 version bits: the version, then a BCH(18,6) code. */
function versionInformation(version: number): number {
  return (version << 12) | bchRemainder(version, 0x1f25, 12);
}

/** Writes both copies of the format information. Bit 0 is the least significant. */
function drawFormatInformation(layout: Layout, level: QrErrorLevel, mask: number): void {
  const { size, dark } = layout;
  const bits = formatInformation(level, mask);
  const bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
  // First copy, around the top left finder: down column 8 for bits 0 to 7 (skipping the timing row), then leftwards along row 8.
  for (let i = 0; i <= 5; i++) dark[i]![8] = bit(i);
  dark[7]![8] = bit(6);
  dark[8]![8] = bit(7);
  dark[8]![7] = bit(8);
  for (let i = 9; i < 15; i++) dark[8]![14 - i] = bit(i);
  // Second copy: row 8 beside the top right finder (bits 0 to 7), then column 8 beside the bottom left finder (bits 8 to 14).
  for (let i = 0; i < 8; i++) dark[8]![size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) dark[size - 15 + i]![8] = bit(i);
}

/** The standard's four penalty rules; a lower score means a mask that is easier to scan. */
function penaltyScore(dark: readonly (readonly boolean[])[]): number {
  const size = dark.length;
  const at = (x: number, y: number): boolean => dark[y]![x]!;
  let penalty = 0;

  // Rule 1: runs of five or more modules of one colour in a row or column score 3, plus 1 for each module past five.
  // Rule 3: the finder-like pattern dark-light-dark-dark-dark-light-dark with four light modules on either side scores 40.
  const finderLike = [true, false, true, true, true, false, true, false, false, false, false];
  const finderLikeReversed = [...finderLike].reverse();
  const lines: (readonly boolean[])[] = [...dark];
  for (let x = 0; x < size; x++) lines.push(dark.map((row) => row[x]!));
  for (const line of lines) {
    let runLength = 1;
    for (let b = 1; b <= size; b++) {
      if (b < size && line[b] === line[b - 1]) {
        runLength++;
        continue;
      }
      if (runLength >= 5) penalty += 3 + (runLength - 5);
      runLength = 1;
    }
    for (let b = 0; b + 11 <= size; b++) {
      if (finderLike.every((value, k) => line[b + k] === value)) penalty += 40;
      if (finderLikeReversed.every((value, k) => line[b + k] === value)) penalty += 40;
    }
  }

  // Rule 2: every 2 by 2 block of one colour scores 3.
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const colour = at(x, y);
      if (at(x + 1, y) === colour && at(x, y + 1) === colour && at(x + 1, y + 1) === colour) penalty += 3;
    }
  }

  // Rule 4: 10 for each full 5% the share of dark modules is away from 50%.
  let darkCount = 0;
  for (const row of dark) for (const isDark of row) if (isDark) darkCount++;
  penalty += Math.floor(Math.abs((darkCount * 100) / (size * size) - 50) / 5) * 10;
  return penalty;
}
