/**
 * HTTP Range parsing (RFC 9110 section 14), single byte range only. Pure.
 *
 * - "bytes=a-b", "bytes=a-" and "bytes=-n" (the last n bytes) are served as 206.
 * - An end past the file is cut to the last byte, as the RFC says.
 * - A start at or past the end, a zero-length suffix or any range of an empty file is 416.
 * - Several ranges, other units or bad syntax: the header is ignored and the whole file is sent,
 *   which the RFC allows. Media elements only ever ask for one range.
 */
export type RangeResult =
  { readonly kind: "none" } | { readonly kind: "range"; readonly start: number; readonly end: number } | { readonly kind: "unsatisfiable" };

const NONE: RangeResult = { kind: "none" };
const UNSATISFIABLE: RangeResult = { kind: "unsatisfiable" };
const SINGLE = /^bytes=(\d*)-(\d*)$/i;

export function parseRange(header: string | undefined, size: number): RangeResult {
  if (header === undefined) return NONE;
  const match = SINGLE.exec(header.trim());
  if (!match) return NONE;
  const [, first = "", last = ""] = match;
  if (first === "" && last === "") return NONE;
  // Digit strings past 15 characters cannot be exact; treat them as beyond any file.
  const num = (s: string) => (s.length > 15 ? Number.MAX_SAFE_INTEGER : Number(s));

  if (first === "") {
    const suffix = num(last);
    if (suffix === 0 || size === 0) return UNSATISFIABLE;
    return { kind: "range", start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = num(first);
  const end = last === "" ? size - 1 : Math.min(num(last), size - 1);
  if (last !== "" && num(last) < start) return NONE; // "bytes=5-2" is invalid syntax: ignore it
  if (start >= size) return UNSATISFIABLE;
  return { kind: "range", start, end };
}
