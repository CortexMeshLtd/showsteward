/**
 * Whether a run of text looks like a random key, shared by the Core's redaction (diagnostics
 * redact.ts, where its rule is listed) and by web requests leaving this PC (web-travel.ts).
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Heuristic for a random credential (Twitch tokens are 30 lowercase letters and digits; overlay
 * keys and API keys are long base64). Ordinary IDs survive: UUIDs, all-digit IDs, words, and
 * names with a number in them (few letter/digit switches).
 */
export function looksLikeCredential(run: string): boolean {
  if (UUID.test(run)) return false;
  let upper = 0;
  let lower = 0;
  let digit = 0;
  for (const ch of run) {
    if (ch >= "0" && ch <= "9") digit++;
    else if (ch >= "a" && ch <= "z") lower++;
    else if (ch >= "A" && ch <= "Z") upper++;
  }
  if (digit === 0 || upper + lower === 0) return false;
  // (a) An unbroken letters-and-digits piece of 20+ characters that switches between letters and
  //     digits often and uses many different characters (hex digests, Twitch tokens).
  //     Any 32+ hex run with letters and digits counts too (digests, hex keys).
  for (const piece of run.split(/[^A-Za-z0-9]+/)) {
    if (piece.length >= 32 && /^[0-9a-f]+$/i.test(piece) && /[a-f]/i.test(piece) && /\d/.test(piece)) return true;
    if (piece.length >= 20 && switches(piece) >= 4 && new Set(piece).size >= 8) return true;
  }
  // (b) Base64-like: 32+ characters with both cases and digits mixed through it.
  return run.length >= 32 && upper >= 2 && lower >= 2 && digit >= 2 && switches(run) >= 4;
}

/** How many times a string switches between a digit and a letter. */
function switches(s: string): number {
  let count = 0;
  let prev: "d" | "l" | null = null;
  for (const ch of s) {
    const cls = ch >= "0" && ch <= "9" ? "d" : /[A-Za-z]/.test(ch) ? "l" : null;
    if (cls && prev && cls !== prev) count++;
    if (cls) prev = cls;
  }
  return count;
}
