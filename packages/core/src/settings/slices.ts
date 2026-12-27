/**
 * Writing something very large (a big channel's viewers and balances) a slice at a time, so that the background service,
 * alerts included, goes on answering in between (PERF-04). What comes out is the document as any other, on fewer lines.
 */
import { deepFreeze } from "./area.js";

/** A document's text: whole, or in the order it is written in. */
export type DocumentText = string | readonly string[];
export const wholeText = (text: DocumentText): string => (typeof text === "string" ? text : text.join(""));

/** How long it goes on before everything else has a turn. */
export const SLICE_MS = 5;
/** A list longer than this is taken one entry at a time, each of them whole. */
const FEW = 50;
/** How far down a long list is looked for: a channel's people, a currency's balances. */
const DEPTH = 6;
/** About as much text as is handed to the disk at once. */
const PIECE = 256 * 1024;

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function* json(value: unknown, depth: number): Generator<string> {
  if (!isObject(value) || depth === 0) {
    yield JSON.stringify(deepFreeze(value)) ?? "null";
    return;
  }
  let first = true;
  const comma = (): string => (first ? ((first = false), "") : ",");
  if (Array.isArray(value)) {
    yield "[";
    for (const one of value as unknown[]) {
      const before = comma();
      if (value.length > FEW) yield `${before}${JSON.stringify(deepFreeze(one)) ?? "null"}`;
      else {
        yield before;
        yield* json(one, depth - 1);
      }
    }
    yield "]";
  } else {
    yield "{";
    for (const [key, one] of Object.entries(value)) {
      if (one === undefined) continue;
      yield `${comma()}${JSON.stringify(key)}:`;
      yield* json(one, depth - 1);
    }
    yield "}";
  }
  Object.freeze(value);
}

/**
 * The document's text, a slice at a time. Nobody may change `data` meanwhile, or after: it is frozen as it goes.
 * `turn` lets everything else that waits have its turn.
 */
export async function encodeInSlices(
  schemaVersion: number,
  data: unknown,
  turn: () => Promise<void> = () => new Promise((resolve) => setImmediate(resolve)),
): Promise<string[]> {
  const pieces: string[] = [];
  let piece = "";
  let since = performance.now();
  for (const text of json({ schemaVersion, data }, DEPTH + 1)) {
    piece += text;
    if (piece.length >= PIECE) {
      pieces.push(piece);
      piece = "";
    }
    if (performance.now() - since < SLICE_MS) continue;
    await turn();
    since = performance.now();
  }
  pieces.push(`${piece}\n`);
  return pieces;
}

/** The same value with its long lists empty: all but them can be checked in no time. */
export function withoutLongLists(value: unknown, depth = DEPTH): unknown {
  if (!isObject(value) || depth === 0) return value;
  if (Array.isArray(value)) return value.length > FEW ? [] : value.map((one) => withoutLongLists(one, depth - 1));
  return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, withoutLongLists(one, depth - 1)]));
}
