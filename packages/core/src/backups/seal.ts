/**
 * The password lock for scheduled backups (decision 67, S-61). Node's own crypto only.
 *
 * A locked file is a short plain header, then the sealed bytes in 1 MB pieces:
 *
 *   header  "SHOWSTEWARD-BACKUP-LOCKED" (25 bytes), version (1), scrypt log2 N, r, p (1 byte each),
 *           salt length (1) and salt (16 random bytes, new for every file), piece size (4, little-endian),
 *           check (32): HMAC-SHA-256 of everything before it, under a key made from the password
 *   pieces  AES-256-GCM: the sealed bytes, then the 16-byte tag
 *
 * scrypt (N 2^17, r 8, p 1) turns the password and salt into 64 bytes: the first 32 are the AES key,
 * the last 32 the check's key. The check says "wrong password" before any piece is tried, and covers
 * the header, so a changed header is refused too. Each piece's nonce holds its number, and its
 * number, whether it is the last, and the whole header are bound in as additional data: a changed,
 * cut or reordered file fails its tag and is refused, never half opened. Every piece is checked
 * before its bytes are handed on. Nothing else is in the open, not even what the file holds.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { open } from "node:fs/promises";
import { BACKUP_LOCKED_MAGIC } from "@showsteward/protocol";

const MAGIC = Buffer.from(BACKUP_LOCKED_MAGIC, "ascii");
export const SEAL_VERSION = 1;
export const SEAL_PIECE_BYTES = 1024 * 1024;
const SALT_BYTES = 16;
const TAG_BYTES = 16;
const CHECK_BYTES = 32;
/** magic, version, log2 N, r, p, salt length, salt, piece size, check. */
const HEADER_BYTES = MAGIC.length + 1 + 3 + 1 + SALT_BYTES + 4 + CHECK_BYTES;

export interface ScryptCost {
  /** log2 of N. */
  logN: number;
  r: number;
  p: number;
}
/** Decision 67: N 2^17, r 8, p 1 (about 128 MB of memory and half a second per try). */
export const SEAL_SCRYPT: ScryptCost = { logN: 17, r: 8, p: 1 };
/** The most a file may ask for when it is opened: a file can't make ShowSteward use gigabytes to try a password. */
const MOST: ScryptCost = { logN: 20, r: 16, p: 4 };

export type SealProblem = "not-locked" | "too-new" | "wrong-password" | "damaged";

export class SealError extends Error {
  constructor(
    readonly problem: SealProblem,
    message: string,
  ) {
    super(message);
    this.name = "SealError";
  }
}

const damaged = (): SealError => new SealError("damaged", "This backup is damaged or cut short.");

export interface SealHeader {
  version: number;
  cost: ScryptCost;
  salt: Buffer;
  pieceBytes: number;
  /** The header's bytes up to the check. */
  body: Buffer;
  check: Buffer;
  /** The header's length in the file. */
  bytes: number;
}

/** True when these first bytes start a locked backup. */
export const isLockedHead = (head: Uint8Array): boolean => head.length >= MAGIC.length && MAGIC.equals(Buffer.from(head.buffer, head.byteOffset, MAGIC.length));

/** Reads a locked backup's header from its first bytes (at least SEAL_HEADER_BYTES). Throws SealError. */
export function readSealHeader(head: Buffer): SealHeader {
  if (!isLockedHead(head)) throw new SealError("not-locked", "This file isn't a locked ShowSteward backup.");
  if (head.length <= MAGIC.length) throw damaged();
  const version = head[MAGIC.length]!;
  if (version > SEAL_VERSION) throw new SealError("too-new", "Update ShowSteward first: this backup was made by a newer version.");
  if (version !== SEAL_VERSION || head.length < HEADER_BYTES) throw damaged();
  let at = MAGIC.length + 1;
  const cost = { logN: head[at]!, r: head[at + 1]!, p: head[at + 2]! };
  at += 3;
  if (cost.logN < 1 || cost.r < 1 || cost.p < 1 || cost.logN > MOST.logN || cost.r > MOST.r || cost.p > MOST.p) throw damaged();
  if (head[at] !== SALT_BYTES) throw damaged();
  at += 1;
  const salt = Buffer.from(head.subarray(at, at + SALT_BYTES));
  at += SALT_BYTES;
  const pieceBytes = head.readUInt32LE(at);
  at += 4;
  if (pieceBytes < 16 || pieceBytes > 16 * 1024 * 1024) throw damaged();
  return {
    version,
    cost,
    salt,
    pieceBytes,
    body: Buffer.from(head.subarray(0, at)),
    check: Buffer.from(head.subarray(at, at + CHECK_BYTES)),
    bytes: HEADER_BYTES,
  };
}
export const SEAL_HEADER_BYTES = HEADER_BYTES;

function deriveKeys(password: string, salt: Buffer, cost: ScryptCost): Promise<{ key: Buffer; checkKey: Buffer }> {
  const N = 2 ** cost.logN;
  return new Promise((resolve, reject) =>
    // The same password typed on a Mac and on Windows gives the same bytes.
    scrypt(password.normalize("NFC"), salt, 64, { N, r: cost.r, p: cost.p, maxmem: Math.max(32 * 1024 * 1024, 256 * N * cost.r * cost.p) }, (err, out) =>
      err ? reject(err) : resolve({ key: out.subarray(0, 32), checkKey: out.subarray(32) }),
    ),
  );
}

const nonceFor = (index: number): Buffer => {
  const nonce = Buffer.alloc(12);
  nonce.writeBigUInt64BE(BigInt(index), 4);
  return nonce;
};
const aadFor = (header: Buffer, index: number, last: boolean): Buffer => {
  const tail = Buffer.alloc(9);
  tail.writeBigUInt64BE(BigInt(index), 0);
  tail[8] = last ? 1 : 0;
  return Buffer.concat([header, tail]);
};

/** The size of a locked file holding `plainBytes`. */
export function sealedBytes(plainBytes: number, pieceBytes = SEAL_PIECE_BYTES): number {
  const pieces = Math.max(1, Math.ceil(plainBytes / pieceBytes));
  return HEADER_BYTES + plainBytes + pieces * TAG_BYTES;
}

export interface SealOptions {
  /** Tests only: a cheaper scrypt. */
  cost?: ScryptCost;
  /** Tests only: smaller pieces. */
  pieceBytes?: number;
}

export interface Sealer {
  write(chunk: Buffer): Promise<void>;
  /** Seals the last piece. */
  end(): Promise<void>;
}

/** Seals what is written to it and hands the locked file's bytes, header first, to `out`. */
export async function createSealer(out: (chunk: Buffer) => Promise<void>, password: string, o: SealOptions = {}): Promise<Sealer> {
  const cost = o.cost ?? SEAL_SCRYPT;
  const pieceBytes = o.pieceBytes ?? SEAL_PIECE_BYTES;
  const salt = randomBytes(SALT_BYTES);
  const body = Buffer.alloc(HEADER_BYTES - CHECK_BYTES);
  let at = MAGIC.copy(body, 0);
  body[at++] = SEAL_VERSION;
  body[at++] = cost.logN;
  body[at++] = cost.r;
  body[at++] = cost.p;
  body[at++] = SALT_BYTES;
  at += salt.copy(body, at);
  body.writeUInt32LE(pieceBytes, at);
  const { key, checkKey } = await deriveKeys(password, salt, cost);
  const header = Buffer.concat([body, createHmac("sha256", checkKey).update(body).digest()]);
  await out(header);

  let index = 0;
  let held: Buffer[] = [];
  let heldBytes = 0;
  let ended = false;
  const seal = async (plain: Buffer, last: boolean): Promise<void> => {
    const cipher = createCipheriv("aes-256-gcm", key, nonceFor(index), { authTagLength: TAG_BYTES });
    cipher.setAAD(aadFor(header, index, last));
    const sealed = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
    index += 1;
    await out(sealed);
  };
  return {
    async write(chunk) {
      if (ended) throw new Error("the backup is already sealed");
      held.push(chunk);
      heldBytes += chunk.length;
      // A piece is sealed only once more follows it, so the last piece is always known to be the last.
      if (heldBytes <= pieceBytes) return;
      let all = Buffer.concat(held);
      while (all.length > pieceBytes) {
        await seal(all.subarray(0, pieceBytes), false);
        all = all.subarray(pieceBytes);
      }
      held = [all];
      heldBytes = all.length;
    },
    async end() {
      if (ended) return;
      ended = true;
      await seal(Buffer.concat(held), true);
      held = [];
      heldBytes = 0;
    },
  };
}

export interface UnsealOptions {
  signal?: AbortSignal;
  /** Awaited between pieces. */
  pace?: () => Promise<void>;
  /** Every byte of the file as it is read, in order (a SHA-256 of the file). */
  onRaw?: (chunk: Buffer) => void;
  onProgress?: (doneBytes: number, totalBytes: number) => void;
}

/**
 * Reads a locked file, checks the password and every piece, and hands the unsealed bytes on a piece
 * at a time (each only after its own tag is checked). A piece that fails stops it with SealError
 * "damaged"; the caller throws away what it was handed. Throws SealError for the other problems.
 */
export async function unsealFile(file: string, password: string, onPlain: (chunk: Buffer) => Promise<void> | void, o: UnsealOptions = {}): Promise<void> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(Math.min(size, HEADER_BYTES));
    await handle.read(head, 0, head.length, 0);
    const h = readSealHeader(head);
    const { key, checkKey } = await deriveKeys(password, h.salt, h.cost);
    const check = createHmac("sha256", checkKey).update(h.body).digest();
    if (!timingSafeEqual(check, h.check)) throw new SealError("wrong-password", "That password doesn't open this backup.");
    const header = head.subarray(0, HEADER_BYTES);
    o.onRaw?.(header);
    let at = HEADER_BYTES;
    let index = 0;
    const full = h.pieceBytes + TAG_BYTES;
    // There is always a last piece, even for nothing at all.
    if (size - at < TAG_BYTES) throw damaged();
    while (at < size) {
      o.signal?.throwIfAborted();
      const left = size - at;
      const last = left <= full;
      const length = last ? left : full;
      if (length < TAG_BYTES) throw damaged();
      const piece = Buffer.alloc(length);
      const { bytesRead } = await handle.read(piece, 0, length, at);
      if (bytesRead !== length) throw damaged();
      o.onRaw?.(piece);
      const decipher = createDecipheriv("aes-256-gcm", key, nonceFor(index), { authTagLength: TAG_BYTES });
      decipher.setAAD(aadFor(header, index, last));
      decipher.setAuthTag(piece.subarray(length - TAG_BYTES));
      let plain: Buffer;
      try {
        plain = Buffer.concat([decipher.update(piece.subarray(0, length - TAG_BYTES)), decipher.final()]);
      } catch {
        throw damaged();
      }
      at += length;
      index += 1;
      o.onProgress?.(at, size);
      await onPlain(plain);
      if (o.pace) await o.pace();
    }
  } finally {
    await handle.close();
  }
}

/** The password opens this locked file (the header's check only; the pieces are not read). Throws SealError for other problems. */
export async function passwordOpens(file: string, password: string): Promise<boolean> {
  const handle = await open(file, "r");
  try {
    const head = Buffer.alloc(HEADER_BYTES);
    const { bytesRead } = await handle.read(head, 0, HEADER_BYTES, 0);
    const h = readSealHeader(head.subarray(0, bytesRead));
    const { checkKey } = await deriveKeys(password, h.salt, h.cost);
    return timingSafeEqual(createHmac("sha256", checkKey).update(h.body).digest(), h.check);
  } finally {
    await handle.close();
  }
}
