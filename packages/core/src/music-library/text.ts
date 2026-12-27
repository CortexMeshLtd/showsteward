/** Text for finding and sorting: accents, case and punctuation out of the way. Pure. */
import { createHash } from "node:crypto";
import { oneLine } from "@showsteward/protocol";

/** Letters Unicode does not take apart into a plain letter and an accent. */
const PLAIN: Readonly<Record<string, string>> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", đ: "d", ð: "d", ħ: "h", ı: "i", ł: "l", þ: "th" };

/** "Björk – Début!" and "bjork debut" become the same words. A title that is all punctuation ("!!!") is kept as it is. */
export function fold(text: string): string {
  const folded = text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[ßæœøđðħıłþ]/g, (c) => PLAIN[c] ?? c)
    .replace(/['’‘`´]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return folded || text.toLowerCase().trim();
}

/** The words of a search, each once, at most twelve. */
export const words = (query: string): string[] => [...new Set(fold(query).split(" ").filter(Boolean))].slice(0, 12);

/** For sorting as a person would: "Track 2" before "Track 10". */
export const sortKey = (text: string): string => fold(text).replace(/\d+/g, (n) => (n.length < 10 ? n.padStart(10, "0") : n));

export const shortHash = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 24);

const VARIOUS = new Set(["various artists", "various", "va", "verschiedene interpreten"]);
export const VARIOUS_ARTISTS = "Various artists";
export const isVarious = (artist: string): boolean => VARIOUS.has(fold(artist));

/** "Hold Music Heroes feat. Wren" is found under Hold Music Heroes. */
export const mainArtist = (artist: string): string => artist.replace(/(?<=\S)\s*[([]?\s*\b(?:feat\.?|ft\.?|featuring)\s.+$/iu, "").trim() || artist;

/** Text from a file's tags or another program: one line, no control characters, no longer than the contract takes. */
export const clean = (text: string | null | undefined, max = 300): string => {
  const line = oneLine(text ?? "").trim();
  return line.length <= max ? line : line.slice(0, max).replace(/[\ud800-\udbff]$/, "");
};
