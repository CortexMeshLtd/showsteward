/**
 * S-62 "Export entrants and winners": one CSV file with every giveaway kept, who entered each and who won.
 *
 * Names and prizes come from viewers and the streamer, so every cell is quoted and a cell a spreadsheet would read as a
 * formula (starting with = + - @, a tab or a carriage return) is defused with a ' in front (lesson 152).
 */
import { GIVEAWAY_CSV_COLUMNS, type GiveawayVia } from "@showsteward/protocol";
import type { KeptRun } from "./area.js";

const VIA_WORDS: Readonly<Record<GiveawayVia, string>> = {
  command: "Chat command",
  reward: "Channel point reward",
  word: "Word in a message",
  chat: "In chat (picked from chat)",
  pretend: "Pretend",
};

/** One cell: quoted, its quotes doubled, a formula's first character defused. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** "2026-12-22 21:04", in the computer's own time. */
function dateWords(at: number): string {
  const d = new Date(at);
  const two = (v: number): string => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/**
 * The file's text and how many rows it has (the header not counted). A giveaway whose list wasn't kept has one row per
 * winner; one with no list and no winner has one row with only its date and prize. Pretend ones are left out.
 */
export function giveawaysCsv(runs: readonly KeptRun[]): { text: string; rows: number } {
  const lines = [GIVEAWAY_CSV_COLUMNS.map(csvCell).join(",")];
  for (const { row, entrants } of runs) {
    if (row.pretend) continue;
    const date = dateWords(row.at);
    const won = new Set(row.winners.map((w) => w.id));
    if (entrants && entrants.length > 0) {
      for (const e of entrants)
        lines.push([date, row.prize, e.user.name || e.user.login, e.user.id, VIA_WORDS[e.via], won.has(e.user.id) ? "Yes" : "No"].map(csvCell).join(","));
      continue;
    }
    if (row.winners.length > 0) {
      for (const w of row.winners) lines.push([date, row.prize, w.name || w.login, w.id, "", "Yes"].map(csvCell).join(","));
      continue;
    }
    lines.push([date, row.prize, "", "", "", ""].map(csvCell).join(","));
  }
  // A byte-order mark, so a spreadsheet reads names in any alphabet.
  return { text: `\uFEFF${lines.join("\r\n")}\r\n`, rows: lines.length - 1 };
}
