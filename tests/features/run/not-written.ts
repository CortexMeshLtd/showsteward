/**
 * Words nobody wants to read, which a scenario only speaks of: "[a slur]". Here they are turned round as they are in the app's own
 * list (packages/core/src/words/swear-words.ts), so that they are not on show either.
 */
const CODED: Record<string, string> = {
  "a slur": "tbyyvjbt",
  "a swear word: c and 5 letters": "penccl",
  "a word bleeped on television": "fuvg",
  "a word you would not say at school": "obyybpxf",
};
const plain = (coded: string): string => coded.replace(/[a-z]/g, (c) => String.fromCharCode(((c.charCodeAt(0) - 97 + 13) % 26) + 97));

/** The words as they are really said. Anything else in square brackets is left as it is. */
export const asSaid = (text: string): string => text.replace(/\[([^\]]+)\]/g, (whole, what: string) => (CODED[what] ? plain(CODED[what]) : whole));
