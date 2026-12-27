/**
 * Checks the two messages that set up the sound's connection (session descriptions), so it can only
 * ever be sound, and only ever on this computer:
 * - one audio part, and nothing else (no picture, no data channel);
 * - of the addresses the window process offers, only this computer's own;
 * - of the addresses a music page answers with, none. The music channel has no key, so a page must not
 *   be able to name a place for the sound to go: the window process answers whoever reaches it with the
 *   password from the offer, which only a program on this computer was given.
 */
const LINE = /^[a-z]=[\x20-\x7e]*$/;
/** What Chromium writes in place of an address when it hides it: a name that only resolves on this computer's network. */
const HIDDEN_NAME = /^[0-9a-f-]{36}\.local$/;

function sound(sdp: string): string[] | null {
  const lines = sdp.split(/\r?\n/).filter((line) => line !== "");
  if (lines[0] !== "v=0" || !lines.every((line) => LINE.test(line))) return null;
  const parts = lines.filter((line) => line.startsWith("m="));
  if (parts.length !== 1 || !parts[0]!.startsWith("m=audio ")) return null;
  // Addresses only count as candidates; these two lines repeat one.
  return lines.map((line) => (line.startsWith("c=") ? "c=IN IP4 0.0.0.0" : line.startsWith("a=rtcp:") ? "a=rtcp:9 IN IP4 0.0.0.0" : line));
}

const join = (lines: readonly string[]): string => `${lines.join("\r\n")}\r\n`;

/** The window process's offer with only this computer's addresses, or null when it is not one. */
export function cleanOffer(sdp: string, own: readonly string[]): string | null {
  const lines = sound(sdp);
  if (!lines) return null;
  const mine = new Set(own.map((a) => a.toLowerCase()));
  let left = 0;
  const kept = lines.filter((line) => {
    if (!line.startsWith("a=candidate:")) return true;
    const [, , protocol, , address, , , type] = line.slice("a=candidate:".length).split(" ");
    const ok = type === "host" && protocol?.toLowerCase() === "udp" && address !== undefined && (mine.has(address.toLowerCase()) || HIDDEN_NAME.test(address));
    if (ok) left++;
    return ok;
  });
  return left > 0 ? join(kept) : null;
}

/** A music page's answer without any address, or null when it is not one. */
export function cleanAnswer(sdp: string): string | null {
  const lines = sound(sdp);
  return lines && join(lines.filter((line) => !line.startsWith("a=candidate:") && line !== "a=end-of-candidates"));
}
