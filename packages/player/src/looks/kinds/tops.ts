/** The leaderboard and Top of the stream. */
import { leaderboardTitle, type LeaderboardOnStream, type StreamTopKind } from "@showsteward/protocol";
import { nobodyWords, type LeaderboardProps } from "../../widgets/leaderboard.js";
import { numberWords } from "../../widgets/live-card.js";
import type { StreamTopLit, StreamTopsProps } from "../../widgets/stream-tops.js";
import { lookItem, type LookNow } from "../look-now.js";

/** `board`: the one that is drawn, which can be a moment behind the newest. */
export function leaderboardNow({ settings }: LeaderboardProps, board: LeaderboardOnStream | null, now: number): LookNow | null {
  if (!board) return null;
  const { movedUp } = board;
  const up = settings.lightUpMoves && movedUp && now < movedUp.until ? movedUp.userId : null;
  const rows = board.rows.slice(0, settings.howMany);
  return {
    texts: { label: leaderboardTitle(settings.title, board.currency), nobody: rows.length === 0 ? nobodyWords(board.currency) : "" },
    vars: {},
    classes: rows.length === 0 ? ["empty"] : [],
    newness: null,
    size: null,
    align: "left",
    bySide: true,
    lists: {
      viewer: rows.map(({ user, place, balance }, i) =>
        lookItem(user.id, { place: String(place), name: user.displayName, amount: settings.showAmounts ? numberWords(balance) : "" }, [
          ...(i === 0 ? ["first"] : []),
          ...(user.id === up ? ["up"] : []),
        ]),
      ),
    },
  };
}

/** Null when every row waits for a leader and those are hidden. `lit`: what the widget itself knows has just happened to one. */
export function streamTopsNow(p: StreamTopsProps, lit?: (kind: StreamTopKind) => StreamTopLit | undefined): LookNow | null {
  const rows = p.rows.flatMap(({ kind, label }) => {
    const leader = p.leaders[kind] ?? null;
    if (!leader && p.emptyRows === "hide") return [];
    const texts = { kind: label, name: leader?.name ?? p.emptyText, amount: leader && p.amounts ? leader.amount : "" };
    const how = leader ? lit?.(kind) : "empty";
    return [lookItem(kind, texts, how ? [kind, how] : [kind], leader ? `${leader.name}\n${leader.amount}` : "")];
  });
  if (rows.length === 0) return null;
  return { texts: { label: p.title }, vars: {}, classes: [], newness: null, size: null, align: "left", bySide: true, lists: { row: rows } };
}
