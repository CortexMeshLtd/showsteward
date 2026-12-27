/**
 * Validation helpers used at every boundary. None of them throw: each returns a
 * Result whose error is a short reason a person can read in a log.
 */
import type { z } from "zod";

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function fail<T = never>(error: string): Result<T> {
  return { ok: false, error };
}

/**
 * Largest message the Core and a window accept from each other. Room for a theme's file with the longest look for every kind
 * of widget (LOOK_LIMITS.bytes each, and twice that once its quotes are escaped).
 */
export const IPC_MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
/** Largest message the overlay server accepts from an overlay page (status reports are small). */
export const OVERLAY_MAX_INBOUND_BYTES = 16 * 1024;
/** Largest message an overlay page accepts from the overlay server (state snapshots can be big). */
export const OVERLAY_MAX_OUTBOUND_BYTES = 1024 * 1024;

/** UTF-8 length of a string, counted without TextEncoder so it runs anywhere. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    if (unit < 0x80) bytes += 1;
    else if (unit < 0x800) bytes += 2;
    else if (unit >= 0xd800 && unit <= 0xdbff && isLowSurrogate(text.charCodeAt(i + 1))) {
      bytes += 4;
      i++;
    } else bytes += 3;
  }
  return bytes;
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff;
}

/** Rejects a raw message larger than maxBytes. Cheap for the common small case. */
export function checkSize(raw: string | Uint8Array, maxBytes: number): Result<void> {
  const tooBig = (size: string) => fail<void>(`message is too large (${size} bytes, limit ${maxBytes})`);
  if (typeof raw !== "string") return raw.byteLength > maxBytes ? tooBig(String(raw.byteLength)) : ok(undefined);
  // Every UTF-16 unit is 1 to 3 UTF-8 bytes, so most strings need no counting.
  if (raw.length > maxBytes) return tooBig(`over ${maxBytes}`);
  if (raw.length * 3 <= maxBytes) return ok(undefined);
  const bytes = utf8ByteLength(raw);
  return bytes > maxBytes ? tooBig(String(bytes)) : ok(undefined);
}

/**
 * JSON.parse that never throws and drops `__proto__` keys, so a decoded value
 * cannot change an object's prototype if it is later merged with Object.assign.
 */
export function decodeJson(text: string, maxBytes: number): Result<unknown> {
  const size = checkSize(text, maxBytes);
  if (!size.ok) return size;
  try {
    return ok(JSON.parse(text, (key, value: unknown) => (key === "__proto__" ? undefined : value)));
  } catch {
    return fail("message is not valid JSON");
  }
}

/** Turns zod issues into one short line: the first problem and how many more there are. */
export function describeIssues(error: z.ZodError, label?: string): string {
  const [first] = error.issues;
  const prefix = label ? `${label}: ` : "";
  if (!first) return `${prefix}invalid value`;
  const where = first.path.length > 0 ? `${first.path.map(String).join(".")}: ` : "";
  const more = error.issues.length > 1 ? ` (and ${error.issues.length - 1} more)` : "";
  return `${prefix}${where}${first.message}${more}`;
}

/** Validates a value against a schema. `label` names the thing in the reason, e.g. "params of app.ping". */
export function parseWith<S extends z.ZodType>(schema: S, input: unknown, label?: string): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  return parsed.success ? ok(parsed.data) : fail(describeIssues(parsed.error, label));
}

export interface DecodeOptions {
  readonly maxBytes: number;
  /** Message kinds this receiver accepts. Anything else is refused before schema checks, with a clear reason. */
  readonly kinds: readonly string[];
  /** Who sent it, for the reason text, e.g. "an overlay page". */
  readonly sender: string;
}

/** Size guard, then safe JSON, then kind check, then schema. The one entry point for raw inbound text. */
export function decodeMessage<S extends z.ZodType>(raw: string, schema: S, options: DecodeOptions): Result<z.output<S>> {
  const json = decodeJson(raw, options.maxBytes);
  if (!json.ok) return json;
  const value = json.value;
  if (typeof value !== "object" || value === null || Array.isArray(value)) return fail("message must be a JSON object");
  const kind = (value as { kind?: unknown }).kind;
  if (typeof kind !== "string") return fail('message has no "kind"');
  if (!options.kinds.includes(kind)) {
    return fail(`${options.sender} may not send "${kind.slice(0, 40)}" messages (allowed: ${options.kinds.join(", ")})`);
  }
  return parseWith(schema, value, `${kind} message`);
}
