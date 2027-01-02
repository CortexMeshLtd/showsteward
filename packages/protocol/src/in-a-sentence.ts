/** A title inside a sentence, for the Core and the windows alike: "Someone follows" becomes "when someone follows". */

/** Names that keep their capital at the start of a line ("Hype Train started", "Twitch goal"). */
const PROPER_NAMES = [
  "Hype Train",
  "Twitch",
  "Ko-fi",
  "Discord",
  "YouTube",
  "Tiltify",
  "Streamlabs",
  "StreamElements",
  "Patreon",
  "Fourthwall",
  "Throne",
  "Buy Me a Coffee",
  "Plex",
];

/**
 * "Someone follows" -> "someone follows", to go inside a sentence. Only the first letter changes, and a name stays as
 * it is: one in capitals ("OBS scene changed"), one with a capital inside it ("ShowSteward"), or a proper name
 * ("Hype Train started", "Twitch goal starts"), so no line says "hype Train" (UX-060) or "the obs scene".
 */
export function lowerFirst(text: string): string {
  if (/^[A-Z]{2}|^[A-Z][a-z]+[A-Z]/.test(text)) return text;
  if (PROPER_NAMES.some((name) => text.startsWith(name) && !/[A-Za-z]/.test(text.charAt(name.length)))) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}
